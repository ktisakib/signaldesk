export interface TvPolicy {
  domain: string;
  enabled: boolean;
  maxReaders: number;
  egressMbps: number;
  ingestMbps: number;
  licenseRequired?: boolean;
}

export interface TvStation {
  id: string;
  name: string;
  path: string;
  online: boolean;
  readers: number;
  policy: TvPolicy;
}

export interface PlatformSettings {
  publicHost: string;
  srtPort: number;
  publicWebUrl: string;
  adminDomain: string;
}

export type TvFilter = "all" | "live" | "standby";

export function normalizeBaseUrl(raw: string | undefined, fallbackOrigin: string): string {
  const candidate = (raw || "").trim().replace(/\/+$/, "");
  if (!candidate) return fallbackOrigin.replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (fallbackOrigin.startsWith("https://") && parsed.protocol === "http:") {
      return fallbackOrigin.replace(/\/+$/, "");
    }
    return parsed.origin;
  } catch {
    return fallbackOrigin.replace(/\/+$/, "");
  }
}

export function getCanonicalIptvUrl(
  tv: Pick<TvStation, "path" | "policy">,
  platform: Pick<PlatformSettings, "publicWebUrl"> | null | undefined,
  currentOrigin: string,
): string {
  const base = normalizeBaseUrl(platform?.publicWebUrl, currentOrigin);
  return `${base}${tv.path}`;
}

export function getCustomDomainIptvUrl(tv: Pick<TvStation, "policy">): string | null {
  const domain = (tv.policy?.domain || "").trim();
  if (!domain) return null;
  return `https://${domain}/live/index.m3u8`;
}

export function getBrowserPlaybackUrl(
  tv: Pick<TvStation, "path" | "policy">,
  currentOrigin: string,
  useCustomDomain = false,
): string {
  if (useCustomDomain) {
    const custom = getCustomDomainIptvUrl(tv);
    if (custom) return custom;
  }
  const cleanOrigin = currentOrigin.replace(/\/+$/, "");
  return cleanOrigin ? `${cleanOrigin}${tv.path}` : tv.path;
}

export function filterAndSortTvs(
  stations: TvStation[],
  filter: TvFilter,
  query: string,
): TvStation[] {
  const needle = query.trim().toLowerCase();
  return stations
    .filter((tv) => tv.policy?.enabled !== false)
    .filter((tv) => {
      if (filter === "live") return tv.online;
      if (filter === "standby") return !tv.online;
      return true;
    })
    .filter((tv) => {
      if (!needle) return true;
      return (
        tv.name.toLowerCase().includes(needle) ||
        tv.id.toLowerCase().includes(needle) ||
        (tv.policy?.domain || "").toLowerCase().includes(needle)
      );
    })
    .toSorted((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.readers !== b.readers) return b.readers - a.readers;
      return a.name.localeCompare(b.name);
    });
}

export function buildM3uPlaylist(
  stations: TvStation[],
  platform: Pick<PlatformSettings, "publicWebUrl"> | null | undefined,
  currentOrigin: string,
): string {
  const lines = ["#EXTM3U"];
  for (const tv of stations) {
    if (tv.policy?.enabled === false) continue;
    const safeName = tv.name.replace(/[\r\n,]+/g, " ").trim() || tv.id;
    const url = getCustomDomainIptvUrl(tv) || getCanonicalIptvUrl(tv, platform, currentOrigin);
    lines.push(`#EXTINF:-1 tvg-id="${tv.id}" tvg-name="${safeName}",${safeName}`);
    lines.push(url);
  }
  return `${lines.join("\n")}\n`;
}

export function resolvePortalBrand(
  platform: Pick<PlatformSettings, "adminDomain"> | null | undefined,
  hostname: string,
): { title: string; subtitle: string } {
  const domain = (platform?.adminDomain || hostname || "").trim();
  if (!domain || domain === "tv.pressmos.com" || domain.endsWith(".pressmos.com")) {
    return {
      title: "tv.pressmos.com",
      subtitle: "Live IPTV Broadcasts",
    };
  }
  return {
    title: domain,
    subtitle: "Live IPTV Broadcasts",
  };
}

export function findHostMatchedTv(
  stations: TvStation[],
  hostname: string,
): TvStation | null {
  const cleanHost = hostname.trim().toLowerCase();
  if (!cleanHost) return null;
  return (
    stations.find(
      (tv) =>
        tv.policy?.enabled !== false &&
        (tv.policy?.domain || "").trim().toLowerCase() === cleanHost,
    ) ?? null
  );
}
