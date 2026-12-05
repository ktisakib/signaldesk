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

export type TvFilter = "all" | "live" | "standby";

export function isIpAddress(host: string): boolean {
  const clean = host.trim().replace(/^\[|\]$/g, "");
  if (!clean) return false;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean)) return true;
  return clean.includes(":");
}

export function getSafePublicOrigin(currentOrigin: string): string {
  const raw = (currentOrigin || "").trim().replace(/\/+$/, "");
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (!parsed.hostname || isIpAddress(parsed.hostname)) {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

export function getCustomDomainIptvUrl(tv: Pick<TvStation, "policy">): string | null {
  const domain = (tv.policy?.domain || "").trim();
  if (!domain || isIpAddress(domain)) return null;
  return `https://${domain}/live/index.m3u8`;
}

export function getPrimaryIptvUrl(
  tv: Pick<TvStation, "path">,
  currentOrigin: string,
): string {
  const safeOrigin = getSafePublicOrigin(currentOrigin);
  return safeOrigin ? `${safeOrigin}${tv.path}` : tv.path;
}

export function getCanonicalIptvUrl(
  tv: Pick<TvStation, "path" | "policy">,
  currentOrigin: string,
): string {
  return getCustomDomainIptvUrl(tv) || getPrimaryIptvUrl(tv, currentOrigin);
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
  return getPrimaryIptvUrl(tv, currentOrigin);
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
      const safeDomain = isIpAddress(tv.policy?.domain || "")
        ? ""
        : (tv.policy?.domain || "").toLowerCase();
      return (
        tv.name.toLowerCase().includes(needle) ||
        tv.id.toLowerCase().includes(needle) ||
        safeDomain.includes(needle)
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
  currentOrigin: string,
): string {
  const lines = ["#EXTM3U"];
  for (const tv of stations) {
    if (tv.policy?.enabled === false) continue;
    const safeName = tv.name.replace(/[\r\n,]+/g, " ").trim() || tv.id;
    const url = getCanonicalIptvUrl(tv, currentOrigin);
    lines.push(`#EXTINF:-1 tvg-id="${tv.id}" tvg-name="${safeName}",${safeName}`);
    lines.push(url);
  }
  return `${lines.join("\n")}\n`;
}

export function resolvePortalBrand(
  hostname: string,
): { title: string; subtitle: string } {
  const clean = (hostname || "").trim().toLowerCase();
  if (!clean || clean === "localhost" || isIpAddress(clean)) {
    return {
      title: "Live TV",
      subtitle: "Live IPTV",
    };
  }
  return {
    title: clean,
    subtitle: "Live IPTV",
  };
}

export function findHostMatchedTv(
  stations: TvStation[],
  hostname: string,
): TvStation | null {
  const cleanHost = hostname.trim().toLowerCase();
  if (!cleanHost || isIpAddress(cleanHost)) return null;
  return (
    stations.find(
      (tv) =>
        tv.policy?.enabled !== false &&
        (tv.policy?.domain || "").trim().toLowerCase() === cleanHost,
    ) ?? null
  );
}
