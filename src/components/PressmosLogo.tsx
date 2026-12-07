export function PressmosMark({
  className = "w-8 h-8",
}: {
  className?: string;
}) {
  return (
    <img
      src="/pressmos-mark.svg"
      alt=""
      aria-hidden="true"
      className={className}
    />
  );
}

export function PressmosFullLogo({
  className = "h-36 w-auto",
  tv = false,
}: {
  className?: string;
  tv?: boolean;
}) {
  if (tv) {
    return (
      <img
        src="/pressmos-tv-logo.svg"
        alt="PRESSmoS TV — Powering Digital Press."
        className={className}
      />
    );
  }
  return (
    <picture className="inline-block">
      <source srcSet="/pressmos-logo.svg" type="image/svg+xml" />
      <img
        src="/pressmos-logo@2x.png"
        alt="PRESSmoS — Powering Digital Press."
        className={className}
      />
    </picture>
  );
}

export function PressmosWordmark({
  dark = false,
  tv = false,
  subtitle = "Powering Digital Press.",
  className = "h-10 sm:h-11 w-auto",
}: {
  dark?: boolean;
  tv?: boolean;
  subtitle?: string;
  className?: string;
}) {
  const brand = tv ? "PRESSmoS TV" : "PRESSmoS";
  const label = subtitle ? `${brand} — ${subtitle}` : brand;
  const src = dark
    ? "/pressmos-wordmark-dark.svg"
    : tv
      ? "/pressmos-tv-wordmark.svg"
      : "/pressmos-wordmark.svg";
  return <img src={src} alt={label} className={className} />;
}
