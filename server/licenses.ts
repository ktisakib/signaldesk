import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, eq, gt, lt, or, isNull, sql as sqlQuery } from "drizzle-orm";
import { db } from "./db/client";
import {
  licenses,
  licenseDevices,
  channelOwners,
  subscriptions,
  desktopLoginSessions,
} from "./db/platform-schema";
import { user } from "./db/auth-schema";
import { permits } from "./permissions";
export const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const licenseActive = (
  value: { status: string; expiresAt: Date } | undefined,
) => !!value && value.status === "active" && value.expiresAt > new Date();
const fail = (status: number, error: string) =>
  Response.json({ error }, { status });
type Relay = (path: string, method?: string, body?: unknown) => Promise<any>;
function isIpHostname(hostname: string): boolean {
  const clean = hostname.trim().replace(/^\[|\]$/g, "");
  if (!clean) return false;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean)) return true;
  return clean.includes(":");
}
function safeViewerOrigin(raw: string | undefined, fallback: URL): string {
  const candidate = (raw || "").trim().replace(/\/+$/, "");
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (parsed.hostname && !isIpHostname(parsed.hostname)) {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid URL and use fallback
    }
  }
  return fallback.origin;
}
function buildRelayProfile(
  channelId: string,
  platform: any,
  streamKey: string,
  deviceAuth?: { deviceId: string; deviceToken: string },
  displayName?: string,
) {
  const fallbackOrigin = new URL(process.env.BETTER_AUTH_URL!);
  return {
    format: "signaldesk-connection-v1" as const,
    channelName: channelId,
    host: platform.publicHost || fallbackOrigin.hostname,
    port: platform.srtPort || 8890,
    viewerUrl: safeViewerOrigin(platform.publicWebUrl, fallbackOrigin),
    streamKey,
    ...(deviceAuth ?? {}),
    ...(displayName ? { displayName } : {}),
  };
}
const publicFields = {
  userId: licenses.userId,
  keyPrefix: licenses.keyPrefix,
  status: licenses.status,
  expiresAt: licenses.expiresAt,
  maxDevices: licenses.maxDevices,
  channelLimit: licenses.channelLimit,
};
export async function licenseOverview(id: string, admin: boolean) {
  return {
    licenses: await db
      .select(publicFields)
      .from(licenses)
      .where(admin ? undefined : eq(licenses.userId, id))
      .limit(500),
    devices: await db
      .select({
        userId: licenseDevices.userId,
        deviceId: licenseDevices.deviceId,
        label: licenseDevices.label,
        revoked: licenseDevices.revoked,
        activatedAt: licenseDevices.activatedAt,
      })
      .from(licenseDevices)
      .where(admin ? undefined : eq(licenseDevices.userId, id))
      .limit(1000),
  };
}
export async function licenseControl(
  actor: { id: string; role?: string | null },
  path: string,
  body: any,
  relay: Relay,
) {
  const admin = permits(actor.role, "users");
  if (path === "license-activate" || path === "license-activate-all") {
    const batch = path === "license-activate-all";
    if (
      typeof body.key !== "string" ||
      body.key.length > 128 ||
      typeof body.deviceId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        body.deviceId,
      ) ||
      typeof body.label !== "string" ||
      !body.label.trim() ||
      body.label.length > 80 ||
      (!batch &&
        (typeof body.channelId !== "string" ||
          !/^[a-z0-9-]{1,64}$/.test(body.channelId)))
    )
      return fail(
        400,
        batch
          ? "Enter the license key, installation ID and device name"
          : "Enter the license key, installation ID, device name and channel",
      );
    body.deviceId = body.deviceId.toLowerCase();
    return db.transaction(async (tx) => {
      const [license] = await tx
        .select()
        .from(licenses)
        .where(eq(licenses.userId, actor.id))
        .for("update");
      if (
        !license ||
        !licenseActive(license) ||
        !timingSafeEqual(
          Buffer.from(license.keyHash, "hex"),
          Buffer.from(digest(body.key), "hex"),
        )
      )
        return fail(403, "License invalid, expired or revoked");
      const ownedRows = await tx
        .select()
        .from(channelOwners)
        .where(eq(channelOwners.userId, actor.id));
      if (!batch) {
        if (!ownedRows.some((o) => o.channelId === body.channelId))
          return fail(403, "Channel does not belong to this account");
      } else if (ownedRows.length === 0) {
        return fail(404, "No channels are assigned to this account");
      }
      const devices = await tx
        .select()
        .from(licenseDevices)
        .where(eq(licenseDevices.userId, actor.id));
      const existing = devices.find(
        (d) => d.deviceId === body.deviceId && !d.revoked,
      );
      if (
        !existing &&
        devices.filter((d) => !d.revoked).length >= license.maxDevices
      )
        return fail(
          409,
          "Device limit reached. Ask an administrator to release an unused installation.",
        );
      const token = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
        .update(license.keyHash + ":" + body.deviceId)
        .digest("hex");
      const value = {
        userId: actor.id,
        deviceId: body.deviceId,
        label: body.label.trim(),
        tokenHash: digest(token),
        revoked: false,
        activatedAt: new Date(),
      };
      const platform = await relay("/api/platform");
      const deviceAuth = { deviceId: body.deviceId, deviceToken: token };
      if (!batch) {
        const connection = await relay(
          `/api/channels/${body.channelId}/connection`,
        );
        await tx
          .insert(licenseDevices)
          .values(value)
          .onConflictDoUpdate({
            target: [licenseDevices.userId, licenseDevices.deviceId],
            set: value,
          });
        return Response.json({
          profile: buildRelayProfile(
            body.channelId,
            platform,
            connection.streamKey,
            deviceAuth,
          ),
        });
      }
      const relayChannels = (await relay("/api/channels")).channels as {
        id: string;
        name: string;
      }[];
      const targets = ownedRows
        .slice(0, license.channelLimit)
        .map((o) => relayChannels.find((c) => c.id === o.channelId))
        .filter((c): c is { id: string; name: string } => !!c);
      if (targets.length === 0)
        return fail(404, "No active relay channels found for this account");
      const profiles = await Promise.all(
        targets.map(async (c) => {
          const connection = await relay(`/api/channels/${c.id}/connection`);
          return buildRelayProfile(
            c.id,
            platform,
            connection.streamKey,
            deviceAuth,
          );
        }),
      );
      await tx
        .insert(licenseDevices)
        .values(value)
        .onConflictDoUpdate({
          target: [licenseDevices.userId, licenseDevices.deviceId],
          set: value,
        });
      return Response.json({ profiles });
    });
  }
  if (!admin) return fail(403, "Only administrators can manage licenses");
  if (typeof body.userId !== "string")
    return fail(400, "Choose a client account");
  if (path === "license-device-revoke") {
    if (typeof body.deviceId !== "string") return fail(400, "Choose a device");
    await db
      .update(licenseDevices)
      .set({ revoked: true })
      .where(
        and(
          eq(licenseDevices.userId, body.userId),
          eq(licenseDevices.deviceId, body.deviceId),
        ),
      );
    return Response.json({ ok: true });
  }
  if (!["license-create", "license-update", "license-rotate"].includes(path))
    return fail(404, "Unknown license operation");
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sqlQuery`LOCK TABLE channel_owners IN SHARE ROW EXCLUSIVE MODE`,
    );
    const [person] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, body.userId))
      .for("update");
    if (!person) return fail(404, "Account not found");
    const [old] = await tx
      .select()
      .from(licenses)
      .where(eq(licenses.userId, body.userId))
      .for("update");
    if (path === "license-create" && old)
      return fail(
        409,
        "This account already has a license. Edit or rotate it.",
      );
    if (path !== "license-create" && !old)
      return fail(404, "License not found");
    let key: string | undefined;
    if (path === "license-create" || path === "license-rotate")
      key = "SD-" + randomBytes(24).toString("hex");
    if (path === "license-rotate") {
      await tx
        .update(licenses)
        .set({ keyHash: digest(key!), keyPrefix: key!.slice(0, 11) })
        .where(eq(licenses.userId, body.userId));
      await tx
        .delete(licenseDevices)
        .where(eq(licenseDevices.userId, body.userId));
    } else {
      const expiresAt =
        typeof body.expiresAt === "string"
          ? new Date(body.expiresAt)
          : new Date(NaN);
      if (
        !Number.isFinite(expiresAt.getTime()) ||
        !Number.isInteger(body.maxDevices) ||
        body.maxDevices < 1 ||
        body.maxDevices > 1000 ||
        !Number.isInteger(body.channelLimit) ||
        body.channelLimit < 1 ||
        body.channelLimit > 1000 ||
        !["active", "revoked"].includes(body.status)
      )
        return fail(
          400,
          "Use an expiry, 1–1000 devices/channels, and active or revoked status",
        );
      const owned = await tx
        .select()
        .from(channelOwners)
        .where(eq(channelOwners.userId, body.userId));
      const devices = await tx
        .select()
        .from(licenseDevices)
        .where(
          and(
            eq(licenseDevices.userId, body.userId),
            eq(licenseDevices.revoked, false),
          ),
        );
      if (owned.length > body.channelLimit || devices.length > body.maxDevices)
        return fail(
          409,
          "Release devices or reassign channels before lowering their limits",
        );
      const fields = {
        expiresAt,
        maxDevices: body.maxDevices,
        channelLimit: body.channelLimit,
        status: body.status,
      };
      if (key)
        await tx.insert(licenses).values({
          userId: body.userId,
          keyHash: digest(key),
          keyPrefix: key.slice(0, 11),
          ...fields,
        });
      else
        await tx
          .update(licenses)
          .set(fields)
          .where(eq(licenses.userId, body.userId));
    }
    // Enable enforcement before committing entitlement changes; partial failures fail closed.
    const ownedChannels = await tx
      .select()
      .from(channelOwners)
      .where(eq(channelOwners.userId, body.userId));
    const relayChannels = (await relay("/api/channels")).channels;
    for (const owner of ownedChannels) {
      const channel = relayChannels.find((c: any) => c.id === owner.channelId);
      if (channel)
        await relay(`/api/channels/${owner.channelId}`, "PUT", {
          name: channel.name,
          policy: { ...channel.policy, licenseRequired: true },
        });
    }
    return Response.json({ ok: true, ...(key ? { key } : {}) });
  });
  return result;
}
export async function publicationAllowed(req: Request) {
  const supplied =
    req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
  if (
    !timingSafeEqual(
      Buffer.from(digest(supplied), "hex"),
      Buffer.from(digest(process.env.RELAY_ADMIN_TOKEN || ""), "hex"),
    )
  )
    return fail(401, "Not authorized");
  const body = await req.json();
  if (
    typeof body.channelId !== "string" ||
    typeof body.token !== "string" ||
    !/^[a-f0-9]{64}$/.test(body.token)
  )
    return fail(403, "Device activation required");
  const [device] = await db
    .select({ deviceId: licenseDevices.deviceId })
    .from(channelOwners)
    .innerJoin(licenses, eq(licenses.userId, channelOwners.userId))
    .innerJoin(user, eq(user.id, channelOwners.userId))
    .innerJoin(licenseDevices, eq(licenseDevices.userId, channelOwners.userId))
    .where(
      and(
        eq(channelOwners.channelId, body.channelId),
        eq(licenses.status, "active"),
        gt(licenses.expiresAt, new Date()),
        or(eq(user.banned, false), isNull(user.banned)),
        eq(licenseDevices.tokenHash, digest(body.token)),
        eq(licenseDevices.revoked, false),
      ),
    )
    .limit(1);
  return device
    ? new Response(null, { status: 204 })
    : fail(403, "License or device unavailable");
}
const UUID_RE =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function desktopLoginStart(body: any) {
  if (typeof body.deviceId !== "string" || !UUID_RE.test(body.deviceId))
    return fail(400, "Valid desktop installation ID required");
  const deviceId = body.deviceId.toLowerCase();
  const now = new Date();
  await db
    .delete(desktopLoginSessions)
    .where(lt(desktopLoginSessions.expiresAt, now));
  const sessionId = randomUUID();
  const pollToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
  await db.insert(desktopLoginSessions).values({
    id: sessionId,
    pollTokenHash: digest(pollToken),
    deviceId,
    status: "pending",
    expiresAt,
  });
  const login = new URL("/account/", process.env.BETTER_AUTH_URL!);
  login.searchParams.set("desktopSession", sessionId);
  login.searchParams.set("deviceId", deviceId);
  return Response.json({
    sessionId,
    pollToken,
    expiresAt: expiresAt.toISOString(),
    loginUrl: login.toString(),
  });
}
export async function desktopLoginPoll(body: any) {
  if (
    typeof body.sessionId !== "string" ||
    !UUID_RE.test(body.sessionId) ||
    typeof body.pollToken !== "string" ||
    !/^[a-f0-9]{64}$/i.test(body.pollToken)
  )
    return fail(400, "Invalid sign-in poll request");
  const [session] = await db
    .select()
    .from(desktopLoginSessions)
    .where(eq(desktopLoginSessions.id, body.sessionId.toLowerCase()));
  if (!session)
    return Response.json(
      { status: "expired", error: "Sign-in session not found" },
      { status: 404 },
    );
  const suppliedHash = Buffer.from(digest(body.pollToken.toLowerCase()), "hex");
  const storedHash = Buffer.from(session.pollTokenHash, "hex");
  if (
    suppliedHash.length !== storedHash.length ||
    !timingSafeEqual(suppliedHash, storedHash)
  )
    return fail(403, "Invalid sign-in poll token");
  if (session.expiresAt <= new Date() || session.status === "consumed")
    return Response.json(
      { status: "expired", error: "Sign-in session expired" },
      { status: 410 },
    );
  if (session.status === "pending")
    return Response.json({ status: "pending" });
  const updated = await db
    .update(desktopLoginSessions)
    .set({ status: "consumed", payload: null })
    .where(
      and(
        eq(desktopLoginSessions.id, session.id),
        eq(desktopLoginSessions.status, "completed"),
      ),
    )
    .returning({ id: desktopLoginSessions.id });
  if (!updated.length || !session.payload)
    return Response.json(
      { status: "expired", error: "Sign-in session already used" },
      { status: 410 },
    );
  return Response.json({
    status: "completed",
    ...JSON.parse(session.payload),
  });
}
export async function desktopLoginComplete(
  actor: { id: string; name: string; email: string },
  body: any,
  relay: Relay,
) {
  if (
    typeof body.sessionId !== "string" ||
    !UUID_RE.test(body.sessionId) ||
    typeof body.channelId !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,47}$/.test(body.channelId) ||
    typeof body.label !== "string" ||
    !body.label.trim() ||
    body.label.length > 80 ||
    (body.key !== undefined &&
      (typeof body.key !== "string" || body.key.length > 128))
  )
    return fail(
      400,
      "Choose a channel, device name, and valid sign-in session",
    );
  const sessionId = body.sessionId.toLowerCase();
  const channelId = body.channelId;
  const label = body.label.trim();
  const suppliedKey = typeof body.key === "string" ? body.key.trim() : "";
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(desktopLoginSessions)
      .where(eq(desktopLoginSessions.id, sessionId))
      .for("update");
    if (!session) return fail(404, "Desktop sign-in session not found");
    if (session.status !== "pending" || session.expiresAt <= new Date())
      return fail(410, "Desktop sign-in session expired. Start again in the desktop app.");
    const ownedRows = await tx
      .select()
      .from(channelOwners)
      .where(eq(channelOwners.userId, actor.id));
    if (!ownedRows.some((o) => o.channelId === channelId))
      return fail(403, "Channel does not belong to this account");
    const relayChannels = (await relay("/api/channels")).channels as {
      id: string;
      name: string;
      policy?: { licenseRequired?: boolean };
    }[];
    const channel = relayChannels.find((c) => c.id === channelId);
    if (!channel) return fail(404, "Channel not found");
    const [license] = await tx
      .select()
      .from(licenses)
      .where(eq(licenses.userId, actor.id))
      .for("update");
    const [sub] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, actor.id));
    let deviceAuth: { deviceId: string; deviceToken: string } | undefined;
    if (license) {
      if (!licenseActive(license))
        return fail(403, "License expired or revoked");
      const devices = await tx
        .select()
        .from(licenseDevices)
        .where(eq(licenseDevices.userId, actor.id));
      const existing = devices.find(
        (d) => d.deviceId === session.deviceId && !d.revoked,
      );
      if (!existing) {
        if (
          !suppliedKey ||
          !timingSafeEqual(
            Buffer.from(license.keyHash, "hex"),
            Buffer.from(digest(suppliedKey), "hex"),
          )
        )
          return fail(403, "Enter your valid license key to activate this device");
        if (devices.filter((d) => !d.revoked).length >= license.maxDevices)
          return fail(
            409,
            "Device limit reached. Ask an administrator to release an unused installation.",
          );
      } else if (
        suppliedKey &&
        !timingSafeEqual(
          Buffer.from(license.keyHash, "hex"),
          Buffer.from(digest(suppliedKey), "hex"),
        )
      ) {
        return fail(403, "License key does not match this account");
      }
      const token = createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
        .update(license.keyHash + ":" + session.deviceId)
        .digest("hex");
      const value = {
        userId: actor.id,
        deviceId: session.deviceId,
        label,
        tokenHash: digest(token),
        revoked: false,
        activatedAt: new Date(),
      };
      await tx
        .insert(licenseDevices)
        .values(value)
        .onConflictDoUpdate({
          target: [licenseDevices.userId, licenseDevices.deviceId],
          set: value,
        });
      deviceAuth = { deviceId: session.deviceId, deviceToken: token };
    } else {
      if (channel.policy?.licenseRequired)
        return fail(403, "An active license is required for this channel");
      if (
        !sub ||
        sub.status !== "active" ||
        (sub.expiresAt && sub.expiresAt <= new Date())
      )
        return fail(403, "Active license or subscription required");
    }
    const platform = await relay("/api/platform");
    const connection = await relay(`/api/channels/${channelId}/connection`);
    const profile = buildRelayProfile(
      channelId,
      platform,
      connection.streamKey,
      deviceAuth,
    );
    const syncAll = body.syncAll !== false;
    let profiles = [
      buildRelayProfile(
        channelId,
        platform,
        connection.streamKey,
        deviceAuth,
        channel.name,
      ),
    ];
    if (syncAll) {
      const limit = license ? license.channelLimit : sub?.channelLimit ?? 1;
      const otherOwned = ownedRows
        .map((o) => relayChannels.find((c) => c.id === o.channelId))
        .filter(
          (c): c is { id: string; name: string; policy?: { licenseRequired?: boolean } } =>
            !!c &&
            c.id !== channelId &&
            (!!license || !c.policy?.licenseRequired),
        )
        .slice(0, Math.max(0, limit - 1));
      const extraProfiles = await Promise.all(
        otherOwned.map(async (c) => {
          const conn = await relay(`/api/channels/${c.id}/connection`);
          return buildRelayProfile(
            c.id,
            platform,
            conn.streamKey,
            deviceAuth,
            c.name,
          );
        }),
      );
      profiles = [...profiles, ...extraProfiles];
    }
    await tx
      .update(desktopLoginSessions)
      .set({
        status: "completed",
        userId: actor.id,
        payload: JSON.stringify({
          profile,
          profiles,
          account: { name: actor.name, email: actor.email },
        }),
      })
      .where(eq(desktopLoginSessions.id, session.id));
    return Response.json({
      ok: true,
      channelName: channelId,
      syncedCount: profiles.length,
    });
  });
}
