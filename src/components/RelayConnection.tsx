import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCode,
  Globe2,
  Loader2,
  LogOut,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage, openExternalUrl } from "@/lib/api";
import { useStudio } from "@/lib/store";
import { readRelayProfile, relayStatusLabel } from "@/lib/relay";
import { getSafePublicOrigin, isIpAddress } from "@/lib/tv";

const DEFAULT_VIEWER_URL = "https://tv.pressmos.com";

interface Connection {
  channelName: string;
  host: string;
  port: number;
  viewerUrl: string;
  configured: boolean;
  accountName?: string | null;
  accountEmail?: string | null;
}

interface Status {
  state: string;
  error: string | null;
}

interface StartLoginResponse {
  sessionId: string;
  loginUrl: string;
  expiresAt: string;
}

interface PollLoginResponse {
  status: "pending" | "completed" | "expired";
  config?: Connection;
  syncedCount?: number;
  activeChannelId?: string;
  error?: string;
}

export default function RelayConnection({
  onOpenSwitcher,
}: {
  onOpenSwitcher?: () => void;
}) {
  const {
    connected,
    status: studioStatus,
    channels,
    activeChannelId,
    switchChannel,
    refresh,
  } = useStudio();
  const [draft, setDraft] = useState<Connection>({
    channelName: "",
    host: "",
    port: 8890,
    viewerUrl: "",
    configured: false,
  });

  const [installation, setInstallation] = useState("");
  const [status, setStatus] = useState<Status>({ state: "idle", error: null });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [connectMethod, setConnectMethod] = useState<"web" | "file">("web");
  const [pendingLoginUrl, setPendingLoginUrl] = useState<string | null>(null);
  const broadcastActive =
    studioStatus?.state === "live" || studioStatus?.state === "starting";

  useEffect(() => {
    let cancelled = false;
    if (!connected) return;

    void api<{ deviceId: string }>("/api/relay/device-id")
      .then((v) => {
        if (!cancelled) setInstallation(v.deviceId);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });

    void api<Connection>("/api/relay/config")
      .then((v) => {
        if (!cancelled) setDraft(v);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });

    async function pollStatus() {
      try {
        const s = await api<Status>("/api/relay/status");
        if (!cancelled) setStatus(s);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    }

    void pollStatus();
    const timer = setInterval(() => void pollStatus(), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [connected]);

  useEffect(() => {
    if (!pendingLoginUrl || !connected) return;
    let cancelled = false;

    const timer = setInterval(() => {
      void api<PollLoginResponse>("/api/relay/login/poll", "POST", {})
        .then(async (res) => {
          if (cancelled) return;
          if (res.status === "completed" && res.config) {
            setDraft(res.config);
            setPendingLoginUrl(null);
            setError("");
            await refresh();
            setNotice(
              res.syncedCount && res.syncedCount > 1
                ? `Synced ${res.syncedCount} channels to this device. Active channel: "${res.config.channelName}".`
                : `Connected to channel "${res.config.channelName}". You are ready to broadcast.`,
            );
          } else if (res.status === "expired") {
            setPendingLoginUrl(null);
            setError(
              res.error || "Web sign-in expired. Start sign-in again.",
            );
          }
        })
        .catch((e) => {
          if (!cancelled) {
            setPendingLoginUrl(null);
            setError(errorMessage(e));
          }
        });
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pendingLoginUrl, connected]);

  const active = status.state !== "idle";
  const live = status.state === "live";

  async function action(work: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setStatus(await api<Status>("/api/relay/status"));
      setNotice(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function startWebLogin() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<StartLoginResponse>(
        "/api/relay/login/start",
        "POST",
        {},
      );
      setPendingLoginUrl(res.loginUrl);
      await openExternalUrl(res.loginUrl);
    } catch (e) {
      setPendingLoginUrl(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancelWebLogin() {
    setPendingLoginUrl(null);
    try {
      await api("/api/relay/login/cancel", "POST", {});
    } catch {
      // Ignore cleanup errors
    }
  }

  async function importProfile(file: File | undefined) {
    if (!file) return;
    await action(async () => {
      if (file.size > 8192) throw new Error("Connection profile is too large.");
      const profile = readRelayProfile(await file.text());
      const saved = await api<Connection>("/api/relay/config", "PUT", profile);
      setDraft(saved);
      await refresh();
    }, "Connection profile imported and saved.");
  }

  function copyInstallationId() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(installation);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  const safeViewerOrigin = getSafePublicOrigin(draft.viewerUrl) || DEFAULT_VIEWER_URL;
  const playback = `${safeViewerOrigin}/streams/${draft.channelName}/index.m3u8`;
  const maskedHost =
    !draft.host || draft.host === "protected-relay" || isIpAddress(draft.host)
      ? "Protected relay"
      : draft.host;

  return (
    <div className="relay-layout" style={{ maxWidth: "980px", margin: "0 auto" }}>
      {draft.configured ? (
        <article
          className="panel relay-panel"
          style={{
            background: "#18191c",
            border: "1px solid #2c2d32",
            borderRadius: "12px",
            padding: "24px",
          }}
        >
          <div
            className="panel-heading"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "16px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "8px",
                  background: live ? "rgba(237, 28, 36, 0.18)" : "#222328",
                  border: `1px solid ${live ? "#ed1c24" : "#34353c"}`,
                  display: "grid",
                  placeItems: "center",
                  color: "#ed1c24",
                }}
              >
                <Radio size={20} />
              </div>
              <div>
                <h2
                  style={{
                    fontSize: "17px",
                    fontWeight: "650",
                    color: "#ffffff",
                    margin: 0,
                  }}
                >
                  Channel: {draft.channelName}
                </h2>
                <div style={{ fontSize: "12px", color: "#939598" }}>
                  {draft.accountEmail
                    ? `Signed in as ${draft.accountName || draft.accountEmail} (${draft.accountEmail})`
                    : `Server: ${maskedHost}:${draft.port} (SRT)`}
                </div>
              </div>
            </div>

            <span
              className={`pill ${live ? "live" : ""}`}
              style={{
                padding: "4px 12px",
                borderRadius: "20px",
                fontSize: "11px",
                fontWeight: "600",
                letterSpacing: "0.04em",
                background: live
                  ? "rgba(237, 28, 36, 0.16)"
                  : "rgba(148, 163, 184, 0.1)",
                color: live ? "#ed1c24" : "#94a3b8",
                border: `1px solid ${
                  live ? "rgba(237, 28, 36, 0.35)" : "rgba(148, 163, 184, 0.2)"
                }`,
              }}
            >
              {relayStatusLabel(status.state)}
            </span>
          </div>

          {status.error && <p role="alert">{status.error}</p>}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "12px",
              background: "#121214",
              padding: "16px",
              borderRadius: "8px",
              border: "1px solid #2c2d32",
              marginBottom: "20px",
            }}
          >
            <div>
              <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
                CHANNEL ID
              </span>
              <strong style={{ fontSize: "13px", color: "#ffffff", fontFamily: "monospace" }}>
                {draft.channelName}
              </strong>
            </div>
            <div>
              <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
                TRANSMISSION RELAY
              </span>
              <strong style={{ fontSize: "13px", color: "#ffffff", fontFamily: "monospace" }}>
                {maskedHost}:{draft.port}
              </strong>
            </div>
            <div>
              <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
                CLIENT STATUS
              </span>
              <span style={{ fontSize: "12px", color: "#d4d4d8", fontWeight: "600" }}>
                ✓ Licensed Broadcaster
              </span>
            </div>
            <div>
              <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
                PUBLIC PLAYBACK
              </span>
              <a
                href={playback}
                target="_blank"
                rel="noreferrer"
                style={{
                  fontSize: "11px",
                  color: "#ed1c24",
                  textDecoration: "underline",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <span>Open M3U8</span> <ExternalLink size={11} />
              </a>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
            <Button
              disabled={!connected || busy}
              onClick={() =>
                void action(
                  () => api(`/api/relay/${active ? "stop" : "start"}`, "POST", {}),
                  active
                    ? "Relay broadcast stopped."
                    : "Relay output enabled. Waiting for the publishing connection.",
                )
              }
              style={{
                background: active ? "#ef4444" : "#ed1c24",
                color: "#ffffff",
                fontWeight: "600",
                minHeight: "40px",
                padding: "0 20px",
              }}
            >
              {active ? (
                <>
                  <WifiOff size={16} style={{ marginRight: "6px" }} /> Stop Broadcasting
                </>
              ) : (
                <>
                  <Wifi size={16} style={{ marginRight: "6px" }} /> Go Live to Server
                </>
              )}
            </Button>

            <Button
              variant="outline"
              disabled={busy || !connected}
              onClick={() =>
                void action(
                  () => api("/api/relay/test", "POST", {}),
                  "Relay reachable and channel registered. Start broadcasting to verify live playback.",
                )
              }
              style={{ minHeight: "40px", borderColor: "#34353c", color: "#e4e4e7" }}
            >
              <RefreshCw size={14} style={{ marginRight: "6px" }} /> Test Connection
            </Button>

            <Button
              variant="ghost"
              disabled={busy || active || broadcastActive}
              onClick={() => {
                if (window.confirm("Disconnect relay credentials for this channel?")) {
                  void action(async () => {
                    await api("/api/relay/config", "DELETE");
                    setDraft({
                      channelName: "",
                      host: "",
                      port: 8890,
                      viewerUrl: "",
                      configured: false,
                    });
                    await refresh();
                  }, "Disconnected relay credentials for this channel.");
                }
              }}
              style={{ marginLeft: "auto", color: "#939598", minHeight: "40px" }}
            >
              <LogOut size={14} style={{ marginRight: "6px" }} /> Disconnect Channel
            </Button>
          </div>

          <div
            style={{
              marginTop: "20px",
              paddingTop: "16px",
              borderTop: "1px solid #2c2d32",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
              <div>
                <strong style={{ fontSize: "13px", color: "#ffffff" }}>
                  Channel Contexts on This Installation ({channels.length})
                </strong>
                <p style={{ fontSize: "11.5px", color: "#939598", margin: "2px 0 0" }}>
                  Installation ID: <code style={{ color: "#d4d4d8" }}>{installation || "…"}</code> · Switch channels without signing out.
                </p>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!connected || busy || active || broadcastActive}
                  onClick={() => void startWebLogin()}
                  style={{ borderColor: "#34353c", color: "#e4e4e7" }}
                >
                  <RefreshCw size={13} style={{ marginRight: "5px" }} /> Sync Channels from Web
                </Button>
                <label
                  htmlFor="relay-profile-add"
                  style={{
                    cursor: busy || active || broadcastActive ? "not-allowed" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    border: "1px solid #34353c",
                    fontSize: "12px",
                    color: "#e4e4e7",
                  }}
                >
                  <FileCode size={13} /> Import Profile
                  <input
                    id="relay-profile-add"
                    type="file"
                    accept=".json,application/json"
                    disabled={!connected || busy || active || broadcastActive}
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      void importProfile(file);
                    }}
                  />
                </label>
                {onOpenSwitcher && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onOpenSwitcher}
                    style={{ color: "#d4d4d8" }}
                  >
                    <ArrowLeftRight size={13} style={{ marginRight: "5px" }} /> Manage All
                  </Button>
                )}
              </div>
            </div>

            {pendingLoginUrl && (
              <div
                style={{
                  background: "#121214",
                  border: "1px solid #34353c",
                  borderRadius: "8px",
                  padding: "12px 14px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#ffffff" }}>
                  <Loader2 size={14} className="animate-spin" style={{ color: "#ed1c24" }} />
                  <span>Waiting for channel sync in browser…</span>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void openExternalUrl(pendingLoginUrl)}
                    style={{ borderColor: "#34353c", color: "#e4e4e7" }}
                  >
                    Open Again
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void cancelWebLogin()}
                    style={{ color: "#939598" }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {channels.length > 1 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={!connected || busy || active || broadcastActive || ch.id === activeChannelId}
                    onClick={() =>
                      void action(async () => {
                        await switchChannel(ch.id);
                      }, `Switched to channel "${ch.name}" (${ch.id}).`)
                    }
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      fontWeight: ch.id === activeChannelId ? 650 : 500,
                      background: ch.id === activeChannelId ? "rgba(237, 28, 36, 0.16)" : "#121214",
                      border: `1px solid ${ch.id === activeChannelId ? "#ed1c24" : "#2c2d32"}`,
                      color: ch.id === activeChannelId ? "#ffffff" : "#d4d4d8",
                      cursor:
                        ch.id === activeChannelId || active || broadcastActive
                          ? "default"
                          : "pointer",
                    }}
                  >
                    {ch.name} <span style={{ color: "#71717a" }}>({ch.id})</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>
      ) : (
        <article
          className="panel relay-panel"
          style={{
            background: "#18191c",
            border: "1px solid #2c2d32",
            borderRadius: "12px",
            padding: "28px",
          }}
        >
          <div className="panel-heading" style={{ marginBottom: "20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div
                style={{
                  width: "38px",
                  height: "38px",
                  borderRadius: "8px",
                  background: "#222328",
                  border: "1px solid #34353c",
                  display: "grid",
                  placeItems: "center",
                  color: "#ed1c24",
                }}
              >
                <Radio size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: "650", color: "#ffffff", margin: 0 }}>
                  Connect Your Broadcaster Station
                </h2>
                <p style={{ fontSize: "12.5px", color: "#939598", margin: "2px 0 0" }}>
                  Sign in through the PRESSmoS web portal to link your assigned TV channels and license.
                </p>
              </div>
            </div>
            {channels.length > 1 && onOpenSwitcher && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenSwitcher}
                style={{ borderColor: "#34353c", color: "#e4e4e7" }}
              >
                <ArrowLeftRight size={13} style={{ marginRight: "5px" }} /> Switch Channel ({channels.length})
              </Button>
            )}
          </div>

          <div
            style={{
              display: "flex",
              gap: "6px",
              borderBottom: "1px solid #2c2d32",
              marginBottom: "24px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => setConnectMethod("web")}
              style={{
                padding: "10px 18px",
                fontSize: "13px",
                fontWeight: "600",
                background: "transparent",
                border: "none",
                borderBottom: `2px solid ${connectMethod === "web" ? "#ed1c24" : "transparent"}`,
                color: connectMethod === "web" ? "#ed1c24" : "#939598",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <Globe2 size={15} /> Sign in with Web App
            </button>
            <button
              type="button"
              onClick={() => setConnectMethod("file")}
              style={{
                padding: "10px 14px",
                fontSize: "12px",
                background: "transparent",
                border: "none",
                borderBottom: `2px solid ${connectMethod === "file" ? "#ed1c24" : "transparent"}`,
                color: connectMethod === "file" ? "#ed1c24" : "#939598",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <FileCode size={14} /> Import Profile File
            </button>
          </div>

          {connectMethod === "web" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <div
                style={{
                  background: "rgba(237, 28, 36, 0.08)",
                  border: "1px solid rgba(237, 28, 36, 0.25)",
                  padding: "16px 18px",
                  borderRadius: "8px",
                }}
              >
                <strong style={{ fontSize: "13px", color: "#ffffff", display: "block", marginBottom: "4px" }}>
                  Browser Sign-In Setup
                </strong>
                <p style={{ fontSize: "12.5px", color: "#939598", margin: 0, lineHeight: "1.5" }}>
                  Click below to open the web portal in your browser. Sign in with your account email and password, choose your assigned channel, and this app will connect automatically.
                </p>
              </div>

              <div
                style={{
                  background: "#121214",
                  padding: "10px 14px",
                  borderRadius: "6px",
                  border: "1px solid #2c2d32",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <div>
                  <span style={{ fontSize: "11px", color: "#71717a", display: "block" }}>
                    BROADCASTER INSTALLATION ID
                  </span>
                  <code style={{ fontSize: "11.5px", color: "#ed1c24", fontFamily: "monospace" }}>
                    {installation || "Detecting…"}
                  </code>
                </div>
                {installation && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={copyInstallationId}
                    style={{ borderColor: "#34353c", color: "#e4e4e7" }}
                  >
                    {copied ? (
                      <Check size={12} style={{ color: "#ed1c24", marginRight: "4px" }} />
                    ) : (
                      <Copy size={12} style={{ marginRight: "4px" }} />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                )}
              </div>

              {pendingLoginUrl ? (
                <div
                  style={{
                    background: "#121214",
                    border: "1px solid #34353c",
                    borderRadius: "8px",
                    padding: "18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "#ffffff", fontSize: "13.5px", fontWeight: "600" }}>
                    <Loader2 size={16} className="animate-spin" style={{ color: "#ed1c24" }} />
                    <span>Waiting for authorization in your web browser…</span>
                  </div>
                  <p style={{ fontSize: "12px", color: "#939598", margin: 0 }}>
                    Complete sign-in and select your channel in the browser window that just opened.
                  </p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void openExternalUrl(pendingLoginUrl)}
                      style={{ borderColor: "#34353c", color: "#e4e4e7" }}
                    >
                      <ExternalLink size={14} style={{ marginRight: "6px" }} /> Open Sign-In Page Again
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void cancelWebLogin()}
                      style={{ color: "#939598" }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button
                    type="button"
                    disabled={!connected || busy}
                    onClick={() => void startWebLogin()}
                    style={{
                      background: "#ed1c24",
                      color: "#ffffff",
                      fontWeight: "600",
                      minHeight: "42px",
                      padding: "0 24px",
                      fontSize: "13.5px",
                    }}
                  >
                    {busy ? (
                      <Loader2 size={16} className="animate-spin" style={{ marginRight: "6px" }} />
                    ) : (
                      <ExternalLink size={16} style={{ marginRight: "6px" }} />
                    )}
                    Sign in with PRESSmoS Web App
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <p style={{ fontSize: "12px", color: "#939598", margin: 0, lineHeight: "1.5" }}>
                If you downloaded a <code style={{ color: "#ed1c24" }}>.connection.json</code> profile from your account portal, choose it below to connect this computer.
              </p>

              <div
                style={{
                  border: "2px dashed #383940",
                  borderRadius: "10px",
                  padding: "32px 20px",
                  textAlign: "center",
                  background: "#121214",
                }}
              >
                <FileCode size={32} style={{ color: "#ed1c24", margin: "0 auto 12px" }} />
                <label htmlFor="relay-profile-upload" style={{ cursor: "pointer", display: "inline-block" }}>
                  <span style={{ fontSize: "13px", fontWeight: "600", color: "#ed1c24", textDecoration: "underline" }}>
                    Select .connection.json file
                  </span>
                  <input
                    id="relay-profile-upload"
                    type="file"
                    accept=".json,application/json"
                    disabled={!connected || busy || active}
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      void importProfile(file);
                    }}
                  />
                </label>
                <p style={{ fontSize: "11.5px", color: "#71717a", margin: "8px 0 0" }}>
                  Keep this file private: it contains your channel publishing key.
                </p>
              </div>
            </div>
          )}
        </article>
      )}

      {error && (
        <div
          role="alert"
          style={{
            marginTop: "16px",
            padding: "12px 16px",
            borderRadius: "8px",
            background: "rgba(239, 68, 68, 0.12)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#fca5a5",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span>{error}</span>
          <button
            onClick={() => setError("")}
            style={{ marginLeft: "auto", background: "none", border: "none", color: "inherit", cursor: "pointer" }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          style={{
            marginTop: "16px",
            padding: "12px 16px",
            borderRadius: "8px",
            background: "rgba(237, 28, 36, 0.12)",
            border: "1px solid rgba(237, 28, 36, 0.35)",
            color: "#d4d4d8",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button
            onClick={() => setNotice("")}
            style={{ marginLeft: "auto", background: "none", border: "none", color: "inherit", cursor: "pointer" }}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
