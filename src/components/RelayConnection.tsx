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
import { studioCls } from "@/lib/studio-ui";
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

  const panelCls =
    "min-w-0 flex flex-col gap-4 bg-[#18191c] border border-[#2c2d32] rounded-xl p-6 [&_h2]:text-[18px] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2.5 [&_p]:text-[#939598] [&_p]:leading-[1.6]";
  const outlineBtn = studioCls.outlineBtn;

  return (
    <div className="grid grid-cols-1 min-[901px]:grid-cols-2 gap-6 max-w-[980px] mx-auto">
      {draft.configured ? (
        <article className={panelCls}>
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-2.5">
              <div
                className={`size-9 rounded-lg grid place-items-center text-[#ed1c24] border ${
                  live
                    ? "bg-[#ed1c24]/18 border-[#ed1c24]"
                    : "bg-[#222328] border-[#34353c]"
                }`}
              >
                <Radio size={20} />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold text-white m-0">
                  Channel: {draft.channelName}
                </h2>
                <div className="text-xs text-[#939598]">
                  {draft.accountEmail
                    ? `Signed in as ${draft.accountName || draft.accountEmail} (${draft.accountEmail})`
                    : `Server: ${maskedHost}:${draft.port} (SRT)`}
                </div>
              </div>
            </div>

            <span
              className={`px-3 py-1 rounded-full text-[11px] font-semibold tracking-[0.04em] border ${
                live
                  ? "bg-[#ed1c24]/16 text-[#ed1c24] border-[#ed1c24]/35"
                  : "bg-[#94a3b8]/10 text-[#94a3b8] border-[#94a3b8]/20"
              }`}
            >
              {relayStatusLabel(status.state)}
            </span>
          </div>

          {status.error && <p role="alert">{status.error}</p>}

          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 bg-[#121214] p-4 rounded-lg border border-[#2c2d32] mb-5">
            <div>
              <span className="text-[11px] text-[#71717a] block">CHANNEL ID</span>
              <strong className="text-[13px] text-white font-mono">
                {draft.channelName}
              </strong>
            </div>
            <div>
              <span className="text-[11px] text-[#71717a] block">
                TRANSMISSION RELAY
              </span>
              <strong className="text-[13px] text-white font-mono">
                {maskedHost}:{draft.port}
              </strong>
            </div>
            <div>
              <span className="text-[11px] text-[#71717a] block">
                CLIENT STATUS
              </span>
              <span className="text-xs text-[#d4d4d8] font-semibold">
                ✓ Licensed Broadcaster
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#71717a] block">
                PUBLIC PLAYBACK
              </span>
              <a
                href={playback}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-[#ed1c24] underline inline-flex items-center gap-1"
              >
                <span>Open M3U8</span> <ExternalLink size={11} />
              </a>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 items-center">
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
              className={`${
                active ? "bg-[#ef4444] hover:bg-[#dc2626]" : "bg-[#ed1c24] hover:bg-[#d4161e]"
              } text-white font-semibold min-h-10 px-5`}
            >
              {active ? (
                <>
                  <WifiOff size={16} className="mr-1.5" /> Stop Broadcasting
                </>
              ) : (
                <>
                  <Wifi size={16} className="mr-1.5" /> Go Live to Server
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
              className={`min-h-10 ${outlineBtn}`}
            >
              <RefreshCw size={14} className="mr-1.5" /> Test Connection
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
              className="ml-auto text-[#939598] min-h-10"
            >
              <LogOut size={14} className="mr-1.5" /> Disconnect Channel
            </Button>
          </div>

          <div className="mt-5 pt-4 border-t border-[#2c2d32] flex flex-col gap-3">
            <div className="flex justify-between items-center flex-wrap gap-2">
              <div>
                <strong className="text-[13px] text-white">
                  Channel Contexts on This Installation ({channels.length})
                </strong>
                <p className="text-[11.5px] text-[#939598] mt-0.5">
                  Installation ID:{" "}
                  <code className="text-[#d4d4d8]">{installation || "…"}</code> ·
                  Switch channels without signing out.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!connected || busy || active || broadcastActive}
                  onClick={() => void startWebLogin()}
                  className={outlineBtn}
                >
                  <RefreshCw size={13} className="mr-1.5" /> Sync Channels from Web
                </Button>
                <label
                  htmlFor="relay-profile-add"
                  className={`inline-flex items-center gap-1.5 py-1.5 px-2.5 rounded-md border border-[#34353c] text-xs text-[#e4e4e7] ${
                    busy || active || broadcastActive
                      ? "cursor-not-allowed opacity-50"
                      : "cursor-pointer hover:bg-[#28292e]"
                  }`}
                >
                  <FileCode size={13} /> Import Profile
                  <input
                    id="relay-profile-add"
                    type="file"
                    accept=".json,application/json"
                    disabled={!connected || busy || active || broadcastActive}
                    className="hidden"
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
                    className="text-[#d4d4d8]"
                  >
                    <ArrowLeftRight size={13} className="mr-1.5" /> Manage All
                  </Button>
                )}
              </div>
            </div>

            {pendingLoginUrl && (
              <div className="bg-[#121214] border border-[#34353c] rounded-lg py-3 px-3.5 flex items-center justify-between flex-wrap gap-2.5">
                <div className="flex items-center gap-2 text-[12.5px] text-white">
                  <Loader2 size={14} className="animate-spin text-[#ed1c24]" />
                  <span>Waiting for channel sync in browser…</span>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void openExternalUrl(pendingLoginUrl)}
                    className={outlineBtn}
                  >
                    Open Again
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void cancelWebLogin()}
                    className="text-[#939598]"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {channels.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={
                      !connected ||
                      busy ||
                      active ||
                      broadcastActive ||
                      ch.id === activeChannelId
                    }
                    onClick={() =>
                      void action(async () => {
                        await switchChannel(ch.id);
                      }, `Switched to channel "${ch.name}" (${ch.id}).`)
                    }
                    className={`py-1.5 px-3 rounded-md text-xs border transition-colors ${
                      ch.id === activeChannelId
                        ? "font-semibold bg-[#ed1c24]/16 border-[#ed1c24] text-white"
                        : "font-medium bg-[#121214] border-[#2c2d32] text-[#d4d4d8] hover:border-[#464852]"
                    } ${
                      ch.id === activeChannelId || active || broadcastActive
                        ? "cursor-default"
                        : "cursor-pointer"
                    }`}
                  >
                    {ch.name} <span className="text-[#71717a]">({ch.id})</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>
      ) : (
        <article className={`${panelCls} p-7`}>
          <div className="flex items-center justify-between gap-4 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="size-[38px] rounded-lg bg-[#222328] border border-[#34353c] grid place-items-center text-[#ed1c24]">
                <Radio size={20} />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white m-0">
                  Connect Your Broadcaster Station
                </h2>
                <p className="text-[12.5px] text-[#939598] mt-0.5">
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
                className={outlineBtn}
              >
                <ArrowLeftRight size={13} className="mr-1.5" /> Switch Channel ({channels.length})
              </Button>
            )}
          </div>

          <div className="flex gap-1.5 border-b border-[#2c2d32] mb-6 flex-wrap">
            <button
              type="button"
              onClick={() => setConnectMethod("web")}
              className={`py-2.5 px-[18px] text-[13px] font-semibold bg-transparent border-0 border-b-2 cursor-pointer inline-flex items-center gap-2 ${
                connectMethod === "web"
                  ? "border-[#ed1c24] text-[#ed1c24]"
                  : "border-transparent text-[#939598]"
              }`}
            >
              <Globe2 size={15} /> Sign in with Web App
            </button>
            <button
              type="button"
              onClick={() => setConnectMethod("file")}
              className={`py-2.5 px-3.5 text-xs bg-transparent border-0 border-b-2 cursor-pointer inline-flex items-center gap-1.5 ${
                connectMethod === "file"
                  ? "border-[#ed1c24] text-[#ed1c24]"
                  : "border-transparent text-[#939598]"
              }`}
            >
              <FileCode size={14} /> Import Profile File
            </button>
          </div>

          {connectMethod === "web" ? (
            <div className="flex flex-col gap-[18px]">
              <div className="bg-[#ed1c24]/8 border border-[#ed1c24]/25 py-4 px-[18px] rounded-lg">
                <strong className="text-[13px] text-white block mb-1">
                  Browser Sign-In Setup
                </strong>
                <p className="text-[12.5px] text-[#939598] leading-[1.5]">
                  Click below to open the web portal in your browser. Sign in with your account email and password, choose your assigned channel, and this app will connect automatically.
                </p>
              </div>

              <div className="bg-[#121214] py-2.5 px-3.5 rounded-md border border-[#2c2d32] flex items-center justify-between gap-2.5">
                <div>
                  <span className="text-[11px] text-[#71717a] block">
                    BROADCASTER INSTALLATION ID
                  </span>
                  <code className="text-[11.5px] text-[#ed1c24] font-mono">
                    {installation || "Detecting…"}
                  </code>
                </div>
                {installation && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={copyInstallationId}
                    className={outlineBtn}
                  >
                    {copied ? (
                      <Check size={12} className="text-[#ed1c24] mr-1" />
                    ) : (
                      <Copy size={12} className="mr-1" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                )}
              </div>

              {pendingLoginUrl ? (
                <div className="bg-[#121214] border border-[#34353c] rounded-lg p-[18px] flex flex-col gap-3">
                  <div className="flex items-center gap-2.5 text-white text-[13.5px] font-semibold">
                    <Loader2 size={16} className="animate-spin text-[#ed1c24]" />
                    <span>Waiting for authorization in your web browser…</span>
                  </div>
                  <p className="text-xs text-[#939598]">
                    Complete sign-in and select your channel in the browser window that just opened.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void openExternalUrl(pendingLoginUrl)}
                      className={outlineBtn}
                    >
                      <ExternalLink size={14} className="mr-1.5" /> Open Sign-In Page Again
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void cancelWebLogin()}
                      className="text-[#939598]"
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
                    className="bg-[#ed1c24] hover:bg-[#d4161e] text-white font-semibold min-h-[42px] px-6 text-[13.5px]"
                  >
                    {busy ? (
                      <Loader2 size={16} className="animate-spin mr-1.5" />
                    ) : (
                      <ExternalLink size={16} className="mr-1.5" />
                    )}
                    Sign in with PRESSmoS Web App
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-xs text-[#939598] leading-[1.5]">
                If you downloaded a <code className="text-[#ed1c24]">.connection.json</code> profile from your account portal, choose it below to connect this computer.
              </p>

              <div className="border-2 border-dashed border-[#383940] rounded-[10px] py-8 px-5 text-center bg-[#121214]">
                <FileCode size={32} className="text-[#ed1c24] mx-auto mb-3" />
                <label htmlFor="relay-profile-upload" className="cursor-pointer inline-block">
                  <span className="text-[13px] font-semibold text-[#ed1c24] underline">
                    Select .connection.json file
                  </span>
                  <input
                    id="relay-profile-upload"
                    type="file"
                    accept=".json,application/json"
                    disabled={!connected || busy || active}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      void importProfile(file);
                    }}
                  />
                </label>
                <p className="text-[11.5px] text-[#71717a] mt-2">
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
          className="col-span-full mt-4 py-3 px-4 rounded-lg bg-[#ef4444]/12 border border-[#ef4444]/30 text-[#fca5a5] text-[13px] flex items-center gap-2"
        >
          <span>{error}</span>
          <button
            onClick={() => setError("")}
            className="ml-auto bg-transparent border-0 text-inherit cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="col-span-full mt-4 py-3 px-4 rounded-lg bg-[#ed1c24]/12 border border-[#ed1c24]/35 text-[#d4d4d8] text-[13px] flex items-center gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{notice}</span>
          <button
            onClick={() => setNotice("")}
            className="ml-auto bg-transparent border-0 text-inherit cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
