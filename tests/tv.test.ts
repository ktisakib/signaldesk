import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  buildM3uPlaylist,
  filterAndSortTvs,
  findHostMatchedTv,
  getBrowserPlaybackUrl,
  getCanonicalIptvUrl,
  getCustomDomainIptvUrl,
  getPrimaryIptvUrl,
  isIpAddress,
  resolvePortalBrand,
  type TvStation,
} from "../src/lib/tv.ts";

const sampleTvs: TvStation[] = [
  {
    id: "standby-tv",
    name: "Evening News TV",
    path: "/streams/standby-tv/index.m3u8",
    online: false,
    readers: 0,
    policy: {
      domain: "",
      enabled: true,
      maxReaders: 100,
      egressMbps: 100,
      ingestMbps: 10,
    },
  },
  {
    id: "asian-tv",
    name: "Asian TV",
    path: "/streams/asian-tv/index.m3u8",
    online: true,
    readers: 14,
    policy: {
      domain: "asian.example.com",
      enabled: true,
      maxReaders: 100,
      egressMbps: 100,
      ingestMbps: 10,
    },
  },
  {
    id: "disabled-tv",
    name: "Disabled Internal TV",
    path: "/streams/disabled-tv/index.m3u8",
    online: false,
    readers: 0,
    policy: {
      domain: "",
      enabled: false,
      maxReaders: 100,
      egressMbps: 100,
      ingestMbps: 10,
    },
  },
  {
    id: "jamuna-tv",
    name: "Jamuna TV",
    path: "/streams/jamuna-tv/index.m3u8",
    online: true,
    readers: 32,
    policy: {
      domain: "",
      enabled: true,
      maxReaders: 100,
      egressMbps: 100,
      ingestMbps: 10,
    },
  },
];

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...collectFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

test("filterAndSortTvs excludes disabled stations and orders live TVs by audience then name", () => {
  const all = filterAndSortTvs(sampleTvs, "all", "");
  assert.deepEqual(
    all.map((t) => t.id),
    ["jamuna-tv", "asian-tv", "standby-tv"],
  );
  const live = filterAndSortTvs(sampleTvs, "live", "");
  assert.deepEqual(
    live.map((t) => t.id),
    ["jamuna-tv", "asian-tv"],
  );
  const standby = filterAndSortTvs(sampleTvs, "standby", "");
  assert.deepEqual(
    standby.map((t) => t.id),
    ["standby-tv"],
  );
  const searched = filterAndSortTvs(sampleTvs, "all", "asian.example");
  assert.deepEqual(
    searched.map((t) => t.id),
    ["asian-tv"],
  );
});

test("IPTV URL helpers use domain origins and strip raw IP addresses at all costs", () => {
  assert.equal(isIpAddress("198.51.100.10"), true);
  assert.equal(isIpAddress("[::1]"), true);
  assert.equal(isIpAddress("tv.pressmos.com"), false);

  assert.equal(
    getPrimaryIptvUrl(sampleTvs[1], "https://tv.pressmos.com"),
    "https://tv.pressmos.com/streams/asian-tv/index.m3u8",
  );
  // When visited via a raw IP origin, never expose the IP in generated IPTV URLs.
  assert.equal(
    getPrimaryIptvUrl(sampleTvs[3], "http://198.51.100.10:18088"),
    "/streams/jamuna-tv/index.m3u8",
  );
  assert.equal(
    getCanonicalIptvUrl(sampleTvs[1], "http://198.51.100.10:18088"),
    "https://asian.example.com/live/index.m3u8",
  );
  assert.equal(
    getCustomDomainIptvUrl(sampleTvs[1]),
    "https://asian.example.com/live/index.m3u8",
  );
  assert.equal(
    getCustomDomainIptvUrl({ policy: { ...sampleTvs[0].policy, domain: "198.51.100.10" } }),
    null,
  );
  assert.equal(
    getBrowserPlaybackUrl(sampleTvs[1], "https://tv.pressmos.com", false),
    "https://tv.pressmos.com/streams/asian-tv/index.m3u8",
  );
  assert.equal(
    getBrowserPlaybackUrl(sampleTvs[1], "https://tv.pressmos.com", true),
    "https://asian.example.com/live/index.m3u8",
  );
});

test("buildM3uPlaylist generates a valid M3U playlist for active TVs only", () => {
  const m3u = buildM3uPlaylist(sampleTvs, "https://tv.pressmos.com");
  assert.match(m3u, /^#EXTM3U\n/);
  assert.match(m3u, /tvg-id="asian-tv" tvg-name="Asian TV",Asian TV\nhttps:\/\/asian\.example\.com\/live\/index\.m3u8/);
  assert.match(m3u, /tvg-id="jamuna-tv" tvg-name="Jamuna TV",Jamuna TV\nhttps:\/\/tv\.pressmos\.com\/streams\/jamuna-tv\/index\.m3u8/);
  assert.doesNotMatch(m3u, /disabled-tv/);
});

test("resolvePortalBrand and findHostMatchedTv hide raw IP hostnames and match valid domains", () => {
  assert.equal(resolvePortalBrand("tv.pressmos.com").title, "tv.pressmos.com");
  assert.equal(resolvePortalBrand("198.51.100.10").title, "Live TV");
  assert.equal(resolvePortalBrand("localhost").title, "Live TV");
  assert.equal(findHostMatchedTv(sampleTvs, "asian.example.com")?.id, "asian-tv");
  assert.equal(findHostMatchedTv(sampleTvs, "198.51.100.10"), null);
});

test("public TV landing page hides relay gateway, admin routes, IP addresses, and the word channel", () => {
  const portalSource = readFileSync(new URL("../src/components/TvPortal.tsx", import.meta.url), "utf8");
  const logoSource = readFileSync(new URL("../src/components/PressmosLogo.tsx", import.meta.url), "utf8");
  const tvLibSource = readFileSync(new URL("../src/lib/tv.ts", import.meta.url), "utf8");
  const indexSource = readFileSync(new URL("../src/pages/index.astro", import.meta.url), "utf8");

  const stripped = portalSource
    .replace(/\/api\/channels/g, "")
    .replace(/channels\?:/g, "")
    .replace(/\.channels\b/g, "");
  assert.doesNotMatch(stripped, /\bchannels?\b/i);
  assert.doesNotMatch(logoSource, /\bchannels?\b/i);
  assert.doesNotMatch(indexSource, /\bchannels?\b/i);

  assert.match(portalSource, /id="live-tv"/);
  assert.match(portalSource, /id="features"/);
  assert.match(portalSource, /id="how-it-works"/);
  assert.match(portalSource, /id="pricing"/);

  for (const source of [portalSource, logoSource, tvLibSource, indexSource]) {
    assert.doesNotMatch(source, /\/api\/platform/);
    assert.doesNotMatch(source, /\/relay/);
    assert.doesNotMatch(source, /\/account/);
    assert.doesNotMatch(source, /\/admin/);
    assert.doesNotMatch(source, /\bgateway\b/i);
  }

  assert.doesNotMatch(portalSource, /Live Wall|Playlist \(\.m3u\)|Relay Admin|\bShare TV\b/);
  assert.doesNotMatch(portalSource, /https:\/\/[^\s"`']*streams|index\.m3u8/);
  assert.match(logoSource, /\/pressmos-logo\.svg/);
  assert.match(logoSource, /\/pressmos-logo@2x\.png/);
  assert.match(logoSource, /\/pressmos-wordmark\.svg/);
  assert.match(logoSource, /\/pressmos-tv-logo\.svg/);
  assert.match(logoSource, /\/pressmos-tv-wordmark\.svg/);
  assert.match(logoSource, /\/pressmos-mark\.svg/);

  // Ensure no non-loopback server IPv4 literals exist anywhere in src/.
  const srcRoot = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  for (const file of collectFiles(srcRoot)) {
    const content = readFileSync(file, "utf8");
    const nonRegex = content.replace(/\/\^.*?\$\//g, "");
    assert.doesNotMatch(
      nonRegex,
      /\b(?!127\.0\.0\.1\b)(?:\d{1,3}\.){3}\d{1,3}\b/,
      `Unexpected non-loopback IPv4 literal found in ${file}`,
    );
  }
});
