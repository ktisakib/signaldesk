import { useState, type SubmitEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadRelayProfile, type RelayProfile } from "@/lib/relay";
import { getSafePublicOrigin } from "@/lib/tv";
export interface License {
  userId: string;
  keyPrefix: string;
  status: string;
  expiresAt: string;
  maxDevices: number;
  channelLimit: number;
}
export interface LicensedDevice {
  userId: string;
  deviceId: string;
  label: string;
  revoked: boolean;
  activatedAt: string;
}
interface Props {
  admin: boolean;
  currentUserId: string;
  clients: { id: string; name: string; email: string }[];
  channels: { id: string; name: string }[];
  licenses: License[];
  devices: LicensedDevice[];
  refresh: () => Promise<void>;
}
export default function Licenses({
  admin,
  currentUserId,
  clients,
  channels,
  licenses,
  devices,
  refresh,
}: Props) {
  const [client, setClient] = useState("");
  const [maxDevices, setMaxDevices] = useState(1);
  const [channelLimit, setChannelLimit] = useState(10);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ key: string; email: string } | null>(
    null,
  );
  const [batchMessage, setBatchMessage] = useState("");
  const selected = licenses.find((l) => l.userId === client);
  function selectClient(userId: string) {
    setClient(userId);
    const lic = licenses.find((l) => l.userId === userId);
    setMaxDevices(lic?.maxDevices ?? 1);
    setChannelLimit(lic?.channelLimit ?? 10);
  }
  async function action(path: string, body: unknown) {
    setBusy(true);
    setError("");
    setIssued(null);
    setBatchMessage("");
    try {
      const r = await fetch("/api/control/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error || "License operation failed");
      if (v.key)
        setIssued({
          key: v.key,
          email: clients.find((c) => c.id === client)?.email || "",
        });
      if (v.profile) downloadRelayProfile(v.profile as RelayProfile);
      if (Array.isArray(v.profiles)) {
        v.profiles.forEach((p: RelayProfile, idx: number) => {
          setTimeout(() => downloadRelayProfile(p), idx * 150);
        });
        setBatchMessage(
          `Activated device and downloaded ${v.profiles.length} channel connection profiles.`,
        );
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  function submit(
    e: SubmitEvent<HTMLFormElement>,
    path: string,
    body: (f: FormData) => unknown,
  ) {
    e.preventDefault();
    void action(path, body(new FormData(e.currentTarget)));
  }
  const localTime = (date: string) => {
    const d = new Date(date);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  };
  const selectCls =
    "w-full bg-background text-foreground border border-border rounded-md p-2.5";
  const gridCls = "grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-end";
  const tableCls =
    "overflow-auto [&_table]:w-full [&_table]:text-left [&_table]:border-collapse [&_table]:my-6 [&_th]:py-3.5 [&_th]:px-3 [&_th]:border-b [&_th]:border-border [&_th]:whitespace-nowrap [&_td]:py-3.5 [&_td]:px-3 [&_td]:border-b [&_td]:border-border [&_td]:whitespace-nowrap";
  return (
    <section id="licenses">
      <h2>Licenses & broadcaster devices</h2>
      <p>
        One account can run multiple channels. The license controls its expiry,
        registered broadcaster installations and channel allowance.
      </p>
      {error && (
        <p role="alert" className="text-red-300!">
          {error}
        </p>
      )}
      <div className={tableCls}>
        <table>
          <thead>
            <tr>
              <th>Client / key</th>
              <th>Status</th>
              <th>Expires</th>
              <th>Devices</th>
              <th>Channels</th>
            </tr>
          </thead>
          <tbody>
            {licenses.map((l) => (
              <tr key={l.userId}>
                <td>
                  {clients.find((c) => c.id === l.userId)?.name ||
                    "Your account"}
                  <br />
                  <small>{l.keyPrefix}…</small>
                </td>
                <td>
                  {new Date(l.expiresAt) <= new Date() ? "expired" : l.status}
                </td>
                <td>{new Date(l.expiresAt).toLocaleString()}</td>
                <td>
                  {
                    devices.filter((d) => d.userId === l.userId && !d.revoked)
                      .length
                  }{" "}
                  / {l.maxDevices}
                </td>
                <td>{l.channelLimit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {admin && (
        <>
          <h3>Issue or renew an account license</h3>
          <form
            key={client}
            className={gridCls}
            onSubmit={(e) =>
              submit(
                e,
                selected ? "license-update" : "license-create",
                (f) => ({
                  userId: client,
                  status: f.get("status"),
                  expiresAt: new Date(String(f.get("expiresAt"))).toISOString(),
                  maxDevices: Number(f.get("maxDevices")),
                  channelLimit: Number(f.get("channelLimit")),
                }),
              )
            }
          >
            <label>
              Client
              <select
                required
                value={client}
                onChange={(e) => selectClient(e.target.value)}
                className={selectCls}
              >
                <option value="">Choose an account</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Expires at (your local time)
              <Input
                required
                type="datetime-local"
                name="expiresAt"
                defaultValue={localTime(
                  selected?.expiresAt ||
                  new Date(Date.now() + 30 * 86400000).toISOString(),
                )}
              />
            </label>
            <label>
              Maximum devices
              <Input
                required
                type="number"
                name="maxDevices"
                min={1}
                max={1000}
                value={maxDevices}
                onChange={(e) => setMaxDevices(Number(e.target.value))}
              />
            </label>
            <label>
              Maximum channels
              <Input
                required
                type="number"
                name="channelLimit"
                min={1}
                max={1000}
                value={channelLimit}
                onChange={(e) => setChannelLimit(Number(e.target.value))}
              />
            </label>
            <div style={{ display: "flex", gap: "8px", alignItems: "end", flexWrap: "wrap" }}>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setMaxDevices(1);
                  setChannelLimit(10);
                }}
              >
                Preset: 10 channels · 1 device
              </Button>
            </div>
            <label>
              Status
              <select
                name="status"
                defaultValue={selected?.status || "active"}
                className={selectCls}
              >
                <option value="active">Active</option>
                <option value="revoked">Revoked</option>
              </select>
            </label>
            <Button disabled={busy} type="submit">
              {selected ? "Save license" : "Generate license key"}
            </Button>
          </form>
          {selected && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void action("license-rotate", { userId: client })}
            >
              Replace key and revoke all device activations
            </Button>
          )}
          {issued && (
            <div role="status">
              <p>
                The new key is shown once. Download it before leaving this page.
              </p>
              <Input
                aria-label="New license key"
                type="password"
                readOnly
                value={issued.key}
              />
              <Button
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob(
                      [
                        JSON.stringify(
                          {
                          ...issued,
                          url:
                            (getSafePublicOrigin(location.origin) || "") +
                            "/account/",
                        },
                          null,
                          2,
                        ),
                      ],
                      { type: "application/json" },
                    ),
                  );
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "signaldesk-license.json";
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                Download private license key
              </Button>
            </div>
          )}
          <p>
            Assign channels using the channel owner controls. Creating a license
            enables relay enforcement for that account’s channels. Licensed
            devices need the updated desktop app.
          </p>
        </>
      )}
      <h3>Registered devices</h3>
      <div className={tableCls}>
        <table>
          <thead>
            <tr>
              <th>Device</th>
              <th>Installation ID</th>
              <th>Status</th>
              {admin && <th>Access</th>}
            </tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.userId + d.deviceId}>
                <td>{d.label}</td>
                <td>
                  <code>{d.deviceId}</code>
                </td>
                <td>{d.revoked ? "Released" : "Registered"}</td>
                {admin && (
                  <td>
                    <Button
                      variant="outline"
                      disabled={busy || d.revoked}
                      onClick={() =>
                        void action("license-device-revoke", {
                          userId: d.userId,
                          deviceId: d.deviceId,
                        })
                      }
                    >
                      Release device
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {licenses.some((l) => l.userId === currentUserId) && (
        <>
          <h3>Activate this broadcaster</h3>
          <p>
            Copy the installation ID from the desktop app’s relay panel. Enter
            your license key and choose an individual channel — or download all
            assigned channels for that single installation without using extra
            device slots.
          </p>
          {batchMessage && <p role="status">{batchMessage}</p>}
          <form
            className={gridCls}
            onSubmit={(e) => {
              const submitter = (
                e.nativeEvent as { submitter?: HTMLElement | null }
              ).submitter as HTMLButtonElement | null;
              const all = submitter?.value === "all";
              submit(
                e,
                all ? "license-activate-all" : "license-activate",
                (f) => ({
                  key: f.get("key"),
                  deviceId: f.get("deviceId"),
                  label: f.get("label"),
                  ...(all ? {} : { channelId: f.get("channelId") }),
                }),
              );
            }}
          >
            <label>
              License key
              <Input name="key" type="password" autoComplete="off" required />
            </label>
            <label>
              Installation ID
              <Input
                name="deviceId"
                required
                placeholder="ID from your desktop app"
              />
            </label>
            <label>
              Device name
              <Input
                name="label"
                maxLength={80}
                required
                placeholder="Newsroom laptop"
              />
            </label>
            <label>
              Channel
              <select
                className={selectCls}
                name="channelId"
                required={channels.length > 0}
              >
                {channels.length === 0 ? (
                  <option value="">No owned channels assigned</option>
                ) : (
                  channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.id})
                    </option>
                  ))
                )}
              </select>
            </label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <Button disabled={busy || channels.length === 0} type="submit" value="single">
                Activate & download channel
              </Button>
              {channels.length > 1 && (
                <Button
                  disabled={busy}
                  type="submit"
                  value="all"
                  variant="outline"
                >
                  Activate & download all ({channels.length})
                </Button>
              )}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
