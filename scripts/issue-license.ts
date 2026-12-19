import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, sql } from "../server/db/client";
import { user } from "../server/db/auth-schema";
import {
  channelOwners,
  licenseDevices,
  licenses,
} from "../server/db/platform-schema";
import { digest } from "../server/licenses";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("Set DATABASE_URL before running issue-license.");
  }
  const email = arg("email")?.trim().toLowerCase();
  if (!email) {
    throw new Error(
      "Usage: node --import tsx scripts/issue-license.ts --email <user@example.com> [--channels 10] [--devices 1] [--days 365]",
    );
  }
  const channelLimit = Number(arg("channels") ?? 10);
  const maxDevices = Number(arg("devices") ?? 1);
  const days = Number(arg("days") ?? 365);
  if (
    !Number.isInteger(channelLimit) ||
    channelLimit < 1 ||
    channelLimit > 1000 ||
    !Number.isInteger(maxDevices) ||
    maxDevices < 1 ||
    maxDevices > 1000 ||
    !Number.isFinite(days) ||
    days <= 0
  ) {
    throw new Error("Invalid channels, devices, or days value.");
  }

  const [account] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.email, email));
  if (!account) {
    throw new Error(`Account not found for email: ${email}`);
  }

  const expiresAt = new Date(Date.now() + days * 86400 * 1000);
  const owned = await db
    .select()
    .from(channelOwners)
    .where(eq(channelOwners.userId, account.id));
  const devices = await db
    .select()
    .from(licenseDevices)
    .where(
      and(
        eq(licenseDevices.userId, account.id),
        eq(licenseDevices.revoked, false),
      ),
    );
  if (owned.length > channelLimit || devices.length > maxDevices) {
    throw new Error(
      `Existing assignments (${owned.length} channels, ${devices.length} devices) exceed requested limits (${channelLimit} channels, ${maxDevices} devices).`,
    );
  }

  const key = "SD-" + randomBytes(24).toString("hex");
  await db
    .insert(licenses)
    .values({
      userId: account.id,
      keyHash: digest(key),
      keyPrefix: key.slice(0, 11),
      status: "active",
      expiresAt,
      maxDevices,
      channelLimit,
    })
    .onConflictDoUpdate({
      target: licenses.userId,
      set: {
        keyHash: digest(key),
        keyPrefix: key.slice(0, 11),
        status: "active",
        expiresAt,
        maxDevices,
        channelLimit,
      },
    });

  console.log(
    JSON.stringify(
      {
        ok: true,
        userId: account.id,
        email: account.email,
        channelLimit,
        maxDevices,
        expiresAt: expiresAt.toISOString(),
        key,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(() => sql.end());
