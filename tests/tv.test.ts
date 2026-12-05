import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildM3uPlaylist,
  filterAndSortTvs,
  findHostMatchedTv,
  getBrowserPlaybackUrl,
  getCanonicalIptvUrl,
  getCustomDomainIptvUrl,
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

test("IPTV URL builders upgrade insecure fallback origin under HTTPS and support custom domains", () => {
  const platform = {
    publicWebUrl: "http://103.140.205.192:18088",
  };
  assert.equal(
    getCanonicalIptvUrl(sampleTvs[1], platform, "https://tv.pressmos.com"),
    "https://tv.pressmos.com/streams/asian-tv/index.m3u8",
  );
  assert.equal(
    getCanonicalIptvUrl(
      sampleTvs[1],
      { publicWebUrl: "https://tv.pressmos.com" },
      "http://192.168.0.248:18088",
    ),
    "https://tv.pressmos.com/streams/asian-tv/index.m3u8",
  );
  assert.equal(
    getCustomDomainIptvUrl(sampleTvs[1]),
    "https://asian.example.com/live/index.m3u8",
  );
  assert.equal(getCustomDomainIptvUrl(sampleTvs[0]), null);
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
  const m3u = buildM3uPlaylist(
    sampleTvs,
    { publicWebUrl: "https://tv.pressmos.com" },
    "https://tv.pressmos.com",
  );
  assert.match(m3u, /^#EXTM3U\n/);
  assert.match(m3u, /tvg-id="asian-tv" tvg-name="Asian TV",Asian TV\nhttps:\/\/asian\.example\.com\/live\/index\.m3u8/);
  assert.match(m3u, /tvg-id="jamuna-tv" tvg-name="Jamuna TV",Jamuna TV\nhttps:\/\/tv\.pressmos\.com\/streams\/jamuna-tv\/index\.m3u8/);
  assert.doesNotMatch(m3u, /disabled-tv/);
});

test("resolvePortalBrand and findHostMatchedTv handle pressmos and custom TV hostnames", () => {
  assert.equal(resolvePortalBrand({ adminDomain: "tv.pressmos.com" }, "localhost").title, "tv.pressmos.com");
  assert.equal(resolvePortalBrand({ adminDomain: "" }, "192.168.0.248").title, "192.168.0.248");
  assert.equal(findHostMatchedTv(sampleTvs, "asian.example.com")?.id, "asian-tv");
  assert.equal(findHostMatchedTv(sampleTvs, "tv.pressmos.com"), null);
});

test("public homepage UI avoids the word channel in user-facing copy", () => {
  const portalSource = readFileSync(new URL("../src/components/TvPortal.tsx", import.meta.url), "utf8");
  const indexSource = readFileSync(new URL("../src/pages/index.astro", import.meta.url), "utf8");
  // Ignore API JSON property access `.channels` or `/api/channels`; assert no UI wording mentions channel(s).
  const stripped = portalSource
    .replace(/\/api\/channels/g, "")
    .replace(/channels\?:/g, "")
    .replace(/\.channels\b/g, "");
  assert.doesNotMatch(stripped, /\bchannels?\b/i);
  assert.doesNotMatch(indexSource, /\bchannels?\b/i);
});
