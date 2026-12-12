"use client";
import { useEffect, useState } from "react";
import type { Link } from "@/lib/lookup";
import { googleFor, splitMediaNotes, KIND_LABEL } from "@/lib/lookup";
import type { ReminderDTO } from "@/lib/types";
import { Modal } from "./Modal";

type AboutData = { title: string; summary: string; cover: string | null; source: Link | null; links: Link[]; search: string | null };

/** What a book, movie or show is about: cover, summary and its pages. */
export function AboutModal({ r, onClose, onCover }: { r: ReminderDTO; onClose: () => void; onCover: (cover: string) => void }) {
  const [data, setData] = useState<AboutData | null>(null);
  const [failed, setFailed] = useState(false);
  const head = splitMediaNotes(r.notes).head;

  useEffect(() => {
    let live = true;
    fetch(`/api/reminders/${r.id}/about`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((d: AboutData) => {
        if (!live) return;
        setData(d);
        if (d.cover) onCover(d.cover);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id]);

  const cover = r.cover ?? data?.cover ?? null;
  const facts = head ? [KIND_LABEL[head.kind], head.creator, head.year].filter(Boolean).join(" · ") : "";
  return (
    <Modal title={r.title} onClose={onClose}>
      <div className="space-y-3 p-4">
        <div className="flex gap-4">
          {cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="" className="h-36 w-24 shrink-0 rounded-lg object-cover shadow ring-1 ring-black/10 dark:ring-white/10" />
          )}
          <div className="min-w-0 flex-1">
            {facts && <p className="text-sm font-medium text-neutral-500">{facts}</p>}
            {!data && !failed && <p className="mt-2 text-sm text-neutral-400">Looking it up…</p>}
            {(failed || (data && !data.summary)) && (
              <div className="mt-2 space-y-2">
                <p className="text-sm text-neutral-500">Couldn’t find a description for this one.</p>
                <a
                  href={data?.search ?? googleFor(r.title, head?.creator ?? null, head?.kind ?? "book")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-xl bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Search Google for it ↗
                </a>
              </div>
            )}
            {data?.summary && (
              <p className="mt-2 max-h-[45vh] overflow-y-auto whitespace-pre-line text-[15px] leading-relaxed">{data.summary}</p>
            )}
            {data?.source && <p className="mt-2 text-xs text-neutral-400">From {data.source.label}</p>}
          </div>
        </div>
        {!!data?.links.length && (
          <div className="flex flex-wrap gap-2">
            {[...data.links, ...(data.summary && data.search ? [{ label: "Google", url: data.search }] : [])].map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-teal-50 px-3 py-1.5 text-sm font-medium text-teal-700 hover:bg-teal-100 dark:bg-teal-950 dark:text-teal-300"
              >
                {l.label} ↗
              </a>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
