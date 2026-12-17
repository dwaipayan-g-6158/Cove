import { useId, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useGetJob, getGetJobQueryKey, type Job } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { HEALTH_META } from "@/lib/cove";
import { useAppearance } from "@/lib/appearance";
import { BRAND_ICON, SQUIRCLE_PATH, type IconPalette } from "@/lib/themes";
import { isUserPicture, minimalThumbUri, thumbMode } from "@/lib/thumbs";

/** The Haven mark in its app-icon squircle. Follows the theme when "Match app icon to theme" is on. */
export function CoveMark({ className, size = 28, palette, bare }: { className?: string; size?: number; palette?: IconPalette; bare?: boolean }) {
  const { iconPalette } = useAppearance();
  const p = palette ?? iconPalette ?? BRAND_ICON;
  const raw = useId();
  const id = "cm" + raw.replace(/[^a-zA-Z0-9]/g, "");
  if (bare) {
    return (
      <svg viewBox="0 0 100 100" width={size} height={size} className={className} role="img" aria-label="Cove">
        <path d="M71.2 31.4A28 28 0 1 0 71.2 68.6" fill="none" stroke="currentColor" strokeWidth="14.5" strokeLinecap="round" />
        <circle cx="55" cy="50" r="9.5" fill={p.pearl} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={cn("shrink-0", className)} role="img" aria-label="Cove" style={{ filter: size >= 28 ? "drop-shadow(0 1px 2px rgb(0 0 0 / .14))" : undefined }}>
      <defs>
        <linearGradient id={`${id}g`} x1="15" y1="0" x2="85" y2="100" gradientUnits="userSpaceOnUse"><stop stopColor={p.from} /><stop offset="1" stopColor={p.to} /></linearGradient>
        <linearGradient id={`${id}h`} x1="50" y1="0" x2="50" y2="55" gradientUnits="userSpaceOnUse"><stop stopColor="#fff" stopOpacity=".26" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <clipPath id={`${id}c`}><path d={SQUIRCLE_PATH} /></clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <rect width="100" height="100" fill={`url(#${id}g)`} />
        <rect width="100" height="55" fill={`url(#${id}h)`} />
      </g>
      <svg x="19" y="19" width="62" height="62" viewBox="0 0 100 100">
        <path d="M71.2 31.4A28 28 0 1 0 71.2 68.6" fill="none" stroke={p.mark} strokeWidth="14.5" strokeLinecap="round" />
        <circle cx="55" cy="50" r="9.5" fill={p.pearl} />
      </svg>
    </svg>
  );
}

/** Lowercase wordmark used next to the mark. */
export function CoveWordmark({ className }: { className?: string }) {
  return <span className={cn("font-sans font-semibold tracking-[-0.045em]", className)}>cove</span>;
}

/**
 * A tile picture. In the default "minimal" style the page is drawn as a calm, text-free
 * abstract preview in the site's colour; pictures the user chose themselves (upload or image
 * link) are always shown as is.
 */
export function Thumb({
  thumbnailUrl, faviconUrl, title, domain, pending, className, contentType, source, siteColor, siteDark, url, siteLayout, framed,
}: {
  thumbnailUrl?: string | null; faviconUrl?: string | null; title: string; domain: string; pending?: boolean; className?: string;
  contentType?: string | null; source?: string | null;
  /** The site's own colour (#rrggbb) that Cove read from the page; tints the minimal picture. */
  siteColor?: string | null;
  /** Whether the page rendered dark; the minimal picture matches it in either app theme. */
  siteDark?: boolean | null;
  /** The link itself; gives each page on a site its own variation. */
  url?: string | null;
  /** Where the page's main parts sit, read by the server; the minimal picture follows it. */
  siteLayout?: unknown;
  /** The Framed tile style: always the real page picture, else the site's logo on white. */
  framed?: boolean;
}) {
  const { settings, isDark } = useAppearance();
  const style = settings?.thumbStyle ?? "minimal";
  const [thumbOk, setThumbOk] = useState(true);
  const [favOk, setFavOk] = useState(true);
  // A new picture gets a fresh chance; otherwise one failed load hides every later refresh.
  const [seenThumb, setSeenThumb] = useState(thumbnailUrl);
  const [seenFav, setSeenFav] = useState(faviconUrl);
  if (seenThumb !== thumbnailUrl) { setSeenThumb(thumbnailUrl); setThumbOk(true); }
  if (seenFav !== faviconUrl) { setSeenFav(faviconUrl); setFavOk(true); }
  const userPicked = isUserPicture(source);
  const hasPicture = !!thumbnailUrl && thumbOk;
  const minimal = useMemo(
    () => minimalThumbUri(domain, contentType, isDark, siteColor, siteDark, { url, layout: siteLayout }),
    [domain, contentType, isDark, siteColor, siteDark, url, siteLayout],
  );
  const letter = (title || domain || "?").trim().charAt(0).toUpperCase();

  const mode = thumbMode({ hasPicture, userPicked, style, framed });
  return (
    <div className={cn("relative overflow-hidden", framed ? "bg-white" : "bg-muted", className)}>
      {mode === "picture" && (
        <img src={thumbnailUrl!} alt="" loading="lazy" onError={() => setThumbOk(false)} className="absolute inset-0 h-full w-full object-cover object-top" />
      )}
      {mode === "soft" && (
        <>
          <img src={thumbnailUrl!} alt="" loading="lazy" onError={() => setThumbOk(false)} className="absolute inset-0 h-full w-full scale-125 object-cover object-top blur-xl saturate-150" />
          <div className="absolute inset-0 bg-card/35" />
          <div className="absolute inset-0 flex items-center justify-center">
            {faviconUrl && favOk ? (
              <img src={faviconUrl} alt="" onError={() => setFavOk(false)} className="h-10 w-10 rounded-xl bg-white/80 p-1.5 shadow-md" />
            ) : (
              <span className="font-display text-3xl font-semibold text-white drop-shadow">{letter}</span>
            )}
          </div>
        </>
      )}
      {mode === "logo" && (
        <div className="absolute inset-0 flex items-center justify-center">
          {faviconUrl && favOk ? (
            <img src={faviconUrl} alt="" onError={() => setFavOk(false)} className="aspect-square h-[72%] object-contain" draggable={false} />
          ) : (
            <svg viewBox="0 0 100 100" className="aspect-square h-[72%] font-display" aria-hidden>
              <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fontSize="64" fontWeight="600" fill="#202124">{letter}</text>
            </svg>
          )}
        </div>
      )}
      {mode === "minimal" && <img src={minimal} alt="" className="absolute inset-0 h-full w-full object-cover object-top" draggable={false} />}
      {pending && (
        <div className="absolute inset-0 flex items-end justify-center pb-2">
          <span className="flex max-w-[85%] items-center gap-1 truncate rounded-full bg-card/80 px-2 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm backdrop-blur">
            <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
            <span className="truncate">{domain}</span>
          </span>
        </div>
      )}
    </div>
  );
}

export type DialStyle = "classic" | "reveal" | "badge" | "logo" | "flip" | "spotlight" | "frame";

export const DIAL_STYLES: Array<{ id: DialStyle; label: string; hint: string }> = [
  { id: "flip", label: "Flip card", hint: "Logo, colour and name up front; flips to the page picture on hover." },
  { id: "logo", label: "Logo first", hint: "The site's logo on its own colour; the picture shows on hover." },
  { id: "badge", label: "Corner badge", hint: "Page picture with a logo badge that grows on hover." },
  { id: "reveal", label: "Hover reveal", hint: "Page picture; the logo appears over it on hover." },
  { id: "spotlight", label: "Spotlight", hint: "Logo tiles; hovering one dims the rest and shows its picture." },
  { id: "classic", label: "Classic", hint: "The page picture only." },
  { id: "frame", label: "Framed", hint: "A white frame around the real page picture, name below." },
];

/** A stable colour for a site: the colour Cove read from the page, else one derived from the domain. */
function brandColor(siteColor: string | null | undefined, domain: string): string {
  if (siteColor && /^#[0-9a-f]{6}$/i.test(siteColor)) return siteColor;
  let h = 0;
  for (const c of domain) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 45%)`;
}

function inkFor(bg: string): string {
  if (!bg.startsWith("#")) return "#fff";
  const n = parseInt(bg.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? "#111" : "#fff";
}

function Logo({ url, title, domain, className }: { url?: string | null; title: string; domain: string; className?: string }) {
  const [ok, setOk] = useState(true);
  const letter = (title || domain || "?").trim().charAt(0).toUpperCase();
  return (
    <span className={cn("flex items-center justify-center overflow-hidden rounded-[22%] bg-white shadow-md", className)}>
      {url && ok
        ? <img src={url} alt="" onError={() => setOk(false)} className="h-[70%] w-[70%] object-contain" draggable={false} />
        : <span className="font-display text-[1.4em] font-semibold text-neutral-800">{letter}</span>}
    </span>
  );
}

type ThumbProps = Parameters<typeof Thumb>[0];

/**
 * A home tile's face in the chosen dial style. Every style keeps the page picture
 * reachable (most on hover) and adds the site's logo and colour so tiles are easy to tell apart.
 * Expects a `group` ancestor for hover states.
 */
export function DialFace({ style, ...p }: ThumbProps & { style: DialStyle }) {
  // A picture the user chose for this tile is the tile, in every style (the styles below keep the picture for hover).
  if (isUserPicture(p.source) && p.thumbnailUrl) return <Thumb {...p} framed={style === "frame"} className={cn(p.className, style === "spotlight" && "dial-spotlight")} />;
  const bg = brandColor(p.siteColor, p.domain);
  const ink = inkFor(bg);
  const picture = <Thumb {...p} className="absolute inset-0" />;
  const shell = (children: ReactNode, extra?: string) => (
    <div className={cn("relative overflow-hidden", p.className, extra)} data-dial-style={style}>{children}</div>
  );

  switch (style) {
    case "classic":
      return <Thumb {...p} />;
    case "frame":
      return <Thumb {...p} framed />;
    case "reveal":
      return shell(<>
        <div className="absolute inset-0 transition duration-300 group-hover:scale-105 group-hover:blur-sm group-hover:brightness-75">{picture}</div>
        <div className="absolute inset-0 flex items-center justify-center opacity-0 transition duration-300 group-hover:opacity-100">
          <Logo url={p.faviconUrl} title={p.title} domain={p.domain} className="h-14 w-14 scale-75 transition-transform duration-300 group-hover:scale-100" />
        </div>
      </>);
    case "badge":
      return shell(<>
        {picture}
        <div className="pointer-events-none absolute inset-0 transition-opacity duration-300 opacity-0 group-hover:opacity-100" style={{ background: bg }} />
        <div className="pointer-events-none absolute bottom-2 left-2 flex h-9 w-9 items-center justify-center rounded-xl shadow-md transition-all duration-300 group-hover:bottom-1/2 group-hover:left-1/2 group-hover:h-16 group-hover:w-16 group-hover:-translate-x-1/2 group-hover:translate-y-1/2" style={{ background: bg }}>
          <Logo url={p.faviconUrl} title={p.title} domain={p.domain} className="h-[78%] w-[78%]" />
        </div>
      </>);
    case "logo":
      return shell(<>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background: `linear-gradient(145deg, ${bg}, color-mix(in srgb, ${bg} 70%, #000))`, color: ink }}>
          <Logo url={p.faviconUrl} title={p.title} domain={p.domain} className="h-12 w-12" />
          <span className="max-w-[90%] truncate text-[11px] font-medium opacity-85">{p.domain}</span>
        </div>
        <div className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100">{picture}</div>
      </>);
    case "spotlight":
      return shell(<>
        <div className="absolute inset-0 flex items-center justify-center" style={{ background: `radial-gradient(circle at 50% 45%, color-mix(in srgb, ${bg} 55%, transparent), hsl(var(--card)) 75%)` }}>
          <Logo url={p.faviconUrl} title={p.title} domain={p.domain} className="h-14 w-14" />
        </div>
        <div className="absolute inset-0 opacity-0 transition-opacity delay-150 duration-300 group-hover:opacity-100">{picture}</div>
      </>, "dial-spotlight");
    case "flip":
    default:
      return shell(
        <div className="absolute inset-0 transition-transform duration-500 [transform-style:preserve-3d] group-hover:[transform:rotateY(180deg)] motion-reduce:transition-none">
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card [backface-visibility:hidden]">
            <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: bg }} />
            <div className="absolute inset-0 opacity-[0.12]" style={{ background: bg }} />
            <Logo url={p.faviconUrl} title={p.title} domain={p.domain} className="relative h-11 w-11" />
            <span className="relative max-w-[90%] truncate text-[11px] font-medium text-muted-foreground">{p.domain}</span>
          </div>
          <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">{picture}</div>
        </div>,
        "[perspective:900px]",
      );
  }
}

export function Favicon({ url, domain, className }: { url?: string | null; domain: string; className?: string }) {
  const [ok, setOk] = useState(true);
  if (url && ok) return <img src={url} alt="" onError={() => setOk(false)} className={cn("h-4 w-4 rounded-sm", className)} />;
  return (
    <span className={cn("flex h-4 w-4 items-center justify-center rounded-sm bg-primary/15 text-[9px] font-bold text-primary", className)}>
      {domain.charAt(0).toUpperCase()}
    </span>
  );
}

export function PageHeader({ eyebrow, title, sub, actions }: { eyebrow?: string; title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="font-display text-3xl font-semibold md:text-[2.4rem] md:leading-[1.1]">{title}</h1>
        {sub && <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, body, action, className }: { icon: string; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("glass mx-auto flex max-w-md flex-col items-center rounded-3xl px-8 py-12 text-center", className)}
    >
      <div className="relative mb-5">
        <div className="absolute inset-0 -m-3 rounded-full bg-primary/10 blur-xl" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-dawn/20 text-primary">
          <Icon icon={icon} className="h-6 w-6" />
        </div>
      </div>
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      {body && <p className="mt-2 text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </motion.div>
  );
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <EmptyState
      icon="lucide:cloud-off"
      title="The tide went out"
      body={message ?? "We couldn't reach your library just now."}
      action={onRetry && <Button variant="outline" onClick={onRetry} data-testid="button-retry"><Icon icon="lucide:rotate-ccw" />Try again</Button>}
    />
  );
}

export function TileSkeletons({ n = 10 }: { n?: number }) {
  return (
    <>
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="space-y-2">
          <div className="shimmer aspect-[16/10] rounded-2xl bg-muted" />
          <div className="shimmer h-3 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </>
  );
}

export function RowSkeletons({ n = 6 }: { n?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: n }).map((_, i) => <div key={i} className="shimmer h-14 rounded-xl bg-muted" />)}
    </div>
  );
}

export function Pill({ children, className, icon }: { children: ReactNode; className?: string; icon?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground", className)}>
      {icon && <Icon icon={icon} className="h-3 w-3" />}
      {children}
    </span>
  );
}

export function HealthBadge({ status }: { status: string }) {
  const m = HEALTH_META[status] ?? HEALTH_META.unchecked;
  return <Pill className={m.tone} icon={m.icon}>{m.label}</Pill>;
}

export function Confirm({
  open, onOpenChange, title, body, confirmLabel = "Delete", onConfirm, destructive = true,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body?: ReactNode; confirmLabel?: string; onConfirm: () => void; destructive?: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="glass-strong rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">{title}</AlertDialogTitle>
          {body && <AlertDialogDescription asChild><div>{body}</div></AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-cancel-confirm">Cancel</AlertDialogCancel>
          <AlertDialogAction
            data-testid="button-confirm"
            onClick={onConfirm}
            className={destructive ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : ""}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const isJobActive = (j?: Job | null) => !!j && (j.status === "queued" || j.status === "running");

/** Polls a job every 1.5s while active; calls onDone once when it finishes. */
export function useJobPoll(id: string | null | undefined, onDone?: (j: Job) => void) {
  const qc = useQueryClient();
  const q = useGetJob(id ?? "", {
    query: {
      enabled: !!id,
      queryKey: getGetJobQueryKey(id ?? ""),
      refetchInterval: (query) => (isJobActive(query.state.data as Job | undefined) ? 1500 : false),
    },
  });
  const [doneFor, setDoneFor] = useState<string | null>(null);
  const job = q.data;
  if (job && id && !isJobActive(job) && doneFor !== id) {
    setDoneFor(id);
    queueMicrotask(() => {
      onDone?.(job);
      void qc.invalidateQueries({ queryKey: ["/api/jobs"] });
    });
  }
  return job;
}

export function JobProgress({ job, label }: { job: Job; label?: string }) {
  const pct = job.total > 0 ? Math.round((job.processed / job.total) * 100) : isJobActive(job) ? 8 : 100;
  return (
    <div className="glass rounded-2xl p-4" data-testid={`job-${job.id}`}>
      <div className="mb-2 flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-medium">
          <Icon icon={isJobActive(job) ? "lucide:loader-circle" : job.status === "failed" ? "lucide:circle-alert" : "lucide:circle-check"} className={cn("h-4 w-4", isJobActive(job) && "animate-spin text-primary", job.status === "done" && "text-kelp", job.status === "failed" && "text-destructive")} />
          {label ?? job.kind}
        </span>
        <span className="font-mono text-xs text-muted-foreground">{job.processed}/{job.total || "?"}{job.failed ? ` · ${job.failed} failed` : ""}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <motion.div className="h-full origin-left rounded-full bg-gradient-to-r from-primary to-dawn" initial={{ scaleX: 0 }} animate={{ scaleX: pct / 100 }} transition={{ type: "spring", stiffness: 80, damping: 20 }} />
      </div>
      {job.message && <p className="mt-2 text-xs text-muted-foreground">{job.message}</p>}
    </div>
  );
}

export function StatCard({ label, value, icon, tone }: { label: string; value: ReactNode; icon: string; tone?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <Icon icon={icon} className={cn("h-4 w-4 text-muted-foreground", tone)} />
      </div>
      <div className="mt-2 font-display text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
