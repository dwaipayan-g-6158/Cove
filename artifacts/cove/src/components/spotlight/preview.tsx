import type { ReactNode } from "react";
import { Icon } from "@iconify/react";
import { Favicon, Thumb } from "@/components/common";
import { ago } from "@/lib/cove";
import { matchReasons, prettyUrl } from "./model";
import { Highlight, type DialItem } from "./result-row";

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground/80">{label}</dt>
      <dd className="min-w-0 truncate text-foreground/85">{children}</dd>
    </>
  );
}

/** Details of the selected link, so result rows can stay one line. */
export function Preview({ item, terms }: { item: DialItem; terms: string }) {
  const d = item.dial;
  const p = item.passage;
  const reasons = matchReasons(item.matchedOn);
  return (
    <div className="flex flex-col gap-3 p-3.5" data-testid={`spotlight-preview-${d.id}`}>
      <Thumb
        thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType}
        source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout}
        className="aspect-[16/10] w-full shrink-0 rounded-xl border border-border/70"
      />
      <div className="min-w-0">
        <div className="line-clamp-2 text-[14px] font-semibold leading-snug">{d.title || d.domain}</div>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
          <Favicon url={d.faviconUrl} domain={d.domain} className="h-3 w-3 shrink-0" />
          <span className="truncate">{prettyUrl(d.url)}</span>
        </div>
      </div>

      {p?.text ? (
        <div className="rounded-lg bg-muted/50 px-3 py-2 text-[12px] leading-relaxed text-muted-foreground" data-testid={`spotlight-passage-${d.id}`}>
          {p.heading && <div className="mb-0.5 font-medium text-foreground/80">{p.heading}</div>}
          <div className="line-clamp-5"><Highlight text={p.text} terms={terms} /></div>
        </div>
      ) : d.notes ? (
        <div className="flex gap-2 rounded-lg bg-muted/50 px-3 py-2 text-[12px] italic leading-relaxed text-muted-foreground">
          <Icon icon="lucide:sticky-note" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="line-clamp-4">{d.notes}</span>
        </div>
      ) : d.description ? (
        <p className="line-clamp-3 text-[12px] leading-relaxed text-muted-foreground">{d.description}</p>
      ) : null}

      {d.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {d.tags.slice(0, 6).map((t) => (
            <span key={t} className="rounded-md bg-secondary px-1.5 py-0.5 text-[10.5px] text-secondary-foreground">#{t}</span>
          ))}
        </div>
      )}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11.5px]">
        <Meta label="Where">{d.groupName ?? (d.inbox ? "Inbox" : "Archive")}</Meta>
        {d.contentType && <Meta label="Type">{d.contentType}</Meta>}
        <Meta label="Saved">{ago(d.createdAt)}</Meta>
        <Meta label="Opened">{d.visitCount ? `${d.visitCount}× · last ${ago(d.lastVisitedAt)}` : "Not yet"}</Meta>
        {reasons.length > 0 && <Meta label="Match">{reasons.map((r) => r.label).join(", ")}</Meta>}
      </dl>
    </div>
  );
}

/** Preview area for rows that aren't links (commands, filters, recent searches). */
export function RowHint({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 p-6 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Icon icon={icon} className="h-5 w-5" /></span>
      <div className="max-w-full truncate text-[13px] font-medium">{title}</div>
      <p className="max-w-[230px] text-[11.5px] leading-relaxed text-muted-foreground">{body}</p>
    </div>
  );
}
