"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ListMenu } from "./CategoryChooser";
import { parseReminder } from "@/lib/parse";
import { describeRecurrence } from "@/lib/recurrence";
import { catLabel, matchTag, pathParent, sectionsOf, suggestCategories, tagFor } from "@/lib/category-tree";
import { mediaKindOf } from "@/lib/lookup";
import { KITCHEN_TAGS as KITCHEN_WORDS } from "@/lib/kitchen";
import { kitchenDetails, localDate, STORAGE_ICON, STORAGE_LABEL, expiryLabel } from "@/lib/kitchen";
import type { CategoryDTO } from "@/lib/types";
import { useAllDayTime } from "./prefs";
import { dueLabel } from "./format";
import { BellIcon, CalendarIcon, CameraIcon, InboxIcon, RepeatIcon } from "./Icons";

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The category a #tag will file into (same rules as the server). */
export function matchCategory(tag: string, cats: CategoryDTO[], contextId?: string | null) {
  return matchTag(tag, cats, contextId);
}

export function QuickAdd({
  categories,
  defaultCategory,
  onAdd,
  onAddPhoto,
}: {
  categories: CategoryDTO[];
  defaultCategory: CategoryDTO | null;
  onAdd: (text: string, categoryId: string | null, extra?: { creator?: string }) => Promise<void>;
  onAddPhoto: (file: File, text: string, categoryId: string | null, status: (s: string) => void) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [creator, setCreator] = useState("");
  const allDayTime = useAllDayTime();
  const [busy, setBusy] = useState(false);
  const [photoStatus, setPhotoStatus] = useState("");
  // Where new reminders go: this page's list, or what's picked in the menu.
  const [destId, setDestId] = useState<string | null>(defaultCategory?.id ?? null);
  useEffect(() => setDestId(defaultCategory?.id ?? null), [defaultCategory?.id]);
  const dest = categories.find((c) => c.id === destId) ?? null;

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!files.length || busy) return;
    setBusy(true);
    try {
      // Typed text (e.g. "#movies") applies to every photo picked.
      for (const f of files) await onAddPhoto(f, text.trim(), destId, setPhotoStatus);
      setText("");
    } catch {
      // the app shows the error
    } finally {
      setBusy(false);
      setPhotoStatus("");
    }
  }
  const input = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    try {
      return parseReminder(text, { timezone: tz(), allDayTime });
    } catch {
      return null;
    }
  }, [text, allDayTime]);

  const target: { name: string; color: string; kind?: CategoryDTO["kind"] } | null = preview?.categoryTag
    ? matchCategory(preview.categoryTag, categories, defaultCategory?.id) ??
      (KITCHEN_WORDS.includes(preview.categoryTag.toLowerCase())
        ? { name: "Kitchen (new)", color: "#64748b", kind: "kitchen" as const }
        : newTarget(preview.categoryTag, categories))
    : dest;
  // A #tag being typed at the end: offer matching categories and sections.
  const typingTag = text.match(/(?:^|\s)#([\p{L}\p{N}_\-/]*)$/u);
  const contextId = defaultCategory?.id ?? null;
  const tagChoices = typingTag ? suggestCategories(typingTag[1], categories, contextId) : [];
  // Typing inside a category that has sections: offer them without a #.
  const familyId = defaultCategory ? (defaultCategory.parentId ?? defaultCategory.id) : null;
  const family = familyId ? [categories.find((c) => c.id === familyId)!, ...sectionsOf(categories, familyId)].filter(Boolean) : [];
  const sectionChoices =
    !typingTag && text.trim() && !preview?.categoryTag && family.length > 1 ? family.filter((c) => c.id !== defaultCategory?.id) : [];
  const choices = tagChoices.length ? tagChoices : sectionChoices;
  const choose = (c: CategoryDTO) => {
    const tag = `#${tagFor(c, categories, contextId)} `;
    setText((t) => (typingTag ? t.slice(0, t.length - typingTag[1].length - 1) + tag : `${t.trimEnd()} ${tag}`));
    input.current?.focus();
  };

  // Books, movies, TV: a box for the author or director.
  const targetCat = target && "id" in target ? (target as CategoryDTO) : null;
  const mediaKind = mediaKindOf(targetCat);
  const creatorLabel = mediaKind === "book" ? "Author" : mediaKind === "movie" ? "Director" : mediaKind === "show" ? "Created by" : null;

  // Kitchen: show where it goes and when it expires instead of a due date.
  const kitchen = useMemo(
    () => (preview && target?.kind === "kitchen" ? kitchenDetails(text, preview, { timezone: tz() }) : null),
    [preview, target?.kind, text],
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await onAdd(t, destId, creatorLabel && creator.trim() ? { creator: creator.trim() } : {});
      setText("");
      setCreator("");
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <form onSubmit={submit} className="w-full">
      <div className="flex items-center gap-2 rounded-2xl border border-black/10 bg-white px-3 py-2 shadow-sm focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20 dark:border-white/10 dark:bg-neutral-900">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            defaultCategory?.kind === "kitchen"
              ? "Add food…  e.g. leftover chili, milk exp 12/20"
              : defaultCategory?.kind === "list"
                ? `Add to ${defaultCategory.name}… or tap 📷 for a screenshot`
                : "Add a reminder…  e.g. call mom sunday 6pm #family"
          }
          aria-label="New reminder"
          enterKeyHint="done"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-neutral-400"
        />
        <ListMenu
          categories={categories}
          value={destId}
          onChange={(id) => {
            setDestId(id);
            input.current?.focus();
          }}
          familyOf={defaultCategory ? (defaultCategory.parentId ?? defaultCategory.id) : null}
        />
        <label
          className={`shrink-0 cursor-pointer rounded-lg p-1.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10 ${busy ? "pointer-events-none opacity-30" : ""}`}
          title="Add from a photo or screenshot"
        >
          <CameraIcon />
          <span className="sr-only">Add from a photo or screenshot</span>
          <input type="file" accept="image/*" multiple className="sr-only" onChange={pickPhoto} disabled={busy} aria-label="Add from a photo or screenshot" />
        </label>
        <button
          type="submit"
          disabled={!text.trim() || busy}
          className="rounded-xl bg-teal-600 px-3.5 py-1.5 text-sm font-medium text-white transition disabled:opacity-30"
        >
          Add
        </button>
      </div>
      {creatorLabel && (
        <input
          value={creator}
          onChange={(e) => setCreator(e.target.value)}
          placeholder={`${creatorLabel} (optional)`}
          aria-label={`${creatorLabel} of the new item`}
          enterKeyHint="done"
          autoComplete="off"
          className="mt-2 w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] outline-none placeholder:text-neutral-400 focus:border-teal-500 dark:border-white/10 dark:bg-neutral-900"
        />
      )}
      {choices.length > 0 && !photoStatus && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1" role="listbox" aria-label="Categories">
          <span className="text-xs text-neutral-500">{typingTag ? "Categories:" : "Put in:"}</span>
          {choices.map((c) => {
            const parent = c.parentId ? categories.find((p) => p.id === c.parentId) : null;
            return (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={false}
                // Keep the keyboard open: don't take focus from the text box.
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => choose(c)}
                className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:bg-neutral-900 dark:hover:bg-white/10"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                {parent && <span className="text-neutral-400">{parent.name} ›</span>}
                {c.name}
              </button>
            );
          })}
        </div>
      )}
      {photoStatus && (
        <p className="mt-2 px-1 text-xs text-neutral-500" role="status">{photoStatus}</p>
      )}
      {preview && !photoStatus && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-xs text-neutral-600 dark:text-neutral-400" aria-live="polite">
          <span className="font-medium text-neutral-800 dark:text-neutral-200">{kitchen?.title ?? preview.title}</span>
          {creatorLabel && creator.trim() && <span>by {creator.trim()}</span>}
          {kitchen ? (
            <>
              <Chip>{STORAGE_ICON[kitchen.storage]} {STORAGE_LABEL[kitchen.storage]}</Chip>
              <Chip>{kitchen.expiresOn ? expiryLabel(kitchen.expiresOn, localDate(new Date(), tz())).text : "No expiration date"}</Chip>
            </>
          ) : preview.dueAt ? (
            <Chip><CalendarIcon width={12} height={12} />{dueLabel(preview.dueAt.toISOString(), preview.allDay)}</Chip>
          ) : null}
          {preview.recurrence && <Chip><RepeatIcon />{describeRecurrence(preview.recurrence)}</Chip>}
          {preview.alarm === true && <Chip className="text-red-700 dark:text-red-400">⏰ Alarm</Chip>}
          {preview.alarm === false && <Chip>🔕 No alarm</Chip>}
          {preview.nag && <Chip className="text-amber-700 dark:text-amber-400"><BellIcon />Nag until done</Chip>}
          {target ? (
            <Chip>
              <span className="h-2 w-2 rounded-full" style={{ background: target.color }} />
              {"id" in target ? catLabel(target as CategoryDTO, categories) : target.name}
            </Chip>
          ) : (
            <Chip><InboxIcon width={12} height={12} />Inbox</Chip>
          )}
        </div>
      )}
    </form>
  );
}

function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-black/5 px-2 py-0.5 dark:bg-white/10 ${className}`}>
      {children}
    </span>
  );
}

function newTarget(tag: string, cats: CategoryDTO[]) {
  const parent = pathParent(tag, cats);
  const [a, b] = tag.split("/").map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  if (parent && b) return { name: `${parent.name} › ${b} (new)`, color: parent.color };
  return { name: `${b ? `${a} › ${b}` : a} (new)`, color: "#64748b" };
}
