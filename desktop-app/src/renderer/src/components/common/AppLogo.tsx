import { cn } from "@renderer/lib/utils";

/**
 * App icon: hail above a car's roof line on the dark tile. Same drawing as
 * resources/icon.svg, which is the source of the Dock and installer icons.
 */
export function AppLogo({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className={cn("size-8 shrink-0", className)}
    >
      <rect width="64" height="64" rx="14.375" fill="#0c1723" />
      <rect
        x="0.5"
        y="0.5"
        width="63"
        height="63"
        rx="13.875"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
      />
      <g
        fill="none"
        stroke="#3186e9"
        strokeOpacity="0.5"
        strokeWidth="6"
        strokeLinecap="round"
      >
        <path d="M16 18 26 33" />
        <path d="M27 11 43 35" />
        <path d="M42 14 50 26" />
      </g>
      <g fill="#ffffff">
        <circle cx="26" cy="33" r="4.5" />
        <circle cx="43" cy="35" r="4.5" />
        <circle cx="50" cy="26" r="4.5" />
      </g>
      <path
        d="M9 54h6l8-9h14l6 9h12"
        fill="none"
        stroke="#3186e9"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
