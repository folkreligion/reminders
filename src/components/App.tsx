"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, startOfDay } from "date-fns";
import { APP_NAME } from "@/lib/brand";
import { candidateLines, describeSuggestion, lookupScreenshot, matchNotes } from "@/lib/lookup";
import type { CategoryDTO, PhotoDTO, ReminderDTO } from "@/lib/types";
import { AlarmOverlay } from "./AlarmOverlay";
import { api, type Patch } from "./api";
import { CalendarView } from "./CalendarView";
import { dayLabel, endOfToday } from "./format";
import { CalendarIcon, GearIcon, InboxIcon, LogIcon, MenuIcon, PlusIcon, StarIcon, UpcomingIcon } from "./Icons";
import { STORAGE_ICON, STORAGE_LABEL, STORAGES } from "@/lib/kitchen";
import { catLabel, sectionsOf, treeOrder } from "@/lib/category-tree";
import { todayLocal } from "./Kitchen";
import { readText, recentMatches, shrinkImage, uploadPhoto } from "./photo-tools";
import { QuickAdd } from "./QuickAdd";
import { ReminderRow } from "./ReminderRow";
import { ReminderSheet } from "./ReminderSheet";

type View =
  | { kind: "inbox" | "today" | "upcoming" | "calendar" | "logbook" }
  | { kind: "category"; id: string };

const viewToHash = (v: View) => (v.kind === "category" ? `#c/${v.id}` : `#${v.kind}`);
function hashToView(h: string): View {
  const s = h.replace(/^#/, "");
  if (s.startsWith("c/")) return { kind: "category", id: s.slice(2) };
  if (["inbox", "today", "upcoming", "calendar", "logbook"].includes(s)) return { kind: s as "inbox" };
  return { kind: "inbox" };
}

type Toast = { msg: string; action?: { label: string; run: () => void } } | null;

export default function App() {
  const [reminders, setReminders] = useState<ReminderDTO[]>([]);
  const patchSeq = useRef(new Map<string, number>());
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setViewState] = useState<View>({ kind: "inbox" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  // Reminder shown full-screen: from a tapped notification, or a timer that just ended.
  const [sheet, setSheet] = useState<{ id: string; heading?: string } | null>(null);
  const [alerted, setAlerted] = useState<Set<string>>(new Set());
  const [, setTick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.reminders(), api.categories()]);
      setReminders(r);
      setCategories(c);
    } catch (e) {
      setToast({ msg: (e as Error).message });
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    setViewState(hashToView(window.location.hash));
    const onHash = () => setViewState(hashToView(window.location.hash));
    window.addEventListener("hashchange", onHash);
    refresh();
    // Pick up reminders sent by email or Siri while the app was in the background.
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      setTick((t) => t + 1); // re-evaluate "overdue" labels
      if (document.visibilityState === "visible") refresh();
    }, 60_000);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    const open = (id: string | null) => {
      if (!id) return;
      setSheet({ id });
      refresh(); // make sure we have it, e.g. if it arrived by email
    };
    const params = new URLSearchParams(window.location.search);
    open(params.get("r"));
    if (params.has("r")) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    const onMsg = (e: MessageEvent) => e.data?.type === "open-reminder" && open(e.data.reminderId);
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [refresh]);

  // While the app is open, alert the moment a timer ends (push can lag up to a minute).
  const timing = reminders.some((r) => !r.alarm && r.timerStartedAt && r.dueAt && !r.completedAt && !alerted.has(r.id + r.dueAt));
  useEffect(() => {
    if (!timing) return;
    const id = setInterval(() => {
      // Only timers that end now, while you're looking. One that ended while the
      // app was closed already sent a notification and shows "Time's up" in the list.
      const now = Date.now();
      const ended = reminders.find((r) => {
        if (r.alarm || !r.timerStartedAt || !r.dueAt || r.completedAt || alerted.has(r.id + r.dueAt)) return false;
        const t = +new Date(r.dueAt);
        return t <= now && now - t < 5_000;
      });
      if (ended) {
        setAlerted((a) => new Set(a).add(ended.id + ended.dueAt));
        setSheet({ id: ended.id, heading: "Timer's up" });
        navigator.vibrate?.([300, 150, 300]);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [timing, reminders, alerted]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const setView = (v: View) => {
    window.location.hash = viewToHash(v);
    setViewState(v);
    setDrawer(false);
    setOpenId(null);
  };

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const currentCategory = view.kind === "category" ? catById.get(view.id) ?? null : null;
  const parentCategory = currentCategory?.parentId ? catById.get(currentCategory.parentId) ?? null : null;
  const sections = currentCategory ? sectionsOf(categories, currentCategory.id) : [];
  // A category's page also shows what's in its sections.
  const familyIds = new Set([currentCategory?.id, ...sections.map((s) => s.id)].filter(Boolean) as string[]);

  async function addSection(parent: CategoryDTO, name: string) {
    try {
      const c = await api.addCategory(name, parent.id);
      setCategories((cs) => [...cs, c]);
    } catch (e) {
      setToast({ msg: (e as Error).message });
    }
  }

  const usage = useMemo(() => {
    const u: Record<string, number> = {};
    for (const r of reminders) if (r.categoryId) u[r.categoryId] = (u[r.categoryId] ?? 0) + 1;
    return u;
  }, [reminders]);

  // ---- mutations -------------------------------------------------------
  /** Category of a new reminder, loading it if the #tag just created it. */
  async function categoryOf(r: ReminderDTO) {
    let cat = r.categoryId ? catById.get(r.categoryId) : null;
    if (r.categoryId && !cat) {
      const cs = await api.categories();
      setCategories(cs);
      cat = cs.find((c) => c.id === r.categoryId);
    }
    return cat ?? null;
  }
  const isHere = (r: ReminderDTO) =>
    (view.kind === "inbox" && !r.categoryId) || (view.kind === "category" && !!r.categoryId && familyIds.has(r.categoryId));

  /** Go to the reminder's list and open its details. */
  function reveal(r: ReminderDTO) {
    if (!isHere(r)) setView(r.categoryId ? { kind: "category", id: r.categoryId } : { kind: "inbox" });
    setTimeout(() => setOpenId(r.id), 0);
  }

  async function add(text: string, categoryId: string | null, extra: { creator?: string } = {}) {
    try {
      const r = await api.add(text, categoryId, extra);
      setReminders((rs) => [...rs, r]);
      const cat = await categoryOf(r);
      if (!isHere(r)) setToast({ msg: `Added to ${cat ? catLabel(cat, categories) : "Inbox"}` });
    } catch (e) {
      setToast({ msg: (e as Error).message });
      throw e;
    }
  }

  /**
   * New reminder from a photo: read its text on this device, look up the book
   * or movie it shows, and use that as the title (unless text was typed too).
   */
  async function addPhoto(file: File, text: string, categoryId: string | null, status: (s: string) => void) {
    try {
      status("Reading the text in the photo…");
      const ocr = await readText(file, (p) => status(`Reading the text… ${Math.round(p * 100)}%`)).catch(() => "");
      status("Looking it up…");
      const matches = ocr ? await lookupScreenshot(ocr).catch(() => []) : [];
      const m = matches[0];
      const title = m?.title ?? candidateLines(ocr)[0] ?? "Photo";
      status("Saving…");
      const blob = await shrinkImage(file);
      const r = await api.add(text, categoryId, { title, notes: m ? matchNotes(m) : undefined });
      let photo: PhotoDTO;
      try {
        photo = await uploadPhoto(r.id, blob, ocr);
      } catch (e) {
        await api.remove(r.id).catch(() => {});
        throw e;
      }
      if (matches.length) recentMatches.set(r.id, matches);
      const full = { ...r, photos: [photo] };
      setReminders((rs) => [...rs, full]);
      const cat = await categoryOf(r);
      const where = isHere(r) ? "" : ` to ${cat ? catLabel(cat, categories) : "Inbox"}`;
      setToast(
        m
          ? { msg: `Added “${r.title}”${where} · ${describeSuggestion(m)}`, action: { label: "Not it?", run: () => reveal(full) } }
          : { msg: `Added “${r.title}”${where}`, action: { label: "Edit", run: () => reveal(full) } },
      );
    } catch (e) {
      setToast({ msg: (e as Error).message });
      throw e;
    }
  }

  const setPhotos = (id: string, photos: PhotoDTO[]) =>
    setReminders((rs) => rs.map((r) => (r.id === id ? { ...r, photos } : r)));

  async function patch(id: string, p: Patch) {
    const before = reminders.find((r) => r.id === id);
    if (!before) return;
    // Replies can arrive out of order: only the newest edit's reply may
    // overwrite what's on screen, so a slow earlier save can't undo a later one.
    const mine = (patchSeq.current.get(id) ?? 0) + 1;
    patchSeq.current.set(id, mine);
    const optimistic: ReminderDTO = { ...before, ...stripCompleted(p) };
    if (p.snoozeUntil) Object.assign(optimistic, { dueAt: p.snoozeUntil, allDay: false, snoozedFrom: before.snoozedFrom ?? before.dueAt });
    if (p.timerSeconds) {
      const now = Date.now();
      Object.assign(optimistic, { dueAt: new Date(now + p.timerSeconds * 1000).toISOString(), allDay: false, timerStartedAt: new Date(now).toISOString(), snoozedFrom: null });
    }
    if (p.timerSeconds === null) optimistic.timerStartedAt = null;
    if (p.dismissAlert) {
      delete (optimistic as Partial<Patch>).dismissAlert;
      optimistic.alertsDone = [...(before.alertsDone ?? []), p.dismissAlert];
    }
    if (p.alertSnoozeUntil !== undefined) {
      delete (optimistic as Partial<Patch>).alertSnoozeUntil;
      optimistic.alertSnoozedUntil = p.alertSnoozeUntil;
    }
    if (p.snoozeUntil) setToast({ msg: `Snoozed until ${format(new Date(p.snoozeUntil), "EEE h:mm a")}` });
    if (p.completed !== undefined) optimistic.completedAt = p.completed ? new Date().toISOString() : null;
    setReminders((rs) => rs.map((r) => (r.id === id ? optimistic : r)));

    if (p.completed) {
      setLingering((s) => new Set(s).add(id));
      setTimeout(() => setLingering((s) => { const n = new Set(s); n.delete(id); return n; }), 1500);
      if (openId === id) setOpenId(null);
    }
    if (p.categoryId !== undefined && p.categoryId !== before.categoryId) {
      const target = p.categoryId ? catById.get(p.categoryId) : null;
      const name = target ? catLabel(target, categories) : "Inbox";
      setToast({ msg: `Moved to ${name}`, action: { label: "Undo", run: () => patch(id, { categoryId: before.categoryId }) } });
    }
    try {
      const res = await api.update(id, p);
      const latest = patchSeq.current.get(id) === mine;
      setReminders((rs) => {
        if (!latest) return res.spawned ? [...rs, res.spawned] : rs;
        // Updates don't include photos; keep the ones we have.
        const next = rs.map((r) => (r.id === id ? { ...r, ...res.reminder } : r));
        return res.spawned ? [...next, res.spawned] : next;
      });
      if (p.completed === false) refresh(); // the next repeat (if any) was removed
    } catch (e) {
      setReminders((rs) => rs.map((r) => (r.id === id ? before : r)));
      setToast({ msg: (e as Error).message });
    }
  }

  async function remove(id: string) {
    const before = reminders;
    setReminders((rs) => rs.filter((r) => r.id !== id));
    try {
      await api.remove(id);
    } catch (e) {
      setReminders(before);
      setToast({ msg: (e as Error).message });
    }
  }

  async function createCategory(name: string) {
    const c = await api.addCategory(name);
    setCategories((cs) => [...cs, c]);
    return c;
  }

  // ---- derived lists ---------------------------------------------------
  const visible = (r: ReminderDTO) => !r.completedAt || lingering.has(r.id);
  const open = reminders.filter(visible);
  const eod = endOfToday();
  // Food that expires today (or already has) belongs in Today even if its reminder time passed.
  const todayStr = todayLocal();
  const today = open.filter((r) => (r.dueAt && new Date(r.dueAt) <= eod) || (!!r.expiresOn && r.expiresOn <= todayStr));
  const isLate = (r: ReminderDTO) =>
    r.dueAt
      ? new Date(r.dueAt) < startOfDay(new Date()) || (!r.allDay && new Date(r.dueAt) < new Date())
      : !!r.expiresOn && r.expiresOn < todayStr;
  const inbox = open.filter((r) => !r.categoryId);
  // Kitchen items' reminder dates are just "a day before it expires": keep them
  // out of Upcoming and the calendar (they still show in Today when due).
  const isKitchen = (r: ReminderDTO) => !!r.categoryId && catById.get(r.categoryId)?.kind === "kitchen";
  const overdueCount = today.filter(isLate).length;

  const rowProps = (r: ReminderDTO, showCategory: boolean) => ({
    r,
    categories,
    usage,
    showCategory,
    open: openId === r.id,
    onOpen: (o: boolean) => setOpenId(o ? r.id : null),
    onPatch: (p: Patch) => patch(r.id, p),
    onDelete: () => remove(r.id),
    onCreateCategory: createCategory,
    onPhotosChange: (photos: PhotoDTO[]) => setPhotos(r.id, photos),
  });

  const byDue = (a: ReminderDTO, b: ReminderDTO) =>
    (a.dueAt ? +new Date(a.dueAt) : Infinity) - (b.dueAt ? +new Date(b.dueAt) : Infinity) ||
    +new Date(a.createdAt) - +new Date(b.createdAt);

  let title = "";
  let body: React.ReactNode = null;
  switch (view.kind) {
    case "inbox":
      title = "Inbox";
      body = (
        <List
          row={rowProps}
          items={[...inbox].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))}
          empty="Inbox zero. Anything you add without a #category lands here."
        />
      );
      break;
    case "today": {
      title = "Today";
      const sod = startOfDay(new Date());
      const before = (r: ReminderDTO) => (r.dueAt ? new Date(r.dueAt) < sod : !!r.expiresOn && r.expiresOn < todayStr);
      const overdue = today.filter(before).sort(byDue);
      const rest = today.filter((r) => !before(r)).sort(byDue);
      body = (
        <>
          {overdue.length > 0 && (
            <>
              <SectionHead className="text-red-600">Overdue</SectionHead>
              <List row={rowProps} items={overdue} />
              <SectionHead>Today</SectionHead>
            </>
          )}
          <List row={rowProps} items={rest} empty={overdue.length ? "Nothing else today." : "Nothing due today."} />
        </>
      );
      break;
    }
    case "upcoming": {
      title = "Upcoming";
      const later = open.filter((r) => r.dueAt && new Date(r.dueAt) > eod && !isKitchen(r)).sort(byDue);
      const groups: { label: string; items: ReminderDTO[] }[] = [];
      for (const r of later) {
        const d = new Date(r.dueAt!);
        const rel = dayLabel(d);
        const label = /^[A-Z][a-z]+day$|^Tomorrow$/.test(rel) ? `${rel} · ${format(d, "MMM d")}` : rel;
        const g = groups.at(-1);
        if (g && g.label === label) g.items.push(r);
        else groups.push({ label, items: [r] });
      }
      body = groups.length ? (
        groups.map((g) => (
          <div key={g.label}>
            <SectionHead>{g.label}</SectionHead>
            <List row={rowProps} items={g.items} />
          </div>
        ))
      ) : (
        <p className="px-2 py-10 text-center text-sm text-neutral-400">Nothing scheduled after today.</p>
      );
      break;
    }
    case "calendar":
      title = "Calendar";
      body = (
        <CalendarView
          reminders={reminders.filter((r) => r.dueAt && !isKitchen(r))}
          categories={categories}
          renderList={(items, projected) => (
            <>
              <List row={rowProps} items={items.sort(byDue)} empty={projected.length ? undefined : "Nothing on this day."} />
              {projected.map((e) => (
                <div key={e.r.id + e.at.toISOString()} className="flex items-center gap-3 px-2 py-2 text-neutral-400">
                  <span className="h-[22px] w-[22px] rounded-full border-2 border-dashed border-neutral-300 dark:border-neutral-700" />
                  <span className="text-[15px]">{e.r.title}</span>
                  <span className="text-xs">repeats</span>
                </div>
              ))}
            </>
          )}
        />
      );
      break;
    case "logbook": {
      title = "Logbook";
      const done = reminders
        .filter((r) => r.completedAt)
        .sort((a, b) => +new Date(b.completedAt!) - +new Date(a.completedAt!));
      body = <List row={rowProps} items={done} empty="Completed reminders from the last 30 days show up here." />;
      break;
    }
    case "category":
      title = currentCategory?.name ?? "Category";
      body = currentCategory?.kind === "kitchen" ? (
        <KitchenView row={rowProps} items={open.filter((r) => r.categoryId && familyIds.has(r.categoryId))} />
      ) : currentCategory && sections.length ? (
        <>
          <List row={rowProps} items={open.filter((r) => r.categoryId === view.id).sort(byDue)} showCategory={false} />
          {sections.map((s) => {
            const items = open.filter((r) => r.categoryId === s.id).sort(byDue);
            return (
              <div key={s.id}>
                <SectionHead>
                  <button onClick={() => setView({ kind: "category", id: s.id })} className="hover:underline">
                    {s.name}
                  </button>
                </SectionHead>
                <List
                  row={rowProps}
                  items={items}
                  showCategory={false}
                  empty={`Nothing in ${s.name}. Add one with #${s.name.toLowerCase().replace(/\s+/g, "")}.`}
                />
              </div>
            );
          })}
          <AddSection parent={currentCategory} onAdd={addSection} />
        </>
      ) : currentCategory ? (
        <>
        <List
          row={rowProps}
          items={open.filter((r) => r.categoryId === view.id).sort(byDue)}
          showCategory={false}
          empty={`Nothing in ${currentCategory.name}. Add one below, or send a reminder with #${currentCategory.name.toLowerCase().replace(/\s+/g, "")}.`}
        />
        {!currentCategory.parentId && <AddSection parent={currentCategory} onAdd={addSection} />}
        </>
      ) : loaded ? (
        <p className="py-10 text-center text-sm text-neutral-400">This category no longer exists.</p>
      ) : null;
      break;
  }

  const nav = (
    <nav className="flex h-full flex-col gap-0.5 p-3 text-[14px]">
      <div className="mb-3 px-2 pt-1 text-sm font-semibold tracking-tight text-neutral-500">{APP_NAME}</div>
      <NavItem active={view.kind === "inbox"} onClick={() => setView({ kind: "inbox" })} icon={<InboxIcon className="text-blue-600" />} count={inbox.length}>Inbox</NavItem>
      <NavItem active={view.kind === "today"} onClick={() => setView({ kind: "today" })} icon={<StarIcon className="text-amber-500" />} count={today.length} alert={overdueCount > 0}>Today</NavItem>
      <NavItem active={view.kind === "upcoming"} onClick={() => setView({ kind: "upcoming" })} icon={<UpcomingIcon className="text-rose-500" />}>Upcoming</NavItem>
      <NavItem active={view.kind === "calendar"} onClick={() => setView({ kind: "calendar" })} icon={<CalendarIcon className="text-violet-500" />}>Calendar</NavItem>

      <div className="mb-1 mt-5 px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Categories</div>
      {treeOrder(categories).map(({ c, depth }) => {
        const ids = new Set([c.id, ...(depth === 0 ? sectionsOf(categories, c.id).map((s) => s.id) : [])]);
        return (
          <div key={c.id} className={depth ? "pl-5" : ""}>
            <NavItem
              active={view.kind === "category" && view.id === c.id}
              onClick={() => setView({ kind: "category", id: c.id })}
              icon={
                depth ? (
                  <span className="mx-[4px] h-2 w-2 rounded-full opacity-70" style={{ background: c.color }} />
                ) : (
                  <span className="mx-[3px] h-3 w-3 rounded-full" style={{ background: c.color }} />
                )
              }
              count={open.filter((r) => r.categoryId && ids.has(r.categoryId)).length}
            >
              {c.name}
            </NavItem>
          </div>
        );
      })}
      <button
        onClick={async () => {
          const name = prompt("New category name");
          if (name?.trim()) {
            const c = await createCategory(name.trim());
            setView({ kind: "category", id: c.id });
          }
        }}
        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
      >
        <PlusIcon width={16} height={16} /> New category
      </button>

      <div className="mt-auto space-y-0.5 pt-4">
        <NavItem active={view.kind === "logbook"} onClick={() => setView({ kind: "logbook" })} icon={<LogIcon className="text-green-600" />}>Logbook</NavItem>
        <Link href="/settings" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-black/5 dark:hover:bg-white/10">
          <GearIcon className="text-neutral-500" /> Settings
        </Link>
      </div>
    </nav>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-black/5 bg-neutral-50 md:block dark:border-white/10 dark:bg-neutral-900">
        {nav}
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-black/30" />
          <aside
            className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-neutral-50 pt-[env(safe-area-inset-top)] shadow-xl dark:bg-neutral-900"
            onClick={(e) => e.stopPropagation()}
          >
            {nav}
          </aside>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="mx-auto flex w-full max-w-2xl items-center gap-2 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] md:box-content md:px-10 md:pt-8">
          <button onClick={() => setDrawer(true)} className="-ml-2 rounded-lg p-2 md:hidden" aria-label="Open menu">
            <MenuIcon />
          </button>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
            {currentCategory && <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: currentCategory.color }} />}
            {parentCategory && (
              <button
                onClick={() => setView({ kind: "category", id: parentCategory.id })}
                className="font-semibold text-neutral-400 hover:text-neutral-600"
              >
                {parentCategory.name} ›
              </button>
            )}
            {title}
          </h1>
        </header>

        <div className="flex-1 overflow-y-auto px-3 pb-40 md:px-8 md:pb-16">
          <div className="mx-auto max-w-2xl">
            {view.kind !== "logbook" && (
              <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/5 bg-white/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:static md:mb-4 md:border-0 md:bg-transparent md:p-0 md:px-2 md:backdrop-blur-none dark:border-white/10 dark:bg-neutral-950/90 md:dark:bg-transparent">
                <QuickAdd categories={categories} defaultCategory={currentCategory} onAdd={add} onAddPhoto={addPhoto} />
              </div>
            )}
            {loaded ? body : <p className="py-10 text-center text-sm text-neutral-400">Loading…</p>}
          </div>
        </div>
      </main>

      {sheet && (() => {
        const r = reminders.find((x) => x.id === sheet.id);
        if (!r) return null;
        return (
          <ReminderSheet
            r={r}
            heading={sheet.heading}
            onClose={() => setSheet(null)}
            onDone={() => {
              setSheet(null);
              patch(r.id, { completed: true });
            }}
            onSnooze={(at) => {
              setSheet(null);
              patch(r.id, { snoozeUntil: at.toISOString() });
            }}
          />
        );
      })()}

      <AlarmOverlay
        reminders={reminders}
        onStop={(r) => {
          if (sheet?.id === r.id) setSheet(null);
          patch(r.id, { completed: true });
        }}
        onSnooze={(r, at) => {
          if (sheet?.id === r.id) setSheet(null);
          patch(r.id, { snoozeUntil: at.toISOString() });
        }}
        onSilence={(r) => patch(r.id, { alarm: false })}
        onDismissEarly={(r, at) => patch(r.id, { dismissAlert: at })}
        onSnoozeEarly={(r, at, until) => {
          patch(r.id, { dismissAlert: at, alertSnoozeUntil: until.toISOString() });
          setToast({ msg: `Snoozed until ${format(until, "h:mm a")}` });
        }}
      />

      {toast && (
        <div className="fixed inset-x-0 bottom-32 z-50 flex justify-center px-4 md:bottom-8" role="status">
          <div className="flex items-center gap-3 rounded-xl bg-neutral-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
            {toast.msg}
            {toast.action && (
              <button
                className="shrink-0 font-semibold text-blue-300 dark:text-blue-700"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type RowProps = Parameters<typeof ReminderRow>[0];

function List({
  items,
  row,
  showCategory = true,
  empty,
}: {
  items: ReminderDTO[];
  row: (r: ReminderDTO, showCategory: boolean) => RowProps;
  showCategory?: boolean;
  empty?: string;
}) {
  if (items.length)
    return (
      <ul className="divide-y divide-black/5 dark:divide-white/5">
        {items.map((r) => <ReminderRow key={r.id} {...row(r, showCategory)} />)}
      </ul>
    );
  return empty ? <p className="px-2 py-10 text-center text-sm text-neutral-400">{empty}</p> : null;
}

/** "+ Add a section" at the bottom of a category's page. */
function AddSection({ parent, onAdd }: { parent: CategoryDTO; onAdd: (parent: CategoryDTO, name: string) => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  if (!adding)
    return (
      <button onClick={() => setAdding(true)} className="mt-4 px-2 text-sm font-medium text-neutral-400 hover:text-neutral-600">
        + Add a section
      </button>
    );
  return (
    <form
      className="mt-4 flex items-center gap-2 px-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        await onAdd(parent, name.trim());
        setName("");
        setAdding(false);
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => !name.trim() && setAdding(false)}
        placeholder={`Section of ${parent.name}, e.g. Basement`}
        aria-label="New section name"
        className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-2 py-1.5 text-[16px] dark:border-white/15 md:text-sm"
      />
      <button className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white">Add</button>
    </form>
  );
}

/** Kitchen: grouped by fridge / freezer / pantry, soonest to expire first. */
function KitchenView({ items, row }: { items: ReminderDTO[]; row: (r: ReminderDTO, showCategory: boolean) => RowProps }) {
  if (!items.length)
    return (
      <div className="px-2 py-10 text-center text-sm text-neutral-400">
        <p>Nothing in the kitchen yet.</p>
        <p className="mt-2">
          Try “leftover chili” (keeps 4 days), “milk exp 12/20”, or “rice best by march #pantry”. You’ll get a reminder before
          things go bad.
        </p>
      </div>
    );
  const byExpiry = (a: ReminderDTO, b: ReminderDTO) =>
    (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999") || +new Date(a.createdAt) - +new Date(b.createdAt);
  return (
    <>
      {STORAGES.map((s) => {
        const group = items.filter((r) => (r.storage ?? "fridge") === s).sort(byExpiry);
        if (!group.length) return null;
        return (
          <div key={s}>
            <SectionHead>{STORAGE_ICON[s]} {STORAGE_LABEL[s]}</SectionHead>
            <List row={row} items={group} showCategory={false} />
          </div>
        );
      })}
    </>
  );
}

function stripCompleted(p: Patch) {
  const { completed: _c, snoozeUntil: _s, timerSeconds: _t, ...rest } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest;
}

function SectionHead({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <h2 className={`mt-5 border-b border-black/5 px-2 pb-1 text-sm font-semibold dark:border-white/10 ${className || "text-neutral-500"}`}>
      {children}
    </h2>
  );
}

function NavItem({
  children,
  icon,
  active,
  onClick,
  count,
  alert,
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
  count?: number;
  alert?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${
        active ? "bg-black/[0.07] font-medium dark:bg-white/10" : "hover:bg-black/5 dark:hover:bg-white/10"
      }`}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {!!count && (
        <span className={`text-xs tabular-nums ${alert ? "rounded-full bg-red-500 px-1.5 text-white" : "text-neutral-400"}`}>{count}</span>
      )}
    </button>
  );
}
