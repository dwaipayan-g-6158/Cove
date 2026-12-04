# Cove — Technical PRD (Revised)
**"You don't have a bookmark problem. You have a finding problem."**
*Personal bookmark manager with intelligent retrieval · SaaS with self-host option · Production-ready draft*

*Directive applied: optimize for personal semantic retrieval; architect for team scale. Requirements covered: SaaS bookmark storage, advanced fuzzy/smart search, smart functionalities, Edge extension for quick bookmarking, premium app tier, capacity far exceeding hundreds of bookmarks.*

---

## 1. Executive Summary

**Cove** is a cross-platform SaaS bookmark manager that treats saved links not as dead URLs in a list, but as a **searchable, living corpus of everything you've read**. The product thesis: people don't have a bookmark *saving* problem, they have a bookmark *retrieval* problem. You saved it. Six months later you remember a phrase, a rough idea, a domain — and you need it back in under 5 seconds.

Therefore, **search is not a feature of Cove. Search is the product.** Everything else — capture, archiving, tagging, annotations — exists to make search richer.

**Positioning statement:** *Raindrop's organization + Readwise's reading + Zotero's rigor + a search layer none of them have — private by design, self-hostable, and it works on a plane.*

**North-star metric:** *Time-to-Retrieve* — median seconds from "I need that thing" to "I'm looking at it." Target: < 5 seconds, > 95% success rate.

---

## 2. Problem Statement

| # | Pain | Evidence |
|---|---|---|
| 1 | Bookmarks rot — URLs die, pages change, titles lie | ~25–30% of links older than 2 years are dead or altered (link rot research, e.g. Harvard's "Continued Decay" study) |
| 2 | Retrieval is keyword-exact — "I forgot the exact title" = lost | Built-in browser search matches titles/URLs only; zero semantic recall |
| 3 | Capture is fragmented — browser, phone, tablet, email | Tools are per-device or per-browser; no universal inbox |
| 4 | Organization is a tax — folders and tags decay into chaos | Users abandon manual taxonomy within weeks |
| 5 | Saved ≠ read — read-later queues become guilt piles | No workflow between "saved" and "processed" |

**Target users (in priority order):**
1. **The Researcher/Academic** — 5k–50k links, heavy search, needs citations & notes.
2. **The Engineer/PM** — thousands of links, remembers concepts not titles, lives in ⌘K.
3. **The Voracious Reader** — read-it-later use case, cross-device, offline.
4. *(Secondary)* **Small teams** — shared research collections.

---

## 3. Product Principles

1. **Retrieval over organization.** If a feature doesn't improve findability, it's a candidate for cutting.
2. **Zero-friction capture.** Saving must be one gesture from anywhere; organization happens later (or never).
3. **The archive is the truth.** We own a copy of the content, not just the pointer.
4. **Local-first, cloud-synced.** Your library works on a plane; sync is a convenience, not a dependency.
5. **Keyboard-native, opinionated defaults, deep configurability.**

---

## 4. Core Object Model

```
User
 ├─ Bookmark (URL + metadata + state)
 │   ├─ Content (extracted text, hash, language)
 │   │   └─ Passage[] (chunks + embeddings) ← search corpus
 │   ├─ Snapshot[] (archived HTML/PDF/screenshot, WARC)
 │   ├─ Highlight[] + Note (anchored to text offsets)
 │   ├─ Tag[] (freeform + auto-suggested)
 │   └─ Collection (nested; manual + smart/query-based)
 ├─ SavedSearch (persisted query → smart collection)
 ├─ Rule (automation: trigger → actions)
 ├─ Feed (followed site/RSS → auto-saved)
 └─ Device + SyncLog (CRDT-ish merge)
```

**Bookmark states:** `unread → reading → read`, `favorite`, `archived`, `snoozed`, `deleted`. Every state is a searchable filter.

---

## 5. The Three-Pillar Experience

1. **Capture anything** — link, PDF, video, tweet, newsletter, image (OCR), feed.
2. **Never think about organizing** — AI proposes structure (tags, collections, dedupe, cleanup); you approve. The taxonomy self-heals.
3. **Find anything by describing it** — lexical + semantic + conversational + structured DSL. Four doors into one corpus.

---

## 6. Feature Set

### 6.1 Capture (the top of the funnel)
- **Browser extension** (Chrome/Firefox/Safari/**Edge**): one-click save, quick-save with ⌥S, full-page screenshot + HTML archive toggle, "save selection + highlight."
- **Mobile share sheet** (iOS/Android): share-to-Cove with auto-tagging.
- **Universal inbox:** `inbox@Cove.app` email forwarding (doubles as a newsletter subscription address); iOS Shortcut; Raycast/Alfred plugin.
- **Bulk import:** Chrome/Firefox HTML export, Pocket, Instapaper, Raindrop, Pinboard, Notion, Zotero RDF/BibTeX. Dedup on canonical URL.
- **API + webhooks:** `POST /v1/bookmarks`, Zapier/Make connectors.
- **Auto-capture via Feeds:** follow an RSS feed or a domain; everything new lands in an inbox collection.
- ★ **YouTube/video ingestion** — transcript extracted (yt-dlp → Whisper fallback), chunked, embedded. "The video where someone explains Raft consensus" is now findable.
- ★ **X/Twitter thread capture** — thread flattened into readable text + archived.
- ★ **RSS & newsletter ingestion** — follow feeds; `inbox@Cove.app` doubles as newsletter subscription address.
- ★ **Image/PDF OCR** (tesseract / GOT-OCR) — scanned docs enter the search corpus.
- **Import intelligence:** preserved timestamps ("saved in Chrome in 2019"), dedupe, dead-link quarantine.

### 6.2 Organize (low-tax by design)
- **Auto-tagging:** on ingest, a lightweight classifier suggests 1–5 tags from a user-reinforced taxonomy (accept/reject trains it).
- ★ **"Ask Cove: Organize"** with strict **suggest → preview diff → approve** workflow (hard rule — AI suggests, human approves before any bulk change).
- **Smart Collections:** collections defined by saved queries — `domain:arxiv.org AND tag:papers AND is:unread`. These are live views, not folders.
- **Nested collections** + drag-drop + bulk edit (select-all-matching-a-filter).
- **Dedupe & canonicalization:** `?utm_*` stripping, URL normalization, "similar page" detection (title+content similarity).
- ★ **Library Health dashboard**: duplicate detection (canonical URL + title/content similarity), broken-link monitoring (`is:broken`) with Wayback Machine fallback, unsorted backlog counter, extraction failures with one-click retry.

### 6.3 Archive & Read
- **Full archival:** single-file HTML (monolith), extracted text, PDF render, favicon + OG screenshot. Stored forever even if the source dies.
- **Reader mode** (Readability-grade extraction) with typography controls.
- **Read-it-later queue** with estimated read time, progress sync across devices.
- ★ **TTS audio versions** (Pro) — listen to any bookmark with natural voices.
- ★ **Send-to-Kindle.**
- ★ **e-ink reading mode** — low-distraction reader for e-ink devices.
- **Highlights & notes:** multi-color highlight anchored to text offsets; ★ **highlight-level search and daily resurfacing digest**; export to Obsidian/Notion/Markdown.
- ★ **Citations**: copy APA/MLA/Chicago/BibTeX from any bookmark; Zotero export path.

### 6.4 Rediscovery
- **"On this day" / resurfacing:** daily digest of N old bookmarks matched to your current interests.
- ★ **"More like this"** on every bookmark via embedding neighbors — one click from any bookmark.
- ★ **Topic clusters:** automatic clustering of the library into browsable topics (HDBSCAN over embeddings).
- **Timeline view:** browse by when saved / when published.

### 6.5 Automation (Rules Engine)
IFTTT-style: **WHEN** *(saved / tagged / from domain X / keyword matched)* **THEN** *(add tag, move to collection, mark read, notify, call webhook, set reminder)*. Rules can also auto-route saves: *"anything from github.com → Collection: Code, tag:repo."*

### 6.6 AI Layer — "Ask Cove"
- Conversational interface over the library: *find* (vague memory → results with source links), *summarize* (article/video/cluster; "compare these two"), *organize* (mutations require approval), *rediscover* ("what topics do I save most?").
- Every answer **cites sources** (bookmarks) — no hallucinated library content.
- ★ **MCP server**: expose search/fetch/summarize tools to Claude, ChatGPT, Cursor, Raycast. Your library becomes an external brain for any AI assistant.
- Runs on a self-hosted/open-source LLM option (privacy parity).

### 6.7 Sharing & Collaboration (v2)
- Public collection pages (curated, SEO-able), share-by-link with permissions (view/comment/contribute), team workspaces, per-bookmark discussion.
- Export everything: HTML (browser-compatible), Markdown, JSON, WARC. **No lock-in. Ever.**

### 6.8 Cross-Platform & Integration
Web app (PWA) → macOS/Windows (Tauri, global hotkey ⌘K, ★ Spotlight/Windows Search registration) → iOS/Android (offline-first) → CLI (`Cove search "that rust thing"`) → ★ self-host Docker distribution (open-source core), Zapier/Make.

**Architecture for the second scenario (team/scale) — plumbed, not built:**
Row-level `user_id`/`workspace_id` on every table; permission-aware query layer; per-workspace index namespaces; saved-search sharing; SSO-ready auth layer. Teams ship in M4 without schema surgery.

---

## 7. ★ Search — The Crown Jewel (Deep Dive)

### 7.1 Search Experience (what the user feels)

| Capability | Description |
|---|---|
| **Universal palette** | ⌘K from anywhere: search bookmarks, notes, highlights, commands, tags. Search-as-you-type, p95 < 150ms. |
| **Everything is indexed** | Titles, URLs, descriptions, **full archived page text**, transcripts, OCR text, notes, highlights, tags, collection names, PDF text — all with `source_type` facets. |
| **Semantic / natural language** | "that article about database indexing I saved last summer", "papers arguing against microservices", "the recipe with miso and eggplant". Understands *concepts*, not just keywords. |
| **Typo & fuzzy tolerance** | "postgress exstension" → PostgreSQL extension. Phonetic matching (Soundex/Metaphone layer) for names. |
| **Multi-language** | Language detection per document; CJK tokenization; **pinyin search for Chinese content**; cross-language semantic matching (query in EN finds semantically-related ZH docs). |
| **Query DSL** | `tag:ai domain:arxiv.org after:2024-01 is:unread has:note "vector database" -tag:read OR lang:zh` — boolean, phrase, negation, field scoping, ranges, wildcards, regex mode (`re:"v\d+\.\d+"`). |
| **Natural language → DSL** | An LLM layer translates prose into DSL + a semantic query, showing you the parsed interpretation (transparent, editable). Entity recognition ("that thing by Simon Willison" → author match). |
| **Intent modes ★** | Toggle *Fuzzy recall* (semantic-heavy) vs *Exact hunt* (lexical-heavy) vs *Research* (passage-level, cited). |
| **Conversational search ★** | "Ask Cove" follow-ups carry query context: *"only ones from 2023"* → filters applied to previous results; RAG answers with citations. |
| **Faceted filters** | Domain, tag, collection, date saved/published, read state, content type, language, word count, site. Instant counts on each facet. |
| **Passage-level results** | For long archived pages, match *the paragraph* you're thinking of, not just the page. Jump straight to the highlighted passage. |
| **Saved searches & smart folders** | Any query can be pinned as a live collection with a badge count. |
| **Search history & resumption** | Recent queries, re-run in one key, "continue where you left off" on another device. |
| **Zero-result recovery** | Spelling suggestions, filter relaxation ("drop `after:2024` — 12 older matches"), semantic fallback, ★ "ask Cove to widen". |
| **Search inside a page** | In Reader mode, ⌘F across the archived text including originally-JS-rendered content. |
| **Related & expand** | "Similar to this result" / "Expand query with related terms" one click away. |
| **Voice search (mobile)** | Speak the idea, semantic retrieval handles it. |

### 7.2 Retrieval Architecture

```
                         ┌──────────────────────────────┐
   Capture ──────────────▶│      INGESTION PIPELINE      │
  (ext/share/API)        │                              │
                         │ 1. Canonicalize URL, dedupe  │
                         │ 2. Fetch (headless browser   │
                         │    for JS SPAs; 5s budget)   │
                         │ 3. Extract (trafilatura/     │
                         │    Readability) + metadata   │
                         │ 4. Lang-detect → tokenize    │
                         │ 5. Chunk → embed (passages)  │
                         │ 6. OCR if image-only         │
                         │ 7. Write to stores below     │
                         └──────┬──────────┬────────────┘
                                │          │
              ┌─────────────────▼──┐   ┌───▼──────────────────┐
              │  LEXICAL INDEX     │   │  VECTOR INDEX         │
              │  (Typesense /      │   │  (pgvector HNSW or    │
              │   OpenSearch:      │   │   Qdrant; 1024-dim    │
              │   BM25 + analyzers │   │   fp16, per-passage)  │
              │   per language)    │   │                       │
              └─────────┬──────────┘   └────────┬──────────────┘
                        │    QUERY TIME         │
                        ▼                       ▼
              ┌─────────────────────────────────────────────┐
              │              QUERY UNDERSTANDING            │
              │  spell-correct · synonym expansion · NL→DSL │
              │  query classification · entity extraction   │
              └──────────────────┬──────────────────────────┘
                                 ▼
              ┌─────────────────────────────────────────────┐
              │            HYBRID RETRIEVAL                 │
              │  lexical top-100  ⊕  semantic top-100       │
              │  → Reciprocal Rank Fusion (RRF)             │
              └──────────────────┬──────────────────────────┘
                                 ▼
              ┌─────────────────────────────────────────────┐
              │              RE-RANKING                     │
              │  Stage 1: cross-encoder (bge-reranker) @top-50│
              │  Stage 2: personalization (LR model:         │
              │   click history, recency decay, source trust, │
              │   read state, save frequency)                │
              └──────────────────┬──────────────────────────┘
                                 ▼
              Snippet generation + passage offsets → Results
```

**Key decisions & rationale:**
- **Hybrid (BM25 + vectors) with RRF fusion**, not vector-only. Lexical nails exact identifiers (`ECONNRESET`, `PRD-1234`); vectors nail "the idea I half-remember." RRF is parameter-light and robust — no score calibration pain.
- **Passage-level embeddings** (512-token chunks, 10% overlap) because a 3,000-word saved article is *several* possible answers, not one.
- **Cross-encoder rerank** only on top-50 — quality jump is massive, latency cost is bounded (~30–80ms on a small GPU or via a rerank API).
- **Embedding model:** `bge-m3` (multilingual, 1024-dim, strong on CJK) self-hosted, or `text-embedding-3-large` for API simplicity. Vectors stored fp16: **1M bookmarks ≈ 15–25M passages ≈ ~40GB** raw — sharded; personal libraries (10k–100k links) are trivially single-node.
- **Offline search:** mobile keeps a local SQLite FTS5 index + on-device embedding model (MiniLM via Core ML / TFLite) for semantic recall with zero network. Search must work on a plane.

### 7.3 Personalization & Learning Signals
Implicit feedback loop: result opened → +1; opened and highlighted → +2; scrolled past repeatedly → −1; manual re-rank (drag result) → strong signal. Features feed a lightweight LTR model (start with hand-tuned weights + recency/frequency decay; graduate to LambdaMART). ★ Highlight/save behavior is a strong relevance signal. Explicit controls: "pin this result for these queries," "never show this domain."

### 7.4 Performance Budgets

| Metric | Target |
|---|---|
| Type-to-result (palette) | p95 < 150ms |
| Full query w/ semantic | p95 < 600ms |
| NL query (LLM parse) | p95 < 2.5s (streaming interpretation) |
| Index freshness | Saved bookmark searchable < 5s (metadata); < 60s (full text + embeddings) |
| Library scale | 500k bookmarks with no perceptible degradation |

### 7.5 Relevance Evaluation (non-negotiable engineering practice)
- **Golden query set** (500+ queries with judged relevance) per persona → offline NDCG@10, MRR, zero-result rate. ★ Per-corpus-type eval (web text vs transcripts vs PDFs).
- **Regression harness** runs on every index/analyzer/ranker change; CI blocks merges that drop NDCG > 1%.
- **Online:** search→open conversion, reformulation rate (lower = better), time-to-first-click.
- **Curation of synonyms** surfaced to users ("We matched 'car' to 'automobile' — teach us").

---

## 8. Data Model (abridged)

```
bookmark(id, user_id, workspace_id, url, canonical_url, url_hash, title, description,
         site_name, author, published_at, lang, favicon_url, og_image,
         state, favorite, archived, created_at, updated_at, last_crawled_at)

content(bookmark_id, extracted_text, extraction_version, text_hash, lang)

passage(id, bookmark_id, ord, text, start_offset, source_type, embedding vector(1024))

tag(id, user_id, name, color)          bookmark_tag(bookmark_id, tag_id, source)
collection(id, user_id, parent_id, name, query_dsl, kind)
highlight(id, bookmark_id, text, start, end, color, note)
snapshot(id, bookmark_id, kind, storage_key, bytes, created_at)
saved_search(id, user_id, query_dsl, name)
rule(id, user_id, trigger_json, actions_json, enabled)
search_event(id, user_id, query, filters, results_json, clicked_id, latency_ms)
```

Indexes: `url_hash` unique per user; GIN/FTS on extracted text; HNSW on embeddings; composite on `(user_id, created_at DESC)`. Row-level `user_id`/`workspace_id` on every table for team-scale plumbing.

---

## 9. Tech Stack (opinionated defaults)

| Layer | Choice | Why |
|---|---|---|
| Clients | React + TypeScript (web/PWA), Tauri (desktop), Swift/Kotlin or React Native (mobile) | Shared core logic; Tauri = tiny footprint + global hotkeys |
| Local store | SQLite + FTS5 (+ on-device vectors) | Offline-first, one file, battle-tested sync via CRDTs |
| API | TypeScript (Fastify) or Rust (Axum) for the retrieval path | Rust where latency matters; TS for velocity elsewhere |
| Primary DB | PostgreSQL + pgvector | One system for relational + vector at personal scale |
| Lexical search | Typesense (simple, fast) or OpenSearch (if teams/enterprise) | BM25, facets, typo tolerance built-in |
| Vector index | pgvector HNSW → Qdrant at scale | Avoid infra sprawl until needed |
| Crawler | Headless Chromium pool + trafilatura; queue via Redis/BullMQ | JS-heavy pages are table stakes |
| Embeddings | bge-m3 self-hosted (TGI) or OpenAI | Multilingual quality |
| Reranker | bge-reranker-v2 via Triton | Big quality/latency win |
| Sync | Custom CRDT over E2EE-optional channel | Local-first principle |
| Storage | S3-compatible (R2) for snapshots; WARC format | Cheap, standard, exportable |

**Privacy posture:** encrypted at rest; optional **E2EE mode** (search degrades to on-device index only — clearly communicated); GDPR export/delete; no content sold, no ad targeting, ever.

---

## 11. Success Metrics

- **North star:** median Time-to-Retrieve < 5s; retrieval success (found without resorting to Google) > 95%.
- Activation: ≥ 10 saves + ≥ 3 successful searches in week 1.
- D30 retention (target ≥ 40% for consumer), saves/WAU ≥ 5.
- Search engagement: ≥ 60% of WAU use search; zero-result rate < 2%; reformulation rate < 15%.
- ★ Leading indicators: Ask Cove answer→open-source rate > 60%, highlight-per-active-user/week, Library Health score.

---

## 12. Roadmap

| Milestone | Scope | Duration |
|---|---|---|
| **M0 — "Findable"** | Extension + web app, capture, library, lexical full-text search (titles/tags/page text), filters, ⌘K, **+ Library Health (dedupe/broken links)** | 6 weeks |
| **M1 — "Archived"** | Snapshots, reader mode, importers, link-rot monitor, tags/collections, notes, **+ RSS/newsletters, transcripts ingestion, citations** | 6 weeks |
| **M2 — "Semantic"** | Embeddings, hybrid retrieval, NL→DSL, reranking, saved searches, personalization v1, eval harness, **+ Ask Cove v1 (find + summarize), MCP server** | 8 weeks |
| **M3 — "Everywhere"** | Mobile apps, offline search, highlights, read-it-later, resurfacing digests, rules engine, **+ TTS, Kindle send, self-host Docker GA** | 8 weeks |
| **M4 — "Together"** | Teams, public collections, API/webhooks, CLI, SSO, **shared saved searches, Ask Cove: Organize (approve-flow)** | 8 weeks |

---

## 13. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Crawling blocked / JS-heavy SPAs yield empty text | Headless render fallback; user-visible "extraction failed" state + manual paste; re-crawl queue |
| Embedding cost at scale | Batch inference, fp16, quantized ONNX for tier-2 docs; cache by content hash |
| Relevance feels "off" at launch (cold start) | Ship the eval harness *before* the feature; seed synonym lists; let users pin/negate results |
| Archiving legal exposure | Personal-use storage only; robots.txt respect for fetches; takedown path; no public republication by default |
| Sync conflicts across devices | CRDT field-level merge; last-writer-wins on title; union on tags |
| Feature bloat eroding the core | Principle #1 is enforced at roadmap review: every feature must answer "how does this improve retrieval?" |

---

## Appendix — Competitive Feature Harvest (basis for the ★ additions)

| Borrowed idea | Source | Cove implementation |
|---|---|---|
| Conversational library assistant | Raindrop Stella | "Ask Cove" — NL search, summarize, organize, rediscover; *suggest-then-approve* for all mutations (hard rule) |
| YouTube transcript ingestion | Raindrop, Readwise | Transcript as passage corpus — video content becomes searchable text |
| AI auto-tagging on ingest | Karakeep | Classifier suggests tags; user feedback trains it |
| Duplicate & broken-link hygiene | Raindrop, Pinboard | Library Health dashboard |
| Highlights as first-class + resurfacing | Readwise | Highlight corpus searchable; daily "Resurface" digest |
| TTS / audio version | Readwise | Listen-to-any-bookmark (Pro) |
| Kindle send + e-ink mode | Readwise | Send-to-Kindle; low-distraction reader |
| RSS/newsletter/X-thread capture | Readwise | Feeds + personal email ingest; threads flattened to text |
| MCP server + CLI | Readwise, Fabric, Raindrop | Cove MCP; `Cove` CLI |
| Saved searches as live collections | Zotero | Smart Collections |
| Citations & bibliography | Zotero | One-click APA/MLA/Chicago/BibTeX |
| Spotlight / system search | Anybox | OS search registration + global ⌘K |
| Self-hosting option | Karakeep | Open-source core + Docker self-host tier |
| Total export, bootstrapped trust | Readwise | Export-everything promise; no lock-in |

---

**Note on scope:** This PRD is production-ready at the product/architecture level (object model, data model, stack, performance budgets, eval harness, risks, roadmap). Operational production details — uptime SLAs, monitoring/alerting runbooks, support processes, security certifications, and Edge-extension implementation specifics (browser API versions, store distribution) — are not covered in the source material and would need separate definition. The "hundreds of bookmarks" requirement is comfortably exceeded: the design targets personal libraries of 10k–100k links on a single node and 500k bookmarks with no perceptible degradation.