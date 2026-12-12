"use client";
import { useState } from "react";
import { CREATOR_LABEL, describeSuggestion, type Kind, type Suggestion } from "@/lib/lookup";
import { api } from "./api";

export const KIND_NOUN: Record<Kind, string> = { book: "book", movie: "movie", show: "show", music: "album or band" };
export const KIND_ICON: Record<Kind, string> = { book: "📖", movie: "🎬", show: "📺", music: "🎵" };

/** A book cover / poster / album cover, or its place kept with an icon. */
export function CoverSlot({ src, kind, size = "md" }: { src: string | null; kind: Kind | null; size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-36 w-24 text-3xl" : kind === "music" ? "h-11 w-11 text-base" : "h-[60px] w-10 text-base";
  const [broken, setBroken] = useState<string | null>(null);
  if (src && broken !== src)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} className={`${box} shrink-0 rounded-md object-cover shadow-sm ring-1 ring-black/10 dark:ring-white/10`} />;
  return (
    <span className={`${box} grid shrink-0 place-items-center rounded-md bg-neutral-100 text-neutral-400 ring-1 ring-black/5 dark:bg-white/5 dark:ring-white/10`} aria-hidden>
      {kind ? KIND_ICON[kind] : "＋"}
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
      const { results } = await api.searchMedia(title.trim(), kind, creator.trim());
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
