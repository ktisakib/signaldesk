import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type HlsPlayer from "hls.js";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  Shield,
  Tv,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import {
  buildM3uPlaylist,
  filterAndSortTvs,
  findHostMatchedTv,
  getBrowserPlaybackUrl,
  getCanonicalIptvUrl,
  getCustomDomainIptvUrl,
  resolvePortalBrand,
  type PlatformSettings,
  type TvFilter,
  type TvStation,
} from "@/lib/tv";

type StreamFatalState = "ok" | "capacity" | "unavailable" | "error";

interface HlsBroadcastVideoProps {
  streamUrl: string;
  active: boolean;
  mode: "theater" | "card";
  tvName: string;
  retryNonce?: number;
  onStateChange?: (state: StreamFatalState) => void;
}

function HlsBroadcastVideo({
  streamUrl,
  active,
  mode,
  tvName,
  retryNonce = 0,
  onStateChange,
}: HlsBroadcastVideoProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const [inView, setInView] = useState(mode === "theater");
  const [tapToUnmute, setTapToUnmute] = useState(false);

  useEffect(() => {
    if (mode === "theater") {
      setInView(true);
      return;
    }
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [mode]);

  useEffect(() => {
    setTapToUnmute(false);
    onStateChangeRef.current?.("ok");
    if (!active || !inView || !streamUrl || !videoRef.current) return;

    const element = videoRef.current;
    let cancelled = false;
    let player: HlsPlayer | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let networkRetries = 0;
    let mediaRecovered = false;
    const maxRetries = mode === "theater" ? 5 : 2;

    if (mode === "card") {
      element.muted = true;
    } else {
      element.muted = false;
    }

    const attemptPlay = () => {
      element.play().catch((err: unknown) => {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (mode === "theater" && !element.muted && name === "NotAllowedError") {
          element.muted = true;
          setTapToUnmute(true);
          element.play().catch(() => {});
        }
      });
    };

    async function connect() {
      const { default: Hls } = await import("hls.js");
      if (cancelled) return;

      if (Hls.isSupported()) {
        player = new Hls(
          mode === "theater"
            ? {
                lowLatencyMode: true,
                enableWorker: false,
                backBufferLength: 30,
              }
            : {
                lowLatencyMode: false,
                enableWorker: false,
                maxBufferLength: 4,
                maxMaxBufferLength: 8,
                backBufferLength: 0,
                liveSyncDurationCount: 2,
                capLevelToPlayerSize: true,
              },
        );
        player.loadSource(streamUrl);
        player.attachMedia(element);

        player.on(Hls.Events.MANIFEST_PARSED, () => {
          networkRetries = 0;
          onStateChangeRef.current?.("ok");
          attemptPlay();
        });

        player.on(Hls.Events.FRAG_LOADED, () => {
          networkRetries = 0;
          onStateChangeRef.current?.("ok");
        });

        player.on(Hls.Events.ERROR, (_, data) => {
          if (cancelled || !data.fatal) return;
          const httpCode = data.response?.code;
          if (httpCode === 429) {
            onStateChangeRef.current?.("capacity");
            player?.destroy();
            return;
          }
          if (httpCode === 403) {
            onStateChangeRef.current?.("unavailable");
            player?.destroy();
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (networkRetries < maxRetries) {
              networkRetries += 1;
              retryTimer = setTimeout(() => {
                if (!cancelled) player?.startLoad();
              }, networkRetries * 1500);
            } else {
              onStateChangeRef.current?.("error");
            }
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
            mediaRecovered = true;
            player?.recoverMediaError();
          } else {
            onStateChangeRef.current?.("error");
          }
        });
      } else if (element.canPlayType("application/vnd.apple.mpegurl")) {
        element.src = streamUrl;
        attemptPlay();
      } else {
        onStateChangeRef.current?.("error");
      }
    }

    void connect().catch(() => {
      if (!cancelled) onStateChangeRef.current?.("error");
    });

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      player?.destroy();
      element.removeAttribute("src");
      element.load();
    };
  }, [active, inView, streamUrl, mode, retryNonce]);

  return (
    <div ref={containerRef} className="w-full h-full relative">
      <video
        ref={videoRef}
        controls={mode === "theater"}
        autoPlay
        muted={mode === "card"}
        playsInline
        aria-label={`${tvName} live TV broadcast`}
        onVolumeChange={() => {
          if (videoRef.current && !videoRef.current.muted) {
            setTapToUnmute(false);
          }
        }}
      />
      {mode === "theater" && tapToUnmute && (
        <button
          type="button"
          className="tv-unmute-pill"
          onClick={() => {
            if (videoRef.current) {
              videoRef.current.muted = false;
              void videoRef.current.play().catch(() => {});
              setTapToUnmute(false);
            }
          }}
        >
          <VolumeX className="size-4 text-[#b5edce]" />
          <span>Tap to unmute audio</span>
        </button>
      )}
    </div>
  );
}

const MAX_SIMULTANEOUS_PREVIEWS = 8;

export interface TvPortalProps {
  onNotRelay?: () => void;
}

export default function TvPortal({ onNotRelay }: TvPortalProps) {
  const [stations, setStations] = useState<TvStation[]>([]);
  const [platform, setPlatform] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<TvFilter>("all");
  const [search, setSearch] = useState("");
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [livePreviews, setLivePreviews] = useState(true);
  const [hoveredTvId, setHoveredTvId] = useState<string | null>(null);
  const [selectedTvId, setSelectedTvId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("tv");
  });
  const [useCustomDomain, setUseCustomDomain] = useState(false);
  const [theaterRetry, setTheaterRetry] = useState(0);
  const [theaterState, setTheaterState] = useState<StreamFatalState>("ok");
  const [cardStates, setCardStates] = useState<Record<string, StreamFatalState>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const autoMatchedHostRef = useRef(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const hostname = typeof window !== "undefined" ? window.location.hostname : "tv.pressmos.com";

  const fetchStations = useCallback(async () => {
    try {
      const response = await fetch("/api/channels", { cache: "no-store" });
      if (response.status === 404) {
        onNotRelay?.();
        return;
      }
      if (!response.ok) {
        throw new Error(`Status ${response.status}`);
      }
      const data = (await response.json()) as { channels?: TvStation[] };
      if (Array.isArray(data.channels)) {
        setStations(data.channels);
        setLoadError("");
      }
    } catch {
      setLoadError("Unable to load the live TV directory right now.");
    } finally {
      setLoading(false);
    }
  }, [onNotRelay]);

  const fetchPlatform = useCallback(async () => {
    try {
      const response = await fetch("/api/platform", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as PlatformSettings;
        setPlatform(data);
      }
    } catch {
      // Optional metadata fallback uses window.location.origin
    }
  }, []);

  useEffect(() => {
    void fetchStations();
    void fetchPlatform();

    const stationTimer = setInterval(() => {
      void fetchStations();
    }, 4000);
    const platformTimer = setInterval(() => {
      void fetchPlatform();
    }, 30000);

    const onPopState = () => {
      const param = new URLSearchParams(window.location.search).get("tv");
      setSelectedTvId(param);
      setUseCustomDomain(false);
      setTheaterState("ok");
    };
    window.addEventListener("popstate", onPopState);

    return () => {
      clearInterval(stationTimer);
      clearInterval(platformTimer);
      window.removeEventListener("popstate", onPopState);
    };
  }, [fetchStations, fetchPlatform]);

  // If visitor opened a TV's custom domain directly, tune into that TV automatically.
  useEffect(() => {
    if (autoMatchedHostRef.current || selectedTvId || stations.length === 0) return;
    autoMatchedHostRef.current = true;
    const hostMatch = findHostMatchedTv(stations, hostname);
    if (hostMatch) {
      setSelectedTvId(hostMatch.id);
    }
  }, [stations, selectedTvId, hostname]);

  const activeStations = useMemo(
    () => filterAndSortTvs(stations, "all", ""),
    [stations],
  );
  const liveCount = useMemo(
    () => activeStations.filter((tv) => tv.online).length,
    [activeStations],
  );
  const standbyCount = activeStations.length - liveCount;
  const totalWatchers = useMemo(
    () => activeStations.reduce((sum, tv) => sum + (tv.readers || 0), 0),
    [activeStations],
  );

  const visibleStations = useMemo(
    () => filterAndSortTvs(stations, filter, search),
    [stations, filter, search],
  );

  const selectedTv = useMemo(
    () =>
      selectedTvId
        ? activeStations.find((tv) => tv.id === selectedTvId) ?? null
        : null,
    [activeStations, selectedTvId],
  );

  const sidebarStations = useMemo(
    () => filterAndSortTvs(stations, "all", sidebarSearch),
    [stations, sidebarSearch],
  );

  const otherStations = useMemo(
    () => activeStations.filter((tv) => tv.id !== selectedTv?.id),
    [activeStations, selectedTv],
  );

  const brand = useMemo(
    () => resolvePortalBrand(platform, hostname),
    [platform, hostname],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = selectedTv
      ? `${selectedTv.name} · Live TV — ${brand.title}`
      : `${brand.title} · ${brand.subtitle}`;
  }, [selectedTv, brand]);

  const selectTv = useCallback((tvId: string | null) => {
    setSelectedTvId(tvId);
    setUseCustomDomain(false);
    setTheaterState("ok");
    setTheaterRetry(0);
    if (typeof window !== "undefined") {
      const next = new URL(window.location.href);
      if (tvId) {
        next.searchParams.set("tv", tvId);
      } else {
        next.searchParams.delete("tv");
      }
      window.history.pushState({}, "", next.toString());
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const copyIptvUrl = useCallback((url: string, key: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  }, []);

  const downloadM3u = useCallback(
    (list: TvStation[], filename: string) => {
      const content = buildM3uPlaylist(list, platform, origin);
      const blob = new Blob([content], { type: "audio/x-mpegurl" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    },
    [platform, origin],
  );

  const updateCardState = useCallback((tvId: string, state: StreamFatalState) => {
    setCardStates((prev) => (prev[tvId] === state ? prev : { ...prev, [tvId]: state }));
  }, []);

  // Track which live cards are allowed to decode simultaneously to respect browser MSE caps.
  const autoPreviewIds = useMemo(() => {
    const ids = new Set<string>();
    if (!livePreviews || selectedTv) return ids;
    let count = 0;
    for (const tv of visibleStations) {
      if (tv.online && count < MAX_SIMULTANEOUS_PREVIEWS) {
        ids.add(tv.id);
        count += 1;
      }
    }
    return ids;
  }, [livePreviews, selectedTv, visibleStations]);

  const customDomainUrl = selectedTv ? getCustomDomainIptvUrl(selectedTv) : null;
  const theaterPlaybackUrl = selectedTv
    ? getBrowserPlaybackUrl(selectedTv, origin, useCustomDomain && !!customDomainUrl)
    : "";
  const theaterDisplayIptvUrl = selectedTv
    ? (useCustomDomain && customDomainUrl) || getCanonicalIptvUrl(selectedTv, platform, origin)
    : "";

  return (
    <div className="tv-portal">
      <div className="tv-shell">
        {/* Top Portal Navigation */}
        <header className="tv-topbar">
          <button
            type="button"
            className="tv-brand-link"
            onClick={() => selectTv(null)}
          >
            <div className="tv-brand-mark">
              <Tv className="size-5" />
            </div>
            <div>
              <div className="tv-brand-title">{brand.title}</div>
              <div className="tv-brand-sub">{brand.subtitle}</div>
            </div>
          </button>

          <div className="tv-search-wrap">
            <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7d72]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (selectedTv) selectTv(null);
              }}
              placeholder="Search TV..."
              aria-label="Search TV"
              className="tv-search-input"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6b7d72] hover:text-[#e8ede9]"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="tv-topbar-actions">
            <div className={`tv-live-summary ${liveCount === 0 ? "is-idle" : ""}`}>
              <span className={`tv-dot ${liveCount > 0 ? "is-live" : "is-off"}`} />
              <span>
                {liveCount} On Air · {activeStations.length} TV{activeStations.length === 1 ? "" : "s"}
              </span>
            </div>

            {selectedTv ? (
              <button
                type="button"
                className="tv-btn is-primary"
                onClick={() => selectTv(null)}
              >
                <ArrowLeft className="size-3.5" />
                <span>All TVs</span>
              </button>
            ) : (
              <button
                type="button"
                className={`tv-btn ${livePreviews ? "is-active" : ""}`}
                onClick={() => setLivePreviews((v) => !v)}
                title={livePreviews ? "Pause live TV previews in grid" : "Enable live TV previews in grid"}
              >
                {livePreviews ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                <span>{livePreviews ? "Live Wall On" : "Live Wall Off"}</span>
              </button>
            )}

            {activeStations.length > 0 && (
              <button
                type="button"
                className="tv-btn"
                onClick={() => downloadM3u(activeStations, `${brand.title}-iptv.m3u`)}
                title="Download IPTV M3U playlist for VLC or IPTV players"
              >
                <Download className="size-3.5" />
                <span>Playlist (.m3u)</span>
              </button>
            )}

            <a href="/relay/" className="tv-btn" title="Relay & TV Administration">
              <Shield className="size-3.5" />
              <span>Manage</span>
            </a>
          </div>
        </header>

        {/* Global API Warning */}
        {loadError && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#4d2626] bg-[#211212] px-4 py-3 text-xs text-[#fca5a5]">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="size-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              className="tv-btn"
              onClick={() => {
                setLoading(true);
                void fetchStations();
              }}
            >
              <RefreshCw className="size-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* VIEW 1: WATCH SELECTED TV (THEATER + LIVE TV SIDEBAR + BOTTOM TV GRID) */}
        {selectedTv ? (
          <main>
            <div className="tv-watch-header">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="tv-btn"
                  onClick={() => selectTv(null)}
                >
                  <ArrowLeft className="size-3.5" />
                  <span>All TVs</span>
                </button>
                <span className={`tv-badge ${selectedTv.online ? "is-live" : "is-off"}`}>
                  <span className={`tv-dot ${selectedTv.online ? "is-live" : "is-off"}`} />
                  {selectedTv.online ? "ON AIR" : "OFF AIR"}
                </span>
                <span className="text-sm font-semibold text-[#eef4ef]">{selectedTv.name}</span>
              </div>

              <div className="flex items-center gap-2 text-xs text-[#8ba093]">
                <Users className="size-3.5" />
                <span>
                  {selectedTv.readers} / {selectedTv.policy.maxReaders} watching
                </span>
              </div>
            </div>

            <div className="tv-watch-grid">
              {/* Main Player Column */}
              <div className="tv-theater-card">
                <div className="tv-theater-stage">
                  {selectedTv.online && theaterState === "ok" ? (
                    <HlsBroadcastVideo
                      key={`${selectedTv.id}-${theaterPlaybackUrl}-${theaterRetry}`}
                      streamUrl={theaterPlaybackUrl}
                      active={selectedTv.online}
                      mode="theater"
                      tvName={selectedTv.name}
                      retryNonce={theaterRetry}
                      onStateChange={setTheaterState}
                    />
                  ) : (
                    <div className="tv-screen-standby">
                      <div className="tv-monogram">
                        {selectedTv.name.slice(0, 2).toUpperCase()}
                      </div>
                      <h2 className="text-lg font-semibold text-[#e8ede9]">
                        {selectedTv.online
                          ? theaterState === "capacity"
                            ? "Viewer capacity reached"
                            : theaterState === "unavailable"
                              ? "Broadcast unavailable"
                              : "Signal interrupted"
                          : `${selectedTv.name} is off air`}
                      </h2>
                      <p className="max-w-md text-xs text-[#83968a] leading-relaxed">
                        {selectedTv.online
                          ? "Click reload signal to reconnect to the live IPTV stream, or open the direct stream URL in VLC."
                          : "No live broadcast is running on this TV right now. Playback will connect automatically as soon as it goes on air."}
                      </p>
                      {selectedTv.online && (
                        <button
                          type="button"
                          className="tv-btn is-primary mt-2"
                          onClick={() => {
                            setTheaterState("ok");
                            setTheaterRetry((n) => n + 1);
                          }}
                        >
                          <RefreshCw className="size-3.5" />
                          <span>Reload Signal</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Server / Source Switcher */}
                <div className="tv-server-bar">
                  <div className="tv-server-list">
                    <span className="text-xs font-medium text-[#7e9185] flex items-center gap-1.5 mr-1">
                      <Server className="size-3.5" />
                      <span>Broadcast Source:</span>
                    </span>
                    <button
                      type="button"
                      className={`tv-server-chip ${!useCustomDomain ? "active" : ""}`}
                      onClick={() => {
                        setUseCustomDomain(false);
                        setTheaterState("ok");
                        setTheaterRetry((n) => n + 1);
                      }}
                    >
                      <Radio className="size-3" />
                      <span>Server 1 · Primary IPTV</span>
                    </button>
                    {customDomainUrl && (
                      <button
                        type="button"
                        className={`tv-server-chip ${useCustomDomain ? "active" : ""}`}
                        onClick={() => {
                          setUseCustomDomain(true);
                          setTheaterState("ok");
                          setTheaterRetry((n) => n + 1);
                        }}
                      >
                        <Radio className="size-3" />
                        <span>Server 2 · {selectedTv.policy.domain}</span>
                      </button>
                    )}
                  </div>

                  {selectedTv.online && (
                    <button
                      type="button"
                      className="tv-btn"
                      onClick={() => {
                        setTheaterState("ok");
                        setTheaterRetry((n) => n + 1);
                      }}
                    >
                      <RefreshCw className="size-3.5" />
                      <span>Reload Stream</span>
                    </button>
                  )}
                </div>

                {/* TV Details & Real IPTV Endpoint */}
                <div className="tv-details-body">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="tv-monogram">
                        {selectedTv.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h1 className="tv-details-title">{selectedTv.name}</h1>
                        <div className="flex flex-wrap items-center gap-2.5 mt-1 text-xs text-[#83968a]">
                          <span className="font-mono text-[#9ecab1]">{selectedTv.id}</span>
                          <span>·</span>
                          <span>
                            {selectedTv.online
                              ? `${selectedTv.readers} watching now`
                              : "Standby"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="tv-btn"
                        onClick={() =>
                          copyIptvUrl(theaterDisplayIptvUrl, `watch-${selectedTv.id}`)
                        }
                      >
                        {copiedKey === `watch-${selectedTv.id}` ? (
                          <Check className="size-3.5 text-[#4ade80]" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                        <span>
                          {copiedKey === `watch-${selectedTv.id}`
                            ? "Copied IPTV URL"
                            : "Copy IPTV URL"}
                        </span>
                      </button>

                      <button
                        type="button"
                        className="tv-btn"
                        onClick={() =>
                          downloadM3u([selectedTv], `${selectedTv.id}.m3u`)
                        }
                      >
                        <Download className="size-3.5" />
                        <span>Save .m3u</span>
                      </button>

                      <a
                        href={theaterDisplayIptvUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="tv-btn"
                      >
                        <ExternalLink className="size-3.5" />
                        <span>Open .m3u8</span>
                      </a>
                    </div>
                  </div>

                  <div className="tv-iptv-bar mt-4">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6f8377] px-1.5">
                      IPTV URL
                    </span>
                    <span className="tv-iptv-url" title={theaterDisplayIptvUrl}>
                      {theaterDisplayIptvUrl}
                    </span>
                    <button
                      type="button"
                      className="tv-icon-btn"
                      title="Copy IPTV URL"
                      onClick={() =>
                        copyIptvUrl(theaterDisplayIptvUrl, `watch-bar-${selectedTv.id}`)
                      }
                    >
                      {copiedKey === `watch-bar-${selectedTv.id}` ? (
                        <Check className="size-3.5 text-[#4ade80]" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="tv-specs-row">
                    <span className="tv-spec-pill">
                      Viewer Capacity: {selectedTv.readers} / {selectedTv.policy.maxReaders}
                    </span>
                    <span className="tv-spec-pill">
                      Egress Limit: {selectedTv.policy.egressMbps} Mbps
                    </span>
                    <span className="tv-spec-pill">Format: HLS / IPTV (.m3u8)</span>
                    {selectedTv.policy.domain && (
                      <span className="tv-spec-pill">
                        Domain: {selectedTv.policy.domain}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Sidebar: Live TV List */}
              <aside className="tv-sidebar" aria-label="All TVs">
                <div className="tv-sidebar-head">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <h2 className="text-sm font-semibold text-[#f0f5f2] flex items-center gap-2">
                      <Tv className="size-4 text-[#b5edce]" />
                      <span>All TVs</span>
                    </h2>
                    <span className="text-[11px] font-semibold text-[#86efac]">
                      {liveCount} On Air
                    </span>
                  </div>
                  <div className="relative">
                    <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6b7d72]" />
                    <input
                      type="search"
                      value={sidebarSearch}
                      onChange={(e) => setSidebarSearch(e.target.value)}
                      placeholder="Filter TV..."
                      aria-label="Filter TV list"
                      className="tv-search-input h-8 text-xs"
                    />
                  </div>
                </div>

                <div className="tv-sidebar-list">
                  {sidebarStations.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#798b80]">
                      No matching TVs.
                    </div>
                  ) : (
                    sidebarStations.map((tv) => {
                      const isCurrent = tv.id === selectedTv.id;
                      return (
                        <button
                          key={tv.id}
                          type="button"
                          onClick={() => selectTv(tv.id)}
                          className={`tv-sidebar-item ${isCurrent ? "active" : ""}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`tv-dot ${tv.online ? "is-live" : "is-off"}`}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">
                                {tv.name}
                              </div>
                              <div className="text-[10.5px] text-[#7c9084] font-mono truncate">
                                {tv.id}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-[#8ba093]">
                            {isCurrent ? (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#b5edce]">
                                Playing
                              </span>
                            ) : tv.online ? (
                              <span>{tv.readers}</span>
                            ) : (
                              <span className="text-[#697a70]">Off</span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>
            </div>

            {/* Bottom Switcher Grid */}
            {otherStations.length > 0 && (
              <section className="tv-more-section" aria-label="More TVs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#edf4ee]">
                    More Live & Standby TVs ({otherStations.length})
                  </h2>
                  <button
                    type="button"
                    className="tv-btn"
                    onClick={() => selectTv(null)}
                  >
                    <span>Open Full TV Wall</span>
                  </button>
                </div>

                <div className="tv-compact-grid">
                  {otherStations.map((tv) => (
                    <button
                      key={tv.id}
                      type="button"
                      onClick={() => selectTv(tv.id)}
                      className="tv-compact-card"
                    >
                      <div className="tv-card-avatar">
                        {tv.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#eef4ef] truncate">
                          {tv.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[#83968a]">
                          <span
                            className={`tv-dot ${tv.online ? "is-live" : "is-off"}`}
                          />
                          <span>
                            {tv.online ? `On Air · ${tv.readers} watching` : "Standby"}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </main>
        ) : (
          /* VIEW 2: HOME PAGE — ALL SEPARATE TVs SHOWING RUNNING BROADCASTS */
          <main>
            <div className="tv-toolbar">
              <div className="tv-filter-pills" role="tablist" aria-label="Filter TVs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === "all"}
                  className={`tv-filter-pill ${filter === "all" ? "active" : ""}`}
                  onClick={() => setFilter("all")}
                >
                  <span>All TVs</span>
                  <span className="tv-filter-count">{activeStations.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === "live"}
                  className={`tv-filter-pill ${filter === "live" ? "active" : ""}`}
                  onClick={() => setFilter("live")}
                >
                  <span>On Air</span>
                  <span className="tv-filter-count">{liveCount}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filter === "standby"}
                  className={`tv-filter-pill ${filter === "standby" ? "active" : ""}`}
                  onClick={() => setFilter("standby")}
                >
                  <span>Standby</span>
                  <span className="tv-filter-count">{standbyCount}</span>
                </button>
              </div>

              <div className="tv-toolbar-hint">
                {totalWatchers > 0
                  ? `${totalWatchers} total watching · Click any TV to open full player`
                  : "Each card streams directly from its live IPTV URL · Click any TV to watch"}
              </div>
            </div>

            {loading ? (
              <div className="tv-grid">
                {[1, 2, 3].map((slot) => (
                  <div key={slot} className="tv-card animate-pulse">
                    <div className="tv-screen bg-[#0c120f]" />
                    <div className="tv-card-body">
                      <div className="h-4 w-1/2 rounded bg-[#1b251f]" />
                      <div className="h-7 w-full rounded bg-[#151e19]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : activeStations.length === 0 ? (
              <div className="tv-empty-box">
                <div className="tv-monogram mx-auto mb-4">
                  <Tv className="size-5" />
                </div>
                <h1 className="text-lg font-semibold text-[#f1f6f2]">
                  No TVs configured yet
                </h1>
                <p className="text-xs text-[#84968a] mt-2 leading-relaxed">
                  Registered live TV broadcasts from this relay appear here automatically as soon as broadcasters are added.
                </p>
                <div className="mt-5 flex justify-center gap-3">
                  <button
                    type="button"
                    className="tv-btn"
                    onClick={() => void fetchStations()}
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Refresh</span>
                  </button>
                  <a href="/relay/" className="tv-btn is-primary">
                    <Shield className="size-3.5" />
                    <span>Open Relay Admin</span>
                  </a>
                </div>
              </div>
            ) : visibleStations.length === 0 ? (
              <div className="tv-empty-box">
                <div className="tv-monogram mx-auto mb-4">
                  <WifiOff className="size-5" />
                </div>
                <h2 className="text-base font-semibold text-[#f1f6f2]">
                  No TVs match your filter
                </h2>
                <p className="text-xs text-[#84968a] mt-2">
                  Try clearing the search query or switching back to All TVs.
                </p>
                <button
                  type="button"
                  className="tv-btn is-primary mt-4"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                  }}
                >
                  <span>Show All TVs</span>
                </button>
              </div>
            ) : (
              <div className="tv-grid">
                {visibleStations.map((tv) => {
                  const canonicalUrl = getCanonicalIptvUrl(tv, platform, origin);
                  const customUrl = getCustomDomainIptvUrl(tv);
                  const displayUrl = customUrl || canonicalUrl;
                  const playbackUrl = getBrowserPlaybackUrl(tv, origin, false);
                  const shouldStreamPreview =
                    tv.online &&
                    (autoPreviewIds.has(tv.id) || (livePreviews && hoveredTvId === tv.id));
                  const cardError = cardStates[tv.id] && cardStates[tv.id] !== "ok";

                  return (
                    <article
                      key={tv.id}
                      className={`tv-card ${tv.online ? "is-live" : ""}`}
                      onMouseEnter={() => setHoveredTvId(tv.id)}
                      onMouseLeave={() =>
                        setHoveredTvId((current) => (current === tv.id ? null : current))
                      }
                    >
                      {/* Separate TV Screen */}
                      <div
                        className="tv-screen"
                        role="button"
                        tabIndex={0}
                        aria-label={`Watch ${tv.name}`}
                        onClick={() => selectTv(tv.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            selectTv(tv.id);
                          }
                        }}
                      >
                        <div className="tv-screen-badges">
                          <span className={`tv-badge ${tv.online ? "is-live" : "is-off"}`}>
                            <span className={`tv-dot ${tv.online ? "is-live" : "is-off"}`} />
                            {tv.online ? "ON AIR" : "STANDBY"}
                          </span>
                          {tv.online && (
                            <span className="tv-badge is-viewers">
                              <Users className="size-3" />
                              {tv.readers}
                            </span>
                          )}
                        </div>

                        {tv.online && shouldStreamPreview && !cardError ? (
                          <HlsBroadcastVideo
                            streamUrl={playbackUrl}
                            active={tv.online}
                            mode="card"
                            tvName={tv.name}
                            onStateChange={(state) => updateCardState(tv.id, state)}
                          />
                        ) : (
                          <div className="tv-screen-standby">
                            <div className="tv-monogram">
                              {tv.name.slice(0, 2).toUpperCase()}
                            </div>
                            <span className="text-xs font-medium text-[#c8d8cd]">
                              {tv.online
                                ? cardError
                                  ? "Live Broadcast Ready"
                                  : livePreviews
                                    ? "Hover to Preview Broadcast"
                                    : "Live Broadcast Running"
                                : "Waiting for Broadcast"}
                            </span>
                            <span className="text-[11px] text-[#73867a] font-mono">
                              {tv.path}
                            </span>
                          </div>
                        )}

                        <div className="tv-screen-hover">
                          <span className="text-[11px] text-[#cfe0d5] flex items-center gap-1.5">
                            <Volume2 className="size-3.5" />
                            <span>{tv.online ? "Watch with audio" : "Open TV"}</span>
                          </span>
                          <span className="tv-watch-cta">
                            <Play className="size-3 fill-current" />
                            <span>Watch TV</span>
                          </span>
                        </div>
                      </div>

                      {/* Separate TV Controls & IPTV URL */}
                      <div className="tv-card-body">
                        <div className="tv-card-head">
                          <div className="tv-card-identity">
                            <div className="tv-card-avatar">
                              {tv.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <h2
                                className="tv-card-title"
                                onClick={() => selectTv(tv.id)}
                              >
                                {tv.name}
                              </h2>
                              <div className="tv-card-meta">
                                <span className="font-mono">{tv.id}</span>
                                {tv.policy.domain && (
                                  <>
                                    <span>·</span>
                                    <span className="text-[#9ecab1] truncate">
                                      {tv.policy.domain}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            className={`tv-btn ${tv.online ? "is-primary" : ""}`}
                            onClick={() => selectTv(tv.id)}
                          >
                            <Play className="size-3 fill-current" />
                            <span>Watch</span>
                          </button>
                        </div>

                        <div className="tv-iptv-bar">
                          <span className="tv-iptv-url" title={displayUrl}>
                            {displayUrl}
                          </span>
                          <button
                            type="button"
                            className="tv-icon-btn"
                            title="Copy IPTV URL"
                            aria-label={`Copy IPTV URL for ${tv.name}`}
                            onClick={() => copyIptvUrl(displayUrl, `card-${tv.id}`)}
                          >
                            {copiedKey === `card-${tv.id}` ? (
                              <Check className="size-3.5 text-[#4ade80]" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </button>
                          <a
                            href={displayUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="tv-icon-btn"
                            title="Open IPTV .m3u8 stream"
                            aria-label={`Open IPTV stream for ${tv.name}`}
                          >
                            <ExternalLink className="size-3.5" />
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </main>
        )}
      </div>

      <footer className="tv-footer">
        <div className="tv-footer-inner">
          <div>
            <strong className="text-[#c5d6cb]">{brand.title}</strong>
            <span> · Live IPTV Streaming Directory · Powered by SignalDesk</span>
          </div>
          <nav className="tv-footer-links" aria-label="Portal links">
            <a
              href="/"
              onClick={(e) => {
                if (!selectedTv) return;
                e.preventDefault();
                selectTv(null);
              }}
            >
              All TVs
            </a>
            {activeStations.length > 0 && (
              <button
                type="button"
                className="bg-transparent border-0 p-0 text-inherit cursor-pointer hover:text-[#b5edce] hover:underline"
                onClick={() => downloadM3u(activeStations, `${brand.title}-iptv.m3u`)}
              >
                Download IPTV Playlist
              </button>
            )}
            <a href="/relay/">Relay Admin</a>
            <a href="/account/">Account</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
