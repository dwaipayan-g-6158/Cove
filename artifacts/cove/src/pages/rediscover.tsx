import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useGetRediscover, type Dial, type Topic } from "@workspace/api-client-react";
import { EmptyState, ErrorState, Favicon, PageHeader, Thumb } from "@/components/common";
import { ago, useOpenDial } from "@/lib/cove";
import { cn } from "@/lib/utils";

const TREND: Record<string, { label: string; icon: string; cls: string }> = {
  rising: { label: "Rising", icon: "lucide:trending-up", cls: "text-kelp bg-kelp/12" },
  steady: { label: "Steady", icon: "lucide:minus", cls: "text-primary bg-primary/10" },
  returning: { label: "Returning", icon: "lucide:undo-2", cls: "text-dawn bg-dawn/14" },
  fading: { label: "Fading", icon: "lucide:trending-down", cls: "text-muted-foreground bg-muted" },
};

function Strip({ title, sub, icon, dials }: { title: string; sub: string; icon: string; dials: Dial[] }) {
  const open = useOpenDial();
  if (!dials.length) return null;
  return (
    <section className="mb-14">
      <div className="mb-4 flex items-end justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Icon icon={icon} className="h-5 w-5 text-primary" />{title}</h2>
          <p className="text-sm text-muted-foreground">{sub}</p>
        </div>
        <span className="font-mono text-xs text-muted-foreground">{dials.length}</span>
      </div>
      <div className="scroll-thin -mx-1 flex snap-x gap-4 overflow-x-auto px-1 pb-3">
        {dials.map((d, i) => (
          <motion.button key={d.id} onClick={() => open(d)} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: Math.min(i * 0.04, 0.3) }} className="group w-64 shrink-0 snap-start text-left" data-testid={`rediscover-${d.id}`}>
            <div className="overflow-hidden rounded-2xl ring-1 ring-border/60 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lg">
              <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} className="aspect-[16/10] w-full" />
            </div>
            <div className="mt-2 px-1">
              <div className="truncate text-sm font-medium">{d.title}</div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3 w-3" />saved {ago(d.createdAt)}{d.lastVisitedAt ? ` · opened ${ago(d.lastVisitedAt)}` : ""}</div>
            </div>
          </motion.button>
        ))}
      </div>
    </section>
  );
}

function TopicCard({ t, i, max }: { t: Topic; i: number; max: number }) {
  const open = useOpenDial();
  const tr = TREND[t.trend] ?? TREND.steady;
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} className="glass min-w-0 rounded-3xl p-5" data-testid={`topic-${t.tag}`}>
      <div className="flex items-start justify-between">
        <div>
          <div className="font-display text-2xl font-semibold">#{t.tag}</div>
          <div className="text-xs text-muted-foreground">since {new Date(t.firstSavedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" })} · last {ago(t.lastSavedAt)}</div>
        </div>
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", tr.cls)}><Icon icon={tr.icon} className="h-3 w-3" />{tr.label}</span>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
          <motion.div className="h-full rounded-full bg-gradient-to-r from-primary to-dawn" initial={{ width: 0 }} whileInView={{ width: `${(t.count / max) * 100}%` }} viewport={{ once: true }} transition={{ duration: 0.8 }} />
        </div>
        <span className="font-mono text-xs">{t.count} <span className="text-muted-foreground">({t.recentCount} lately)</span></span>
      </div>
      <div className="mt-4 space-y-1">
        {t.dials.slice(0, 3).map((d) => (
          <button key={d.id} onClick={() => open(d)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60" data-testid={`topic-dial-${d.id}`}>
            <Favicon url={d.faviconUrl} domain={d.domain} />
            <span className="truncate">{d.title}</span>
          </button>
        ))}
      </div>
    </motion.div>
  );
}

export default function RediscoverPage() {
  const { data, isLoading, isError, refetch } = useGetRediscover();
  const empty = data && !data.forgotten.length && !data.neverOpened.length && !data.onThisDay.length && !data.topics.length;
  const max = Math.max(1, ...(data?.topics.map((t) => t.count) ?? [1]));
  return (
    <div>
      <PageHeader eyebrow="Washed back ashore" title={<>Re<span className="font-serif-i font-normal text-primary">discover</span></>} sub="Older saves you have not opened in a while, and the topics your library keeps returning to." />
      {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? (
        <div className="space-y-10">{[0, 1].map((i) => <div key={i} className="flex gap-4">{[0, 1, 2, 3].map((j) => <div key={j} className="shimmer aspect-[16/10] w-64 shrink-0 rounded-2xl bg-muted" />)}</div>)}</div>
      ) : empty ? (
        <EmptyState icon="lucide:shell" title="The tide hasn't turned yet" body="Once your library has some history, forgotten gems and recurring topics surface here." />
      ) : data && (
        <>
          <Strip title="On this day" sub="Saved on this date in years past" icon="lucide:calendar-heart" dials={data.onThisDay} />
          <Strip title="Forgotten" sub="Saved a while ago, untouched for two months or more" icon="lucide:shell" dials={data.forgotten} />
          <Strip title="Never opened" sub="Saved with good intentions, still waiting" icon="lucide:mail-open" dials={data.neverOpened} />
          {data.topics.length > 0 && (
            <section>
              <h2 className="mb-1 flex items-center gap-2 font-display text-xl font-semibold"><Icon icon="lucide:waves" className="h-5 w-5 text-primary" />Your currents</h2>
              <p className="mb-5 text-sm text-muted-foreground">Topics you keep coming back to, and the ones drifting away.</p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{data.topics.map((t, i) => <TopicCard key={t.tag} t={t} i={i} max={max} />)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
