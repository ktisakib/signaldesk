import { version } from "../../package.json";
import { useEffect } from "react";
import { isTauri } from "@/lib/api";
import {
  Download,
  Loader2,
  RefreshCw,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { studioCls } from "@/lib/studio-ui";
import { useStudio } from "@/lib/store";
import { useUpdater } from "@/lib/updater";

export default function AppUpdateBanner() {
  const { update, installing, statusMessage, error, install } = useUpdater();
  const status = useStudio((s) => s.status);
  const active = status?.state === "live" || status?.state === "starting";

  useEffect(() => {
    if (!isTauri()) return;
    void useUpdater.getState().check(false);
    const timer = setInterval(() => {
      void useUpdater.getState().check(false);
    }, 4 * 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  if (!isTauri() || (!update && !installing && !error)) return null;

  return (
    <div
      className="flex items-center justify-between gap-4 flex-wrap py-3 px-5 mb-5 bg-[#ed1c24]/10 border border-[#ed1c24]/35 rounded-[10px]"
      role="status"
    >
      <div className="flex items-center gap-3">
        <Sparkles size={16} className="text-[#ff6b70] shrink-0" />
        <div>
          <strong className="text-[13px] block">
            {installing
              ? "Installing update…"
              : update
                ? `PRESSmoS v${update.version} is ready to install`
                : "Update notice"}
          </strong>
          {statusMessage && (
            <p className="text-[11px] text-[#939598] mt-0.5">{statusMessage}</p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        {update && (
          <Button
            size="sm"
            disabled={installing || active}
            onClick={() => void install()}
          >
            {installing ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Applying…</span>
              </>
            ) : (
              <>
                <Download size={14} />
                <span>Install & Restart</span>
              </>
            )}
          </Button>
        )}
        {update && active && (
          <small className="text-[11px] text-[#fbbf24]">
            Stop broadcast to install
          </small>
        )}
      </div>
    </div>
  );
}

export function TopbarUpdateAction() {
  const { update, checking, installing, check, install } = useUpdater();
  const status = useStudio((s) => s.status);
  const active = status?.state === "live" || status?.state === "starting";

  if (!isTauri()) return null;

  if (update) {
    return (
      <Button
        variant="default"
        size="sm"
        className="h-7 text-[11px] gap-1.5 px-2.5 rounded-md bg-[#ed1c24]/22 border border-[#ed1c24]/45 text-[#ff6b70] hover:bg-[#ed1c24]/30 animate-pulse"
        disabled={installing || active}
        onClick={() => void install()}
        title={`Install PRESSmoS v${update.version}`}
      >
        {installing ? (
          <Loader2 size={13} className="animate-spin" />
        ) : (
          <Sparkles size={13} />
        )}
        <span>Update to v{update.version}</span>
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className={`h-7 text-[11px] gap-1.5 px-2.5 rounded-md ${studioCls.outlineBtn}`}
      disabled={checking || installing}
      onClick={() => void check(true)}
      title="Check for application updates"
    >
      <RefreshCw size={13} className={checking ? "animate-spin" : ""} />
      <span>{checking ? "Checking…" : "Check for updates"}</span>
    </Button>
  );
}

export function SettingsUpdateCard() {
  const {
    update,
    checking,
    installing,
    statusMessage,
    error,
    lastChecked,
    check,
    install,
  } = useUpdater();
  const status = useStudio((s) => s.status);
  const active = status?.state === "live" || status?.state === "starting";

  if (!isTauri()) return null;

  return (
    <section className={`${studioCls.panel} max-w-[900px] mt-6`}>
      <div className={studioCls.panelHeading}>
        <div className={studioCls.sectionTitle}>
          <h2>Application & software updates</h2>
          <span>Desktop broadcast application</span>
        </div>
        <Sparkles size={19} />
      </div>
      <div className="px-[17px] pb-[17px] pt-2 sm:px-[25px] sm:pb-[25px]">
        <div className="grid gap-3 pb-[18px] border-b border-[#2c2d32]">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[#939598]">Current Version</span>
            <span className="font-medium font-mono">v{version}</span>
          </div>
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[#939598]">Update Status</span>
            <span className="font-medium">
              {checking ? (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 size={13} className="animate-spin" /> Checking for latest version…
                </span>
              ) : update ? (
                <span className="inline-flex items-center gap-1.5 text-[#ed1c24]">
                  <Sparkles size={13} /> Version v{update.version} is available!
                </span>
              ) : error ? (
                <span className="inline-flex items-center gap-1.5 text-rose-400">
                  <AlertCircle size={13} /> {error}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[#d4d4d8]">
                  <CheckCircle2 size={13} className="text-[#ed1c24]" /> Up to date
                </span>
              )}
            </span>
          </div>
          {lastChecked && (
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#939598]">Last Checked</span>
              <span className="font-medium text-xs text-muted-foreground">
                {lastChecked.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          )}
          {statusMessage && (
            <p className="text-xs text-[#939598] mt-1">{statusMessage}</p>
          )}
          {update?.notes && (
            <div className="mt-2 py-2.5 px-3.5 bg-[#0c0c0e] rounded-md text-xs">
              <strong className="text-[11px] uppercase tracking-[0.05em] text-[#939598] block mb-1">
                What’s new:
              </strong>
              <p>{update.notes}</p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 flex-wrap pt-[18px]">
          <Button
            type="button"
            variant="outline"
            className={studioCls.outlineBtn}
            disabled={checking || installing}
            onClick={() => void check(true)}
          >
            <RefreshCw size={14} className={checking ? "animate-spin" : ""} />
            <span>{checking ? "Checking for updates…" : "Check for updates"}</span>
          </Button>
          {update && (
            <Button
              type="button"
              variant="default"
              disabled={installing || active}
              onClick={() => void install()}
            >
              {installing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Installing & Restarting…</span>
                </>
              ) : (
                <>
                  <Download size={14} />
                  <span>Install update v{update.version}</span>
                </>
              )}
            </Button>
          )}
          {update && active && (
            <p className={`${studioCls.formHint} text-amber-300`}>
              Stop your live broadcast before installing updates.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
