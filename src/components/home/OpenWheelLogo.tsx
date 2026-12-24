import { cn } from "@/lib/utils";

/** Open-wheel Pink Wheel mark with the wordmark; colours follow the surrounding text. */
export function OpenWheelLogo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-sans text-xl font-medium tracking-tight", className)}>
      <svg viewBox="0 0 40 40" aria-hidden="true" className={cn("size-9 shrink-0 text-hero-pink", markClassName)}>
        <path d="M25.9 7.3 A14 14 0 1 0 33.2 15.2" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
        <circle cx="20" cy="20" r="3.6" fill="currentColor" />
      </svg>
      Pink Wheel
    </span>
  );
}
