# SignalDesk Workspace Rules

## 1. Never Publicly Expose Server IP Addresses (Strict)
- **At any cost, never publicly show, embed, hardcode, or return any server IP address** (IPv4 or IPv6, LAN or public origin IP) in public frontend pages, public components, static JavaScript bundles, HTML metadata, or unauthenticated API responses.
- Keep `GET /api/platform` (and any publishing host, SRT port, or gateway IP configuration) strictly behind administrator authentication (`authorize`).
- Public UI helpers and components (`src/lib/tv.ts`, `src/components/TvPortal.tsx`, `src/pages/index.astro`) must never call unauthenticated gateway/platform metadata endpoints and must actively strip or withhold raw IP hostnames (falling back to relative `/streams/<id>/index.m3u8` paths and generic titles if accessed directly via an IP).
- Never hardcode production server IPs inside `src/` frontend source or backend `Default` structs. Use placeholder RFC 5737 documentation IPs (`198.51.100.x` / `203.0.113.x`) or RFC 1918 addresses only inside isolated test cases.

## 2. Do Not Publicize the Relay Gateway in the Public UI
- The root homepage (`/`) on `tv.pressmos.com` must remain a clean, simple IPTV landing page for viewers.
- Do **not** display, link to, or advertise the relay gateway, `/relay/`, `/account/`, `/admin`, SRT ingest ports, bandwidth/capacity limits, or administration controls on the public landing page.
- Administration consoles (`/relay/`) must stay behind authentication before rendering relay gateway configuration, host/IP fields, ports, or channel controls.

## 3. Public TV Landing Page Conventions
- Present each stream as a separate **TV** and never use the word `"channel"` or `"channels"` in user-facing UI text on the public landing page.
- Never use mock or static TV station lists; always load stations dynamically from the backend and stream running broadcasts directly from each TV's real IPTV `.m3u8` URL.
