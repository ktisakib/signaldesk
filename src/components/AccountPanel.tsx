import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPrimaryIptvUrl } from "@/lib/tv";
import Licenses, { type License, type LicensedDevice } from "./Licenses";
import RelayAdmin from "./RelayAdmin";
import { permits } from "../../server/permissions";
interface Person {
  id: string;
  name: string;
  email: string;
  role: string;
}
interface Channel {
  id: string;
  name: string;
  online: boolean;
  path?: string;
}
interface Subscription {
  userId: string;
  plan: string;
  status: string;
  channelLimit: number;
  expiresAt: string | null;
}
interface Overview {
  licenses: License[];
  devices: LicensedDevice[];
  actor: Person;
  clients: Person[];
  channels: Channel[];
  owners: { channelId: string; userId: string }[];
  subscriptions: Subscription[];
}
export default function AccountPanel() {
  const session = authClient.useSession();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [desktopSession, setDesktopSession] = useState("");
  const [desktopDeviceId, setDesktopDeviceId] = useState("");
  const [desktopConnectedInfo, setDesktopConnectedInfo] = useState<{
    channelName: string;
    syncedCount: number;
  } | null>(null);
  const [previewChannelId, setPreviewChannelId] = useState<string | null>(null);
  const [copiedChannelId, setCopiedChannelId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const sid = params.get("desktopSession") || "";
    const did = params.get("deviceId") || "";
    if (sid) setDesktopSession(sid);
    if (did) setDesktopDeviceId(did);
  }, []);
  async function load() {
    const response = await fetch("/api/control/overview");
    const value = await response.json();
    if (!response.ok) throw new Error(value.error || "Accounts unavailable");
    setData(value);
  }
  useEffect(() => {
    if (session.data) void load().catch((e) => setError(String(e)));
  }, [session.data]);
  async function work(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      if ((await authClient.getSession()).data) await load();
      else setData(null);
      setNotice("Changes saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function post(path: string, body: unknown) {
    const response = await fetch("/api/control/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const value = await response.json();
    if (!response.ok) throw new Error(value.error);
    return value;
  }
  function form(
    e: SubmitEvent<HTMLFormElement>,
    action: (values: FormData) => Promise<unknown>,
  ) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    void work(() => action(values));
  }
  const admin = permits(data?.actor.role, "users");
  const crm = permits(data?.actor.role, "subscriptions");
  const ownedChannels =
    data?.channels.filter((c) =>
      data.owners.some(
        (o) => o.channelId === c.id && o.userId === data.actor.id,
      ),
    ) ?? [];
  const ownLicense = data?.licenses.find((l) => l.userId === data.actor.id);
  const ownActiveDevices =
    data?.devices.filter((d) => d.userId === data.actor.id && !d.revoked)
      .length ?? 0;
  const desktopAlreadyRegistered =
    !!desktopDeviceId &&
    !!data?.devices.some(
      (d) =>
        d.userId === data.actor.id &&
        d.deviceId.toLowerCase() === desktopDeviceId.toLowerCase() &&
        !d.revoked,
    );
  const selectCls =
    "w-full bg-background text-foreground border border-border rounded-md p-2.5";
  const gridCls = "grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-end";
  const tableCls =
    "overflow-auto [&_table]:w-full [&_table]:text-left [&_table]:border-collapse [&_table]:my-6 [&_th]:py-3.5 [&_th]:px-3 [&_th]:border-b [&_th]:border-border [&_th]:whitespace-nowrap [&_td]:py-3.5 [&_td]:px-3 [&_td]:border-b [&_td]:border-border [&_td]:whitespace-nowrap";
  const people = (name: string, defaultUserId = "") => (
    <label>
      {name}
      <select
        name="userId"
        required
        defaultValue={defaultUserId}
        className={selectCls}
      >
        <option value="">Choose an account</option>
        {data?.clients.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.email}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <main className="max-w-7xl mx-auto px-4 py-6 sm:px-8 sm:py-12 text-foreground [&_section]:py-7 [&_section]:border-t [&_section]:border-border [&_section]:mt-6 [&_h1]:text-[clamp(2rem,4vw,3.5rem)] [&_h1]:tracking-[-0.05em] [&_h1]:my-3 [&_h2]:text-2xl [&_h2]:mb-2 [&_p]:text-muted-foreground [&_small]:text-muted-foreground [&_form]:grid [&_form]:gap-4 [&_form]:mt-6 [&_label]:grid [&_label]:gap-2 [&_label]:text-sm [&_a]:underline [&_a]:underline-offset-4 [&_button]:min-h-10">
      <header className="flex flex-col items-start gap-6 mb-12 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground">SIGNALDESK / ACCOUNTS</p>
          <h1>Channel operations</h1>
          <p>Manage your TV identity, service and team access.</p>
        </div>
        <nav className="flex items-center justify-between gap-6">
          <a href="/">Live TV</a>
          <a href="/relay/">Relay admin</a>
          {session.data && <a href="#licenses">Licenses & devices</a>}
          {session.data && (
            <Button
              variant="outline"
              onClick={() =>
                void work(async () => {
                  await authClient.signOut();
                  setData(null);
                })
              }
            >
              Sign out
            </Button>
          )}
        </nav>
      </header>
      {error && (
        <p role="alert" className="text-red-300!">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {session.isPending ? (
        <p>Checking your session…</p>
      ) : !session.data ? (
        <section className="max-w-[440px]">
          <h2>Welcome back</h2>
          <p>
            {desktopSession
              ? "Sign in with your account to connect SignalDesk Desktop."
              : "Use the account created by your platform administrator."}
          </p>
          <form
            onSubmit={(e) =>
              form(e, async (f) => {
                const r = await authClient.signIn.email({
                  email: String(f.get("email")),
                  password: String(f.get("password")),
                });
                if (r.error) throw new Error(r.error.message);
              })
            }
          >
            <label>
              Email
              <Input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <Input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <Button type="submit" disabled={busy}>
              Sign in
            </Button>
          </form>
          <p>
            First setup? Connect the database and create the first administrator
            using the setup guide.
          </p>
        </section>
      ) : (
        <>
          <div className="flex flex-col items-start gap-6 p-5 bg-muted rounded-lg sm:flex-row sm:items-center sm:justify-between">
            <span>{session.data.user.name}</span>
            <strong>{data?.actor.role || "user"}</strong>
            <span>{data?.channels.length ?? 0} channels available</span>
            {ownLicense && (
              <span>
                License: {ownedChannels.length} / {ownLicense.channelLimit} channels ·{" "}
                {ownActiveDevices} / {ownLicense.maxDevices} device
                {ownLicense.maxDevices === 1 ? "" : "s"}
              </span>
            )}
          </div>
          {desktopConnectedInfo && (
            <section role="status">
              <h2>Desktop app connected</h2>
              <p>
                SignalDesk Desktop is now linked to{" "}
                <strong>{desktopConnectedInfo.channelName}</strong>
                {desktopConnectedInfo.syncedCount > 1
                  ? ` and synced all ${desktopConnectedInfo.syncedCount} channels to this device for instant switching.`
                  : "."}{" "}
                You can return to the desktop application.
              </p>
            </section>
          )}
          {desktopSession && data && (
            <section>
              <h2>Connect SignalDesk Desktop</h2>
              <p>
                Authorize your desktop broadcast studio as{" "}
                <strong>{data.actor.email}</strong>.
                {desktopDeviceId ? (
                  <>
                    {" "}
                    Installation ID: <code>{desktopDeviceId}</code>
                  </>
                ) : null}
              </p>
              {ownedChannels.length === 0 ? (
                <p className="text-red-300!">
                  No channels are assigned to your account yet. Ask an
                  administrator to assign a channel before connecting the
                  desktop app.
                </p>
              ) : (
                <form
                  className={gridCls}
                  onSubmit={(e) =>
                    form(e, async (f) => {
                      const channelId = String(f.get("channelId"));
                      const syncAll = f.get("syncAll") === "on";
                      const reply = await post("desktop-login/complete", {
                        sessionId: desktopSession,
                        channelId,
                        label: f.get("label"),
                        syncAll,
                        ...(f.get("key") ? { key: f.get("key") } : {}),
                      });
                      setDesktopConnectedInfo({
                        channelName: channelId,
                        syncedCount: Number(reply?.syncedCount) || 1,
                      });
                      setDesktopSession("");
                      if (typeof window !== "undefined") {
                        const url = new URL(window.location.href);
                        url.searchParams.delete("desktopSession");
                        url.searchParams.delete("deviceId");
                        window.history.replaceState({}, "", url.toString());
                      }
                    })
                  }
                >
                  <label>
                    Active channel
                    <select
                      name="channelId"
                      required
                      className={selectCls}
                    >
                      {ownedChannels.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.id})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Device name
                    <Input
                      name="label"
                      maxLength={80}
                      required
                      defaultValue="Broadcast Studio"
                    />
                  </label>
                  {ownLicense && !desktopAlreadyRegistered && (
                    <label>
                      License key
                      <Input
                        name="key"
                        type="password"
                        autoComplete="off"
                        required
                        placeholder="SD-..."
                      />
                    </label>
                  )}
                  {ownedChannels.length > 1 && (
                    <label
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: "8px",
                        gridColumn: "1 / -1",
                      }}
                    >
                      <input
                        type="checkbox"
                        name="syncAll"
                        defaultChecked
                        style={{ width: "auto" }}
                      />
                      <span>
                        Sync all {ownedChannels.length} assigned channels to
                        this single device for channel switching in Desktop
                      </span>
                    </label>
                  )}
                  <Button type="submit" disabled={busy}>
                    Authorize & connect desktop
                  </Button>
                </form>
              )}
            </section>
          )}
          <section>
            <h2>Your TV channels</h2>
            <p>
              Manage each individual channel below. Display names appear to
              viewers while stream IDs and device credentials stay stable.
            </p>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-[repeat(auto-fit,minmax(300px,1fr))] [&>article]:border [&>article]:border-border [&>article]:p-6 [&>article]:rounded-lg">
              {data?.channels.map((c) => {
                const ownerRecord = data.owners.find(
                  (o) => o.channelId === c.id,
                );
                const ownerPerson = ownerRecord
                  ? data.clients.find((p) => p.id === ownerRecord.userId)
                  : undefined;
                const streamPath = c.path || `/streams/${c.id}/index.m3u8`;
                const streamUrl = getPrimaryIptvUrl(
                  { path: streamPath },
                  typeof window !== "undefined" ? window.location.origin : "",
                );
                const previewing = previewChannelId === c.id;
                return (
                  <article key={c.id}>
                    <div className="flex items-center justify-between gap-6">
                      <h3>{c.name}</h3>
                      <span>{c.online ? "ON AIR" : "OFFLINE"}</span>
                    </div>
                    <small>
                      Stream ID: <code>{c.id}</code>
                      {ownerPerson
                        ? ` · Owner: ${ownerPerson.name}`
                        : ownerRecord?.userId === data.actor.id
                          ? " · Owned by you"
                          : ""}
                    </small>
                    <div
                      style={{
                        display: "flex",
                        gap: "8px",
                        flexWrap: "wrap",
                        margin: "10px 0",
                      }}
                    >
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          if (
                            typeof navigator !== "undefined" &&
                            navigator.clipboard
                          ) {
                            void navigator.clipboard.writeText(streamUrl);
                            setCopiedChannelId(c.id);
                            setTimeout(() => setCopiedChannelId(null), 2000);
                          }
                        }}
                      >
                        {copiedChannelId === c.id ? "Copied URL" : "Copy M3U8"}
                      </Button>
                      {c.online && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setPreviewChannelId(previewing ? null : c.id)
                          }
                        >
                          {previewing ? "Hide preview" : "Preview live"}
                        </Button>
                      )}
                    </div>
                    {previewing && c.online && (
                      <ChannelHlsPreview url={streamPath} title={c.name} />
                    )}
                    <form
                      onSubmit={(e) =>
                        form(e, (f) =>
                          post("rename", {
                            channelId: c.id,
                            name: f.get("name"),
                          }),
                        )
                      }
                    >
                      <label>
                        TV channel name
                        <Input
                          name="name"
                          defaultValue={c.name}
                          maxLength={100}
                          required
                        />
                      </label>
                      <Button type="submit" disabled={busy}>
                        Save name
                      </Button>
                    </form>
                    {admin && (
                      <form
                        key={`${c.id}-${ownerRecord?.userId || "unassigned"}`}
                        onSubmit={(e) =>
                          form(e, (f) =>
                            post("assign", {
                              channelId: c.id,
                              userId: f.get("userId"),
                            }),
                          )
                        }
                      >
                        {people("Channel owner", ownerRecord?.userId || "")}
                        <Button type="submit" variant="outline" disabled={busy}>
                          Assign owner
                        </Button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
            {data?.channels.length === 0 && (
              <p>
                No channels assigned. Ask your administrator to assign your
                channel.
              </p>
            )}
            {admin && (
              <p>
                <a href="/relay/">
                  Create channels and configure stream limits in relay
                  administration →
                </a>
              </p>
            )}
          </section>
          {data && (
            <Licenses
              admin={admin}
              currentUserId={data.actor.id}
              clients={data.clients}
              channels={ownedChannels}
              licenses={data.licenses}
              devices={data.devices}
              refresh={load}
            />
          )}
          <section>
            <h2>Subscriptions</h2>
            <p>
              Service entitlements are managed by your administrator. No
              automatic payments are collected.
            </p>
            <div className={tableCls}>
              <table>
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th>Channels</th>
                    <th>Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.subscriptions.map((s) => (
                    <tr key={s.userId}>
                      <td>
                        {data.clients.find((p) => p.id === s.userId)?.name ||
                          session.data?.user.name}
                      </td>
                      <td>{s.plan}</td>
                      <td>{s.status}</td>
                      <td>{s.channelLimit}</td>
                      <td>
                        {s.expiresAt
                          ? new Date(s.expiresAt).toLocaleDateString()
                          : "No expiry"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {crm && (
              <form
                className={gridCls}
                onSubmit={(e) =>
                  form(e, (f) =>
                    post("subscription", {
                      userId: f.get("userId"),
                      plan: f.get("plan"),
                      status: f.get("status"),
                      channelLimit: Number(f.get("channelLimit")),
                      expiresAt: f.get("expiresAt") || null,
                    }),
                  )
                }
              >
                {people("Client")}
                <label>
                  Plan
                  <Input
                    name="plan"
                    defaultValue="Starter"
                    maxLength={80}
                    required
                  />
                </label>
                <label>
                  Status
                  <select name="status" className={selectCls}>
                    <option>active</option>
                    <option>inactive</option>
                    <option>suspended</option>
                  </select>
                </label>
                <label>
                  Channel allowance
                  <Input
                    type="number"
                    name="channelLimit"
                    defaultValue={1}
                    min={1}
                    max={1000}
                    required
                  />
                </label>
                <label>
                  Expires on
                  <Input name="expiresAt" type="date" />
                </label>
                <Button type="submit" disabled={busy}>
                  Save subscription
                </Button>
              </form>
            )}
          </section>
          {admin && (
            <section>
              <h2>People & permissions</h2>
              <p>
                Administrators manage the platform. CRM manages subscriptions.
                Support can rename only explicitly assigned channels. Clients
                manage their own channels.
              </p>
              <div className={tableCls}>
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.clients.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.email}</td>
                        <td>{p.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <form
                className={gridCls}
                onSubmit={(e) =>
                  form(e, async (f) => {
                    const r = await authClient.admin.createUser({
                      name: String(f.get("name")),
                      email: String(f.get("email")),
                      password: String(f.get("password")),
                      role: f.get("role") as "user",
                    });
                    if (r.error) throw new Error(r.error.message);
                  })
                }
              >
                <label>
                  Name
                  <Input name="name" required />
                </label>
                <label>
                  Email
                  <Input name="email" type="email" required />
                </label>
                <label>
                  Initial password
                  <Input
                    name="password"
                    type="password"
                    minLength={12}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label>
                  Role
                  <select name="role" className={selectCls}>
                    {["user", "support", "crm", "admin"].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <Button type="submit" disabled={busy}>
                  Create account
                </Button>
              </form>
              <form
                className={gridCls}
                onSubmit={(e) =>
                  form(e, async (f) => {
                    const r = await authClient.admin.setRole({
                      userId: String(f.get("userId")),
                      role: f.get("role") as "user",
                    });
                    if (r.error) throw new Error(r.error.message);
                  })
                }
              >
                {people("Account")}
                <label>
                  New role
                  <select name="role" className={selectCls}>
                    {["user", "support", "crm", "admin"].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <Button type="submit" disabled={busy} variant="outline">
                  Update role
                </Button>
              </form>
              <h3>Delegate channel support</h3>
              <form
                className={gridCls}
                onSubmit={(e) =>
                  form(e, (f) =>
                    post("support-grant", {
                      userId: f.get("userId"),
                      channelId: f.get("channelId"),
                      enabled: f.get("enabled") === "grant",
                    }),
                  )
                }
              >
                {people("Support account")}
                <label>
                  Channel
                  <select name="channelId" required className={selectCls}>
                    {data?.channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Access
                  <select name="enabled" className={selectCls}>
                    <option value="grant">Grant support access</option>
                    <option value="revoke">Revoke support access</option>
                  </select>
                </label>
                <Button type="submit" disabled={busy} variant="outline">
                  Save access
                </Button>
              </form>
            </section>
          )}
          {admin && (
            <section>
              <h2>Relay & channel configuration</h2>
              <RelayAdmin accountMode />
            </section>
          )}
        </>
      )}
    </main>
  );
}

function ChannelHlsPreview({ url, title }: { url: string; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = videoRef.current;
    if (!element || !url) return;
    let cancelled = false;
    let player: { destroy: () => void } | undefined;
    async function start() {
      const { default: Hls } = await import("hls.js");
      if (cancelled || !element) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ lowLatencyMode: true, enableWorker: false });
        hls.loadSource(url);
        hls.attachMedia(element);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          element.play().catch(() => {});
        });
        player = hls;
      } else if (element.canPlayType("application/vnd.apple.mpegurl")) {
        element.src = url;
        element.play().catch(() => {});
      }
    }
    void start();
    return () => {
      cancelled = true;
      player?.destroy();
      element.removeAttribute("src");
      element.load();
    };
  }, [url]);
  return (
    <video
      ref={videoRef}
      controls
      muted
      playsInline
      aria-label={`Live preview of ${title}`}
      style={{
        width: "100%",
        borderRadius: "8px",
        background: "#000",
        marginBottom: "10px",
        aspectRatio: "16 / 9",
      }}
    />
  );
}
