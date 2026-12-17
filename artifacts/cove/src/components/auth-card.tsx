import { forwardRef, type ReactNode } from "react";
import { CoveMark } from "@/components/common";
import { Skeleton } from "@/components/ui/skeleton";
import { BASE } from "@/lib/cove";
import { cn } from "@/lib/utils";

/**
 * The full-page backdrop for every signed-out card: the hero tinted with the user's theme, readable in dark mode.
 * `anchored` pins the card's top where a card of the first sign-in step would sit centred, instead of centring it: the card's height changes as Zoho
 * moves between steps, and a centred card moves its logo and title by half of every change.
 */
export function AuthFrame({ children, anchored }: { children: ReactNode; anchored?: boolean }) {
  return (
    <div className={cn("grain relative flex min-h-[100dvh] justify-center px-4", anchored ? "items-start pb-10 pt-[max(2.5rem,calc(50dvh-13rem))]" : "items-center py-10")}>
      <div className="absolute inset-0">
        <img src={`${BASE}/cove-hero.jpg`} alt="" className="h-full w-full object-cover opacity-60 dark:opacity-25" />
        <div className="absolute inset-0 bg-background/40 backdrop-blur-[2px]" />
        <div className="absolute inset-0 bg-gradient-to-b from-primary/10 via-transparent to-primary/15" />
      </div>
      <div className="relative z-10 w-full">{children}</div>
    </div>
  );
}

/**
 * One card for every signed-out screen (sign-in, reset, no access, finishing up): the mark, a title, a line under it,
 * the body (Zoho's frame or Cove's own controls) and an optional quiet footer.
 */
export function AuthCard({ title, subtitle, children, footer, testId, className }: {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <div className={cn("glass-strong mx-auto w-[440px] max-w-full rounded-3xl px-8 pb-6 pt-8 shadow-xl", className)} data-testid={testId}>
      <div className="flex flex-col items-center text-center">
        <CoveMark size={44} />
        <h1 className="mt-4 font-display text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {children && <div className="mt-5">{children}</div>}
      {footer && <div className="mt-5 border-t border-border/60 pt-4 text-center text-xs text-muted-foreground">{footer}</div>}
    </div>
  );
}

/**
 * Holds Zoho's frame. The box owns the height (lib/use-auth-frame.ts sizes it and eases the change): the Catalyst SDK swaps in a fresh iframe on every step
 * it navigates, and an iframe sized by itself fell back to 150 px each time. While `data-ready` is "false" the frame is invisible and a skeleton stands in
 * its place, so Zoho's own unstyled (white) form is never seen; the hook flips it once the frame carries Cove's sheet and has drawn.
 */
export const AuthFrameBox = forwardRef<HTMLDivElement, { initialHeight: number; skeleton?: boolean; children: ReactNode }>(function AuthFrameBox(
  { initialHeight, skeleton = true, children },
  ref,
) {
  return (
    <div
      ref={ref}
      data-ready="false"
      style={{ height: initialHeight }}
      className={cn(
        "group relative w-full transition-[height] duration-200 ease-out motion-reduce:transition-none",
        "[&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:border-0 [&_iframe]:bg-transparent",
        "[&_iframe]:opacity-0 [&_iframe]:transition-opacity [&_iframe]:duration-150 data-[ready=true]:[&_iframe]:opacity-100 motion-reduce:[&_iframe]:transition-none",
      )}
    >
      {children}
      {skeleton && (
        <div aria-hidden className="pointer-events-none absolute inset-0 space-y-3 transition-opacity duration-150 group-data-[ready=true]:opacity-0">
          <Skeleton className="h-11 rounded-xl" />
          <Skeleton className="h-11 rounded-xl" />
        </div>
      )}
    </div>
  );
});
