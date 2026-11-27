import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { Icon } from "@iconify/react";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { useClerk } from "@clerk/react";
import { useActivateMe, useCheckInvite, getCheckInviteQueryKey, useGetSharedGroup, getGetSharedGroupQueryKey, getGetMeQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CoveMark, Favicon, Thumb } from "@/components/common";
import { BASE, errMessage } from "@/lib/cove";

export const INVITE_KEY = "cove.inviteCode";

const FEATURES = [
  { icon: "lucide:layout-grid", title: "A speed dial worth looking at", body: "Every link as a real picture of the page. Groups as tabs, drag to arrange, lock the private ones." },
  { icon: "lucide:command", title: "Spotlight, everywhere", body: "One keystroke from any window. Type “saved this week” or “site:github.com” and it just understands." },
  { icon: "lucide:sparkles", title: "Tidies itself", body: "Tags, categories and a little pill for what each page is. Suggested collections when patterns appear." },
  { icon: "lucide:heart-pulse", title: "Honest about link rot", body: "Cove checks your links and tells you, in plain words, which moved, broke, or won't be read." },
  { icon: "lucide:shell", title: "Rediscover", body: "Old saves you forgot, the ones you never opened, and the topics you keep circling back to." },
  { icon: "lucide:history", title: "Restore points", body: "Snapshots before every import and restore. Nothing is ever really lost at sea." },
];

export function LandingPage() {
  return (
    <div className="grain relative min-h-[100dvh] overflow-hidden">
      <div className="absolute inset-0 -z-0">
        <img src={`${BASE}/cove-hero.jpg`} alt="" className="h-[92dvh] w-full object-cover opacity-90" />
        <div className="absolute inset-x-0 top-0 h-[92dvh] bg-gradient-to-b from-background/10 via-background/30 to-background" />
      </div>
      <header className="relative z-10 mx-auto flex max-w-6xl items-center gap-3 px-6 py-6">
        <CoveMark size={32} />
        <span className="font-display text-xl font-semibold">Cove</span>
        <div className="ml-auto flex gap-2">
          <Link href="/sign-in" className="glass rounded-full px-4 py-2 text-sm font-medium" data-testid="link-signin-header">Sign in</Link>
        </div>
      </header>
      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24 pt-[12vh]">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.2, 0.8, 0.2, 1] }} className="max-w-3xl">
          <div className="eyebrow mb-5 !text-foreground/70">Private · invite only</div>
          <h1 className="font-display text-5xl font-semibold leading-[1.02] md:text-7xl">A quiet harbor for <span className="font-serif-i font-normal text-primary">everything</span> you've saved.</h1>
          <p className="mt-6 max-w-xl text-lg text-foreground/75">Cove is a speed dial you'll want to look at, a launcher that finds any link in a keystroke, and a library that tags, checks and resurfaces your links on its own.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/sign-in" className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground shadow-lg transition hover:-translate-y-0.5" data-testid="link-signin-hero"><Icon icon="lucide:log-in" className="h-4 w-4" />Sign in</Link>
            <Link href="/welcome" className="glass inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-medium transition hover:-translate-y-0.5" data-testid="link-have-invite"><Icon icon="lucide:ticket" className="h-4 w-4" />I have an invite</Link>
          </div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.9 }} className="glass-strong mt-20 max-w-2xl rounded-[22px] p-2">
          <div className="flex items-center gap-3 border-b border-border/60 px-4 py-3"><Icon icon="lucide:search" className="h-5 w-5 text-primary" /><span className="text-lg">design articles saved this year</span><span className="ml-auto h-5 w-px animate-pulse bg-primary" /></div>
          <div className="flex gap-1.5 px-4 py-2.5">{["tag: design", "saved: this year", "kind: Article"].map((c) => <span key={c} className="rounded-full bg-primary/12 px-2.5 py-1 text-xs font-medium text-primary">{c}</span>)}</div>
          {["On the typography of calm interfaces", "Arc's design notes, part three", "A field guide to whitespace"].map((t, i) => (
            <div key={t} className={`flex items-center gap-3 rounded-xl px-4 py-2.5 ${i === 0 ? "bg-primary/10" : ""}`}>
              <div className="h-9 w-14 rounded-lg bg-gradient-to-br from-dawn/40 to-primary/30" />
              <div><div className="text-sm font-medium">{t}</div><div className="text-xs text-muted-foreground">{["typecalm.net", "arc.net", "spacing.guide"][i]}</div></div>
            </div>
          ))}
        </motion.div>
      </section>
      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24">
        <h2 className="mb-10 max-w-xl font-display text-3xl font-semibold md:text-4xl">Less a bookmarks bar. More a place you're glad to open.</h2>
        <div className="grid gap-x-10 gap-y-12 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <motion.div key={f.title} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}>
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-dawn/20 text-primary"><Icon icon={f.icon} className="h-5 w-5" /></div>
              <h3 className="font-display text-lg font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-[15px] text-muted-foreground">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </section>
      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-24">
        <div className="glass flex flex-col items-start gap-6 rounded-3xl p-8 md:flex-row md:items-center md:p-12">
          <div className="flex-1">
            <h3 className="font-display text-2xl font-semibold">Moving from Speed Dial 2?</h3>
            <p className="mt-2 text-muted-foreground">Drop in your export. Groups come along, then Cove fetches pictures, tags everything and checks every link in the background.</p>
          </div>
          <Link href="/welcome" className="inline-flex items-center gap-2 rounded-full bg-foreground px-6 py-3 text-sm font-medium text-background" data-testid="link-invite-bottom">Redeem an invite<Icon icon="lucide:arrow-right" className="h-4 w-4" /></Link>
        </div>
      </section>
      <footer className="relative z-10 mx-auto flex max-w-6xl items-center gap-2 px-6 pb-10 text-sm text-muted-foreground"><CoveMark size={18} />Cove · a personal harbor for the web</footer>
    </div>
  );
}

function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="grain relative flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <div className="absolute inset-0"><img src={`${BASE}/cove-hero.jpg`} alt="" className="h-full w-full object-cover opacity-60 dark:opacity-25" /><div className="absolute inset-0 bg-background/40 backdrop-blur-[2px]" /></div>
      <div className="relative z-10 w-full">{children}</div>
    </div>
  );
}
export { AuthFrame };

export function WelcomePage({ signedIn }: { signedIn: boolean }) {
  const qc = useQueryClient();
  const [, setLoc] = useLocation();
  const { signOut } = useClerk();
  const [code, setCode] = useState(() => localStorage.getItem(INVITE_KEY) ?? "");
  const [err, setErr] = useState<string | null>(null);
  const activate = useActivateMe();
  const autoTried = useRef(false);
  const submit = (c = code.trim()) => {
    if (c.length < 4) return;
    if (!signedIn) { localStorage.setItem(INVITE_KEY, c); setLoc("/sign-up"); return; }
    setErr(null);
    activate.mutate({ data: { code: c } }, {
      onSuccess: (me) => { localStorage.removeItem(INVITE_KEY); qc.setQueryData(getGetMeQueryKey(), me); qc.invalidateQueries({ queryKey: getGetMeQueryKey() }); setLoc("/home"); },
      onError: (e) => setErr(errMessage(e, "That code didn't work")),
    });
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const stored = localStorage.getItem(INVITE_KEY);
    if (signedIn && stored && !autoTried.current) { autoTried.current = true; submitRef.current(stored); }
  }, [signedIn]);

  return (
    <AuthFrame>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="glass-strong mx-auto w-[440px] max-w-full rounded-3xl p-8 text-center">
        <CoveMark size={48} className="mx-auto" />
        <h1 className="mt-5 font-display text-2xl font-semibold">Your invite, please</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Cove is invite-only. Enter the code from whoever brought you here.</p>
        <Input value={code} onChange={(e) => setCode(e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder="INVITE-CODE" className="mt-6 h-12 text-center font-mono text-lg tracking-widest" autoFocus data-testid="input-invite-code" />
        {err && <p className="mt-2 text-sm text-destructive" data-testid="text-invite-error">{err}</p>}
        <Button className="mt-4 h-11 w-full" onClick={() => submit()} disabled={code.length < 4 || activate.isPending} data-testid="button-redeem">
          {activate.isPending ? <Icon icon="lucide:loader-circle" className="animate-spin" /> : <Icon icon="lucide:anchor" />}{signedIn ? "Come aboard" : "Continue to sign up"}
        </Button>
        {signedIn ? (
          <button onClick={() => signOut({ redirectUrl: BASE || "/" })} className="mt-5 text-xs text-muted-foreground hover:text-foreground" data-testid="button-welcome-signout">Wrong account? Sign out</button>
        ) : (
          <p className="mt-5 text-xs text-muted-foreground">Already a member? <Link href="/sign-in" className="text-primary">Sign in</Link></p>
        )}
      </motion.div>
    </AuthFrame>
  );
}

export function InvitePage() {
  const { code } = useParams<{ code: string }>();
  const { data, isLoading, isError } = useCheckInvite(code, { query: { enabled: !!code, queryKey: getCheckInviteQueryKey(code) } });
  useEffect(() => { if (data?.valid) localStorage.setItem(INVITE_KEY, code); }, [data, code]);
  return (
    <AuthFrame>
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="glass-strong mx-auto w-[440px] max-w-full rounded-3xl p-8 text-center">
        <CoveMark size={48} className="mx-auto" />
        {isLoading ? <div className="shimmer mx-auto mt-6 h-16 w-3/4 rounded-xl bg-muted" /> : data?.valid ? (<>
          <div className="eyebrow mt-6">You're invited</div>
          <h1 className="mt-2 font-display text-2xl font-semibold">{data.inviterName ? <>{data.inviterName} saved you a spot in <span className="font-serif-i font-normal text-primary">Cove</span></> : <>A spot in <span className="font-serif-i font-normal text-primary">Cove</span> is waiting</>}</h1>
          <p className="mt-2 text-sm text-muted-foreground">A private harbor for everything you save on the web. Create your account and the invite is applied automatically.</p>
          <div className="mt-4 inline-block rounded-lg bg-muted px-3 py-1 font-mono text-sm" data-testid="text-invite-code">{code}</div>
          <Link href="/sign-up" className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground" data-testid="link-accept-invite">Create my account<Icon icon="lucide:arrow-right" className="h-4 w-4" /></Link>
          <p className="mt-4 text-xs text-muted-foreground">Have an account? <Link href="/sign-in" className="text-primary">Sign in</Link></p>
        </>) : (<>
          <h1 className="mt-6 font-display text-2xl font-semibold">This invite has drifted off</h1>
          <p className="mt-2 text-sm text-muted-foreground">{isError ? "We couldn't check this code." : data?.reason ?? "It may have expired, been used, or revoked."} Ask for a fresh one.</p>
          <Link href="/" className="mt-6 inline-block text-sm text-primary" data-testid="link-home">Back to Cove</Link>
        </>)}
      </motion.div>
    </AuthFrame>
  );
}

export function SharedGroupPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, isLoading, isError } = useGetSharedGroup(slug, { query: { enabled: !!slug, queryKey: getGetSharedGroupQueryKey(slug) } });
  return (
    <div className="grain relative min-h-[100dvh]">
      <div className="pointer-events-none fixed inset-0" style={{ background: "radial-gradient(1000px 600px at 10% -10%, hsl(22 92% 85% / .7), transparent 60%), radial-gradient(900px 700px at 100% 0%, hsl(186 60% 85% / .7), transparent 60%)" }} />
      <div className="relative mx-auto max-w-6xl px-6 py-12">
        {isLoading ? <div className="shimmer h-12 w-64 rounded-xl bg-muted" /> : isError || !data ? (
          <div className="pt-24 text-center"><h1 className="font-display text-3xl font-semibold">This shared group isn't available</h1><p className="mt-2 text-muted-foreground">The owner may have stopped sharing it.</p></div>
        ) : (<>
          <div className="mb-10">
            <div className="eyebrow mb-2">{data.ownerName ? `Shared by ${data.ownerName}` : "Shared group"}</div>
            <h1 className="flex items-center gap-3 font-display text-4xl font-semibold">{data.icon && <Icon icon={data.icon} className="h-8 w-8 text-primary" />}{data.name}</h1>
            <p className="mt-1 text-muted-foreground">{data.dials.length} links</p>
          </div>
          <div className="dial-grid" style={{ ["--cols" as string]: 5 }}>
            {data.dials.map((d, i) => (
              <motion.a key={d.url + i} href={d.url} target="_blank" rel="noopener noreferrer" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.03 } }} className="group block" data-testid={`shared-dial-${i}`}>
                <div className="overflow-hidden rounded-2xl shadow-sm ring-1 ring-border/60 transition group-hover:-translate-y-1 group-hover:shadow-lg"><Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} className="aspect-[16/10] w-full" /></div>
                <div className="mt-2 flex items-center gap-1.5 px-1"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3.5 w-3.5" /><span className="truncate text-[13px] font-medium">{d.title}</span></div>
              </motion.a>
            ))}
          </div>
        </>)}
        <Link href="/" className="glass mx-auto mt-16 flex w-fit items-center gap-2 rounded-full px-4 py-2 text-xs text-muted-foreground transition hover:text-foreground" data-testid="link-made-with-cove"><CoveMark size={16} />Made with Cove</Link>
      </div>
    </div>
  );
}
