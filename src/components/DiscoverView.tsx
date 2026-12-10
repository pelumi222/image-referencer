"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ImageAnalysis, SearchImage, SearchResponse } from "@/lib/search";
import { fetchRemoteImage, prepareImage, toSmallJpeg } from "@/lib/image";
import { useStore } from "./Store";
import { Chip } from "./Inspector";
import SourcesPanel, { sourcesOff } from "./SourcesPanel";
import { type RankContext, contextFromAnalysis, contextFromKeyword, rankBatch } from "@/lib/rank";
import { type SignalKind, type TasteModel, EMPTY_MODEL, matchedDesigners, tasteBonus, tasteBrief, toTasteImage } from "@/lib/taste";
import { loadTaste, record, recordSearch } from "@/lib/tasteClient";
import TastePanel from "./TastePanel";

type Provider = "search" | "google";
/** `only` limits a stream to one source, e.g. Vogue Runway for designer names. */
type Stream = { q: string; provider: Provider; only?: string };

type Feed = {
  streams: Stream[];
  /** Results already fetched (e.g. Google Lens matches), merged in with the first batch after Vogue */
  extra?: SearchImage[];
  /** next page to fetch per query, or 0 when that query has no more */
  pages: number[];
  cursor: number;
  /** ranked candidates waiting for the visual check */
  pending: SearchImage[];
  /** what the visual check compares candidates with; absent when judging is off */
  judge?: Judge;
  /** rotation through the web-wide Google streams */
  gcursor: number;
  /** what the ranking layer scores results against */
  ctx: RankContext;
  /** the recorded search this feed belongs to (taste memory) */
  search?: string;
  designers: string[];
};

type Judge = { reference?: string; brief: string };
/** Candidates checked per round (two Gemini calls of 16) */
const JUDGE_BATCH = 32;
/** Minimum visual score (0-10) to be shown */
const MIN_SCORE = 6;

/**
 * Ask the visual judge to score candidates against the reference; keep only strong matches, best first.
 * If judging is unavailable (no key, rate limit), fall back to the ranked list.
 */
async function judge(cands: SearchImage[], j: Judge, ctx: RankContext): Promise<SearchImage[]> {
  const chunks: SearchImage[][] = [];
  for (let i = 0; i < cands.length; i += 16) chunks.push(cands.slice(i, i + 16));
  const results: ({ r: SearchImage; s: number }[] | null)[] = [];
  for (const chunk of chunks) results.push(await judgeChunk(chunk));
  async function judgeChunk(chunk: SearchImage[]) {
    // One retry after a short pause: Gemini's free tier is often briefly busy
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/judge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...j, candidates: chunk.map((r) => ({ id: r.id, url: r.thumb })) }),
        });
        if (!res.ok) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        const { scores } = (await res.json()) as { scores: Record<string, { score: number }> };
        return chunk
          .map((r) => ({ r, s: (scores[r.id]?.score ?? 0) + (r.source === "vogue" ? 1 : 0) }))
          .filter((x) => x.s >= MIN_SCORE);
      } catch {
        // network error: retry
      }
    }
    return null;
  }
  const judged = results.flatMap((x, i) => x ?? chunks[i].map((r) => ({ r, s: MIN_SCORE })));
  // Among the strong matches, learned taste breaks ties and lifts what people tend to keep
  const t = (r: SearchImage) => 0.3 * tasteBonus(r, ctx.taste, ctx.designers);
  return judged.sort((a, b) => b.s + t(b.r) - (a.s + t(a.r))).map((x) => x.r);
}

/** The written brief the visual judge reads alongside the reference image */
function briefFrom(a: ImageAnalysis) {
  const c = a.criteria;
  const parts = c
    ? [`Clothes: ${c.clothes.join(", ")}`, `Pose: ${c.pose.join(", ")}`, `Composition: ${c.composition.join(", ")}`, `Light and colour: ${c.light.join(", ")}`, `Mood: ${c.mood.join(", ")}`]
    : [`Clothes: ${a.garments.map((g) => g.item).join(", ")}`, `Mood: ${a.mood.summary}`];
  return parts.join(". ");
}

type Reference = { src: string; palette: string[]; analysis?: ImageAnalysis; note?: string };

const STARTERS = ["90s minimalism", "quiet luxury", "gorpcore", "parisian chic", "y2k streetwear", "linen summer", "dark academia", "western"];

export default function DiscoverView() {
  const store = useStore();
  const { projects, targetProjectId, setTargetProjectId, addUrlToLibrary, addBlobsToLibrary, placeOnProject, library, setView } = store;

  const [input, setInput] = useState("");
  const [title, setTitle] = useState<string | null>(null);
  const [reference, setReference] = useState<Reference | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [results, setResults] = useState<SearchImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const feed = useRef<Feed | null>(null);
  const seen = useRef(new Set<string>());
  const runId = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [showSources, setShowSources] = useState(false);
  const [showTaste, setShowTaste] = useState(false);

  // Taste memory: what people keep and reject teaches the ranking (src/lib/taste.ts)
  const [taste, setTaste] = useState<TasteModel>(EMPTY_MODEL);
  const tasteRef = useRef<TasteModel>(EMPTY_MODEL);
  const [reacted, setReacted] = useState<Record<string, SignalKind>>({});
  const relearn = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyTaste = useCallback((m: TasteModel) => {
    tasteRef.current = m;
    setTaste(m);
    // Batches still to come in the current feed use what was just learned
    if (feed.current) feed.current.ctx = { ...feed.current.ctx, taste: m };
  }, []);
  useEffect(() => {
    loadTaste().then(applyTaste);
  }, [applyTaste]);

  const signal = useCallback(
    (r: SearchImage, kind: SignalKind, position?: number) => {
      const f = feed.current;
      if (!f?.search) return;
      record([{ search: f.search, kind, image: toTasteImage(r), designers: matchedDesigners(r, f.designers), position }]);
      if (kind === "shown") return;
      setReacted((m) => ({ ...m, [r.id]: kind === "like" || kind === "dislike" ? kind : m[r.id] ?? kind }));
      if (relearn.current) clearTimeout(relearn.current);
      relearn.current = setTimeout(() => loadTaste().then(applyTaste), 1500);
    },
    [applyTaste],
  );

  // An image counts as seen once half of it has been on screen
  const shownIds = useRef(new Set<string>());
  const viewer = useRef<IntersectionObserver | null>(null);
  const resultsRef = useRef<SearchImage[]>([]);
  useEffect(() => {
    resultsRef.current = results;
  });
  useEffect(() => {
    viewer.current = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const id = (e.target as HTMLElement).dataset.rid!;
          viewer.current?.unobserve(e.target);
          if (shownIds.current.has(id)) continue;
          shownIds.current.add(id);
          const i = resultsRef.current.findIndex((r) => r.id === id);
          if (i >= 0) signal(resultsRef.current[i], "shown", i);
        }
      },
      { threshold: 0.5 },
    );
    return () => viewer.current?.disconnect();
  }, [signal]);
  const observe = useCallback((el: HTMLElement | null) => {
    if (el) viewer.current?.observe(el);
  }, []);

  const savedUrls = new Set(library.map((p) => p.sourceUrl));
  const [googleOn, setGoogleOn] = useState(false);

  // Google Images / Lens are only used when the server has a SerpApi key
  useEffect(() => {
    fetch("/api/google/status")
      .then((r) => r.json())
      .then((j: { enabled?: boolean }) => setGoogleOn(Boolean(j.enabled)))
      .catch(() => {});
  }, []);

  const loadMore = useCallback(async () => {
    const f = feed.current;
    if (!f || loading) return;
    const liveNow = () => f.pages.map((p, i) => (p > 0 ? i : -1)).filter((i) => i >= 0);
    if (!liveNow().length && !f.pending.length) return;
    const id = runId.current;
    setLoading(true);
    try {
     // Keep going (up to 4 rounds) until enough strong matches are found to fill the screen
     let shown = 0;
     for (let round = 0; round < 4 && shown < 12; round++) {
     const live = liveNow();
     if (!live.length && !f.pending.length) break;
     // Fetch more candidates only when the queue waiting for the visual check runs low
     if (live.length && f.pending.length < JUDGE_BATCH) {
      // Every batch runs in parallel: designer streams (Vogue Runway) always,
      // plus 2 web-wide Google queries and 3 curated-source queries, rotating through all of them
      const pinned = live.filter((i) => f.streams[i].only);
      const web = live.filter((i) => !f.streams[i].only && f.streams[i].provider === "google");
      const others = live.filter((i) => !f.streams[i].only && f.streams[i].provider !== "google");
      const batch: number[] = [...pinned];
      const nWeb = Math.min(2, web.length);
      const nOthers = Math.min(3, others.length);
      for (let k = 0; k < nWeb; k++) batch.push(web[(f.gcursor + k) % web.length]);
      for (let k = 0; k < nOthers; k++) batch.push(others[(f.cursor + k) % others.length]);
      f.gcursor = (f.gcursor + nWeb) % Math.max(1, web.length);
      f.cursor = (f.cursor + nOthers) % Math.max(1, others.length);
      const errors: string[] = [];
      const responses = await Promise.all(
        batch.map(async (qi) => {
          const { q, provider, only } = f.streams[qi];
          try {
            const off = provider === "search" ? sourcesOff().join(",") : "";
            const res = await fetch(
              `/api/${provider}?q=${encodeURIComponent(q)}&page=${f.pages[qi]}${off ? `&off=${off}` : ""}${only ? `&only=${only}` : ""}`,
            );
            const json = (await res.json()) as SearchResponse & { error?: string };
            if (!res.ok) throw new Error(json.error || "Search failed");
            f.pages[qi] = json.hasMore ? f.pages[qi] + 1 : 0;
            return json.results;
          } catch (e) {
            // One source failing shouldn't stop the others
            f.pages[qi] = 0;
            errors.push(e instanceof Error ? e.message : "Search failed");
            return [];
          }
        }),
      );
      if (id !== runId.current) return;
      if (errors.length === batch.length && f.pages.every((p) => p === 0) && seen.current.size === 0) {
        throw new Error(errors[0]);
      }
      // Designer matches from Vogue Runway rank first; the other sources are interleaved after them
      const interleave = (lists: SearchImage[][]) => {
        const out: SearchImage[] = [];
        const max = Math.max(0, ...lists.map((r) => r.length));
        for (let i = 0; i < max; i++) for (const r of lists) if (r[i]) out.push(r[i]);
        return out;
      };
      const mixed = [
        ...interleave(responses.filter((_, k) => f.streams[batch[k]].only)),
        ...interleave([...(f.extra ? [f.extra] : []), ...responses.filter((_, k) => !f.streams[batch[k]].only)]),
      ];
      f.extra = undefined;
      // The ranking layer: drop junk and duplicates, best matches first
      f.pending.push(...rankBatch(mixed, f.ctx, seen.current));
     }
      // The visual check: Gemini compares each candidate with the reference and drops weak matches
      const take = f.pending.splice(0, f.judge ? JUDGE_BATCH : f.pending.length);
      const fresh = f.judge ? await judge(take, f.judge, f.ctx) : take;
      if (id !== runId.current) return;
      shown += fresh.length;
      setResults((prev) => [...prev, ...fresh]);
     }
      setExhausted(f.pages.every((p) => p === 0) && !f.pending.length);
    } catch (e) {
      if (id === runId.current) setError(e instanceof Error ? e.message : "Search failed");
    } finally {
      if (id === runId.current) setLoading(false);
    }
  }, [loading]);

  /**
   * Start a new results feed. Every query goes to Google Images (the whole web, when set up)
   * and to our approved sources. `first` results (e.g. Google Lens matches) lead the feed.
   * Search procedure for a reference photo: matched designers go to Vogue Runway first,
   * then the analysis queries fill in from the other fashion sources.
   */
  function startFeed(
    queries: string[],
    label: string,
    ctx: RankContext,
    opts: { first?: SearchImage[]; designers?: string[]; judge?: Judge; search?: string } = {},
  ) {
    runId.current++;
    shownIds.current = new Set();
    setReacted({});
    ctx = { ...ctx, taste: tasteRef.current };
    const learned = tasteBrief(tasteRef.current);
    const judgeOpts = opts.judge && learned && !opts.judge.brief.includes("Learned taste") ? { ...opts.judge, brief: opts.judge.brief + learned } : opts.judge;
    const vogue: Stream[] = sourcesOff().includes("vogue")
      ? []
      : (opts.designers ?? []).map((d) => ({ q: d, provider: "search" as const, only: "vogue" }));
    const google: Stream[] = googleOn
      ? queries.map((q) => ({ q, provider: "google" as const }))
      : [];
    const streams: Stream[] = [...vogue, ...google, ...queries.map((q) => ({ q, provider: "search" as const }))];
    // With designer streams, Vogue leads and `first` results join the first batch; otherwise they lead.
    const first = opts.first ?? [];
    seen.current = new Set();
    // Everything, Lens matches included, goes through the visual check before it's shown
    feed.current = {
      streams,
      pages: streams.map(() => 1),
      cursor: 0,
      gcursor: 0,
      ctx,
      pending: [],
      judge: judgeOpts,
      search: opts.search,
      designers: opts.designers ?? [],
      extra: first.length ? first : undefined,
    };
    const lead: SearchImage[] = [];
    setResults(lead);
    setError(null);
    setLoading(false);
    setExhausted(false);
    setTitle(label);
    setKick((k) => k + 1);
  }

  // Kick off the first page whenever a new feed starts
  const [kick, setKick] = useState(0);
  useEffect(() => {
    if (kick && feed.current && !loading) loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kick]);

  // Infinite scroll
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), { rootMargin: "1200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  async function searchKeyword(q: string) {
    const query = q.trim();
    if (!query) return;
    setReference(null);
    setInput(query);
    const search = recordSearch({ kind: "keyword", query, designers: [] });
    startFeed(
      [query, `${query} outfit`, `${query} street style`, `${query} editorial`, `${query} details`],
      `“${query}”`,
      contextFromKeyword(query),
      { judge: { brief: `Fashion images for a mood board about: ${query}` }, search: await search },
    );
  }

  /** Google Lens visual matches for a photo (by its web address, or uploaded as a small JPEG). */
  async function lensMatches(target: { url: string } | { image: string }): Promise<SearchImage[]> {
    if (!googleOn) return [];
    try {
      const res = await fetch("/api/google/lens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
      });
      if (!res.ok) return [];
      return ((await res.json()) as SearchResponse).results;
    } catch {
      return [];
    }
  }

  async function searchByImage(blob: Blob, webUrl?: string) {
    setError(null);
    setAnalyzing(true);
    runId.current++;
    feed.current = null;
    setResults([]);
    try {
      const prepared = await prepareImage(blob);
      setReference({ src: prepared.src, palette: prepared.palette });
      setTitle("your reference");
      // Ask Google Lens for look-alikes and Claude for the mood, at the same time
      const small = await toSmallJpeg(prepared.src, 512, 0.75);
      const [lens, res] = await Promise.all([
        lensMatches(webUrl ? { url: webUrl } : { image: small }),
        fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: prepared.src }),
        }),
      ]);
      const json = await res.json();
      if (res.ok) {
        const analysis = json as ImageAnalysis;
        // Designers people have kept before move up the list (Vogue Runway is searched for each)
        const dw = tasteRef.current.designers;
        analysis.designers = [...(analysis.designers ?? [])].sort(
          (a, b) => (dw[b.name.toLowerCase()] ?? 0) - (dw[a.name.toLowerCase()] ?? 0),
        );
        setReference({ src: prepared.src, palette: prepared.palette, analysis });
        const designers = analysis.designers.map((d) => d.name);
        const search = await recordSearch({ kind: "image", query: analysis.queries[0] ?? "reference photo", analysis, designers, reference: small });
        startFeed(analysis.queries, "your reference", contextFromAnalysis(analysis), {
          first: lens,
          designers,
          judge: { reference: small, brief: briefFrom(analysis) },
          search,
        });
      } else {
        // Without analysis we don't guess from colours alone: that gives unrelated results.
        // Show Google Lens look-alikes if available, otherwise explain what's missing.
        const note =
          res.status === 503
            ? "Image analysis isn't switched on yet, so we can't read this photo's clothes, pose, composition and mood."
            : json.error || "Couldn't analyse that image.";
        setReference({ src: prepared.src, palette: prepared.palette, note });
        runId.current++;
        feed.current = null;
        setResults(lens);
        setExhausted(true);
      }
    } catch {
      setError("Could not read that image.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function save(r: SearchImage, toProject: boolean) {
    setSavingIds((s) => [...s, r.id]);
    try {
      const photo = await addUrlToLibrary(r.full, { credit: r.credit, styleTags: reference?.analysis?.styleTags });
      signal(r, toProject ? "project" : "save", results.indexOf(r));
      if (toProject && targetProjectId) placeOnProject(targetProjectId, [photo]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save that image.");
    } finally {
      setSavingIds((s) => s.filter((x) => x !== r.id));
    }
  }

  async function similar(r: SearchImage) {
    signal(r, "similar", results.indexOf(r));
    try {
      scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
      await searchByImage(await fetchRemoteImage(r.thumb), r.full);
    } catch {
      setError("Could not load that image.");
    }
  }

  // Paste an image anywhere on Discover to search by it
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        searchByImage(file);
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const targetName = projects.find((p) => p.id === targetProjectId)?.name;

  return (
    <div
      ref={scroller}
      className="relative min-h-0 flex-1 overflow-y-auto"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
        if (file) searchByImage(file);
      }}
    >
      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-paper/80 text-xl font-normal">
          Drop to search by this image
        </div>
      )}

      {showSources && (
        <SourcesPanel
          onClose={() => setShowSources(false)}
          onChange={() =>
            title &&
            feed.current &&
            startFeed(
              feed.current.streams.filter((st) => st.provider === "search" && !st.only).map((st) => st.q),
              title,
              feed.current.ctx,
              { judge: feed.current.judge, search: feed.current.search },
            )
          }
        />
      )}

      {showTaste && <TastePanel model={taste} onClose={() => setShowTaste(false)} />}

      {/* Search header */}
      <div className="sticky top-0 z-20 bg-background/90 px-6 py-4 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-3">
          <form
            className="flex min-w-[280px] flex-1 items-center border-b border-ink/30 focus-within:border-ink"
            onSubmit={(e) => {
              e.preventDefault();
              searchKeyword(input);
            }}
          >
            
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Search a mood — “90s minimalism”, “red satin”"
              className="min-w-0 flex-1 bg-transparent py-2.5 text-lg outline-none placeholder:text-neutral-400"
            />
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) searchByImage(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="mr-1 px-3 py-1.5 text-sm text-neutral-600 hover:bg-sage"
              title="Search by image"
            >
              Search by image
            </button>
            <button className="m-1 bg-ink px-4 py-1.5 text-sm font-normal text-white hover:bg-neutral-700">
              Search
            </button>
          </form>
          <button onClick={() => setShowSources(true)} className="text-sm text-neutral-500 hover:text-ink">
            Sources
          </button>
          <button
            onClick={() => setShowTaste(true)}
            className="text-sm text-neutral-500 hover:text-ink"
            title="What the app has learned from your reactions"
          >
            Taste <span className="caption">{"{"}{taste.signals}{"}"}</span>
          </button>
          <label className="flex items-center gap-2 text-sm text-neutral-500">
            Save to
            <select
              value={targetProjectId ?? ""}
              onChange={(e) => setTargetProjectId(e.target.value)}
              className="border border-mist px-2 py-1.5 text-neutral-900"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="px-6 py-5">
        {/* Empty state */}
        {!title && !analyzing && (
          <div className="smoke relative -mx-6 -mt-5 flex min-h-[calc(100vh-80px)] flex-col items-center justify-center overflow-hidden px-6 text-center">
            <p className="caption absolute top-8 hidden text-neutral-600 md:block">Image Referencer® — Visual search</p>

            {/* Frosted drop frame, with the headline running across it */}
            <div className="relative flex items-center justify-center">
              <button
                onClick={() => fileInput.current?.click()}
                className="glass flex aspect-[3/4] w-44 flex-col items-center justify-end pb-4 text-paper/80 transition hover:text-paper md:w-52"
                aria-label="Search by image"
              >
                <span className="caption">{"{ Drop a photo }"}</span>
              </button>
              <h2 className="dot-type pointer-events-none absolute whitespace-nowrap text-5xl font-medium leading-none tracking-tight md:text-8xl">
                Find the Mood
              </h2>
            </div>

            <p className="mt-8 text-xl tracking-tight text-paper/85 md:text-2xl">Keep the reference.</p>
            <p className="caption mt-3 max-w-xs text-paper/60">
              Type a keyword, or drop a photo anywhere on this page
            </p>

            <div className="mt-10 flex max-w-xl flex-wrap justify-center gap-x-4 gap-y-2">
              {STARTERS.map((s) => (
                <button key={s} onClick={() => searchKeyword(s)} className="caption text-neutral-600 hover:text-ink">
                  {s}
                </button>
              ))}
            </div>
            <p className="caption absolute bottom-6 left-6 hidden text-left text-neutral-600 md:block">
              {"{IMG_REF}"}
              <br />
              Collected, not copied
            </p>
            <p className="caption absolute bottom-6 right-6 hidden text-right text-neutral-600 md:block">
              Mood boards
              <br />
              on an endless canvas
            </p>
          </div>
        )}

        {/* Reference summary */}
        {reference && (
          <div className="mb-5 flex gap-4 border border-mist/70 bg-paper p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={reference.src} alt="Your reference" className="h-36 w-28 shrink-0 object-cover" />
            <div className="min-w-0 flex-1 text-sm">
              {analyzing ? (
                <p className="caption text-neutral-500">Analysing clothes, composition, pose and mood…</p>
              ) : (
                <>
                  {reference.analysis && <AnalysisBreakdown analysis={reference.analysis} />}
                  {reference.note && <p className="text-amber-700">{reference.note}</p>}
                  <div className="mt-2 flex gap-1">
                    {reference.palette.map((c) => (
                      <span key={c} className="h-5 w-8 border border-black/10" style={{ background: c }} title={c} />
                    ))}
                  </div>
                  {reference.analysis && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {reference.analysis.queries.map((q) => (
                        <Chip key={q} label={q} onClick={() => searchKeyword(q)} />
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="mt-3 flex gap-2">
                <button
                  onClick={async () => {
                    const blob = await (await fetch(reference.src)).blob();
                    const [photo] = await addBlobsToLibrary([{ blob, meta: { styleTags: reference.analysis?.styleTags } }]);
                    if (targetProjectId) placeOnProject(targetProjectId, [photo]);
                  }}
                  className="border border-mist px-3 py-1 hover:bg-sage"
                >
                  Save reference to {targetName ?? "project"}
                </button>
              </div>
            </div>
          </div>
        )}

        {title && !analyzing && (
          <p className="mb-3 text-sm text-neutral-500">
            {results.length} images like {title}
            {loading && " · finding and checking more images…"}
          </p>
        )}
        {analyzing && !reference && <p className="text-neutral-500">Reading your image…</p>}
        {error && (
          <div className="mb-4 bg-red-50 px-4 py-2 text-sm text-red-700">
            {error}{" "}
            <button onClick={() => setError(null)} className="underline">
              Retry
            </button>
          </div>
        )}

        {/* Masonry results */}
        <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 xl:columns-5">
          {results.map((r) => {
            const saved = savedUrls.has(r.full);
            const saving = savingIds.includes(r.id);
            const liked = reacted[r.id] === "like";
            return (
              <div key={r.id} ref={observe} data-rid={r.id} className="group relative mb-3 break-inside-avoid overflow-hidden bg-sage">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={r.thumb}
                  alt={r.alt}
                  loading="lazy"
                  className="w-full"
                  style={{ aspectRatio: `${r.width} / ${r.height}` }}
                />
                <div className="absolute inset-0 flex flex-col justify-between p-2 opacity-0 transition-opacity group-hover:opacity-100">
                  <div className="flex justify-between gap-1.5">
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => !liked && signal(r, "like", results.indexOf(r))}
                        className={`whitespace-nowrap px-2.5 py-1 text-xs ${liked ? "bg-ink text-white" : "bg-paper/95"}`}
                        title="More images like this in future searches"
                      >
                        {liked ? "Liked" : "Like"}
                      </button>
                      <button
                        onClick={() => {
                          signal(r, "dislike", results.indexOf(r));
                          setResults((prev) => prev.filter((x) => x.id !== r.id));
                        }}
                        className="bg-paper/95 px-2 py-1 text-xs"
                        title="Not for me: hide it, and show fewer images like it"
                        aria-label="Not for me"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                    <button
                      onClick={() => save(r, false)}
                      disabled={saving || saved}
                      className="whitespace-nowrap bg-paper/95 px-3 py-1 text-xs font-normal disabled:opacity-70"
                    >
                      {saved ? "Saved" : saving ? "Saving…" : "Save"}
                    </button>
                    <button
                      onClick={() => save(r, true)}
                      disabled={saving}
                      className="whitespace-nowrap bg-ink px-3 py-1 text-xs font-normal text-white"
                      title={`Add to ${targetName}`}
                    >
                      + Project
                    </button>
                    </div>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <a href={r.link} target="_blank" rel="noreferrer" onClick={() => signal(r, "open", results.indexOf(r))} className="truncate bg-paper/95 px-1.5 py-0.5 text-[11px] text-neutral-600 hover:underline">
                      {r.credit}
                    </a>
                    <button onClick={() => similar(r)} className="shrink-0 bg-paper/95 px-2.5 py-1 text-xs">
                      More like this
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div ref={sentinel} className="h-10" />
        {title && !loading && exhausted && results.length > 0 && (
          <p className="py-6 text-center text-sm text-neutral-400">That&apos;s everything for this search.</p>
        )}
        {targetProjectId && results.length > 0 && (
          <p className="pb-8 text-center text-sm text-neutral-400">
            Saved photos go to your{" "}
            <button className="underline" onClick={() => setView({ kind: "library" })}>
              library
            </button>
            .
          </p>
        )}
      </div>
    </div>
  );
}

function AnalysisBreakdown({ analysis }: { analysis: ImageAnalysis }) {
  const { garments, composition, pose, mood, designers = [] } = analysis;
  const col = "min-w-0 border-l border-mist/70 pl-3";
  return (
    <div>
    {designers.length > 0 && (
      <div className="mb-4 border-b border-mist/70 pb-3">
        <p className="caption mb-1.5 text-neutral-500">{"{00}"} Designer match → searching Vogue Runway first</p>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          {designers.map((d) => (
            <p key={d.name}>
              <span className="text-ink">{d.name}</span>
              <span className="ml-2 text-xs text-neutral-500">{d.reason}</span>
            </p>
          ))}
        </div>
      </div>
    )}
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className={col}>
        <p className="caption mb-1.5 text-neutral-500">{"{01}"} Clothes</p>
        <ul className="space-y-1.5">
          {garments.map((g, i) => (
            <li key={i}>
              <span className="text-ink">{g.item}</span>
              <span className="block text-xs text-neutral-500">
                {[g.colour, g.fabric, g.silhouette, g.details].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className={col}>
        <p className="caption mb-1.5 text-neutral-500">{"{02}"} Composition</p>
        <p className="text-ink">{composition.summary}</p>
        <p className="mt-1 text-xs text-neutral-500">
          {[composition.framing, composition.angle, composition.background].join(" · ")}
        </p>
      </div>
      <div className={col}>
        <p className="caption mb-1.5 text-neutral-500">{"{03}"} Pose</p>
        <p className="text-ink">{pose.summary}</p>
        <p className="mt-1 text-xs text-neutral-500">{[pose.body, pose.gaze, pose.energy].join(" · ")}</p>
      </div>
      <div className={col}>
        <p className="caption mb-1.5 text-neutral-500">{"{04}"} Mood</p>
        <p className="text-ink">{mood.summary}</p>
        <p className="mt-1 text-xs text-neutral-500">
          {[mood.lighting, mood.colourGrade, mood.atmosphere, mood.feeling].join(" · ")}
        </p>
      </div>
    </div>
    {analysis.criteria && <Criteria criteria={analysis.criteria} />}
    </div>
  );
}

const CRITERIA_GROUPS = [
  ["clothes", "Clothes"],
  ["pose", "Pose and body"],
  ["composition", "Composition"],
  ["light", "Light and colour"],
  ["mood", "Mood"],
] as const;

/** The 40 search criteria read from the reference, grouped */
function Criteria({ criteria }: { criteria: NonNullable<ImageAnalysis["criteria"]> }) {
  const total = Object.values(criteria).reduce((n, l) => n + l.length, 0);
  return (
    <div className="mt-4 border-t border-mist/70 pt-3">
      <p className="caption mb-2 text-neutral-500">
        {"{05}"} {total} search criteria → used to search and rank every result
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {CRITERIA_GROUPS.map(([key, label]) => (
          <div key={key} className="min-w-0 border-l border-mist/70 pl-3">
            <p className="caption mb-1 text-neutral-500">
              {label} ({criteria[key].length})
            </p>
            <ol className="space-y-0.5 text-xs text-ink">
              {criteria[key].map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}
