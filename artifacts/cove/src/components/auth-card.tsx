import type { ReactNode } from "react";
import { CoveMark } from "@/components/common";
import { BASE } from "@/lib/cove";
import { cn } from "@/lib/utils";

/** The full-page backdrop for every signed-out card: the hero tinted with the user's theme, readable in dark mode. */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grain relative flex min-h-[100dvh] items-center justify-center px-4 py-10">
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
