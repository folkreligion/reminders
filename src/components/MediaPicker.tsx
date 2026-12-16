"use client";
import { useEffect, useState } from "react";
import { BookOpen, Clapperboard, Disc3, Plus, Tv, type LucideIcon } from "lucide-react";
import { CREATOR_LABEL, describeSuggestion, type CoverChoice, type Kind, type Suggestion } from "@/lib/lookup";
import { api } from "./api";
import { Modal } from "./Modal";

export const KIND_NOUN: Record<Kind, string> = { book: "book", movie: "movie", show: "show", music: "album or band" };
export const KIND_ICON: Record<Kind, LucideIcon> = { book: BookOpen, movie: Clapperboard, show: Tv, music: Disc3 };

/** A book cover / poster / album cover, or its place kept with an icon. */
export function CoverSlot({ src, kind, size = "md" }: { src: string | null; kind: Kind | null; size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-36 w-24" : kind === "music" ? "h-11 w-11" : "h-[60px] w-10";
  const Icon = kind ? KIND_ICON[kind] : Plus;
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} className={`${box} shrink-0 rounded-md object-cover shadow-sm ring-1 ring-black/10 dark:ring-white/10`} />;
  return (
    <span className={`${box} grid shrink-0 place-items-center rounded-md bg-neutral-100 text-neutral-400 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10`} aria-hidden>
      <Icon size={size === "lg" ? 28 : 16} strokeWidth={1.75} />
    </span>
  );
}

/**
 * Title and author (director, artist) boxes, a Find button, and the matches
 * to pick from: each with its cover, so you can confirm it's the right one.
 */
export function MediaSearch({
  kind,
  title,
  creator,
  onTitle,
  onCreator,
  year,
  onYear,
  picked,
  onPick,
  autoFocus,
  onSearched,
}: {
  kind: Kind;
  title: string;
  creator: string;
  onTitle: (s: string) => void;
  onCreator: (s: string) => void;
  /** Books, movies and shows: the year, to tell same-name ones apart. */
  year?: string;
  onYear?: (s: string) => void;
  picked: Suggestion | null;
  onPick: (s: Suggestion | null) => void;
  autoFocus?: boolean;
  onSearched?: () => void;
}) {
  const [results, setResults] = useState<Suggestion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const find = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    setErr("");
    onPick(null);
    try {
      const found = (await api.searchMedia(title.trim(), kind, creator.trim())).results;
      // A typed year puts the ones from that year first.
      const y = Number(year);
      const results = y ? [...found].sort((a, b) => Number(b.year === y) - Number(a.year === y)) : found;
      setResults(results);
      if (results[0]) onPick(results[0]);
      onSearched?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const field = "min-w-0 rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5";
  return (
    <div className="space-y-2">
      <input
        autoFocus={autoFocus}
        value={title}
        onChange={(e) => onTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), find())}
        placeholder={kind === "music" ? "Album or band" : "Title"}
        aria-label="Title"
        className={`${field} w-full text-[17px] font-medium`}
      />
      <div className="flex gap-2">
        <input
          value={creator}
          onChange={(e) => onCreator(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), find())}
          placeholder={`${CREATOR_LABEL[kind]} (optional)`}
          aria-label={CREATOR_LABEL[kind]}
          className={`${field} flex-1`}
        />
        {onYear && kind !== "music" && (
          <input
            value={year ?? ""}
            onChange={(e) => onYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), find())}
            placeholder="Year"
            aria-label="Year"
            inputMode="numeric"
            className={`${field} w-[4.75rem]`}
          />
        )}
        <button
          type="button"
          onClick={find}
          disabled={!title.trim() || busy}
          className="shrink-0 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white disabled:opacity-40"
        >
          {busy ? "Looking…" : "Find"}
        </button>
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      {results && !results.length && (
        <p className="px-1 text-sm text-neutral-500">No matches. Check the spelling, or add it as typed.</p>
      )}
      {!!results?.length && (
        <ul className="max-h-[42vh] space-y-1 overflow-y-auto rounded-2xl bg-white p-1.5 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10">
          {results.map((s, i) => {
            const on = picked === s;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => onPick(on ? null : s)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition ${on ? "bg-teal-50 ring-2 ring-teal-500 dark:bg-teal-950" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
                >
                  <CoverSlot src={s.cover} kind={s.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{s.title}</span>
                    <span className="block truncate text-xs text-neutral-500">{describeSuggestion(s)}</span>
                    <span className="block truncate text-[11px] text-neutral-400">{s.links.map((l) => l.label).join(" · ")}</span>
                  </span>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[11px] ${on ? "border-teal-600 bg-teal-600 text-white" : "border-neutral-300"}`}>
                    {on ? "✓" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Choose a cover or poster: covers found for the title (other editions,
 * posters, album art), or a picture's web address pasted in.
 */
export function CoverPicker({ title, creator, kind, current, onPick, onClose }: {
  title: string;
  creator: string | null;
  kind: Kind;
  current: string | null;
  onPick: (url: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(title);
  const [covers, setCovers] = useState<CoverChoice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState("");
  const search = async (term = q) => {
    if (!term.trim()) return;
    setBusy(true);
    setCovers(null);
    try {
      setCovers((await api.covers(term.trim(), kind, creator ?? "")).covers);
    } catch {
      setCovers([]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    search(title);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (url: string | null) => {
    onPick(url);
    onClose();
  };
  const field = "min-w-0 rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5";
  const noun = kind === "book" ? "cover" : kind === "music" ? "album cover" : "poster";
  return (
    <Modal title={`Choose a ${noun}`} onClose={onClose}>
      <div className="space-y-3 p-4">
        <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), search())}>
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search for" className={`${field} flex-1`} />
          <button className="shrink-0 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white disabled:opacity-40" disabled={busy || !q.trim()}>
            {busy ? "Looking…" : "Search"}
          </button>
        </form>
        {busy && <p className="py-6 text-center text-sm text-neutral-400">Looking for {noun}s…</p>}
        {covers && !covers.length && <p className="py-4 text-center text-sm text-neutral-500">None found. Try a shorter title, or paste a picture’s link below.</p>}
        {!!covers?.length && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {covers.map((c) => (
              <button
                key={c.url}
                type="button"
                onClick={() => choose(c.url)}
                title={c.source}
                className={`group relative overflow-hidden rounded-lg ring-1 ring-black/10 transition hover:ring-2 hover:ring-teal-500 dark:ring-white/10 ${current === c.url ? "ring-2 ring-teal-600" : ""}`}
              >
                <CoverImage src={c.url} square={kind === "music"} />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/50 px-1 py-0.5 text-[10px] text-white">{c.source}</span>
              </button>
            ))}
          </div>
        )}
        <div className="space-y-1.5 border-t border-black/5 pt-3 dark:border-white/10">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Or use a picture from the web</p>
          <div className="flex gap-2">
            <input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste an image link (https://…)" inputMode="url" className={`${field} flex-1`} />
            <button type="button" onClick={() => /^https:\/\/\S+$/i.test(pasted.trim()) && choose(pasted.trim())} disabled={!/^https:\/\/\S+$/i.test(pasted.trim())} className="shrink-0 rounded-xl bg-black/5 px-3 text-sm font-semibold disabled:opacity-40 dark:bg-white/10">
              Use
            </button>
          </div>
        </div>
        {current && (
          <button type="button" onClick={() => choose(null)} className="w-full rounded-xl py-2 text-sm font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">
            Remove the {noun}
          </button>
        )}
      </div>
    </Modal>
  );
}

/** One choice in the grid; hidden if the picture won't load. */
function CoverImage({ src, square }: { src: string; square?: boolean }) {
  const [ok, setOk] = useState(true);
  if (!ok) return <span className={`block ${square ? "aspect-square" : "aspect-[2/3]"} bg-neutral-100 dark:bg-white/5`} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" onError={() => setOk(false)} className={`block w-full object-cover ${square ? "aspect-square" : "aspect-[2/3]"}`} />;
}
