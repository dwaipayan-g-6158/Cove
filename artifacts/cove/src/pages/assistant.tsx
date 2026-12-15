import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Icon } from "@iconify/react";
import { AnimatePresence, motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useListConversations, getListConversationsQueryKey, useCreateConversation, useGetConversation, getGetConversationQueryKey,
  useDeleteConversation, useSendChatMessage, type ChatMessage, type ConversationDetail,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Confirm, EmptyState, Favicon, Thumb } from "@/components/common";
import { useAppearance } from "@/lib/appearance";
import { ago, errMessage, errStatus, useOpenDial } from "@/lib/cove";
import { conversationAfterDelete, conversationToAutoOpen } from "@/lib/conversation-pick";
import { cn } from "@/lib/utils";

const STARTERS = ["What did I save about typography?", "Which links have I never opened?", "Summarize my Work group", "Find that recipe site from last spring"];

function SetupState() {
  return (
    <EmptyState
      icon="lucide:key-round"
      title="Bring your own key"
      body="The assistant reads your library with your own Claude key. Add one in Settings and it's ready. Your key is stored encrypted and only used for your questions."
      action={<Link href="/settings#ai" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground" data-testid="link-setup-ai"><Icon icon="lucide:settings-2" className="h-4 w-4" />Set up AI</Link>}
    />
  );
}

function Message({ m }: { m: ChatMessage }) {
  const open = useOpenDial();
  const mine = m.role === "user";
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn("flex gap-3", mine && "justify-end")}>
      {!mine && <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[hsl(var(--kelp))] text-primary-foreground"><Icon icon="lucide:sparkles" className="h-4 w-4" /></div>}
      <div className={cn("max-w-[min(680px,85%)]", mine ? "rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-primary-foreground" : "")}>
        <div className={cn("prose prose-sm max-w-none dark:prose-invert prose-p:my-1.5 prose-a:text-primary", mine && "prose-invert")}>
          <ReactMarkdown>{m.content}</ReactMarkdown>
        </div>
        {m.citedDials.length > 0 && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {m.citedDials.map((d) => (
              <button key={d.id} onClick={() => open(d)} className="glass flex items-center gap-3 rounded-xl p-2 text-left transition hover:-translate-y-0.5 hover:shadow-md" data-testid={`cited-dial-${d.id}`}>
                <Thumb thumbnailUrl={d.thumbnailUrl} faviconUrl={d.faviconUrl} title={d.title} domain={d.domain} contentType={d.contentType} source={d.thumbnailSource} siteColor={d.siteColor} siteDark={d.siteDark} url={d.url} siteLayout={d.siteLayout} className="h-10 w-16 shrink-0 rounded-lg" />
                <div className="min-w-0"><div className="truncate text-[13px] font-medium">{d.title}</div><div className="flex items-center gap-1 text-[11px] text-muted-foreground"><Favicon url={d.faviconUrl} domain={d.domain} className="h-3 w-3" />{d.domain}</div></div>
              </button>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export default function AssistantPage() {
  const qc = useQueryClient();
  const { settings } = useAppearance();
  const convs = useListConversations();
  const [activeId, setActiveId] = useState<string | null>(null);
  const conv = useGetConversation(activeId ?? "", { query: { enabled: !!activeId, queryKey: getGetConversationQueryKey(activeId ?? "") } });
  const create = useCreateConversation();
  const del = useDeleteConversation();
  const send = useSendChatMessage();
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [noKey, setNoKey] = useState(false);
  const [delId, setDelId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const autoOpened = useRef(false);
  useEffect(() => {
    if (!convs.data) return;
    const id = conversationToAutoOpen(activeId, convs.data.map((c) => c.id), autoOpened.current);
    autoOpened.current = true;
    if (id) setActiveId(id);
  }, [convs.data, activeId]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [conv.data?.messages.length, pending]);

  if (settings && !settings.ai.hasChatKey && !settings.ai.builtInAvailable) return <div className="pt-10"><SetupState /></div>;
  if (noKey) return <div className="pt-10"><SetupState /></div>;

  const sendTo = (id: string, content: string) => {
    setPending(content);
    send.mutate({ id, data: { content } }, {
      onSuccess: (r) => {
        qc.setQueryData(getGetConversationQueryKey(id), (old: ConversationDetail | undefined) => old ? { ...old, messages: [...old.messages, r.userMessage, r.assistantMessage] } : old);
        qc.invalidateQueries({ queryKey: getGetConversationQueryKey(id) });
        qc.invalidateQueries({ queryKey: getListConversationsQueryKey() });
        setPending(null);
      },
      onError: (e) => { setPending(null); setText(content); if (errStatus(e) === 409) setNoKey(true); else toast.error(errMessage(e, "The assistant couldn't answer")); },
    });
  };
  const submit = (content = text.trim()) => {
    if (!content || send.isPending) return;
    setText("");
    if (activeId) sendTo(activeId, content);
    else create.mutate({ data: { title: content.slice(0, 60) } }, {
      onSuccess: (c) => { qc.invalidateQueries({ queryKey: getListConversationsQueryKey() }); setActiveId(c.id); sendTo(c.id, content); },
      onError: (e) => toast.error(errMessage(e)),
    });
  };
  const newChat = () => setActiveId(null);
  const messages = activeId ? conv.data?.messages ?? [] : [];

  return (
    <div className="flex h-[calc(100dvh-12rem)] gap-6 md:h-[calc(100dvh-5rem)]">
      <aside className="hidden w-64 shrink-0 flex-col md:flex">
        <Button onClick={newChat} className="mb-4" data-testid="button-new-chat"><Icon icon="lucide:plus" />New conversation</Button>
        <div className="scroll-thin flex-1 space-y-1 overflow-y-auto">
          {convs.isLoading && [0, 1, 2].map((i) => <div key={i} className="shimmer h-12 rounded-xl bg-muted" />)}
          {convs.data?.map((c) => (
            <div key={c.id} className={cn("group flex items-center rounded-xl transition", activeId === c.id ? "bg-card shadow-sm ring-1 ring-border/60" : "hover:bg-card/50")}>
              <button onClick={() => setActiveId(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left" data-testid={`conversation-${c.id}`}>
                <div className="truncate text-sm font-medium">{c.title}</div>
                <div className="text-[11px] text-muted-foreground">{c.messageCount} messages · {ago(c.updatedAt)}</div>
              </button>
              <button onClick={() => setDelId(c.id)} className="mr-1 rounded-lg p-1.5 text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100" data-testid={`button-delete-conversation-${c.id}`}><Icon icon="lucide:trash-2" className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </aside>

      <div className="glass flex min-w-0 flex-1 flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center gap-2 border-b border-border/60 px-5 py-3">
          <Icon icon="lucide:sparkles" className="h-4 w-4 text-primary" />
          <span className="truncate text-sm font-medium">{activeId ? conv.data?.conversation.title ?? "…" : "New conversation"}</span>
          <Button size="sm" variant="ghost" className="ml-auto md:hidden" onClick={newChat} data-testid="button-new-chat-mobile"><Icon icon="lucide:plus" /></Button>
        </div>
        <div className="scroll-thin flex-1 space-y-6 overflow-y-auto p-5 md:p-8">
          {messages.length === 0 && !pending && (
            <div className="mx-auto max-w-lg pt-8 text-center">
              <h2 className="font-display text-3xl font-semibold">Ask your <span className="font-serif-i font-normal text-primary">library</span></h2>
              <p className="mt-2 text-sm text-muted-foreground">Answers come from what you've saved, with the links to prove it.</p>
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                {STARTERS.map((s) => <button key={s} onClick={() => submit(s)} className="rounded-2xl border border-border/70 bg-card/50 p-3 text-left text-sm transition hover:border-primary/40 hover:bg-card" data-testid={`starter-${s.slice(0, 12)}`}>{s}</button>)}
              </div>
            </div>
          )}
          {conv.isLoading && activeId && <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="shimmer h-16 rounded-2xl bg-muted" />)}</div>}
          {messages.map((m) => <Message key={m.id} m={m} />)}
          <AnimatePresence>
            {pending && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-6">
                <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">{pending}</div></div>
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[hsl(var(--kelp))] text-primary-foreground"><Icon icon="lucide:sparkles" className="h-4 w-4" /></div>
                  <div className="flex gap-1">{[0, 1, 2].map((i) => <motion.span key={i} className="h-2 w-2 rounded-full bg-primary/60" animate={{ y: [0, -5, 0] }} transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }} />)}</div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div ref={endRef} />
        </div>
        <div className="border-t border-border/60 p-3">
          <div className="flex items-end gap-2 rounded-2xl bg-card/70 p-2 ring-1 ring-border/60 focus-within:ring-primary/40">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} rows={1} placeholder="Ask about anything you've saved…" className="max-h-40 min-h-[40px] resize-none border-0 bg-transparent shadow-none focus-visible:ring-0" data-testid="input-chat" />
            <Button size="icon" onClick={() => submit()} disabled={!text.trim() || send.isPending} className="shrink-0 rounded-xl" data-testid="button-send-chat"><Icon icon="lucide:arrow-up" /></Button>
          </div>
        </div>
      </div>
      <Confirm open={delId !== null} onOpenChange={(o) => !o && setDelId(null)} title="Delete this conversation?" onConfirm={() => delId && del.mutate({ id: delId }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getListConversationsQueryKey() }); if (activeId === delId) setActiveId(conversationAfterDelete(convs.data?.map((c) => c.id), delId)); toast.success("Conversation deleted"); }, onError: (e) => toast.error(errMessage(e)) })} />
    </div>
  );
}
