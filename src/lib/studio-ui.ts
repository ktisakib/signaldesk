/** Shared Tailwind CSS utility class sets for PRESSmoS Studio components. */

export const studioThemeVars =
  "[--background:#121214] [--foreground:#ffffff] [--card:#18191c] [--card-foreground:#ffffff] [--primary:#ed1c24] [--primary-foreground:#ffffff] [--popover:#1c1d21] [--popover-foreground:#ffffff] [--ring:#ed1c24] [--muted:#26272c] [--muted-foreground:#939598] [--border:#2c2d32] [--input:#2c2d32]";

export const studioCls = {
  panel: "bg-[#18191c] border border-[#2c2d32] rounded-lg overflow-hidden",
  panelHeading:
    "flex items-center justify-between gap-[15px] min-h-[59px] py-[17px] px-5 [&_h2]:text-xs [&_h2]:font-medium [&_h2]:tracking-[-0.1px] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&>svg]:text-[#939598]",
  panelHeadingBordered:
    "flex items-center justify-between gap-[15px] min-h-[59px] py-[17px] px-5 border-b border-[#2c2d32] [&_h2]:text-xs [&_h2]:font-medium [&_h2]:tracking-[-0.1px] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&>svg]:text-[#939598]",
  sectionTitle:
    "[&_h2]:text-xs [&_h2]:font-medium [&_h2]:tracking-[-0.1px] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-2 [&_span]:text-[11px] [&_span]:text-[#939598] [&_span]:block [&_span]:mt-[5px]",
  goLiveBtn: "bg-[#ed1c24] text-white hover:bg-[#d4161e] border-transparent",
  stopBtn: "bg-[#2b191b] text-[#fca5a5] hover:bg-[#3a2225] border-transparent",
  outlineBtn: "border-[#34353b] bg-[#1c1d21] text-[#f4f4f5] hover:bg-[#28292e]",
  onAirBadge:
    "text-[9px] tracking-[1.3px] py-[3px] px-[7px] rounded-[3px] border border-[#ed1c24] bg-[#ed1c24] text-white font-semibold",
  standbyBadge:
    "text-[9px] tracking-[1.3px] py-[3px] px-[7px] rounded-[3px] border border-[#383940] bg-[#232429] text-[#b4b6ba] font-medium",
  pill: "inline-flex items-center rounded-full border border-[#383940] bg-[#232429] px-2.5 py-0.5 text-[11px] font-medium text-[#d4d4d8]",
  iconBtn:
    "border-0 bg-transparent inline-flex justify-center items-center min-w-7 h-7 rounded text-[#939598] p-1 shrink-0 cursor-pointer hover:bg-white/[0.04] hover:text-white disabled:opacity-45 disabled:cursor-not-allowed",
  textLink:
    "border-0 bg-transparent text-[#ff7b80] inline-flex items-center gap-[7px] text-[11px] p-0 font-medium cursor-pointer hover:text-white",
  formField:
    "py-[18px] [&_label]:text-[#f4f4f5] [&_label]:block [&_label]:text-[11px] [&_label]:mb-2.5 [&_label]:font-medium [&_p]:text-[11px] [&_p]:text-[#939598] [&_p]:mt-2 [&_p]:leading-[1.8]",
  formError: "text-[#fca5a5] text-[11px] leading-[1.7]",
  formHint: "text-[11px] text-[#939598] leading-[1.8]",
  input:
    "border-[#383940] bg-[#16171a] text-white text-xs h-[38px] rounded-[5px] placeholder:text-[#71717a]",
  mediaThumb:
    "w-[45px] h-[34px] grid place-items-center bg-[#26272c] border border-[#383940] rounded text-[#939598] shrink-0",
  smallLabel: "text-[8px] sm:text-[9px] text-[#939598] tracking-[0.8px] sm:tracking-[1.3px] font-medium",
  mono: "font-mono [font-variant-numeric:tabular-nums]",
  muted: "text-[#939598]",
  onAirLabel: "text-[#ff6b70] text-[11px] tracking-[0.05em]",
  programPlaying: "bg-[#ed1c24]/12 border-l-[3px] border-l-[#ed1c24]",
  dialogContent:
    `${studioThemeVars} bg-[#1c1d21] border-[#3a3b42] text-[#f4f4f5] max-w-[calc(100vw-28px)] sm:max-w-[490px] p-[22px] sm:p-6`,
  dialogTitle: "text-[21px] font-normal tracking-[-0.5px]",
  dialogDesc: "text-[#a1a1aa] text-[11px] leading-[1.8] mt-1",
  footerSep: "text-[#525358] mx-2.5",
};

export function statusDotCls(active = false, size: "sm" | "md" = "md") {
  const dim = size === "sm" ? "size-1" : "size-1.5";
  return `${dim} inline-block shrink-0 rounded-full ${
    active ? "bg-[#22c55e] shadow-[0_0_0_3px_rgba(34,197,94,0.04)]" : "bg-[#606161]"
  }`;
}
