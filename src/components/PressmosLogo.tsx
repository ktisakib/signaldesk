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
}: {
  className?: string;
}) {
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
  subtitle = "Powering Digital Press.",
  className = "h-10 sm:h-11 w-auto",
}: {
  dark?: boolean;
  subtitle?: string;
  className?: string;
}) {
  const label = subtitle ? `PRESSmoS — ${subtitle}` : "PRESSmoS";
  return (
    <img
      src={dark ? "/pressmos-wordmark-dark.svg" : "/pressmos-wordmark.svg"}
      alt={label}
      className={className}
    />
  );
}
