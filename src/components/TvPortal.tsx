import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type HlsPlayer from "hls.js";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  Copy,
  Globe2,
  Layers,
  Monitor,
  Play,
  Radio,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tv,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import {
  filterAndSortTvs,
  findHostMatchedTv,
  getBrowserPlaybackUrl,
  getCustomDomainIptvUrl,
  isIpAddress,
  resolvePortalBrand,
  type TvFilter,
  type TvStation,
} from "@/lib/tv";
import { PressmosFullLogo, PressmosWordmark } from "@/components/PressmosLogo";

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
          <VolumeX className="size-4 text-[#ed1c24]" />
          <span>Tap to unmute audio</span>
        </button>
      )}
    </div>
  );
}

const MAX_SIMULTANEOUS_PREVIEWS = 8;

const PRICING_PLANS = [
  {
    name: "Starter TV",
    price: "$29",
    period: "/month",
    summary: "Everything needed to launch one dedicated live TV station.",
    featured: false,
    items: [
      "1 Dedicated Live TV",
      "Up to 100 Simultaneous Viewers",
      "Desktop Broadcast Studio Included",
      "Instant Browser & Mobile Watching",
    ],
  },
  {
    name: "Broadcast Pro",
    price: "$79",
    period: "/month",
    summary: "Designed for growing newsrooms and daily live television.",
    featured: true,
    items: [
      "Up to 3 Dedicated Live TVs",
      "Up to 500 Simultaneous Viewers",
      "Custom TV Domain Support",
      "Live Camera Switching & Lower Thirds",
    ],
  },
  {
    name: "Network",
    price: "$199",
    period: "/month",
    summary: "Built for multi-station media networks and larger audiences.",
    featured: false,
    items: [
      "Up to 10 Dedicated Live TVs",
      "High-Capacity Audience Scaling",
      "Multi-Device Broadcaster Access",
      "Priority Onboarding & Support",
    ],
  },
];

export interface TvPortalProps {
  onNotRelay?: () => void;
}

export default function TvPortal({ onNotRelay }: TvPortalProps) {
  const [stations, setStations] = useState<TvStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<TvFilter>("all");
  const [search, setSearch] = useState("");
  const [sidebarSearch, setSidebarSearch] = useState("");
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
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const autoMatchedHostRef = useRef(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const hostname = typeof window !== "undefined" ? window.location.hostname : "";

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
      setLoadError("Unable to refresh the live TV lineup right now.");
    } finally {
      setLoading(false);
    }
  }, [onNotRelay]);

  useEffect(() => {
    void fetchStations();

    const stationTimer = setInterval(() => {
      void fetchStations();
    }, 4000);

    const onPopState = () => {
      const param = new URLSearchParams(window.location.search).get("tv");
      setSelectedTvId(param);
      setUseCustomDomain(false);
      setTheaterState("ok");
    };
    window.addEventListener("popstate", onPopState);

    return () => {
      clearInterval(stationTimer);
      window.removeEventListener("popstate", onPopState);
    };
  }, [fetchStations]);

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
  const liveStations = useMemo(
    () => activeStations.filter((tv) => tv.online),
    [activeStations],
  );
  const liveCount = liveStations.length;
  const standbyCount = activeStations.length - liveCount;
  const featuredLiveTv = liveStations[0] ?? null;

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

  const brand = useMemo(() => resolvePortalBrand(hostname), [hostname]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.title = selectedTv
      ? `${selectedTv.name} · PRESSmoS TV`
      : `PRESSmoS · Live TV`;
  }, [selectedTv]);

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

  const copyText = useCallback((value: string, key: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  }, []);

  const updateCardState = useCallback((tvId: string, state: StreamFatalState) => {
    setCardStates((prev) => (prev[tvId] === state ? prev : { ...prev, [tvId]: state }));
  }, []);

  const autoPreviewIds = useMemo(() => {
    const ids = new Set<string>();
    if (selectedTv) return ids;
    let count = 0;
    for (const tv of visibleStations) {
      if (tv.online && count < MAX_SIMULTANEOUS_PREVIEWS) {
        ids.add(tv.id);
        count += 1;
      }
    }
    return ids;
  }, [selectedTv, visibleStations]);

  const customDomainUrl = selectedTv ? getCustomDomainIptvUrl(selectedTv) : null;
  const theaterPlaybackUrl = selectedTv
    ? getBrowserPlaybackUrl(selectedTv, origin, useCustomDomain && !!customDomainUrl)
    : "";

  const sharePageUrl = useMemo(() => {
    if (!selectedTv) return "";
    if (typeof window !== "undefined" && !isIpAddress(window.location.hostname)) {
      return `${window.location.origin}/?tv=${encodeURIComponent(selectedTv.id)}`;
    }
    return `/?tv=${encodeURIComponent(selectedTv.id)}`;
  }, [selectedTv]);

  return (
    <div className="tv-portal">
      {/* Top White Navigation */}
      <header className="tv-navbar">
        <div className="tv-navbar-inner">
          <button
            type="button"
            onClick={() => selectTv(null)}
            className="bg-transparent border-0 p-0 cursor-pointer text-left"
          >
            <PressmosWordmark subtitle="Powering Digital Press." />
          </button>

          {!selectedTv && (
            <nav className="tv-nav-links" aria-label="Primary navigation">
              <a href="#live-tv" className="tv-nav-link">
                Live TV
              </a>
              <a href="#features" className="tv-nav-link">
                Features
              </a>
              <a href="#how-it-works" className="tv-nav-link">
                How It Works
              </a>
              <a href="#pricing" className="tv-nav-link">
                Pricing
              </a>
            </nav>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="tv-search-wrap">
              <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#828487]" />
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
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#828487] hover:text-[#18181b]"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className={`tv-live-pill ${liveCount === 0 ? "is-idle" : ""}`}>
              <span className={`tv-dot ${liveCount > 0 ? "is-live" : "is-off"}`} />
              <span>{liveCount} On Air</span>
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
            ) : featuredLiveTv ? (
              <button
                type="button"
                className="tv-btn is-primary"
                onClick={() => selectTv(featuredLiveTv.id)}
              >
                <Play className="size-3.5 fill-current" />
                <span>Watch Live</span>
              </button>
            ) : (
              <a href="#live-tv" className="tv-btn is-primary">
                <span>Browse TVs</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Global Error Alert */}
      {loadError && (
        <div className="tv-container mt-4">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              className="tv-btn h-8 text-xs"
              onClick={() => {
                setLoading(true);
                void fetchStations();
              }}
            >
              <RefreshCw className="size-3" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      )}

      {/* WATCH SELECTED TV VIEW */}
      {selectedTv ? (
        <main className="tv-watch-wrap">
          <div className="tv-container">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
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
                <span className="text-sm font-bold text-[#18181b]">{selectedTv.name}</span>
              </div>

              {selectedTv.online && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#606161]">
                  <Users className="size-3.5 text-[#ed1c24]" />
                  <span>{selectedTv.readers} watching</span>
                </div>
              )}
            </div>

            <div className="tv-watch-grid">
              {/* Video Player */}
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
                    <div className="tv-screen-standby is-dark">
                      <div className="tv-monogram">
                        {selectedTv.name.slice(0, 2).toUpperCase()}
                      </div>
                      <h2 className="text-lg font-bold text-white">
                        {selectedTv.online
                          ? theaterState === "capacity"
                            ? "Viewer capacity reached"
                            : theaterState === "unavailable"
                              ? "Broadcast unavailable"
                              : "Signal interrupted"
                          : `${selectedTv.name} is off air`}
                      </h2>
                      <p className="max-w-md text-xs text-zinc-400 leading-relaxed">
                        {selectedTv.online
                          ? "Click reload to reconnect to the live broadcast."
                          : "No live broadcast is running right now. Playback starts automatically when this TV goes on air."}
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
                          <span>Reload</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#e4e4e7] bg-white">
                  <div className="flex items-center gap-3.5">
                    <div className="tv-card-avatar">
                      {selectedTv.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <h1 className="text-xl font-bold text-[#18181b] leading-tight">
                        {selectedTv.name}
                      </h1>
                      <p className="text-xs text-[#606161] mt-0.5">
                        {selectedTv.online
                          ? `Broadcasting live · ${selectedTv.readers} watching`
                          : "Currently on standby"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {customDomainUrl && (
                      <button
                        type="button"
                        className={`tv-btn ${useCustomDomain ? "is-primary" : ""}`}
                        onClick={() => {
                          setUseCustomDomain((v) => !v);
                          setTheaterState("ok");
                          setTheaterRetry((n) => n + 1);
                        }}
                      >
                        <Radio className="size-3.5" />
                        <span>{useCustomDomain ? "Primary Feed" : "Direct Feed"}</span>
                      </button>
                    )}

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
                        <span>Reload</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="tv-btn"
                      onClick={() => copyText(sharePageUrl, `share-${selectedTv.id}`)}
                    >
                      {copiedKey === `share-${selectedTv.id}` ? (
                        <Check className="size-3.5 text-[#ed1c24]" />
                      ) : (
                        <Share2 className="size-3.5" />
                      )}
                      <span>
                        {copiedKey === `share-${selectedTv.id}` ? "Link Copied" : "Share TV"}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Sidebar */}
              <aside className="tv-sidebar" aria-label="All TVs">
                <div className="tv-sidebar-head">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <h2 className="text-sm font-bold text-[#18181b] flex items-center gap-2">
                      <Tv className="size-4 text-[#ed1c24]" />
                      <span>All TVs</span>
                    </h2>
                    <span className="text-[11px] font-semibold text-[#ed1c24]">
                      {liveCount} On Air
                    </span>
                  </div>
                  <div className="relative">
                    <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#828487]" />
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
                    <div className="py-8 text-center text-xs text-[#606161]">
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
                            <span className="text-xs font-semibold truncate">
                              {tv.name}
                            </span>
                          </div>
                          <span className="text-[11px] shrink-0 text-[#606161]">
                            {isCurrent ? "Playing" : tv.online ? `${tv.readers}` : "Off Air"}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>
            </div>

            {otherStations.length > 0 && (
              <section className="mt-8 pt-6 border-t border-[#e4e4e7]" aria-label="More TVs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#18181b]">
                    More TVs ({otherStations.length})
                  </h2>
                  <button
                    type="button"
                    className="tv-btn h-8 text-xs"
                    onClick={() => selectTv(null)}
                  >
                    All TVs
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
                        <div className="text-xs font-bold text-[#18181b] truncate">
                          {tv.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-[#606161]">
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
          </div>
        </main>
      ) : (
        /* MAIN WHITE LANDING PAGE */
        <main>
          {/* HERO SECTION */}
          <section className="tv-hero">
            <div className="tv-container tv-hero-grid">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#fef2f2] border border-[#fecaca] text-xs font-bold text-[#ed1c24]">
                  <span className="tv-dot is-live" />
                  <span>{brand.title === "Live TV" ? "Live Digital Television" : brand.title}</span>
                </div>

                <h1 className="tv-hero-title">
                  Live Television, <span>Simplified.</span>
                </h1>

                <p className="tv-hero-sub">
                  Watch independent live TVs directly in your browser or launch your own 24/7 digital television broadcast with the Pressmos desktop studio.
                </p>

                <div className="flex flex-wrap items-center gap-3 mt-7">
                  <a href="#live-tv" className="tv-btn is-primary h-11 px-6 text-sm">
                    <Play className="size-4 fill-current" />
                    <span>Watch Live TV</span>
                  </a>
                  <a href="#pricing" className="tv-btn h-11 px-6 text-sm text-[#606161]">
                    <span>View Pricing</span>
                    <ArrowRight className="size-4" />
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-6 mt-8 pt-6 border-t border-[#e5e7eb] text-xs font-semibold text-[#606161]">
                  <span className="inline-flex items-center gap-2">
                    <Tv className="size-4 text-[#ed1c24]" />
                    <span>{activeStations.length} Listed TVs</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <Radio className="size-4 text-[#ed1c24]" />
                    <span>{liveCount} Live Right Now</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <Smartphone className="size-4 text-[#ed1c24]" />
                    <span>Watch on Any Screen</span>
                  </span>
                </div>
              </div>

              {/* Hero Visual / Featured Live Broadcast Preview */}
              <div className="tv-hero-visual">
                {featuredLiveTv ? (
                  <div>
                    <div
                      className="tv-screen rounded-xl overflow-hidden"
                      role="button"
                      tabIndex={0}
                      onClick={() => selectTv(featuredLiveTv.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          selectTv(featuredLiveTv.id);
                        }
                      }}
                    >
                      <div className="tv-screen-badges">
                        <span className="tv-badge is-live">
                          <span className="tv-dot is-live" />
                          ON AIR NOW
                        </span>
                        <span className="tv-badge is-viewers">
                          <Users className="size-3" />
                          {featuredLiveTv.readers}
                        </span>
                      </div>
                      <HlsBroadcastVideo
                        streamUrl={getBrowserPlaybackUrl(featuredLiveTv, origin, false)}
                        active={featuredLiveTv.online}
                        mode="card"
                        tvName={featuredLiveTv.name}
                      />
                      <div className="tv-screen-hover">
                        <span className="text-xs text-white flex items-center gap-1.5">
                          <Volume2 className="size-3.5" />
                          <span>Click to watch with audio</span>
                        </span>
                        <span className="tv-watch-cta">
                          <Play className="size-3 fill-current" />
                          <span>Watch TV</span>
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-4 px-1">
                      <div>
                        <div className="text-xs font-semibold text-[#ed1c24] uppercase tracking-wider">
                          Featured Live Broadcast
                        </div>
                        <div className="text-base font-bold text-[#18181b] mt-0.5">
                          {featuredLiveTv.name}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="tv-btn is-primary"
                        onClick={() => selectTv(featuredLiveTv.id)}
                      >
                        <span>Watch Now</span>
                        <ArrowRight className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#fafafa] border border-[#e4e4e7] p-8 flex flex-col items-center justify-center text-center min-h-[280px]">
                    <PressmosFullLogo className="h-28 w-auto mb-5" />
                    <p className="text-xs font-medium text-[#606161] max-w-xs leading-relaxed">
                      Modern digital television broadcasting & instant live viewing powered by PRESSmoS.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SECTION 1: LIVE TV LIST */}
          <section id="live-tv" className="tv-section">
            <div className="tv-container">
              <div className="tv-section-head">
                <div>
                  <div className="tv-section-eyebrow">Live Lineup</div>
                  <h2 className="tv-section-title">All Live & Standby TVs</h2>
                  <p className="tv-section-desc">
                    Select any TV below to watch the live broadcast full screen with audio.
                  </p>
                </div>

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
              </div>

              {loading ? (
                <div className="tv-grid">
                  {[1, 2, 3].map((slot) => (
                    <div key={slot} className="tv-card animate-pulse">
                      <div className="tv-screen bg-[#f4f4f5]" />
                      <div className="tv-card-body">
                        <div className="h-4 w-1/2 rounded bg-[#e4e4e7]" />
                        <div className="h-8 w-20 rounded bg-[#f4f4f5]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : activeStations.length === 0 ? (
                <div className="tv-empty-box">
                  <div className="tv-monogram mx-auto mb-4">
                    <Tv className="size-5" />
                  </div>
                  <h3 className="text-base font-bold text-[#18181b]">
                    No TVs are live yet
                  </h3>
                  <p className="text-xs text-[#606161] mt-2 leading-relaxed">
                    Live TV broadcasts appear here automatically as soon as broadcasters go on air.
                  </p>
                  <button
                    type="button"
                    className="tv-btn is-primary mt-5"
                    onClick={() => void fetchStations()}
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>
              ) : visibleStations.length === 0 ? (
                <div className="tv-empty-box">
                  <div className="tv-monogram mx-auto mb-4">
                    <WifiOff className="size-5" />
                  </div>
                  <h3 className="text-base font-bold text-[#18181b]">
                    No TVs match your search
                  </h3>
                  <p className="text-xs text-[#606161] mt-2">
                    Clear your filter to see every available TV.
                  </p>
                  <button
                    type="button"
                    className="tv-btn is-primary mt-4"
                    onClick={() => {
                      setFilter("all");
                      setSearch("");
                    }}
                  >
                    Show All TVs
                  </button>
                </div>
              ) : (
                <div className="tv-grid">
                  {visibleStations.map((tv) => {
                    const playbackUrl = getBrowserPlaybackUrl(tv, origin, false);
                    const shouldStreamPreview =
                      tv.online &&
                      (autoPreviewIds.has(tv.id) || hoveredTvId === tv.id);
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
                              <span className="text-xs font-semibold text-[#606161]">
                                {tv.online ? "Live Broadcast Ready" : "Currently Off Air"}
                              </span>
                            </div>
                          )}

                          <div className="tv-screen-hover">
                            <span className="text-[11px] text-white flex items-center gap-1.5">
                              <Volume2 className="size-3.5" />
                              <span>{tv.online ? "Watch with audio" : "Open TV"}</span>
                            </span>
                            <span className="tv-watch-cta">
                              <Play className="size-3 fill-current" />
                              <span>Watch TV</span>
                            </span>
                          </div>
                        </div>

                        <div className="tv-card-body">
                          <div className="tv-card-identity">
                            <div className="tv-card-avatar">
                              {tv.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <h3
                                className="tv-card-title"
                                onClick={() => selectTv(tv.id)}
                              >
                                {tv.name}
                              </h3>
                              <div className="tv-card-status">
                                <span
                                  className={`tv-dot ${tv.online ? "is-live" : "is-off"}`}
                                />
                                <span>
                                  {tv.online
                                    ? `Live now · ${tv.readers} watching`
                                    : "Standby"}
                                </span>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            className={`tv-btn h-9 px-3.5 text-xs ${tv.online ? "is-primary" : ""}`}
                            onClick={() => selectTv(tv.id)}
                          >
                            <Play className="size-3 fill-current" />
                            <span>Watch</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* SECTION 2: BENTO GRID */}
          <section id="features" className="tv-section is-tinted">
            <div className="tv-container">
              <div className="tv-section-head">
                <div>
                  <div className="tv-section-eyebrow">Platform Highlights</div>
                  <h2 className="tv-section-title">Built for Modern Digital Television</h2>
                  <p className="tv-section-desc">
                    From desktop scheduling to live camera cut-ins and instant browser playback, every piece works together cleanly.
                  </p>
                </div>
              </div>

              <div className="tv-bento-grid">
                {/* Bento Card 1 (2 cols) */}
                <div className="tv-bento-card is-span-2 is-accent">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="tv-bento-icon mb-4">
                        <Calendar className="size-5" />
                      </div>
                      <h3 className="text-lg font-bold text-[#18181b]">
                        24/7 Automated Playout & Rundowns
                      </h3>
                      <p className="text-sm text-[#606161] mt-2 max-w-lg leading-relaxed">
                        Arrange daily shows, loop playlists seamlessly, and schedule exact start times directly from the Pressmos desktop app.
                      </p>
                    </div>
                    <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#fecaca] text-[11px] font-bold text-[#ed1c24]">
                      <span className="tv-dot is-live" />
                      Continuous Air
                    </span>
                  </div>

                  {/* Visual Schedule Infographic */}
                  <div className="grid grid-cols-3 gap-2.5 pt-2">
                    {[
                      { time: "08:00", show: "Morning Desk", live: false },
                      { time: "12:00", show: "Live Newsroom", live: true },
                      { time: "20:00", show: "Evening Feature", live: false },
                    ].map((item) => (
                      <div
                        key={item.time}
                        className={`rounded-xl p-3 border ${
                          item.live
                            ? "bg-[#ed1c24] text-white border-[#ed1c24]"
                            : "bg-white text-[#18181b] border-[#e4e4e7]"
                        }`}
                      >
                        <div
                          className={`text-[11px] font-bold ${
                            item.live ? "text-red-100" : "text-[#606161]"
                          }`}
                        >
                          {item.time}
                        </div>
                        <div className="text-xs font-bold mt-1 truncate">{item.show}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Bento Card 2 */}
                <div className="tv-bento-card">
                  <div>
                    <div className="tv-bento-icon mb-4">
                      <Layers className="size-5" />
                    </div>
                    <h3 className="text-lg font-bold text-[#18181b]">
                      On-Air Broadcast Graphics
                    </h3>
                    <p className="text-sm text-[#606161] mt-2 leading-relaxed">
                      Add your station logo, breaking news tickers, and lower thirds right onto the live picture.
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#18181b] p-3 text-white relative overflow-hidden">
                    <div className="flex items-center justify-between mb-5">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#ed1c24]">
                        Live Graphic
                      </span>
                      <span className="text-[10px] font-bold text-zinc-300">PRESSmoS</span>
                    </div>
                    <div className="rounded-lg bg-white/10 backdrop-blur px-3 py-2 border-l-4 border-[#ed1c24]">
                      <div className="text-[11px] font-bold">Evening Edition</div>
                      <div className="text-[10px] text-zinc-300">Live from studio</div>
                    </div>
                  </div>
                </div>

                {/* Bento Card 3 */}
                <div className="tv-bento-card">
                  <div>
                    <div className="tv-bento-icon mb-4">
                      <Monitor className="size-5" />
                    </div>
                    <h3 className="text-lg font-bold text-[#18181b]">
                      Every Screen Ready
                    </h3>
                    <p className="text-sm text-[#606161] mt-2 leading-relaxed">
                      Viewers tune in from phones, desktops, or living-room IPTV players with zero app installs.
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2">
                    {[
                      { icon: Smartphone, label: "Mobile" },
                      { icon: Monitor, label: "Desktop" },
                      { icon: Tv, label: "Smart TV" },
                    ].map(({ icon: Icon, label }) => (
                      <div
                        key={label}
                        className="flex-1 rounded-xl bg-[#f8f9fa] border border-[#e4e4e7] py-3 px-2 text-center"
                      >
                        <Icon className="size-5 mx-auto text-[#ed1c24]" />
                        <div className="text-[11px] font-semibold text-[#606161] mt-1.5">
                          {label}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Bento Card 4 (2 cols) */}
                <div className="tv-bento-card is-span-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                    <div>
                      <div className="tv-bento-icon mb-4">
                        <Camera className="size-5" />
                      </div>
                      <h3 className="text-lg font-bold text-[#18181b]">
                        Instant Live Camera & Custom TV Domains
                      </h3>
                      <p className="text-sm text-[#606161] mt-2 leading-relaxed">
                        Cut from scheduled programming to a live studio camera smoothly, and serve each TV under its own dedicated web brand.
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#fafafa] border border-[#e4e4e7] p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-[#18181b]">
                        <span className="inline-flex items-center gap-2">
                          <Globe2 className="size-4 text-[#ed1c24]" />
                          Dedicated TV Experience
                        </span>
                        <span className="text-[11px] font-bold text-[#ed1c24]">Active</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#e4e4e7] overflow-hidden">
                        <div className="h-full w-4/5 rounded-full bg-[#ed1c24]" />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#606161]">
                        <span>Adaptive HD Picture</span>
                        <span>Encrypted Delivery</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 3: VISUAL INFOGRAPHICS */}
          <section id="how-it-works" className="tv-section">
            <div className="tv-container">
              <div className="tv-section-head">
                <div>
                  <div className="tv-section-eyebrow">How It Works</div>
                  <h2 className="tv-section-title">From Your Studio to Every Viewer</h2>
                  <p className="tv-section-desc">
                    A streamlined 3-step broadcast workflow built so small teams can run a reliable television station.
                  </p>
                </div>
              </div>

              <div className="tv-infographic-grid">
                <div className="tv-info-step">
                  <span className="tv-step-num">Step 01</span>
                  <div className="flex items-center gap-2.5 mb-2">
                    <Sparkles className="size-4 text-[#ed1c24]" />
                    <h3 className="text-base font-bold text-[#18181b]">Build Your Lineup</h3>
                  </div>
                  <p className="text-sm text-[#606161] leading-relaxed">
                    Add programs, set schedules, and customize on-air tickers and logos inside the desktop studio.
                  </p>
                </div>

                <div className="tv-info-step">
                  <span className="tv-step-num">Step 02</span>
                  <div className="flex items-center gap-2.5 mb-2">
                    <Radio className="size-4 text-[#ed1c24]" />
                    <h3 className="text-base font-bold text-[#18181b]">Go Live in One Click</h3>
                  </div>
                  <p className="text-sm text-[#606161] leading-relaxed">
                    Start broadcasting directly from one computer—no racks of dedicated hardware or complex engineering required.
                  </p>
                </div>

                <div className="tv-info-step">
                  <span className="tv-step-num">Step 03</span>
                  <div className="flex items-center gap-2.5 mb-2">
                    <Tv className="size-4 text-[#ed1c24]" />
                    <h3 className="text-base font-bold text-[#18181b]">Watch Anywhere Live</h3>
                  </div>
                  <p className="text-sm text-[#606161] leading-relaxed">
                    Viewers open the TV directory on phone, laptop, or television and watch the live broadcast immediately.
                  </p>
                </div>
              </div>

              <div className="tv-stat-strip">
                {[
                  { value: "1080p HD", label: "Crisp Live Video", icon: Monitor },
                  { value: "24 / 7", label: "Continuous Looping Playout", icon: Radio },
                  { value: "1 Click", label: "Instant Browser Playback", icon: Play },
                  { value: "Encrypted", label: "Protected Broadcaster Feed", icon: ShieldCheck },
                ].map(({ value, label, icon: Icon }) => (
                  <div key={label} className="tv-stat-tile">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xl font-extrabold text-[#18181b] tracking-tight">
                        {value}
                      </span>
                      <Icon className="size-4 text-[#ed1c24]" />
                    </div>
                    <div className="text-xs font-medium text-[#606161]">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* SECTION 4: PRICING */}
          <section id="pricing" className="tv-section is-tinted">
            <div className="tv-container">
              <div className="tv-section-head">
                <div>
                  <div className="tv-section-eyebrow">Simple Pricing</div>
                  <h2 className="tv-section-title">Plans Built for Every Broadcaster</h2>
                  <p className="tv-section-desc">
                    Straightforward monthly tiers with the desktop studio software included.
                  </p>
                </div>
              </div>

              <div className="tv-pricing-grid">
                {PRICING_PLANS.map((plan) => (
                  <div
                    key={plan.name}
                    className={`tv-price-card ${plan.featured ? "is-featured" : ""}`}
                  >
                    {plan.featured && (
                      <span className="tv-price-badge">Most Popular</span>
                    )}

                    <div>
                      <h3 className="text-lg font-bold text-[#18181b]">{plan.name}</h3>
                      <p className="text-xs text-[#606161] mt-1.5 leading-relaxed">
                        {plan.summary}
                      </p>

                      <div className="mt-5 pb-5 border-b border-[#f0f1f3] flex items-baseline gap-1">
                        <span className="text-4xl font-extrabold tracking-tight text-[#18181b]">
                          {plan.price}
                        </span>
                        <span className="text-xs font-semibold text-[#606161]">
                          {plan.period}
                        </span>
                      </div>

                      <ul className="mt-5 space-y-3 text-sm text-[#18181b]">
                        {plan.items.map((item) => (
                          <li key={item} className="flex items-center gap-2.5">
                            <span className="w-5 h-5 rounded-full bg-[#fef2f2] text-[#ed1c24] grid place-items-center shrink-0">
                              <Check className="size-3" />
                            </span>
                            <span className="text-xs font-medium text-[#3f3f46]">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      className={`tv-btn w-full h-11 ${
                        plan.featured ? "is-primary" : "is-charcoal"
                      }`}
                      onClick={() => setSelectedPlan(plan.name)}
                    >
                      <span>Choose {plan.name}</span>
                      <ArrowRight className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Plan Inquiry Modal */}
      {selectedPlan && (
        <div className="tv-modal-overlay" onClick={() => setSelectedPlan(null)}>
          <div className="tv-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#ed1c24]">
                  PRESSmoS Broadcast Plan
                </span>
                <h3 className="text-lg font-bold text-[#18181b] mt-1">
                  Get Started with {selectedPlan}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSelectedPlan(null)}
                className="text-[#606161] hover:text-[#18181b] bg-transparent border-0 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <p className="text-xs text-[#606161] mt-3 leading-relaxed">
              To activate your <strong className="text-[#18181b]">{selectedPlan}</strong> broadcaster license and desktop studio access, reach out to our team:
            </p>

            <div className="mt-4 rounded-xl bg-[#fafafa] border border-[#e4e4e7] p-3.5 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#18181b]">
                hello@pressmos.com
              </span>
              <button
                type="button"
                className="tv-btn h-8 px-3 text-xs"
                onClick={() => copyText("hello@pressmos.com", "contact-email")}
              >
                {copiedKey === "contact-email" ? (
                  <Check className="size-3 text-[#ed1c24]" />
                ) : (
                  <Copy className="size-3" />
                )}
                <span>{copiedKey === "contact-email" ? "Copied" : "Copy"}</span>
              </button>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="tv-btn"
                onClick={() => setSelectedPlan(null)}
              >
                Close
              </button>
              <a
                href={`mailto:hello@pressmos.com?subject=${encodeURIComponent(`PRESSmoS ${selectedPlan} Plan Inquiry`)}`}
                className="tv-btn is-primary"
              >
                Email PRESSmoS
              </a>
            </div>
          </div>
        </div>
      )}

      {/* White / Light Footer */}
      <footer className="tv-footer">
        <div className="tv-footer-inner">
          <PressmosWordmark subtitle="Powering Digital Press." />

          <div className="flex flex-wrap items-center gap-6 text-xs font-semibold text-[#606161]">
            <a href="#live-tv" className="hover:text-[#ed1c24] no-underline text-inherit">
              Live TV
            </a>
            <a href="#features" className="hover:text-[#ed1c24] no-underline text-inherit">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#ed1c24] no-underline text-inherit">
              How It Works
            </a>
            <a href="#pricing" className="hover:text-[#ed1c24] no-underline text-inherit">
              Pricing
            </a>
          </div>

          <div className="text-xs text-[#606161]">
            © {new Date().getFullYear()} PRESSmoS · Powering Digital Press.
          </div>
        </div>
      </footer>
    </div>
  );
}
