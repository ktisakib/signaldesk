import { version } from "../../package.json";
import {
  useEffect,
  useRef,
  useState,
  type SubmitEvent,
  type ReactNode,
} from "react";
import { isTauri } from "@/lib/api";
import type HlsPlayer from "hls.js";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Clock3,
  Copy,
  ExternalLink,
  Film,
  FolderOpen,
  Globe2,
  HardDrive,
  LayoutDashboard,
  Layers,
  ListVideo,
  Loader2,
  MonitorPlay,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Search,
  Settings2,
  Signal,
  Square,
  Terminal,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  api,
  errorMessage,
  pickMedia,
  uploadMedia,
  type MediaItem,
  type Settings,
} from "@/lib/api";
import { bytes, duration, viewerCapacity } from "@/lib/format";
import { useStudio } from "@/lib/store";
import LiveProduction from "@/components/LiveProduction";
import RelayConnection from "@/components/RelayConnection";
import AppUpdateBanner, {
  TopbarUpdateAction,
  SettingsUpdateCard,
} from "@/components/AppUpdates";
import { useUpdater } from "@/lib/updater";
import MediaDropZone from "@/components/MediaDropZone";
import Rundown from "@/components/Rundown";
import SchedulePanel from "@/components/SchedulePanel";
import BroadcastGraphics from "@/components/BroadcastGraphics";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PressmosMark } from "@/components/PressmosLogo";
import { statusDotCls, studioCls, studioThemeVars } from "@/lib/studio-ui";

type Page =
  | "overview"
  | "library"
  | "queue"
  | "live"
  | "output"
  | "relay"
  | "schedule"
  | "graphics"
  | "settings";
const pages = [
  { id: "overview" as const, name: "Overview", icon: LayoutDashboard },
  { id: "queue" as const, name: "Playout queue", icon: ListVideo },
  { id: "library" as const, name: "Media library", icon: Clapperboard },
  { id: "relay" as const, name: "Broadcast & license", icon: Radio },
  { id: "live" as const, name: "Live production", icon: Camera },
  { id: "graphics" as const, name: "Broadcast graphics", icon: Layers },
  { id: "schedule" as const, name: "Schedule", icon: Clock3 },
  { id: "output" as const, name: "Local output", icon: Radio },
];
const names: Record<Page, string> = {
  overview: "Overview",
  queue: "Playout queue",
  library: "Media library",
  relay: "Broadcast & license",
  live: "Live production",
  graphics: "Broadcast graphics",
  schedule: "Schedule",
  output: "Local output",
  settings: "Channel settings",
};

export default function Studio() {
  const [page, setPage] = useState<Page>("overview");
  const [importOpen, setImportOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [notice, setNotice] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const {
    status,
    connected,
    connectionError,
    library,
    queue,
    settings,
    diagnostics,
    channels,
    activeChannelId,
    refresh,
    poll,
    switchChannel,
    createChannel,
    deleteChannel,
  } = useStudio();
  const activeChannel = channels.find((c) => c.id === activeChannelId);
  const live = connected && status?.state === "live";
  const active = status?.state === "live" || status?.state === "starting";

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick(first = false) {
      await (first ? refresh() : poll());
      if (!cancelled)
        timer = setTimeout(() => {
          void tick();
        }, 2000);
    }
    void tick(true);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refresh, poll]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(
      () => setNotice(null),
      notice.error ? 12000 : 4500,
    );
    return () => window.clearTimeout(timer);
  }, [notice]);

  const notify = (text: string, error = false) => setNotice({ text, error });
  function openImport() {
    setNotice(null);
    setImportOpen(true);
  }
  function openStart() {
    setNotice(null);
    setStartOpen(true);
  }
  async function action(work: () => Promise<unknown>, success?: string) {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      await refresh();
      if (success) notify(success);
    } catch (error) {
      notify(errorMessage(error), true);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify("Copied to clipboard");
    } catch {
      notify(
        "Clipboard unavailable. Select and copy the address directly.",
        true,
      );
    }
  }
  async function toggleRepeat() {
    if (!settings || busy) return;
    const next = !settings.loopQueue;
    await action(
      async () => {
        await api("/api/settings", "PUT", {
          ...settings,
          loopQueue: next,
        });
      },
      next
        ? "Playlist repeat enabled: shows will loop continuously."
        : "Playlist repeat disabled: lineup will stop after the last show.",
    );
  }
  const addToQueue = (item: MediaItem) =>
    action(
      () =>
        api("/api/queue", "PUT", {
          ids: [...queue.map((entry) => entry.id), item.id],
        }),
      `${item.title} added to the queue`,
    );
  const missingTools =
    diagnostics &&
    (!diagnostics.ffmpeg.available ||
      !diagnostics.ffprobe.available ||
      !diagnostics.mediamtx.available);

  const navItemCls = (selected: boolean) =>
    `w-full h-[41px] flex items-center gap-3 px-[13px] max-[780px]:justify-center max-[780px]:p-0 max-[780px]:gap-0 max-[780px]:w-[42px] max-[780px]:h-[42px] border rounded-md text-left text-xs cursor-pointer transition-colors max-[780px]:[&>span]:hidden max-[780px]:[&>svg:last-child:not(:first-child)]:hidden [&>svg:last-child:not(:first-child)]:ml-auto ${
      selected
        ? "bg-[#ed1c24]/14 text-white border-[#ed1c24]/40 [&>svg]:text-[#ed1c24]"
        : "text-[#a1a1aa] border-transparent bg-transparent hover:bg-[#232429] hover:text-white"
    }`;
  const alertBaseCls =
    "flex gap-[13px] items-center border py-3.5 px-[17px] rounded-md mb-5 max-[540px]:flex-wrap max-[540px]:p-[13px] max-[540px]:gap-2.5 [&>svg]:shrink-0 [&>div]:flex-1 max-[540px]:[&>div]:min-w-[160px] max-[540px]:[&_[data-slot=button]]:ml-7 [&_strong]:font-semibold [&_strong]:text-[11px] [&_p]:text-[10px] min-[541px]:[&_p]:text-[11px] [&_p]:leading-[1.6] [&_p]:mt-1 [&_p]:text-[#a1a1aa] [&_code]:text-[#f4f4f5]";
  const queueNoteCls =
    "flex items-center flex-wrap gap-[7px] py-[13px] px-5 max-[540px]:py-3 max-[540px]:px-4 border-t border-[#2c2d32] text-[#939598] text-[9px] min-[541px]:text-[10px] max-[540px]:leading-[1.8]";

  return (
    <div className={`min-h-screen bg-[#121214] text-white [color-scheme:dark] ${studioThemeVars}`}>
      <aside
        className="w-[276px] max-[1200px]:w-[248px] max-[780px]:w-[66px] fixed inset-y-0 left-0 z-20 flex flex-col pt-[26px] px-3.5 max-[1200px]:px-3 max-[780px]:pt-[25px] max-[780px]:px-2 max-[780px]:items-center bg-[#0c0c0e] border-r border-[#26272b]"
        aria-label="Main navigation"
      >
        <div className="flex items-center justify-between gap-2 min-w-0">
          <a
            className="flex items-center gap-2 max-[1200px]:gap-1.5 max-[780px]:p-0 px-0.5 no-underline text-base max-[1200px]:text-sm font-bold tracking-[-0.6px] shrink-0"
            href="#overview"
            onClick={(event) => {
              event.preventDefault();
              setPage("overview");
            }}
            aria-label="PRESSmoS TV home"
          >
            <span className="size-7 max-[780px]:size-[38px] grid place-items-center text-[#ed1c24] shrink-0 bg-white rounded-lg p-1 border border-white/15">
              <PressmosMark className="w-5 h-5" />
            </span>
            <span className="inline-flex items-center gap-1 max-[780px]:hidden">
              <span className="text-white">PRESSmoS</span>
              <span className="inline-flex items-center justify-center py-px px-[5px] rounded bg-[#ed1c24] text-white text-[10px] font-extrabold tracking-[0.04em] leading-[1.3]">
                TV
              </span>
            </span>
          </a>
          <Select
            value={activeChannelId}
            disabled={!connected || busy || !!active}
            onValueChange={(value) => {
              if (!value) return;
              if (value === "__manage__") {
                setSwitcherOpen(true);
                return;
              }
              if (value !== activeChannelId) {
                const target = channels.find((c) => c.id === value);
                void action(
                  () => switchChannel(value),
                  `Switched to channel "${target?.name || value}"`,
                );
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="Switch channel"
              title={
                active
                  ? "Stop active broadcast before switching channel"
                  : "Switch channel"
              }
              className="flex-1 min-w-0 w-full !h-[30px] !px-2 !text-[11.5px] font-semibold !bg-[#1b1c20] !border-[#30323a] !text-[#f4f4f5] hover:!border-[#464852] hover:!bg-[#222329] max-[780px]:hidden"
            >
              <SelectValue>
                {settings?.channelName || activeChannel?.name || activeChannelId}
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="start" sideOffset={6} className={`min-w-52 ${studioThemeVars}`}>
              {channels.length > 0 ? (
                channels.map((ch) => (
                  <SelectItem key={ch.id} value={ch.id}>
                    <span className="flex items-center justify-between gap-2 w-full">
                      <span className="truncate font-medium">{ch.name}</span>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {ch.id}
                      </span>
                    </span>
                  </SelectItem>
                ))
              ) : (
                <SelectItem value={activeChannelId}>
                  {settings?.channelName || "My channel"}
                </SelectItem>
              )}
              <SelectSeparator />
              <SelectItem value="__manage__">
                <span className="flex items-center gap-1.5 text-[#ed1c24] font-medium">
                  <Plus size={13} /> Manage channels…
                </span>
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <button
          type="button"
          className="w-full mt-[22px] mb-6 py-[11px] px-2.5 flex max-[780px]:hidden items-center gap-2.5 border border-[#2c2d32] rounded-[7px] bg-[#1b1c20] text-inherit text-left cursor-pointer transition-colors hover:border-[#464852] hover:bg-[#222329] focus-visible:outline-2 focus-visible:outline-[#ed1c24] focus-visible:outline-offset-2 [&>svg]:text-[#939598]"
          aria-label="Switch channel context"
          title="Switch channel context"
          disabled={!connected}
          onClick={() => setSwitcherOpen(true)}
        >
          <span className="w-[31px] h-8 shrink-0 grid place-items-center border border-[#606161] bg-[#26272c] font-semibold text-white rounded-[5px]">
            {(settings?.channelName || activeChannel?.name || "S")
              .trim()
              .slice(0, 1)
              .toUpperCase()}
          </span>
          <div className="flex-1 min-w-0">
            <strong className="text-xs font-medium block truncate">
              {settings?.channelName || activeChannel?.name || "My channel"}
            </strong>
            <span className="block text-[#939598] text-[11px] mt-[3px]">
              {channels.length > 1
                ? `${activeChannelId} · ${channels.length} channels`
                : activeChannel?.configured
                  ? `${activeChannelId} · Relay linked`
                  : "Switch channel context"}
            </span>
          </div>
          <ArrowLeftRight size={15} aria-hidden="true" />
        </button>
        <div className="text-[#71717a] text-[10px] tracking-[1.6px] px-[13px] mb-3 font-semibold max-[780px]:hidden">
          WORKSPACE
        </div>
        <nav className="grid gap-[5px] max-[780px]:mt-9 max-[780px]:w-full">
          {pages.map(({ id, name, icon: Icon }) => (
            <button
              key={id}
              aria-label={name}
              title={name}
              className={navItemCls(page === id)}
              onClick={() => setPage(id)}
              aria-current={page === id ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{name}</span>
              {id === "queue" && queue.length > 0 && (
                <span className="ml-auto px-[5px] text-[11px] rounded-[3px] bg-[#323339]">
                  {queue.length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="mt-auto pt-[35px] max-[780px]:w-full">
          <div className="mx-[5px] mb-[25px] pt-[17px] px-3.5 pb-3.5 rounded-[7px] bg-[#1c1d21] border border-[#2f3036] overflow-hidden max-[780px]:hidden">
            <span className="block text-[#ed1c24] mb-3">
              <HardDrive size={19} />
            </span>
            <strong className="text-[13px] leading-[1.5] font-medium text-[#f4f4f5]">
              Small setup.
              <br />
              Your own signal.
            </strong>
            <p className="text-[11px] text-[#939598] mt-2 mb-4 leading-[1.6]">
              Your computer runs the channel. No rented server required.
            </p>
            <button
              className="p-0 flex gap-2 items-center text-white bg-transparent border-0 text-[11px] cursor-pointer"
              onClick={() => setPage("output")}
            >
              View setup <ArrowRight size={14} />
            </button>
          </div>
          <button
            aria-label="Settings"
            title="Settings"
            className={`${navItemCls(page === "settings")} max-[780px]:mb-[5px]`}
            onClick={() => setPage("settings")}
          >
            <Settings2 size={18} />
            <span>Settings</span>
          </button>
          <button
            className={`${navItemCls(false)} max-[780px]:mb-[5px]`}
            aria-label="Setup guide"
            title="Setup guide"
            onClick={() => setPage("output")}
          >
            <CircleHelp size={18} />
            <span>Setup guide</span>
            <ExternalLink size={13} />
          </button>
          <div className="mt-[19px] -mx-[17px] max-[1200px]:-mx-3 max-[780px]:-mx-2 max-[780px]:w-[66px] h-[54px] border-t border-[#26272b] flex gap-2 items-center justify-center text-[#939598] text-[11px] max-[780px]:[&>span:last-child]:hidden">
            <span className={statusDotCls(connected)} />
            <span>
              {connected ? "Local engine connected" : "Local engine offline"}
            </span>
          </div>
        </div>
      </aside>

      <div className="ml-[276px] max-[1200px]:ml-[248px] max-[780px]:ml-[66px]">
        <header className="h-[68px] max-[780px]:h-[59px] flex items-center justify-between border-b border-[#2c2d32] px-[35px] max-[1200px]:px-[25px] max-[780px]:px-[22px] max-[540px]:px-4">
          <div className="flex items-center gap-[13px] text-[#939598] text-[11px] [&_svg]:text-[#525358] [&_strong]:font-normal [&_strong]:text-[#e4e4e7]">
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              disabled={!connected}
              title="Switch channel context"
              className={`bg-[#1c1d22] border border-[#30323a] text-[#e4e4e7] rounded-md py-[3px] px-[9px] text-xs font-semibold inline-flex items-center gap-1.5 ${
                connected ? "cursor-pointer hover:border-[#464852]" : "cursor-default"
              }`}
            >
              <span>{settings?.channelName || activeChannel?.name || "Channel"}</span>
              {channels.length > 1 && (
                <span className="text-[#939598] text-[11px]">
                  ({channels.length})
                </span>
              )}
              <ArrowLeftRight size={12} className="!text-[#ed1c24]" />
            </button>
            <ChevronRight size={14} />
            <strong>{names[page]}</strong>
          </div>
          <div className="flex items-center gap-5 max-[780px]:gap-3">
            <TopbarUpdateAction />
            <span className="flex max-[540px]:hidden items-center gap-[7px] text-[#a1a1aa] text-[11px]">
              <MonitorPlay size={13} />
              {isTauri()
                ? "Desktop studio"
                : diagnostics?.webMode
                  ? "Web studio"
                  : "Local studio"}
            </span>
            <span className="h-5 w-px bg-[#2c2d32] max-[540px]:hidden" />
            <span
              className="bg-[#ed1c24] text-white rounded-full grid place-items-center size-7 text-[11px] font-semibold"
              title="Local operator"
            >
              S
            </span>
          </div>
        </header>
        <main
          id="main-content"
          className="max-w-[1610px] pt-[35px] px-[35px] max-[1200px]:pt-7 max-[1200px]:px-[25px] max-[780px]:pt-[26px] max-[780px]:px-[22px] max-[540px]:pt-6 max-[540px]:px-4 m-auto"
        >
          <AppUpdateBanner />
          <div className="flex items-center max-[1200px]:items-start max-[1020px]:flex-wrap justify-between gap-4 max-[1020px]:gap-5 mb-[29px] max-[540px]:mb-[21px]">
            <div>
              <div className="text-[9px] max-[540px]:text-[8px] text-[#939598] tracking-[1.8px] max-[540px]:tracking-[1.1px] mb-[11px] font-semibold">
                YOUR BROADCAST, UNDER CONTROL
              </div>
              <h1 className="text-[25px] min-[541px]:text-[clamp(25px,2.1vw,34px)] tracking-[-0.9px] min-[541px]:tracking-[-1.3px] font-medium leading-[1.25]">
                {page === "overview"
                  ? "Your channel starts here."
                  : names[page]}
              </h1>
              <p className="text-[11px] text-[#939598] mt-[9px] max-[540px]:leading-[1.6] max-[540px]:max-w-[250px]">
                {page === "overview"
                  ? "One computer. Everything you need to stay on air."
                  : page === "library"
                    ? "Bring your programs together, ready for playout."
                    : page === "queue"
                      ? "Set the running order. Keep your channel moving."
                      : page === "live"
                        ? "Take live news on air, then return to your shows."
                        : page === "output"
                          ? "Take the signal from your computer to your viewers."
                          : page === "schedule"
                            ? "Plan the start. Adjust the time. Keep your lineup in order."
                            : page === "relay"
                              ? "Activate your broadcaster license and connect this computer to your transmission server."
                              : page === "graphics"
                                ? "Put your identity, headlines and announcements on air."
                                : "Make this channel your own."}
              </p>
            </div>
            <div className="flex flex-wrap max-w-full gap-[9px] max-[540px]:gap-2 pt-[17px] max-[1200px]:pt-[30px] max-[1020px]:pt-0 shrink-0 max-[1200px]:[&_[data-slot=button]]:px-[11px] max-[540px]:[&_[data-slot=button]]:text-[11px] max-[540px]:[&_[data-slot=button]]:h-[33px]">
              <Button
                variant="outline"
                className={studioCls.outlineBtn}
                onClick={openImport}
                disabled={!connected || busy}
              >
                <Plus size={16} /> Import media
              </Button>
              <Button
                className={active ? studioCls.stopBtn : studioCls.goLiveBtn}
                disabled={!connected || busy}
                onClick={() =>
                  active
                    ? void action(
                        () => api("/api/broadcast/stop", "POST", {}),
                        "Broadcast stopped",
                      )
                    : openStart()
                }
              >
                {busy ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : active ? (
                  <Square size={14} />
                ) : (
                  <Radio size={16} />
                )}
                {active ? "Stop broadcast" : "Go live"}
              </Button>
            </div>
          </div>

          {!connected && (
            <div
              className={`${alertBaseCls} border-[#383940] bg-[#1d1e22] text-[#d4d4d8] [&_strong]:text-[#f4f4f5]`}
              role="status"
            >
              <Terminal size={18} />
              <div>
                <strong>Connect your broadcast engine</strong>
                <p>
                  {connectionError ||
                    "Connecting to the local broadcast service…"}{" "}
                  Run <code>npm run service</code> from the project folder, then
                  reconnect.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className={studioCls.outlineBtn}
                onClick={() => void refresh()}
              >
                <RefreshCw size={14} /> Reconnect
              </Button>
            </div>
          )}
          {connected && missingTools && (
            <div
              className={`${alertBaseCls} bg-[#26221c] border-[#52492a] text-[#d4d4d8] [&_strong]:text-[#f4f4f5]`}
            >
              <Signal size={18} />
              <div>
                <strong>One last step before going live</strong>
                <p>
                  Install the streaming tools on this computer to enable video
                  playout.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className={studioCls.outlineBtn}
                onClick={() => setPage("output")}
              >
                Finish setup <ArrowRight size={14} />
              </Button>
            </div>
          )}
          {status?.error && connected && (
            <div
              className={`${alertBaseCls} bg-[#291819] border-[#5e282c] text-[#d4d4d8] [&_strong]:text-[#fca5a5]`}
              role="alert"
            >
              <Activity size={18} />
              <div>
                <strong>The broadcast needs attention</strong>
                <p>{status.error}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className={studioCls.outlineBtn}
                onClick={() => setLogsOpen(true)}
              >
                View log
              </Button>
            </div>
          )}

          {page === "overview" && (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_290px] min-[1550px]:grid-cols-[minmax(0,1fr)_320px] max-[1200px]:grid-cols-[minmax(0,1fr)_250px] max-[1020px]:grid-cols-1 gap-5 max-[1200px]:gap-4">
                <section className={studioCls.panel}>
                  <div className="flex items-center justify-between gap-[15px] min-h-[54px] max-[540px]:min-h-[45px] py-3.5 px-[18px] max-[540px]:p-3 [&_h2]:text-[11px] min-[541px]:[&_h2]:text-xs [&_h2]:font-medium [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2">
                    <h2>
                      <span className={statusDotCls(live, "sm")} />
                      Program monitor
                    </h2>
                    <Badge
                      variant="outline"
                      className={
                        live ? studioCls.onAirBadge : studioCls.standbyBadge
                      }
                    >
                      {live
                        ? "ON AIR"
                        : status?.state === "starting"
                          ? "STARTING"
                          : "STANDBY"}
                    </Badge>
                  </div>
                  <ProgramMonitor
                    live={live}
                    starting={status?.state === "starting"}
                    preparingTitle={status?.currentTitle || undefined}
                    url={status?.hlsUrl}
                    title={settings?.channelName || "MY CHANNEL"}
                  />
                  <div className="flex items-center justify-between gap-3 py-4 px-[18px] max-[540px]:py-[13px] max-[540px]:px-3 text-[9px] min-[541px]:text-[10px] text-[#939598] [&>div]:flex [&>div]:items-center [&>div]:gap-[7px]">
                    <div>
                      <span className={statusDotCls(false)} />
                      <span>
                        {live || status?.state === "starting"
                          ? status?.currentTitle || "Preparing the signal…"
                          : "Ready when you are"}
                      </span>
                    </div>
                    <span className={`${studioCls.mono} text-[9px] tracking-[0.5px] max-[540px]:hidden`}>
                      {live
                        ? `${Math.round(status?.fps || 0)} FPS`
                        : "NO ACTIVE SIGNAL"}
                      <span className={studioCls.footerSep}>/</span>H.264 · AAC
                    </span>
                  </div>
                </section>
                <section className={`${studioCls.panel} flex flex-col max-[1020px]:hidden`}>
                  <div className="flex items-center justify-between gap-[15px] min-h-[54px] py-[17px] px-5 border-b border-[#2c2d32] [&_h2]:text-xs [&_h2]:font-medium [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2">
                    <h2>Channel status</h2>
                    <button
                      className={studioCls.iconBtn}
                      aria-label="Open channel settings"
                      onClick={() => setPage("settings")}
                    >
                      <Settings2 size={16} />
                    </button>
                  </div>
                  <div className="pt-[23px] px-5 pb-[21px] min-[1550px]:py-[30px] min-[1550px]:px-[23px] max-[1200px]:py-[19px] max-[1200px]:px-[17px] border-b border-[#2c2d32]">
                    <span
                      className={`inline-grid place-items-center size-[46px] border border-[#3a3b42] rounded-full mb-[13px] ${
                        live
                          ? "bg-[#ed1c24]/16 text-[#ed1c24]"
                          : "bg-[#232429] text-[#b4b6ba]"
                      }`}
                    >
                      <Radio size={26} />
                    </span>
                    <h3 className="text-lg font-medium tracking-[-0.5px] mb-[7px]">
                      {live
                        ? "You’re on air"
                        : status?.state === "starting"
                          ? "Starting the signal"
                          : "Off air. All yours."}
                    </h3>
                    <p className="text-[11px] leading-[1.6] text-[#939598] max-w-[210px]">
                      {live
                        ? "Your computer is sending the channel."
                        : "Set your lineup, check your output, and make it live."}
                    </p>
                  </div>
                  <dl className="m-0 py-3 px-5 max-[1200px]:py-[13px] max-[1200px]:px-[17px] grid gap-3.5 min-[1550px]:gap-5 flex-1 content-center [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-3 [&>div]:text-[11px] [&_dt]:text-[#939598] [&_dd]:flex [&_dd]:items-center [&_dd]:gap-[7px] [&_dd]:m-0 [&_dd]:text-[#e4e4e7] [&_dd]:text-[10px]">
                    <div>
                      <dt>Broadcast engine</dt>
                      <dd>
                        <span className={statusDotCls(connected, "sm")} />
                        {connected ? "Connected" : "Offline"}
                      </dd>
                    </div>
                    <div>
                      <dt>Target bitrate</dt>
                      <dd className={studioCls.mono}>
                        {settings
                          ? `${(settings.bitrateKbps / 1000).toFixed(1)} Mbps`
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Playout mode</dt>
                      <dd>
                        {settings?.loopQueue ? "Continuous loop" : "Play once"}
                      </dd>
                    </div>
                    <div>
                      <dt>Running time</dt>
                      <dd className={studioCls.mono}>
                        <Uptime startedAt={live ? status?.startedAt : null} />
                      </dd>
                    </div>
                  </dl>
                  <button
                    className={`${studioCls.textLink} border-t border-[#2c2d32] py-[17px] px-5 [&>svg:last-child]:ml-auto`}
                    onClick={() => setLogsOpen(true)}
                  >
                    <Terminal size={14} /> View engine log{" "}
                    <ArrowRight size={14} />
                  </button>
                </section>
              </div>
              <div className="grid grid-cols-4 max-[540px]:grid-cols-2 my-6 max-[540px]:my-[18px] border border-[#2c2d32] rounded-[7px] bg-[#16171a]">
                <Metric
                  icon={<ListVideo size={19} />}
                  label="IN THE QUEUE"
                  value={String(queue.length).padStart(2, "0")}
                  detail={`${queue.length === 1 ? "program" : "programs"} ready to play`}
                />
                <Metric
                  icon={<Clock3 size={19} />}
                  label="TOTAL PLAYTIME"
                  value={duration(
                    queue.reduce((sum, item) => sum + item.durationSeconds, 0),
                  )}
                  detail={
                    settings?.loopQueue
                      ? "then starts again"
                      : "plays once, in order"
                  }
                />
                <Metric
                  icon={<HardDrive size={19} />}
                  label="MEDIA LIBRARY"
                  value={String(library.length).padStart(2, "0")}
                  detail={
                    bytes(
                      library.reduce((sum, item) => sum + item.sizeBytes, 0),
                    ) + " on this computer"
                  }
                />
                <Metric
                  icon={<Globe2 size={19} />}
                  label="STREAM OUTPUT"
                  value="HLS"
                  detail="Browser & IPTV compatible"
                />
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_290px] min-[1550px]:grid-cols-[minmax(0,1fr)_320px] max-[1200px]:grid-cols-[minmax(0,1fr)_250px] max-[780px]:grid-cols-1 gap-5 max-[1200px]:gap-4">
                <section className={`${studioCls.panel} flex flex-col`}>
                  <div className={`${studioCls.panelHeadingBordered} py-5 max-[540px]:flex-wrap max-[540px]:p-[17px] max-[540px]:gap-3`}>
                    <div className={studioCls.sectionTitle}>
                      <h2>Coming up next</h2>
                      <span>Your playout order, at a glance</span>
                    </div>
                    <button
                      className={studioCls.textLink}
                      onClick={() => setPage("queue")}
                    >
                      Manage queue <ArrowRight size={14} />
                    </button>
                  </div>
                  {queue.length > 0 ? (
                    <QueueRows items={queue.slice(0, 3)} />
                  ) : (
                    <div className="flex items-center justify-start flex-wrap gap-[15px] flex-1 py-8 px-[22px] max-[1020px]:flex-col max-[1020px]:items-start max-[1020px]:py-[25px] max-[1020px]:px-5 max-[1020px]:gap-3 max-[780px]:flex-row max-[780px]:items-center max-[540px]:py-[23px] max-[540px]:px-[17px]">
                      <span className="bg-[#232429] text-[#939598] size-[45px] rounded-lg inline-grid place-items-center shrink-0 max-[1020px]:hidden max-[780px]:inline-grid max-[540px]:hidden">
                        <ListVideo size={25} />
                      </span>
                      <div>
                        <h3 className="text-xs font-medium mb-[5px]">
                          A little quiet in here.
                        </h3>
                        <p className="text-[#939598] text-[11px] max-w-[235px] max-[540px]:max-w-[230px] leading-[1.6]">
                          Add your first program and give your channel a lineup.
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className={`ml-auto max-[1200px]:ml-[59px] max-[1020px]:ml-0 max-[780px]:ml-auto max-[540px]:ml-0 ${studioCls.outlineBtn}`}
                        onClick={() => setPage("library")}
                      >
                        Build your queue <ArrowRight size={14} />
                      </Button>
                    </div>
                  )}
                  <div className={`${queueNoteCls} justify-between gap-3`}>
                    <div className="flex items-center gap-2 flex-1">
                      <Repeat
                        size={14}
                        className={
                          settings?.loopQueue
                            ? "text-emerald-400"
                            : studioCls.muted
                        }
                      />
                      <span>
                        <strong>
                          {settings?.loopQueue
                            ? "Repeat enabled"
                            : "Repeat disabled"}
                          :
                        </strong>{" "}
                        {settings?.loopQueue
                          ? "Your lineup repeats until you stop it."
                          : "Your broadcast stops after the last program."}
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!connected || busy}
                      onClick={toggleRepeat}
                      className={`text-[11px] h-7 px-2.5 ${studioCls.outlineBtn}`}
                    >
                      Turn {settings?.loopQueue ? "Off" : "On"}
                    </Button>
                  </div>
                </section>
                <section className="bg-[#1d1e22] border border-[#35363c] rounded-lg p-[22px] max-[540px]:p-5 relative overflow-hidden min-h-[250px] max-[780px]:min-h-[200px]">
                  <div className="flex items-center gap-[11px] mb-4 relative z-[1]">
                    <span className="size-[33px] inline-grid place-items-center bg-[#ed1c24]/13 text-[#ed1c24] rounded-full">
                      <Wifi size={20} />
                    </span>
                    <span className="text-[9px] tracking-[1px] text-[#d4d4d8] font-medium">
                      BUILT TO BROADCAST
                    </span>
                  </div>
                  <h2 className="text-[22px] leading-[1.2] tracking-[-0.6px] font-normal text-white mb-[11px] relative z-[1] max-[780px]:[&_br]:hidden">
                    From this desk
                    <br />
                    to their screens.
                  </h2>
                  <p className="text-[11px] leading-[1.7] max-w-[200px] max-[780px]:max-w-[380px] text-[#a1a1aa] mb-[19px] relative z-[1]">
                    Serve your live channel straight from this computer. Start
                    local, then open it to the world.
                  </p>
                  <button
                    className={`${studioCls.textLink} relative z-[1]`}
                    onClick={() => setPage("output")}
                  >
                    Set up your stream <ArrowRight size={15} />
                  </button>
                  <div
                    className="absolute -bottom-2 -right-1.5 max-[780px]:right-5 flex items-center gap-1 opacity-10 max-[780px]:opacity-15 h-[120px] -rotate-[25deg] [&_i]:w-[5px] [&_i]:bg-[#ed1c24] [&_i]:rounded-[3px]"
                    aria-hidden="true"
                  >
                    {Array.from({ length: 18 }, (_, index) => (
                      <i
                        key={index}
                        style={{ height: `${15 + ((index * 29) % 64)}px` }}
                      />
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {page === "library" && (
            <>
            <MediaDropZone />
            <MediaLibrary
              items={library}
              busy={busy}
              deleteDisabled={!!active}
              disabled={!connected}
              onImport={openImport}
              onAdd={(item) => void addToQueue(item)}
              onDelete={(item) =>
                void action(
                  () => api(`/api/library/${item.id}`, "DELETE"),
                  "Removed from the library. Your original file is unchanged.",
                )
              }
            />
            </>
          )}
          {page === "queue" && (
            <section className={studioCls.panel}>
              <div className={`${studioCls.panelHeadingBordered} p-[22px] max-[540px]:p-[17px] max-[540px]:flex-wrap`}>
                <div className={studioCls.sectionTitle}>
                  <h2>
                    Channel rundown{" "}
                    <Badge variant="secondary">
                      {queue.length}{" "}
                      {queue.length === 1 ? "program" : "programs"}
                    </Badge>
                  </h2>
                  <span>
                    Local clock · estimated program starts ·{" "}
                    {duration(
                      queue.reduce(
                        (sum, item) => sum + item.durationSeconds,
                        0,
                      ),
                    )}{" "}
                    per run ·{" "}
                    <span className={settings?.loopQueue ? "!inline !text-emerald-400 font-medium !m-0" : "!inline !m-0"}>
                      {settings?.loopQueue
                        ? "Repeat continuous"
                        : "Play once"}
                    </span>
                  </span>
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Button
                    variant={settings?.loopQueue ? "secondary" : "outline"}
                    size="sm"
                    disabled={!connected || busy}
                    onClick={toggleRepeat}
                    title={
                      settings?.loopQueue
                        ? "Repeat playlist is ON: shows loop continuously. Click to play once."
                        : "Repeat playlist is OFF: play once. Click to repeat shows continuously."
                    }
                    className={`inline-flex items-center gap-1.5 text-xs transition-all duration-150 ${
                      settings?.loopQueue
                        ? "bg-[#ed1c24]/16 border-[#ed1c24]/40 text-[#ff6b70] hover:bg-[#ed1c24]/26"
                        : studioCls.outlineBtn
                    }`}
                  >
                    <Repeat size={14} className={busy ? "animate-spin" : ""} />
                    Repeat: {settings?.loopQueue ? "On" : "Off"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={studioCls.outlineBtn}
                    onClick={() => setPage("library")}
                  >
                    <Plus size={14} /> Add programs
                  </Button>
                </div>
              </div>
              {queue.length ? (
                <>
                  <div
                    className="my-6 mx-[22px] max-[540px]:my-[18px] max-[540px]:mx-[15px] flex gap-[5px] min-h-[93px] overflow-x-auto [&>div]:min-w-[110px] [&>div]:p-[11px] [&>div]:rounded [&>div]:bg-[#ed1c24]/13 [&>div]:border [&>div]:border-[#3d5e47] [&>div]:relative [&>div:nth-child(3n+2)]:bg-[#26272d] [&>div:nth-child(3n+2)]:border-[#3d3e44] [&>div:nth-child(3n)]:bg-[#2b2829] [&>div:nth-child(3n)]:border-[#4d4446] [&>div>span]:block [&>div>span]:text-[#a1a1aa] [&>div>span]:text-[10px] [&_strong]:block [&_strong]:text-[11px] [&_strong]:font-medium [&_strong]:my-[7px] [&_strong]:truncate [&_small]:text-[#a1a1aa] [&_small]:text-[10px]"
                    aria-label="Relative playout timeline"
                  >
                    {queue.map((item, index) => (
                      <div
                        key={`${item.id}-${index}`}
                        style={{ flex: Math.max(item.durationSeconds, 30) }}
                        title={`${item.title} · ${duration(item.durationSeconds)}`}
                      >
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <strong>{item.title}</strong>
                        <small>{duration(item.durationSeconds)}</small>
                      </div>
                    ))}
                  </div>
                  <Rundown
                    key={`rundown-${activeChannelId}`}
                    items={queue}
                    disabled={!connected || busy}
                    loopQueue={settings?.loopQueue}
                    onToggleRepeat={toggleRepeat}
                  />
                </>
              ) : (
                <EmptyState
                  icon={<ListVideo size={28} />}
                  title="Your next program goes here"
                  description="Import a video, then add it from your media library. The saved running order becomes your broadcast."
                  action={
                    <Button onClick={() => setPage("library")}>
                      <Plus size={15} /> Open media library
                    </Button>
                  }
                />
              )}
              <div className={queueNoteCls}>
                <Repeat size={14} />
                <Button
                  variant="outline"
                  size="sm"
                  className={studioCls.outlineBtn}
                  onClick={() => setPage("schedule")}
                >
                  Schedule this lineup
                </Button>
                <span>
                  {settings?.loopQueue
                    ? "Repeat is ON: shows will replay again and again in a continuous loop."
                    : "Repeat is OFF: lineup will stop after the final show."}{" "}
                  Local clock times are estimates. Live edits apply after media preparation at the next available program boundary.
                </span>
              </div>
            </section>
          )}
          <div hidden={page !== "live"}>
            <LiveProduction key={`live-${activeChannelId}`} />
          </div>
          {page === "output" && (
            <StreamSetup
              copy={copy}
              onSettings={() => setPage("settings")}
              onTest={openStart}
              connected={connected}
            />
          )}
          {page === "relay" && (
            <RelayConnection
              key={`relay-${activeChannelId}`}
              onOpenSwitcher={() => setSwitcherOpen(true)}
            />
          )}
          {page === "graphics" && (
            <BroadcastGraphics key={`graphics-${activeChannelId}`} />
          )}
          {page === "schedule" && (
            <SchedulePanel
              key={`schedule-${activeChannelId}`}
              onQueue={() => setPage("queue")}
            />
          )}
          {page === "settings" && (
            <>
              <ChannelSettings
                key={`settings-${activeChannelId}`}
                settings={settings}
                disabled={!connected || busy || !!active}
                onSave={(next) =>
                  void action(
                    () => api("/api/settings", "PUT", next),
                    "Channel settings saved",
                  )
                }
              />
              <SettingsUpdateCard />
            </>
          )}
          <footer className="flex justify-between items-center gap-4 max-[780px]:flex-wrap max-[540px]:pt-[21px] max-[540px]:gap-3 pt-6 pb-[22px] text-[9px] text-[#71717a] [&>span]:flex [&>span]:items-center [&>span]:gap-[7px]">
            <span>
              <span className="text-[11px] font-medium text-[#939598] tracking-[-0.3px]">
                PRESSmoS.
              </span>{" "}
              Powering Digital Press.
            </span>
            <span>
              <span className={statusDotCls(connected, "sm")} />
              {connected
                ? "All controls stay on this computer"
                : "Waiting for local engine"}
              <span className="text-[#525358] mx-px">·</span>v{version}
              {isTauri() && (
                <>
                  <span className="text-[#525358] mx-px">·</span>
                  <button
                    type="button"
                    className="bg-transparent border-0 p-0 text-inherit font-inherit cursor-pointer underline underline-offset-[3px] opacity-80 transition-opacity hover:opacity-100 hover:text-[#ed1c24]"
                    onClick={() => void useUpdater.getState().check(true)}
                  >
                    Check for updates
                  </button>
                </>
              )}
            </span>
          </footer>
        </main>
      </div>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className={studioCls.dialogContent}>
          <DialogHeader>
            <DialogTitle className={studioCls.dialogTitle}>Bring a program on board</DialogTitle>
            <DialogDescription className={studioCls.dialogDesc}>
              {diagnostics?.webMode
                ? "Upload a video to the broadcast computer, or import a file from its mounted media folder."
                : "Import a video from this computer. Your original file stays where it is."}
            </DialogDescription>
          </DialogHeader>
          {notice?.error && (
            <p className={studioCls.formError} role="alert">
              {notice.text}
            </p>
          )}
          <ImportForm
            busy={busy}
            webMode={!!diagnostics?.webMode}
            onUpload={async (file) => {
              await action(async () => {
                await uploadMedia(file);
                setImportOpen(false);
              }, "Video uploaded and added to your media library");
            }}
            onBrowse={async () => {
              try {
                return await pickMedia();
              } catch (error) {
                notify(errorMessage(error), true);
                return null;
              }
            }}
            onImport={async (path) => {
              await action(async () => {
                await api("/api/library", "POST", { path });
                setImportOpen(false);
              }, "Program added to your media library");
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={startOpen} onOpenChange={setStartOpen}>
        <DialogContent className={studioCls.dialogContent}>
          <DialogHeader>
            <DialogTitle className={studioCls.dialogTitle}>Let’s put your channel on air</DialogTitle>
            <DialogDescription className={studioCls.dialogDesc}>
              The broadcast runs on this computer, even when you close the
              dashboard.
            </DialogDescription>
          </DialogHeader>
          {notice?.error && (
            <p className={studioCls.formError} role="alert">
              {notice.text}
            </p>
          )}
          <StartForm
            queueLength={queue.length}
            busy={busy}
            missingTools={!!missingTools}
            onStart={(source) =>
              void action(async () => {
                await api("/api/broadcast/start", "POST", { source });
                setStartOpen(false);
              }, "Broadcast is starting. The HLS preview may take a few seconds.")
            }
          />
        </DialogContent>
      </Dialog>
      <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <DialogContent className={studioCls.dialogContent}>
          <DialogHeader>
            <DialogTitle className={studioCls.dialogTitle}>Switch Channel Context</DialogTitle>
            <DialogDescription className={studioCls.dialogDesc}>
              Each channel keeps its own playout queue, graphics, schedule,
              settings, and relay stream credentials on this single device.
            </DialogDescription>
          </DialogHeader>
          {active && (
            <p className={studioCls.formError} role="status">
              Stop the active broadcast before switching to another channel.
            </p>
          )}
          <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className={`flex items-center justify-between gap-2.5 py-2.5 px-3 rounded-lg border ${
                  ch.isActive
                    ? "bg-[#ed1c24]/10 border-[#ed1c24]/45"
                    : "bg-[#16171b] border-[#2c2d34]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="text-[13px] text-white">
                      {ch.name}
                    </strong>
                    <code className="text-[11px] text-[#939598] font-mono">
                      {ch.id}
                    </code>
                    {ch.isActive && (
                      <Badge
                        variant="outline"
                        className="text-[10px] border-[#ed1c24] text-[#ed1c24]"
                      >
                        Active
                      </Badge>
                    )}
                    {ch.configured && (
                      <Badge variant="secondary" className="text-[10px]">
                        Relay linked
                      </Badge>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[#939598] mt-[3px]">
                    {ch.queueCount} {ch.queueCount === 1 ? "program" : "programs"} ·{" "}
                    {(ch.bitrateKbps / 1000).toFixed(1)} Mbps
                    {ch.accountEmail ? ` · ${ch.accountEmail}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!ch.isActive && (
                    <Button
                      size="sm"
                      disabled={!connected || busy || !!active}
                      onClick={() =>
                        void action(async () => {
                          await switchChannel(ch.id);
                          setSwitcherOpen(false);
                        }, `Switched to channel "${ch.name}"`)
                      }
                    >
                      Switch
                    </Button>
                  )}
                  {(channels.length > 1 || ch.id !== "default") && !ch.isActive && (
                    <button
                      type="button"
                      className={studioCls.iconBtn}
                      disabled={!connected || busy || !!active}
                      aria-label={`Remove channel ${ch.name}`}
                      title="Remove channel context"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove local channel context "${ch.name}" (${ch.id})? Uploaded media files remain in your library.`,
                          )
                        ) {
                          void action(
                            () => deleteChannel(ch.id),
                            `Removed channel "${ch.name}"`,
                          );
                        }
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <form
            className="grid gap-3 border-t border-[#2c2d34] pt-3.5 mt-1 [&_label]:text-[#f4f4f5] [&_label]:block [&_label]:text-[11px] [&_label]:font-medium [&_label]:-mb-[3px]"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = newChannelName.trim();
              if (!trimmed) return;
              void action(async () => {
                await createChannel(trimmed);
                setNewChannelName("");
                setSwitcherOpen(false);
              }, `Created and switched to "${trimmed}"`);
            }}
          >
            <label htmlFor="new-channel-name">Create local channel context</label>
            <div className="flex gap-2">
              <Input
                id="new-channel-name"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder="e.g. Channel 2 Sports"
                maxLength={100}
                disabled={!connected || busy || !!active}
              />
              <Button
                type="submit"
                variant="outline"
                className={studioCls.outlineBtn}
                disabled={!connected || busy || !!active || !newChannelName.trim()}
              >
                <Plus size={14} /> Add
              </Button>
            </div>
            <div className="flex justify-between items-center mt-1.5">
              <span className={`${studioCls.formHint} m-0`}>
                Need licensed relay channels? Sync from your web account.
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSwitcherOpen(false);
                  setPage("relay");
                }}
              >
                Broadcast & license <ArrowRight size={13} />
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={logsOpen} onOpenChange={setLogsOpen}>
        <DialogContent
          className={`${studioThemeVars} bg-[#1c1d21] border-[#3a3b42] text-[#f4f4f5] max-w-[calc(100vw-28px)] sm:max-w-[850px] p-[22px] sm:p-6`}
        >
          <DialogHeader>
            <DialogTitle className={studioCls.dialogTitle}>Broadcast engine log</DialogTitle>
            <DialogDescription className={studioCls.dialogDesc}>
              Recent output from your local streaming processes.
            </DialogDescription>
          </DialogHeader>
          <pre
            className={`${studioCls.mono} max-h-[60vh] min-h-[200px] overflow-auto text-[11px] leading-[1.8] p-[18px] rounded-[5px] bg-[#101012] text-[#a1a1aa] whitespace-pre-wrap [overflow-wrap:anywhere]`}
          >
            {status?.logs.length
              ? status.logs.join("\n")
              : "No process output yet. Start a test signal to check your setup."}
          </pre>
        </DialogContent>
      </Dialog>
      {notice && !importOpen && !startOpen && (
        <div
          className={`fixed bottom-[25px] right-[25px] max-[540px]:bottom-3.5 max-[540px]:right-3.5 max-w-[min(520px,calc(100vw-35px))] border rounded-[7px] py-3.5 pl-[18px] pr-3 shadow-[0_12px_30px_rgba(0,0,0,0.4)] flex items-center gap-[11px] z-[100] text-[11px] min-[541px]:text-xs leading-[1.7] [&>svg]:shrink-0 ${
            notice.error
              ? "bg-[#2c1719] text-[#f0cbbc] border-[#7f2c32]"
              : "bg-[#222328] text-white border-[#ed1c24]"
          }`}
          role={notice.error ? "alert" : "status"}
        >
          {notice.error ? <Activity size={18} /> : <CheckCircle2 size={18} />}
          <span>{notice.text}</span>
          <button
            className={studioCls.iconBtn}
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function ProgramMonitor({
  live,
  starting,
  preparingTitle,
  url,
  title,
}: {
  live: boolean;
  starting?: boolean;
  preparingTitle?: string;
  url?: string;
  title: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [playbackError, setPlaybackError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setPlaybackError(false);
    if (!live || !url || !video.current) return;
    const element = video.current;
    let cancelled = false;
    let player: HlsPlayer | undefined;

    async function connect() {
      const { default: Hls } = await import("hls.js");
      if (cancelled) return;
      if (Hls.isSupported()) {
        player = new Hls({
          lowLatencyMode: true,
          enableWorker: false,
          backBufferLength: 30,
        });
        player.loadSource(url!);
        player.attachMedia(element);
        player.on(Hls.Events.MANIFEST_PARSED, () => {
          element.play().catch(() => {});
        });
        player.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            switch (data.type) {
              case Hls.ErrorTypes.NETWORK_ERROR:
                player?.startLoad();
                break;
              case Hls.ErrorTypes.MEDIA_ERROR:
                player?.recoverMediaError();
                break;
              default:
                setPlaybackError(true);
                break;
            }
          }
        });
      } else if (element.canPlayType("application/vnd.apple.mpegurl")) {
        element.src = url!;
        element.play().catch(() => {});
      } else {
        setPlaybackError(true);
      }
    }

    void connect().catch(() => {
      if (!cancelled) setPlaybackError(true);
    });
    return () => {
      cancelled = true;
      player?.destroy();
      element.removeAttribute("src");
      element.load();
    };
  }, [live, url, retry]);
  const monitorCornerCls =
    "absolute size-2 min-[541px]:size-3 z-[1] border-[#606161]/33 border-solid";
  const monitorGridCls =
    "absolute inset-0 bg-[linear-gradient(#ffffff0a_1px,transparent_1px),linear-gradient(90deg,#ffffff0a_1px,transparent_1px)] bg-[length:44px_44px] [mask-image:radial-gradient(ellipse,black,transparent)]";
  const monitorSlateCls =
    "absolute inset-0 flex items-center justify-center flex-col bg-[radial-gradient(ellipse_at_center,#ed1c2420,transparent_68%)] [&_h3]:text-white [&_h3]:text-[22px] min-[541px]:[&_h3]:text-[clamp(18px,1.9vw,30px)] max-[1020px]:[&_h3]:text-[29px] [&_h3]:tracking-[-0.7px] [&_h3]:font-normal [&_h3]:mt-[9px] [&_h3]:mb-1.5 min-[541px]:[&_h3]:my-[9px] [&_p]:text-[9px] min-[541px]:[&_p]:text-[11px] [&_p]:text-[#939598] max-[540px]:[&_p]:max-w-[170px] max-[540px]:[&_p]:text-center max-[540px]:[&_p]:leading-[1.6]";
  const monitorCaptionCls =
    "hidden min-[541px]:flex absolute bottom-[26px] left-6 right-6 justify-between text-[8px] tracking-[1.8px] text-[#71717a]";

  return (
    <div className="relative aspect-[4/3] min-[541px]:aspect-video overflow-hidden bg-[#101012] border-y border-[#2c2d32] [&_video]:absolute [&_video]:w-full [&_video]:h-full [&_video]:object-contain [&_video]:bg-[#09090b]">
      {live ? (
        <>
          <video
            ref={video}
            controls
            autoPlay
            muted
            playsInline
            aria-label="Live channel preview"
            onCanPlay={() => setPlaybackError(false)}
            onError={() => setPlaybackError(true)}
          />
          {playbackError && (
            <div className="absolute inset-0 flex flex-col justify-center items-center bg-[#101012] text-[#e4e4e7] gap-3 text-[11px] [&_span]:text-[#939598] [&_span]:text-[11px]">
              <Activity size={25} />
              <strong>Waiting for the HLS signal</strong>
              <span>Check the engine log if the preview does not appear.</span>
              <Button
                variant="outline"
                size="sm"
                className={studioCls.outlineBtn}
                onClick={() => setRetry((value) => value + 1)}
              >
                <RefreshCw size={14} /> Reconnect preview
              </Button>
            </div>
          )}
        </>
      ) : starting ? (
        <>
          <div className={monitorGridCls} />
          <div className={`${monitorCornerCls} left-[18px] max-[540px]:left-3 top-[18px] border-t border-l`} />
          <div className={`${monitorCornerCls} right-[18px] max-[540px]:right-3 top-[18px] border-t border-r`} />
          <div className={`${monitorCornerCls} left-[18px] max-[540px]:left-3 bottom-[22px] border-b border-l`} />
          <div className={`${monitorCornerCls} right-[18px] max-[540px]:right-3 bottom-[22px] border-b border-r`} />
          <div className={monitorSlateCls}>
            <div className="border border-[#ed1c24]/33 rounded-full size-[73px] max-[540px]:size-[47px] grid place-items-center text-[#ed1c24] mb-[15px] max-[540px]:mb-3 max-[540px]:[&>svg]:w-[26px]">
              <RefreshCw className="animate-spin text-[#ed1c24]" size={34} />
            </div>
            <span className="text-[8px] min-[541px]:text-[9px] tracking-[2px] min-[541px]:tracking-[3.5px] text-[#939598] uppercase">
              {title}
            </span>
            <h3>Preparing your signal…</h3>
            <p>
              {preparingTitle ||
                "Transcoding clip to broadcast format. Once cached, playback is immediate."}
            </p>
            <div className="border border-[#383940] py-[5px] px-[9px] max-[540px]:py-1 max-[540px]:px-[7px] mt-[22px] max-[540px]:mt-[13px] rounded-[3px] text-[#d4d4d8] flex items-center gap-[7px] text-[8px] min-[541px]:text-[9px] tracking-[1.8px]">
              <span className={statusDotCls(true, "sm")} /> ENCODING TO CACHE
            </div>
          </div>
          <div className={monitorCaptionCls}>
            <span>PROGRAM / 01</span>
            <span>OPTIMIZING MEDIA</span>
          </div>
        </>
      ) : (
        <>
          <div className={monitorGridCls} />
          <div className={`${monitorCornerCls} left-[18px] max-[540px]:left-3 top-[18px] border-t border-l`} />
          <div className={`${monitorCornerCls} right-[18px] max-[540px]:right-3 top-[18px] border-t border-r`} />
          <div className={`${monitorCornerCls} left-[18px] max-[540px]:left-3 bottom-[22px] border-b border-l`} />
          <div className={`${monitorCornerCls} right-[18px] max-[540px]:right-3 bottom-[22px] border-b border-r`} />
          <div className={monitorSlateCls}>
            <div className="border border-[#ed1c24]/33 rounded-full size-[73px] max-[540px]:size-[47px] grid place-items-center text-[#ed1c24] mb-[15px] max-[540px]:mb-3 max-[540px]:[&>img]:w-[26px]">
              <PressmosMark className="w-9 h-9" />
            </div>
            <span className="text-[8px] min-[541px]:text-[9px] tracking-[2px] min-[541px]:tracking-[3.5px] text-[#939598] uppercase">
              {title}
            </span>
            <h3>A signal of your own.</h3>
            <p>Your program will appear here when you go live.</p>
            <div className="border border-[#383940] py-[5px] px-[9px] max-[540px]:py-1 max-[540px]:px-[7px] mt-[22px] max-[540px]:mt-[13px] rounded-[3px] text-[#d4d4d8] flex items-center gap-[7px] text-[8px] min-[541px]:text-[9px] tracking-[1.8px]">
              <span className="size-1 inline-block rounded-full bg-[#939598]" /> STANDING BY
            </div>
          </div>
          <div className={monitorCaptionCls}>
            <span>PROGRAM / 01</span>
            <span>LOCAL PLAYOUT</span>
          </div>
          <div className="absolute h-1 w-full bottom-0 flex opacity-68 [&_i]:flex-1">
            {[
              "#c5c7be",
              "#d1c371",
              "#7bacaa",
              "#85a687",
              "#b08195",
              "#ac8372",
              "#727aa2",
            ].map((color) => (
              <i key={color} style={{ backgroundColor: color }} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Uptime({ startedAt }: { startedAt?: string | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      {startedAt ? duration((now - Date.parse(startedAt)) / 1000) : "00:00:00"}
    </>
  );
}

function Metric({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="pt-[22px] px-[22px] pb-[21px] min-[1550px]:p-[26px] max-[1200px]:py-5 max-[1200px]:px-[15px] max-[780px]:py-[18px] max-[780px]:px-3 max-[540px]:p-[17px] flex gap-3.5 max-[1200px]:gap-2.5 relative not-last:after:content-[''] not-last:after:absolute not-last:after:right-0 not-last:after:top-6 not-last:after:bottom-6 not-last:after:w-px not-last:after:bg-[#2c2d32] max-[540px]:[&:nth-child(2)]:after:hidden max-[540px]:[&:nth-child(-n+2)]:border-b max-[540px]:[&:nth-child(-n+2)]:border-[#2c2d32]">
      <span className="text-[#939598] pt-[3px] max-[1200px]:hidden">{icon}</span>
      <div>
        <span className={studioCls.smallLabel}>{label}</span>
        <div className="my-1.5 text-[26px] max-[1020px]:text-2xl tracking-[-1px] font-normal leading-[1.2] [font-variant-numeric:tabular-nums]">
          {value}
        </div>
        <p className="text-[10px] max-[1020px]:text-[9px] text-[#939598] max-[540px]:leading-[1.6]">
          {detail}
        </p>
      </div>
    </div>
  );
}

function QueueRows({ items }: { items: MediaItem[] }) {
  return (
    <div>
      {items.map((item, index) => (
        <div
          className="flex items-center gap-3 py-[15px] px-5 border-b border-[#28292e] last:border-0"
          key={`${item.id}-${index}`}
        >
          <span className={`${studioCls.mono} text-[10px] text-[#939598]`}>
            {String(index + 1).padStart(2, "0")}
          </span>
          <span className={studioCls.mediaThumb}>
            <Film size={19} />
          </span>
          <div className="flex-1 min-w-0">
            <strong className="text-[11px] font-medium block truncate">
              {item.title}
            </strong>
            <span className="block text-[#939598] text-[10px] mt-1">
              {item.width} × {item.height} · Video
            </span>
          </div>
          <span className={`${studioCls.mono} text-[10px] text-[#adbdaf]`}>
            {duration(item.durationSeconds)}
          </span>
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="py-[70px] px-[25px] max-[540px]:py-12 max-[540px]:px-5 flex flex-col items-center text-center">
      <span className="bg-[#232429] text-[#939598] size-[62px] rounded-lg inline-grid place-items-center shrink-0 mb-[22px]">
        {icon}
      </span>
      <h3 className="text-[17px] min-[541px]:text-[19px] font-medium tracking-[-0.4px] max-[540px]:leading-[1.5]">
        {title}
      </h3>
      <p className="text-[#939598] text-[11px] leading-[1.8] max-w-[340px] mt-2.5 mb-[22px]">
        {description}
      </p>
      {action}
    </div>
  );
}

function MediaLibrary({
  items,
  busy,
  disabled,
  deleteDisabled,
  onImport,
  onAdd,
  onDelete,
}: {
  items: MediaItem[];
  busy: boolean;
  disabled: boolean;
  deleteDisabled: boolean;
  onImport: () => void;
  onAdd: (item: MediaItem) => void;
  onDelete: (item: MediaItem) => void;
}) {
  const [search, setSearch] = useState("");
  const shown = items.filter((item) =>
    item.title.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className={studioCls.panel}>
      <div className={`${studioCls.panelHeadingBordered} p-[22px] max-[540px]:p-[17px] max-[540px]:flex-wrap`}>
        <div className={studioCls.sectionTitle}>
          <h2>
            All media <Badge variant="secondary">{items.length}</Badge>
          </h2>
          <span>Local files · originals are never modified</span>
        </div>
        <div className="flex items-center relative w-[220px] max-[540px]:w-full">
          <Search size={15} className="absolute left-2.5 text-[#939598]" />
          <Input
            aria-label="Search media"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a program…"
            className="pl-[33px] text-[11px] h-[33px]"
          />
        </div>
      </div>
      {items.length ? (
        <>
          {shown.length ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px] [&_th]:text-left [&_th]:text-[#939598] [&_th]:text-[9px] [&_th]:tracking-[1px] [&_th]:font-normal [&_th]:py-[15px] [&_th]:px-[18px] [&_td]:py-[17px] [&_td]:px-[18px] [&_td]:border-t [&_td]:border-[#292a2f] [&_td:first-child]:max-w-[310px] [&_td:first-child]:min-w-[200px]">
                <thead>
                  <tr>
                    <th>PROGRAM</th>
                    <th>DURATION</th>
                    <th>FORMAT</th>
                    <th>SIZE</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={studioCls.mediaThumb}>
                            <Film size={20} />
                          </span>
                          <div className="min-w-0">
                            <strong className="block font-medium text-[11px] truncate">
                              {item.title}
                            </strong>
                            <small
                              className="block text-[#939598] text-[10px] mt-[5px] truncate max-w-[260px]"
                              title={item.path}
                            >
                              {item.path}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td className={studioCls.mono}>{duration(item.durationSeconds)}</td>
                      <td>
                        {item.width} × {item.height}
                      </td>
                      <td className={studioCls.muted}>{bytes(item.sizeBytes)}</td>
                      <td>
                        <div className="flex items-center gap-[5px] justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            className={studioCls.outlineBtn}
                            disabled={busy || disabled}
                            onClick={() => onAdd(item)}
                          >
                            <Plus size={14} /> Queue
                          </Button>
                          <button
                            disabled={busy || disabled || deleteDisabled}
                            className={studioCls.iconBtn}
                            aria-label={`Remove ${item.title} from library`}
                            onClick={() => onDelete(item)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Search size={24} />}
              title="No matching programs"
              description="Try a different name to find your video."
            />
          )}
        </>
      ) : (
        <EmptyState
          icon={<FolderOpen size={30} />}
          title="Good television starts with a story."
          description="Add your first video to the library. Then build a running order and let your channel play."
          action={
            <Button disabled={busy} onClick={onImport}>
              <Plus size={16} /> Import your first video
            </Button>
          }
        />
      )}
      <div className="flex items-center flex-wrap gap-[7px] py-[13px] px-5 max-[540px]:py-3 max-[540px]:px-4 border-t border-[#2c2d32] text-[#939598] text-[9px] min-[541px]:text-[10px]">
        <HardDrive size={14} />
        Files stay on this computer. Keep source files available while
        broadcasting.
      </div>
    </section>
  );
}

function ImportForm({
  busy,
  webMode,
  onBrowse,
  onImport,
  onUpload,
}: {
  busy: boolean;
  webMode: boolean;
  onBrowse: () => Promise<string | null>;
  onImport: (path: string) => Promise<void>;
  onUpload: (file: File) => Promise<void>;
}) {
  const [path, setPath] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"file" | "path">(webMode ? "file" : "path");
  const [browsing, setBrowsing] = useState(false);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "file" && file) {
      await onUpload(file);
    } else if (mode === "path") {
      let cleanPath = path.trim();
      if (
        (cleanPath.startsWith('"') && cleanPath.endsWith('"')) ||
        (cleanPath.startsWith("'") && cleanPath.endsWith("'"))
      ) {
        cleanPath = cleanPath.slice(1, -1).trim();
      }
      if (cleanPath) {
        await onImport(cleanPath);
      }
    }
  }
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="grid gap-3 mt-[9px] [&>label]:text-[#f4f4f5] [&>label]:block [&>label]:text-[11px] [&>label]:font-medium [&>label]:-mb-[3px]"
    >
      {webMode && (
        <div className="flex gap-[9px] mb-[7px]">
          <Button
            type="button"
            variant={mode === "file" ? "default" : "outline"}
            className={mode === "file" ? "" : studioCls.outlineBtn}
            aria-pressed={mode === "file"}
            onClick={() => setMode("file")}
            disabled={busy}
          >
            Upload a video
          </Button>
          <Button
            type="button"
            variant={mode === "path" ? "default" : "outline"}
            className={mode === "path" ? "" : studioCls.outlineBtn}
            aria-pressed={mode === "path"}
            onClick={() => setMode("path")}
            disabled={busy}
          >
            Mounted file
          </Button>
        </div>
      )}
      {mode === "file" ? (
        <>
          <label htmlFor="media-upload">Choose a video</label>
          <Input
            id="media-upload"
            type="file"
            accept="video/*,.mkv,.ts,.m4v"
            required
            disabled={busy}
            className="h-auto min-h-10 p-[9px] whitespace-normal"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          <p className={studioCls.formHint}>
            Up to 2 GiB. The video is copied to persistent storage on the
            broadcast computer.
            {file ? ` Selected: ${file.name} · ${bytes(file.size)}` : ""}
          </p>
        </>
      ) : (
        <>
          <label htmlFor="media-path">
            {webMode
              ? "Path inside the container"
              : "Video file on this computer"}
          </label>
          <div className="flex gap-2 max-[540px]:flex-wrap">
            <Input
              id="media-path"
              value={path}
              onChange={(event) => setPath(event.target.value)}
              placeholder={
                webMode ? "/media/my-program.mp4" : "C:\\Videos\\my-program.mp4"
              }
              required
              disabled={busy}
              className="min-w-0 flex-1 max-[540px]:basis-full h-9 text-[11px]"
            />
            {isTauri() && (
              <Button
                type="button"
                variant="outline"
                className={studioCls.outlineBtn}
                disabled={busy || browsing}
                onClick={async () => {
                  setBrowsing(true);
                  try {
                    const selected = await onBrowse();
                    if (selected) setPath(selected);
                  } finally {
                    setBrowsing(false);
                  }
                }}
              >
                {browsing ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <FolderOpen size={16} />
                )}
                Browse
              </Button>
            )}
          </div>
          <p className={studioCls.formHint}>
            {webMode
              ? "Place videos in the project’s media folder, then enter their /media/ path here."
              : "Use an absolute local file path. FFprobe checks the video before adding it."}
          </p>
        </>
      )}
      <div className="flex items-start gap-[11px] rounded-[5px] bg-[#222328] p-3.5 text-[#a1a1aa] mt-0.5 mb-3 [&>svg]:shrink-0 [&>svg]:mt-0.5 [&_p]:text-[11px] [&_p]:text-[#b4b6ba] [&_p]:leading-[1.8]">
        <Film size={18} />
        <p>
          Programs are prepared for a consistent stream when you start playout.
          Longer lineups can take time to prepare.
        </p>
      </div>
      <Button
        type="submit"
        disabled={(mode === "file" ? !file : !path.trim()) || busy}
      >
        {busy ? (
          <Loader2 size={16} className="animate-spin" />
        ) : (
          <ArrowDownToLine size={16} />
        )}
        {busy
          ? mode === "file"
            ? "Uploading & checking…"
            : "Checking video…"
          : "Add to media library"}
      </Button>
    </form>
  );
}

function StartForm({
  queueLength,
  busy,
  missingTools,
  onStart,
}: {
  queueLength: number;
  busy: boolean;
  missingTools: boolean;
  onStart: (source: "test" | "queue") => void;
}) {
  const [source, setSource] = useState<"test" | "queue">(
    queueLength ? "queue" : "test",
  );
  const choiceCls = (chosen: boolean) =>
    `grid grid-cols-[26px_1fr_18px] text-left items-center gap-y-[7px] gap-x-3 max-[540px]:gap-y-1.5 max-[540px]:gap-x-[9px] border py-[18px] px-[15px] max-[540px]:py-3.5 max-[540px]:px-[11px] rounded-md text-[#e4e4e7] cursor-pointer [&>svg:first-child]:row-span-2 [&_strong]:text-xs [&_strong]:font-medium [&>span]:col-start-2 [&>span]:text-[10px] min-[541px]:[&>span]:text-[11px] [&>span]:text-[#939598] max-[540px]:[&>span]:leading-[1.7] [&>svg:last-child:not(:first-child)]:row-span-2 [&>svg:last-child:not(:first-child)]:col-start-3 ${
      chosen
        ? "bg-[#ed1c24]/12 border-[#ed1c24]"
        : "border-[#383940] bg-[#16171a]"
    }`;

  return (
    <div className="grid gap-3 mt-[9px]">
      <div className="grid gap-3">
        <button
          className={choiceCls(source === "queue")}
          onClick={() => setSource("queue")}
          disabled={!queueLength || busy}
        >
          <ListVideo size={22} />
          <strong>Play your queue</strong>
          <span>
            {queueLength} {queueLength === 1 ? "program" : "programs"} in the
            saved running order
          </span>
          {source === "queue" && <CheckCircle2 size={16} />}
        </button>
        <button
          className={choiceCls(source === "test")}
          onClick={() => setSource("test")}
          disabled={busy}
        >
          <MonitorPlay size={22} />
          <strong>Send a test signal</strong>
          <span>Color bars and a quiet test tone</span>
          {source === "test" && <CheckCircle2 size={16} />}
        </button>
      </div>
      {missingTools && (
        <p className={studioCls.formError}>
          Install FFmpeg and MediaMTX in Stream setup before starting.
        </p>
      )}
      <p className={studioCls.formHint}>
        Keep this computer awake and connected. Viewers use your internet upload
        bandwidth.
      </p>
      <Button
        disabled={busy || missingTools || (source === "queue" && !queueLength)}
        onClick={() => onStart(source)}
      >
        {busy ? (
          <Loader2 size={16} className="animate-spin" />
        ) : (
          <Radio size={16} />
        )}
        Start broadcast
      </Button>
    </div>
  );
}

function StreamSetup({
  copy,
  onSettings,
  onTest,
  connected,
}: {
  copy: (value: string) => Promise<void>;
  onSettings: () => void;
  onTest: () => void;
  connected: boolean;
}) {
  const { settings, diagnostics, status, refresh } = useStudio();
  const [upload, setUpload] = useState(20);
  const toolsReady =
    !!diagnostics &&
    diagnostics.ffmpeg.available &&
    diagnostics.ffprobe.available &&
    diagnostics.mediamtx.available;
  const localUrl = status?.hlsUrl || "http://localhost:8888/live/index.m3u8";
  const publicUrl = status?.publicUrl || "";
  const setupStepCls =
    "py-[22px] pb-[26px] flex gap-[18px] max-[540px]:gap-2.5 not-last:border-b not-last:border-[#2c2d32] [&>div]:flex-1 [&>div]:min-w-0 [&_h3]:text-xs min-[541px]:[&_h3]:text-[13px] [&_h3]:font-medium [&_h3]:mt-1 [&_h3]:mb-[9px] min-[541px]:[&_h3]:mt-1.5 [&_p]:text-[#939598] [&_p]:text-[11px] [&_p]:leading-[1.8]";
  const stepNumCls =
    "size-[30px] max-[540px]:size-[25px] shrink-0 bg-[#2c2d32] text-[#d4d4d8] border border-[#383940] rounded-full grid place-items-center text-[9px] min-[541px]:text-[10px]";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_290px] max-[1200px]:grid-cols-[minmax(0,1fr)_250px] max-[1020px]:grid-cols-1 gap-[23px] items-start">
      <div>
        <section className={studioCls.panel}>
          <div className={studioCls.panelHeading}>
            <div className={studioCls.sectionTitle}>
              <h2>A short path to your first signal</h2>
              <span>Everything runs on this computer</span>
            </div>
            <Signal size={19} />
          </div>
          <div className="pt-2 px-[23px] pb-[5px] max-[540px]:py-0 max-[540px]:px-[15px]">
            <div className={setupStepCls}>
              <span className={stepNumCls}>01</span>
              <div>
                <h3>
                  {toolsReady
                    ? "Your streaming runtime is ready"
                    : "Install the streaming tools"}
                </h3>
                <p>
                  {diagnostics?.webMode
                    ? "Docker includes FFmpeg, FFprobe, and MediaMTX. Your library, uploads, and prepared videos stay in the persistent data volume. To start the app from its project folder:"
                    : toolsReady
                      ? "FFmpeg, FFprobe and MediaMTX are available. Open Broadcast & license to sign in with your account, then start a local test signal."
                      : "The Windows installer includes all three media tools. Run the installer again to replace missing files. For a source build, use the command below."}
                </p>
                {(!toolsReady || diagnostics?.webMode) && (
                  <CodeCopy
                    value={
                      diagnostics?.webMode
                        ? "docker compose up -d --build"
                        : isTauri() && diagnostics?.setupScript
                          ? `powershell -NoProfile -ExecutionPolicy Bypass -File '${diagnostics.setupScript.replaceAll("'", "''")}'`
                          : "npm run setup:windows"
                    }
                    copy={copy}
                  />
                )}
                <div className="flex items-center gap-3 my-3 flex-wrap">
                  {(["ffmpeg", "ffprobe", "mediamtx"] as const).map((tool) => (
                    <span
                      key={tool}
                      className={`flex gap-[5px] items-center text-[10px] ${
                        diagnostics?.[tool].available
                          ? "text-[#e4e4e7]"
                          : "text-[#939598]"
                      }`}
                    >
                      {diagnostics?.[tool].available ? (
                        <CheckCircle2 size={13} />
                      ) : (
                        <span className={statusDotCls(false)} />
                      )}
                      {tool === "mediamtx"
                        ? "MediaMTX"
                        : tool === "ffprobe"
                          ? "FFprobe"
                          : "FFmpeg"}
                    </span>
                  ))}
                  <button
                    className={`${studioCls.textLink} ml-auto !text-[10px]`}
                    onClick={() => void refresh()}
                  >
                    <RefreshCw size={12} /> Recheck
                  </button>
                </div>
                <p className={`${studioCls.formHint} !text-[10px]`}>
                  {diagnostics?.webMode
                    ? "Add existing files to the mounted media folder, or upload videos through Import media. Controls are available only on the Docker host."
                    : toolsReady
                      ? "Your engine keeps broadcasting when you close the dashboard. Keep this laptop awake and connected to the network."
                      : "See the Windows guide in the installation’s runtime/docs folder for repair instructions."}
                </p>
              </div>
            </div>
            <div className={setupStepCls}>
              <span className={stepNumCls}>02</span>
              <div>
                <h3>Check the signal locally</h3>
                <p>
                  Start a test signal, then open your local viewer page. Another
                  device on your network can use this computer’s LAN IP instead
                  of localhost.
                </p>
                <CodeCopy value={localUrl} copy={copy} />
                <Button
                  variant="outline"
                  size="sm"
                  className={studioCls.outlineBtn}
                  disabled={
                    !connected ||
                    status?.state === "live" ||
                    status?.state === "starting"
                  }
                  onClick={onTest}
                >
                  <MonitorPlay size={14} /> Start a test signal
                </Button>
              </div>
            </div>
            <div className={setupStepCls}>
              <span className={stepNumCls}>03</span>
              <div>
                <h3>Direct viewer access</h3>
                <p>
                  {diagnostics?.webMode
                    ? "Docker publishes the HLS viewer on TCP 8888. Allow that port in this computer’s firewall, then forward it from the router to this computer. Keep management port 8080 private."
                    : "Allow inbound TCP 8888 in Windows Firewall, then forward that port from your router to this computer."}{" "}
                  Set your public viewer address in channel settings.
                </p>
                <button className={studioCls.textLink} onClick={onSettings}>
                  Set public address <ArrowRight size={14} />
                </button>
                <div className="flex items-start gap-[11px] rounded-[5px] bg-[#222328] p-3.5 mt-5 text-[#a1a1aa] [&>svg]:shrink-0 [&>svg]:mt-0.5 [&_p]:!text-[11px]">
                  <Globe2 size={17} />
                  <p>
                    Direct access needs a public IPv4 address or reachable IPv6.
                    If your ISP uses CGNAT, ask them for a public address. Port
                    forwarding alone cannot bypass it.
                  </p>
                </div>
              </div>
            </div>
            {diagnostics?.webMode && (
              <div className={setupStepCls}>
                <span className={stepNumCls}>04</span>
                <div>
                  <h3>Or connect your domain with Cloudflare Tunnel</h3>
                  <p>
                    Create a remotely managed Cloudflared tunnel in Cloudflare.
                    Copy .env.example to .env in this project and enter its
                    token privately as CLOUDFLARE_TUNNEL_TOKEN. Add your public
                    hostname with HTTP service <code>studio:8888</code>, then
                    start the connector:
                  </p>
                  <CodeCopy
                    value="docker compose -f compose.yaml -f compose.cloudflare.yaml up -d --wait"
                    copy={copy}
                  />
                  <p>
                    Use <code>https://your-domain/live/</code> for the player.
                    Set the public viewer address to{" "}
                    <code>https://your-domain</code>. The tunnel needs no
                    inbound router forwarding; keep operator port 8080 private.
                  </p>
                  <p className={`${studioCls.formHint} !text-[10px]`}>
                    Cloudflare requires a suitable paid service for public video
                    on standard plans. This is not unlimited free IPTV hosting.{" "}
                    <a
                      className={studioCls.textLink}
                      href="https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/#large-file-and-streaming-traffic-through-tunnel"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Read Cloudflare’s video limitation{" "}
                      <ExternalLink size={12} />
                    </a>
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
        <section className={`${studioCls.panel} mt-[23px]`}>
          <div className={studioCls.panelHeading}>
            <h2>Your viewer link</h2>
            <Badge variant="outline">HLS</Badge>
          </div>
          <div className="px-[22px] pb-[23px] max-[540px]:px-4 max-[540px]:pb-[18px] [&_>p]:text-[#939598] [&_>p]:text-[11px] [&_>p]:leading-[1.8]">
            <p>
              Paste this into an IPTV player or a website player that supports
              HLS.
            </p>
            {publicUrl ? (
              <CodeCopy value={publicUrl} copy={copy} />
            ) : (
              <div className="py-[18px] flex max-[540px]:flex-wrap gap-3 items-center text-[#a1a1aa] text-[11px] [&>svg]:shrink-0 [&>span]:flex-1 [&>span]:leading-[1.7]">
                <Globe2 size={18} />
                <span>
                  Add your public viewer address in Settings to create the
                  internet viewer link.
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className={studioCls.outlineBtn}
                  onClick={onSettings}
                >
                  Settings <ArrowRight size={13} />
                </Button>
              </div>
            )}
            <p className={`${studioCls.formHint} !text-[10px]`}>
              For browser viewing, open the same URL without{" "}
              <code>index.m3u8</code>. For an HTTPS website, serve the channel
              over HTTPS through a reverse proxy or the configured Cloudflare
              Tunnel.
            </p>
          </div>
        </section>
      </div>
      <div className="max-[1020px]:grid max-[1020px]:grid-cols-2 max-[1020px]:gap-[25px] max-[540px]:grid-cols-1 max-[540px]:gap-0">
        <section className="py-[25px] px-[23px] max-[1020px]:p-[22px] border border-[#383940] rounded-lg bg-[#1c1d21]">
          <span className="size-[43px] mb-5 inline-grid place-items-center bg-[#ed1c24]/13 text-[#ed1c24] rounded-full">
            <Wifi size={22} />
          </span>
          <h2 className="text-[21px] leading-[1.3] font-medium tracking-[-0.8px]">
            Know your bandwidth.
          </h2>
          <p className="text-[11px] text-[#a1a1aa] leading-[1.8] mt-[13px] mb-6">
            Every viewer uses a separate share of your upload connection.
          </p>
          <label
            htmlFor="upload-speed"
            className="text-[11px] text-[#e4e4e7] block mb-2.5"
          >
            Available upload speed
          </label>
          <div className="relative">
            <Input
              id="upload-speed"
              type="number"
              min="1"
              max="10000"
              value={upload}
              className="pr-[55px] h-[38px] bg-[#1c1d21] border-[#3d3e44]"
              onChange={(event) => setUpload(Number(event.target.value))}
            />
            <span className="absolute right-3 top-3 text-[11px] text-[#a1a1aa] pointer-events-none">
              Mbps
            </span>
          </div>
          <div className="py-[25px] border-b border-[#383940]">
            <strong className="block text-[43px] text-white font-normal tracking-[-2px] mb-[5px]">
              ~{viewerCapacity(upload, settings?.bitrateKbps || 4000)}
            </strong>
            <span className="text-[#a1a1aa] text-[11px]">
              simultaneous viewers
            </span>
          </div>
          <p className={`${studioCls.formHint} !text-[10px] mt-[17px]`}>
            Estimate at {((settings?.bitrateKbps || 4000) / 1000).toFixed(1)}{" "}
            Mbps video + 128 Kbps audio, with 30% upload headroom and 10%
            transport allowance. Actual capacity depends on your computer and
            connection.
          </p>
        </section>
        <section className="py-[26px] px-[9px] max-[1020px]:pt-[22px] max-[540px]:pt-[25px] max-[540px]:px-2.5 max-[540px]:pb-0 text-[#939598]">
          <HardDrive size={19} />
          <h3 className="text-[#e4e4e7] text-xs font-medium my-3">
            Your computer is the station.
          </h3>
          <ul className="m-0 pl-4 leading-[2.3] text-[11px] list-disc">
            <li>Keep it powered on and prevent sleep.</li>
            <li>Prefer wired Ethernet for steady upload.</li>
            <li>Only expose the HLS viewer port.</li>
            <li>Control and publishing stay local.</li>
          </ul>
          <p className="text-[11px] leading-[1.8] mt-4 pt-[17px] border-t border-[#2c2d32]">
            There is no built-in viewer authentication. Treat a public stream as
            publicly accessible.
          </p>
        </section>
      </div>
    </div>
  );
}

function CodeCopy({
  value,
  copy,
}: {
  value: string;
  copy: (value: string) => Promise<void>;
}) {
  return (
    <div className="flex items-center justify-between gap-2 py-[9px] pr-2.5 pl-3.5 max-[540px]:pl-2.5 bg-[#101012] border border-[#33343a] rounded-[5px] my-[15px]">
      <code className="text-[10px] min-[541px]:text-[11px] text-[#f4f4f5] [overflow-wrap:anywhere]">
        {value}
      </code>
      <button
        className={studioCls.iconBtn}
        aria-label={`Copy ${value}`}
        onClick={() => void copy(value)}
      >
        <Copy size={15} />
      </button>
    </div>
  );
}

function ChannelSettings({
  settings,
  disabled,
  onSave,
}: {
  settings: Settings | null;
  disabled: boolean;
  onSave: (settings: Settings) => void;
}) {
  if (!settings)
    return (
      <section className={studioCls.panel}>
        <EmptyState
          icon={<Settings2 size={27} />}
          title="Waiting for your local engine"
          description="Connect the broadcast service to load your saved channel settings."
        />
      </section>
    );
  return (
    <SettingsForm
      key={JSON.stringify(settings)}
      settings={settings}
      disabled={disabled}
      onSave={onSave}
    />
  );
}

function SettingsForm({
  settings,
  disabled,
  onSave,
}: {
  settings: Settings;
  disabled: boolean;
  onSave: (settings: Settings) => void;
}) {
  const [draft, setDraft] = useState(settings);
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(draft);
  }
  return (
    <form className={`${studioCls.panel} max-w-[900px]`} onSubmit={submit}>
      <div className={studioCls.panelHeading}>
        <div className={studioCls.sectionTitle}>
          <h2>Channel identity & output</h2>
          <span>Saved to your local database</span>
        </div>
        <Settings2 size={19} />
      </div>
      <div className="pt-2 px-[25px] pb-[25px] max-[540px]:px-[17px]">
        <div className={studioCls.formField}>
          <label htmlFor="channel-name">Channel name</label>
          <Input
            id="channel-name"
            value={draft.channelName}
            maxLength={80}
            required
            disabled={disabled}
            onChange={(event) =>
              setDraft({ ...draft, channelName: event.target.value })
            }
          />
          <p>The name you see throughout the studio.</p>
        </div>
        <div className="grid grid-cols-2 max-[1020px]:grid-cols-1 gap-[25px] max-[1020px]:gap-0">
          <div className={studioCls.formField}>
            <label htmlFor="bitrate">Video bitrate · Kbps</label>
            <Input
              id="bitrate"
              type="number"
              min="500"
              max="20000"
              step="100"
              value={draft.bitrateKbps}
              required
              disabled={disabled}
              onChange={(event) =>
                setDraft({ ...draft, bitrateKbps: Number(event.target.value) })
              }
            />
            <p>A lower bitrate leaves room for more viewers.</p>
          </div>
          <div className={studioCls.formField}>
            <label htmlFor="public-host">Public viewer address</label>
            <Input
              id="public-host"
              value={draft.publicHost}
              placeholder="https://tv.example.com"
              disabled={disabled}
              onChange={(event) =>
                setDraft({ ...draft, publicHost: event.target.value })
              }
            />
            <p>
              For Cloudflare Tunnel, use https://tv.example.com without a path
              or port. For direct HLS, enter a hostname or IP only.
            </p>
          </div>
        </div>
        <div className="flex justify-between items-center max-[540px]:gap-[15px] max-[540px]:[&>div]:flex-1 border-t border-[#2c2d32] mt-4 pt-[26px] [&_label]:text-xs [&_p]:text-[11px] [&_p]:text-[#939598] [&_p]:mt-2 [&_p]:leading-[1.8]">
          <div>
            <label htmlFor="loop-queue">Loop the playout queue</label>
            <p>Start from the first program after the last one ends.</p>
          </div>
          <Switch
            id="loop-queue"
            checked={draft.loopQueue}
            disabled={disabled}
            onCheckedChange={(checked) =>
              setDraft({ ...draft, loopQueue: checked })
            }
          />
        </div>
        <div className="flex items-start gap-[11px] rounded-[5px] bg-[#222328] p-3.5 mt-5 text-[#a1a1aa] [&>svg]:shrink-0 [&>svg]:mt-0.5 [&_p]:text-[11px] [&_p]:text-[#a1a1aa] [&_p]:leading-[1.9]">
          <HardDrive size={18} />
          <p>
            The engine prepares media into a consistent broadcast format.
            Settings and queue changes apply to the next broadcast; stop playout
            before editing.
          </p>
        </div>
      </div>
      <div className="py-[18px] px-[25px] max-[540px]:p-[17px] max-[540px]:flex-wrap max-[540px]:gap-[13px] border-t border-[#2c2d32] flex items-center justify-between gap-5 text-[#939598] text-[11px]">
        <span>
          HLS :8888 <span className={studioCls.footerSep}>·</span> Local publish
          :8554
        </span>
        <Button type="submit" disabled={disabled}>
          <Check size={16} /> Save settings
        </Button>
      </div>
    </form>
  );
}
