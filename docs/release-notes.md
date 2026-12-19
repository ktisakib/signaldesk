SignalDesk 0.1.11 introduces multi-channel desktop contexts, PRESSmoS TV portal branding, Better Auth administrator authentication, and a full Tailwind CSS v4 frontend refactor.

Key updates in this release:
- **Multi-Channel Contexts**: Switch between multiple licensed TV channels on a single broadcaster installation via the PRESSmoS TV sidebar channel switcher combobox, with isolated queues, graphics, schedules, settings, and relay credentials per channel.
- **PRESSmoS TV Public Landing Page**: Dedicated white-background live TV directory (`tv.pressmos.com`) streaming each station directly from its IPTV `.m3u8` URL with zero server IP exposure.
- **Security & Authentication Hardening**: Removed legacy admin token login in favor of Better Auth email/password role-based (`admin`) access, and redacted server origin IPs from public endpoints and client metadata.
- **Tailwind CSS v4 Migration**: Replaced legacy component stylesheets with pure Tailwind CSS utility classes across Studio, TV Portal, Account, and Relay Admin interfaces.

Stop broadcasting before installing an update. The single Windows installer includes the desktop application and verified offline media runtime tools (FFmpeg, FFprobe, MediaMTX).
