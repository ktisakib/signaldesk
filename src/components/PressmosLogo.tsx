export function PressmosMark({
  className = "w-8 h-8",
}: {
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="155 30 232 198"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="#ed1c24"
        d="M277.2,156.29l-42.38-24.47c-1.77-1.02-3.76-1.56-5.78-1.56-6.39,0-11.59,5.2-11.59,11.59v49.38c0,6.4,5.19,11.58,11.58,11.58h0c2.02,0,4.02-.54,5.78-1.56l42.76-24.69c3.61-2.08,5.77-5.81,5.79-9.97.02-4.27-2.48-8.17-6.18-10.31Z"
      />
      <path
        fill="#ed1c24"
        d="M380.68,71.9c-1.73-20.02-18.52-35.74-39-35.74h-169.08c-5.65,0-10.23,4.58-10.23,10.23v164.84c0,4.46,3.61,8.07,8.07,8.07h23.97c4.46,0,8.07-3.61,8.07-8.07V79.67c0-2.41,1.95-4.35,4.35-4.35h124.25c5.41,0,9.79,4.38,9.79,9.79v52.02c0,5.41-4.38,9.79-9.79,9.79h-33.52c-3.09,0-5.59,2.5-5.59,5.59v28.61c0,3.09,2.5,5.11,5.59,5.11h43.31c22.07,0,39.95-17.89,39.95-39.95v-70.96h0v-2.08c0-.46-.06-.91-.16-1.34Z"
      />
    </svg>
  );
}

export function PressmosFullLogo({
  className = "h-28 w-auto",
}: {
  className?: string;
}) {
  return (
    <img
      src="/pressmos-logo.svg"
      alt="PRESSmoS — Powering Digital Press."
      className={className}
    />
  );
}

export function PressmosWordmark({
  dark = false,
  subtitle = "Powering Digital Press.",
}: {
  dark?: boolean;
  subtitle?: string;
}) {
  return (
    <span className="inline-flex items-center gap-3">
      <span
        className={`inline-grid place-items-center rounded-xl p-1.5 ${
          dark
            ? "bg-white border border-white/20 shadow-sm"
            : "bg-white border border-[#e5e7eb] shadow-xs"
        }`}
      >
        <PressmosMark className="w-7 h-7" />
      </span>
      <span className="flex flex-col leading-none text-left">
        <span
          className={`text-[17px] font-extrabold tracking-tight ${
            dark ? "text-white" : "text-[#606161]"
          }`}
        >
          PRESSmoS
        </span>
        {subtitle && (
          <span
            className={`text-[10.5px] font-medium mt-0.5 ${
              dark ? "text-[#a1a1aa]" : "text-[#606161]"
            }`}
          >
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
