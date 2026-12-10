"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SearchImage } from "@/lib/search";
import { useStore } from "./Store";

type Board = { id: string; name: string; pinCount: number; cover?: string; thumbs: string[]; secret: boolean };

/** What the right-hand grid is showing */
type Feed =
  | { kind: "board"; board: Board }
  | { kind: "all" }
  | { kind: "search"; q: string; scope: "mine" | "all" };

const MAX_IMPORT = 500;

function feedUrl(feed: Feed, bookmark?: string | null) {
  const p = new URLSearchParams();
  if (bookmark) p.set("bookmark", bookmark);
  if (feed.kind === "board") {
    p.set("boardId", feed.board.id);
    return `/api/pinterest/pins?${p}`;
  }
  if (feed.kind === "all") return `/api/pinterest/pins?${p}`;
  p.set("q", feed.q);
  p.set("scope", feed.scope);
  return `/api/pinterest/search?${p}`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || "Pinterest request failed"), { status: res.status });
  return json as T;
}

export default function PinterestView() {
  const { pinterest, refreshPinterest } = useStore();

  if (!pinterest) return <div className="p-6 text-neutral-500">Checking Pinterest…</div>;

  if (!pinterest.configured) {
    return (
      <Centered title="Pinterest isn't set up yet">
        The app owner needs to add a Pinterest app ID and secret before anyone can connect. The steps are in the README
        under “Connect Pinterest”.
      </Centered>
    );
  }

  if (!pinterest.connected) {
    return (
      <Centered title="Bring in your Pinterest">
        Connect your account to browse your boards and pins here, then save them to your library and projects.
        We only ask to read your username, boards and pins, and you can disconnect at any time.
        <a href="/api/pinterest/login" className="mt-8 inline-block bg-neutral-900 px-5 py-2.5 font-medium text-white hover:bg-neutral-700">
          Connect Pinterest
        </a>
      </Centered>
    );
  }

  return <Connected username={pinterest.username} publicSearch={pinterest.publicSearch} onDisconnected={refreshPinterest} />;
}

function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-xl px-6 py-20 text-center">
        <h2 className="text-2xl font-medium">{title}</h2>
        <div className="mt-3 text-neutral-500">{children}</div>
      </div>
    </div>
  );
}

function Connected({
  username,
  publicSearch,
  onDisconnected,
}: {
  username?: string;
  publicSearch: boolean;
  onDisconnected: () => Promise<void>;
}) {
  const { projects, targetProjectId, setTargetProjectId, refreshPinterest } = useStore();
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [boardsError, setBoardsError] = useState<string | null>(null);
  const [boardsAttempt, setBoardsAttempt] = useState(0);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<"mine" | "all">(publicSearch ? "all" : "mine");

  const handleError = useCallback(
    (e: unknown, set: (m: string) => void) => {
      if ((e as { status?: number }).status === 401) refreshPinterest();
      else set(e instanceof Error ? e.message : "Pinterest request failed");
    },
    [refreshPinterest],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all: Board[] = [];
        let bookmark: string | null = null;
        // Users rarely have more than a few hundred boards; stop at 1,000 to be safe
        do {
          const page: { boards: Board[]; bookmark: string | null } = await getJson(
            `/api/pinterest/boards${bookmark ? `?bookmark=${encodeURIComponent(bookmark)}` : ""}`,
          );
          all.push(...page.boards);
          bookmark = page.bookmark;
          if (!cancelled) setBoards([...all]);
        } while (bookmark && all.length < 1000 && !cancelled);
      } catch (e) {
        if (!cancelled) handleError(e, setBoardsError);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handleError, boardsAttempt]);

  async function disconnect() {
    await fetch("/api/pinterest/logout", { method: "POST" });
    await onDisconnected();
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="sticky top-0 z-20 border-b border-neutral-200 bg-white/95 px-6 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <form
            className="flex min-w-[280px] flex-1 items-center border border-neutral-300 bg-white pl-4 focus-within:border-neutral-900"
            onSubmit={(e) => {
              e.preventDefault();
              const q = input.trim();
              if (q) setFeed({ kind: "search", q, scope });
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={scope === "all" ? "Search all of Pinterest" : "Search your pins"}
              className="min-w-0 flex-1 bg-transparent px-3 py-2.5 outline-none"
            />
            {publicSearch && (
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as "mine" | "all")}
                className="mr-1 bg-transparent px-2 py-1.5 text-sm text-neutral-600 outline-none"
                aria-label="Where to search"
              >
                <option value="mine">Your pins</option>
                <option value="all">All of Pinterest</option>
              </select>
            )}
            <button className="m-1 bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-700">Search</button>
          </form>
          <label className="flex items-center gap-2 text-sm text-neutral-500">
            Save to
            <select
              value={targetProjectId ?? ""}
              onChange={(e) => setTargetProjectId(e.target.value)}
              className="border border-neutral-300 px-2 py-1.5 text-neutral-900"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-sm text-neutral-500">
            {username ? `@${username}` : "Connected"} ·{" "}
            <button onClick={disconnect} className="underline hover:text-neutral-900">
              Disconnect
            </button>
          </span>
        </div>
      </div>

      <div className="px-6 py-5">
        {feed ? (
          <PinFeed key={JSON.stringify(feed)} feed={feed} onBack={() => setFeed(null)} onError={handleError} />
        ) : (
          <>
            <h2 className="mb-4 text-xl font-medium">Your boards</h2>
            {boardsError && (
              <p className="mb-4 bg-red-50 px-4 py-2 text-sm text-red-700">
                {boardsError}{" "}
                <button
                  className="underline"
                  onClick={() => {
                    setBoardsError(null);
                    setBoards(null);
                    setBoardsAttempt((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              </p>
            )}
            {!boards && !boardsError && <p className="text-neutral-500">Loading your boards…</p>}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              <BoardTile name="All your pins" onClick={() => setFeed({ kind: "all" })} thumbs={boards?.[0]?.thumbs ?? []} />
              {boards?.map((b) => (
                <BoardTile
                  key={b.id}
                  name={b.name}
                  detail={`${b.pinCount} pins${b.secret ? " · secret" : ""}`}
                  cover={b.cover}
                  thumbs={b.thumbs}
                  onClick={() => setFeed({ kind: "board", board: b })}
                />
              ))}
            </div>
            {boards && boards.length === 0 && <p className="mt-6 text-neutral-500">You don&apos;t have any boards yet.</p>}
          </>
        )}
      </div>
    </div>
  );
}

function BoardTile({
  name,
  detail,
  cover,
  thumbs,
  onClick,
}: {
  name: string;
  detail?: string;
  cover?: string;
  thumbs: string[];
  onClick: () => void;
}) {
  const images = cover ? [cover] : thumbs.slice(0, 4);
  return (
    <button onClick={onClick} className="group text-left">
      <div
        className={`grid aspect-square gap-px overflow-hidden bg-neutral-100 group-hover:opacity-90 ${images.length > 1 ? "grid-cols-2" : ""}`}
      >
        {images.map((src) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={src} src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
        ))}
      </div>
      <p className="mt-2 truncate text-sm font-medium">{name}</p>
      {detail && <p className="text-xs text-neutral-500">{detail}</p>}
    </button>
  );
}

function PinFeed({
  feed,
  onBack,
  onError,
}: {
  feed: Feed;
  onBack: () => void;
  onError: (e: unknown, set: (m: string) => void) => void;
}) {
  const { projects, targetProjectId, addUrlToLibrary, placeOnProject, library } = useStore();
  const [results, setResults] = useState<SearchImage[]>([]);
  const [bookmark, setBookmark] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const seen = useRef(new Set<string>());
  const sentinel = useRef<HTMLDivElement>(null);

  const savedUrls = new Set(library.map((p) => p.sourceUrl));
  const targetName = projects.find((p) => p.id === targetProjectId)?.name ?? "project";
  const title =
    feed.kind === "board" ? feed.board.name : feed.kind === "all" ? "All your pins" : `“${feed.q}”${feed.scope === "all" ? " on Pinterest" : " in your pins"}`;

  const loadMore = useCallback(async () => {
    if (loading || done) return;
    setLoading(true);
    try {
      const page = await getJson<{ results: SearchImage[]; bookmark: string | null }>(feedUrl(feed, bookmark));
      const fresh = page.results.filter((r) => !seen.current.has(r.id) && seen.current.add(r.id));
      setResults((prev) => [...prev, ...fresh]);
      setBookmark(page.bookmark);
      setDone(!page.bookmark);
    } catch (e) {
      setDone(true);
      onError(e, setError);
    } finally {
      setLoading(false);
    }
  }, [loading, done, feed, bookmark, onError]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), { rootMargin: "1200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  async function save(r: SearchImage, toProject: boolean) {
    setSavingIds((s) => [...s, r.id]);
    try {
      const photo = await addUrlToLibrary(r.full, { credit: r.credit });
      if (toProject && targetProjectId) placeOnProject(targetProjectId, [photo]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save that pin.");
    } finally {
      setSavingIds((s) => s.filter((x) => x !== r.id));
    }
  }

  /** Save every pin in this board or search to the library and the chosen project */
  async function importAll() {
    if (!targetProjectId) return;
    setError(null);
    // Gather all pages first (up to MAX_IMPORT pins)
    const all = [...results];
    let next = done ? null : bookmark;
    try {
      while (next && all.length < MAX_IMPORT) {
        const page = await getJson<{ results: SearchImage[]; bookmark: string | null }>(feedUrl(feed, next));
        all.push(...page.results.filter((r) => !all.some((a) => a.id === r.id)));
        next = page.bookmark;
      }
    } catch (e) {
      onError(e, setError);
    }
    const todo = all.slice(0, MAX_IMPORT);
    setImporting({ done: 0, total: todo.length });
    const photos = [];
    let failed = 0;
    // A few at a time so we don't hammer the image server
    for (let i = 0; i < todo.length; i += 4) {
      const batch = await Promise.allSettled(todo.slice(i, i + 4).map((r) => addUrlToLibrary(r.full, { credit: r.credit })));
      for (const b of batch) {
        if (b.status === "fulfilled") photos.push(b.value);
        else failed++;
      }
      setImporting({ done: Math.min(i + 4, todo.length), total: todo.length });
    }
    if (photos.length) placeOnProject(targetProjectId, photos);
    setImporting(null);
    if (failed) setError(`${failed} pins couldn't be saved.`);
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button onClick={onBack} className="text-sm text-neutral-500 hover:text-neutral-900">
          ← Boards
        </button>
        <h2 className="text-xl font-medium">{title}</h2>
        <span className="text-sm text-neutral-500">
          {results.length} pins{loading && " · loading…"}
        </span>
        {results.length > 0 && (
          <button
            onClick={importAll}
            disabled={!!importing}
            className="ml-auto border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-70"
          >
            {importing ? `Saving ${importing.done} of ${importing.total}…` : `Save all to ${targetName}`}
          </button>
        )}
      </div>
      {error && (
        <p className="mb-4 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}{" "}
          <button
            className="underline"
            onClick={() => {
              setError(null);
              setDone(false);
            }}
          >
            Retry
          </button>
        </p>
      )}
      {done && !loading && results.length === 0 && !error && <p className="text-neutral-500">No pins here.</p>}

      <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 xl:columns-5">
        {results.map((r) => {
          const saved = savedUrls.has(r.full);
          const saving = savingIds.includes(r.id);
          return (
            <div key={r.id} className="group relative mb-3 break-inside-avoid overflow-hidden bg-neutral-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.thumb} alt={r.alt} loading="lazy" className="w-full" style={{ aspectRatio: `${r.width} / ${r.height}` }} />
              <div className="absolute inset-0 flex flex-col justify-between p-2 opacity-0 transition-opacity group-hover:opacity-100">
                <div className="flex justify-end gap-1.5">
                  <button
                    onClick={() => save(r, false)}
                    disabled={saving || saved}
                    className="bg-white/95 px-3 py-1 text-xs font-medium disabled:opacity-70"
                  >
                    {saved ? "Saved" : saving ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => save(r, true)}
                    disabled={saving}
                    className="bg-neutral-900 px-3 py-1 text-xs font-medium text-white"
                    title={`Add to ${targetName}`}
                  >
                    + Project
                  </button>
                </div>
                <a href={r.link} target="_blank" rel="noreferrer" className="self-start truncate bg-white/95 px-1.5 py-0.5 text-[11px] text-neutral-600 hover:underline">
                  View on Pinterest
                </a>
              </div>
            </div>
          );
        })}
      </div>
      <div ref={sentinel} className="h-10" />
    </>
  );
}
