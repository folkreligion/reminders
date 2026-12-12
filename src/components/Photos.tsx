"use client";
import { useEffect, useRef, useState } from "react";
import { describeSuggestion, isSearchLink, linksInNotes, lookupScreenshot, manualSuggestion, matchNotes, splitByAuthor, type Suggestion } from "@/lib/lookup";
import type { PhotoDTO, ReminderDTO } from "@/lib/types";
import type { Patch } from "./api";
import { CameraIcon, TrashIcon } from "./Icons";
import { deletePhoto, photoUrl, readStoredPhoto, readText, recentMatches, savePhotoText, shrinkImage, uploadPhoto } from "./photo-tools";

/** Small square preview shown on the right of a reminder in the list. */
export function PhotoThumb({ photo, count }: { photo: PhotoDTO; count: number }) {
  return (
    <span className="relative mt-0.5 shrink-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photoUrl(photo.id, true)} alt="" className="h-10 w-10 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10" loading="lazy" />
      {count > 1 && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-neutral-900 px-1 text-[10px] font-semibold text-white dark:bg-white dark:text-neutral-900">
          {count}
        </span>
      )}
    </span>
  );
}

/** Notes with the match's details on top, keeping anything the person wrote. */
export function notesWithMatch(notes: string, s: Suggestion) {
  const head = matchNotes(s);
  // Drop an earlier match: a "Book · …" / "Movie · …" line and the links under it.
  const lines = notes.split("\n");
  if (/^(Book|Movie|TV show)( · .*)?$/.test(lines[0] ?? "")) {
    lines.shift();
    while (lines.length && /^([\w ]+: )?https?:\/\/\S+$/.test(lines[0].trim())) lines.shift();
  }
  const rest = lines.join("\n").trim();
  return rest ? `${head}\n\n${rest}` : head;
}

/** Buttons for the links in a reminder's notes (Goodreads, Wikipedia…). */
export function LinkButtons({ notes, dark = false }: { notes: string; dark?: boolean }) {
  const links = linksInNotes(notes).filter((l) => !isSearchLink(l.url)).slice(0, 4);
  if (!links.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {links.map((l) => (
        <a
          key={l.url}
          href={l.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium ${
            dark ? "bg-white/15 text-white" : "bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300"
          }`}
        >
          {l.label} <span aria-hidden>↗</span>
        </a>
      ))}
    </div>
  );
}

/** Photos section in a reminder's details. */
export function PhotoPanel({
  r,
  onPatch,
  onPhotosChange,
  findMatches = true,
}: {
  r: ReminderDTO;
  onPatch: (p: Patch) => void;
  onPhotosChange: (photos: PhotoDTO[]) => void;
  /** Look up books and movies in photos (not for kitchen items). */
  findMatches?: boolean;
}) {
  const photos = r.photos ?? [];
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<Suggestion[] | null>(() => recentMatches.get(r.id) ?? null);
  const [viewing, setViewing] = useState<PhotoDTO | null>(null);
  const [asked, setAsked] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef(photos);
  latest.current = photos;

  async function find(text: string) {
    setAsked(true);
    setStatus("Looking it up…");
    // What the person typed is the best guess at the title: search it first.
    const typed = r.title.trim();
    const query = typed ? `${splitByAuthor(typed).title}\n${typed}\n${text}` : text;
    const found = await lookupScreenshot(query).catch(() => []);
    recentMatches.set(r.id, found);
    setMatches(found);
  }

  async function add(files: FileList) {
    setError("");
    try {
      let lastText = "";
      for (const file of Array.from(files)) {
        setStatus("Reading the text in the photo…");
        const text = await readText(file, (p) => setStatus(`Reading the text… ${Math.round(p * 100)}%`)).catch(() => "");
        setStatus("Saving…");
        const photo = await uploadPhoto(r.id, await shrinkImage(file), text);
        onPhotosChange([...latest.current, photo]);
        if (text) lastText = text;
      }
      if (lastText && findMatches) await find(lastText);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function findFromPhotos() {
    setError("");
    try {
      let text = photos.map((p) => p.text).filter(Boolean).join("\n");
      if (!text && photos[0]) {
        setStatus("Reading the text in the photo…");
        text = await readStoredPhoto(photos[0].id, (p) => setStatus(`Reading the text… ${Math.round(p * 100)}%`));
        const saved = await savePhotoText(photos[0].id, text);
        onPhotosChange(latest.current.map((p) => (p.id === saved.id ? saved : p)));
      }
      await find(text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
    }
  }

  // Leave out the match already in use (its link is in the notes).
  const others = matches?.filter((s) => !s.url || !r.notes.includes(s.url)) ?? null;
  // Opened later with nothing new to offer: stay quiet. Asked just now: say so.
  const shown = others && (others.length || asked) ? others : null;

  const pick = (s: Suggestion) => {
    onPatch({ title: s.title, notes: notesWithMatch(r.notes, s), ...(s.cover ? { cover: s.cover } : {}) });
    setMatches(null);
    recentMatches.delete(r.id);
  };

  return (
    <div className="space-y-2">
      {photos.length > 0 && (
        <div className="flex items-start gap-3">
          <div className="flex flex-wrap gap-2">
            {photos.map((p) => (
              <button key={p.id} onClick={() => setViewing(p)} aria-label="View photo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoUrl(p.id, true)} alt="" className="h-20 w-20 rounded-xl object-cover ring-1 ring-black/10 dark:ring-white/10" />
              </button>
            ))}
          </div>
          <LinkButtons notes={r.notes} />
        </div>
      )}
      {photos.length === 0 && (
        <div className="flex flex-wrap gap-2 [&>div]:flex-row [&>div]:flex-wrap">
          <LinkButtons notes={r.notes} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-black/5 px-2.5 py-1 text-sm font-medium hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
          <CameraIcon width={14} height={14} /> Add photo
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={!!status}
            onChange={(e) => e.target.files?.length && add(e.target.files)}
          />
        </label>
        {photos.length > 0 && !status && findMatches && (
          <button onClick={findFromPhotos} className="rounded-lg px-2.5 py-1 text-sm font-medium text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950">
            Find book or movie
          </button>
        )}
        {status && <span className="text-xs text-neutral-500" role="status">{status}</span>}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}

      {shown && (
        <div className="rounded-xl border border-black/10 p-2 dark:border-white/15">
          {shown.length ? (
            <>
              <p className="px-1 pb-1 text-xs font-medium text-neutral-500">Is it one of these? Tap to use it as the title.</p>
              {shown.map((s) => (
                <button
                  key={s.url || s.title}
                  onClick={() => pick(s)}
                  className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <span className="font-medium">{s.title}</span>
                  <span className="text-xs text-neutral-500">{describeSuggestion(s)}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              <p className="px-1 text-xs text-neutral-500">
                {matches?.length
                  ? "No other matches found. Type the title above if this isn’t it."
                  : r.title.trim()
                    ? `Couldn’t find “${splitByAuthor(r.title).title}” online (very new books often aren’t listed yet). Save it anyway as:`
                    : "No book or movie found in the photo’s text. Type the title above."}
              </p>
              {!matches?.length && r.title.trim() && (
                <div className="mt-1.5 flex flex-wrap gap-2 px-1">
                  {(["book", "movie"] as const).map((k) => {
                    const s = manualSuggestion(r.title, k);
                    return (
                      s && (
                        <button
                          key={k}
                          onClick={() => pick(s)}
                          className="rounded-lg bg-teal-50 px-2.5 py-1 text-sm font-medium text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300"
                        >
                          {k === "book" ? "A book" : "A movie"}
                        </button>
                      )
                    );
                  })}
                </div>
              )}
            </>
          )}
          <button onClick={() => setMatches(null)} className="mt-1 px-1 text-xs text-neutral-400">Dismiss</button>
        </div>
      )}

      {viewing && (
        <PhotoViewer
          photo={viewing}
          notes={r.notes}
          onClose={() => setViewing(null)}
          onDelete={async () => {
            if (!confirm("Delete this photo?")) return;
            try {
              await deletePhoto(viewing.id);
              onPhotosChange(latest.current.filter((p) => p.id !== viewing.id));
              setViewing(null);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      )}
    </div>
  );
}

function PhotoViewer({ photo, notes, onClose, onDelete }: { photo: PhotoDTO; notes: string; onClose: () => void; onDelete: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label="Photo">
      <div className="flex items-center justify-between px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={onDelete} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-red-400">
          <TrashIcon width={14} height={14} /> Delete
        </button>
        <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm font-semibold">Done</button>
      </div>
      {linksInNotes(notes).length > 0 && (
        <div className="flex justify-center px-3 pb-2 [&>div]:flex-row">
          <LinkButtons notes={notes} dark />
        </div>
      )}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2" onClick={onClose}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photoUrl(photo.id)} alt="" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
      </div>
      {photo.text && (
        <details className="max-h-[35vh] overflow-auto border-t border-white/10 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 text-sm">
          <summary className="cursor-pointer text-white/70">Text in photo</summary>
          <p className="mt-2 whitespace-pre-wrap text-white/85">{photo.text}</p>
        </details>
      )}
    </div>
  );
}
