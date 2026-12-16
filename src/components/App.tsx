"use client";
import { CatIcon, ColorPicker, IconPicker } from "./CatIcon";
import { Modal } from "./Modal";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, startOfDay } from "date-fns";
import { describeSuggestion, mediaKindOf, type Link as WebLink } from "@/lib/lookup";
import { mediaRoot, SECTION_LABEL, sectionTarget, sortScreenshot } from "@/lib/media-capture";
import type { CategoryDTO, PhotoDTO, ReminderDTO } from "@/lib/types";
import { AlarmOverlay } from "./AlarmOverlay";
import { api, type Patch } from "./api";
import { CalendarView } from "./CalendarView";
import { dayLabel, endOfToday } from "./format";
import { CalendarIcon, GearIcon, InboxIcon, LogIcon, MenuIcon, PlusIcon, StarIcon, UpcomingIcon } from "./Icons";
import { STORAGE_ICON, STORAGE_LABEL, STORAGES } from "@/lib/kitchen";
import { aisleOf, AISLES } from "@/lib/aisles";
import { centerOf, findSpots, PlacesMap } from "./Places";
import { MorningSummary } from "./Morning";
import { catLabel, sectionsOf, treeOrder } from "@/lib/category-tree";
import { todayLocal } from "./Kitchen";
import { readText, recentMatches, shrinkImage, uploadPhoto } from "./photo-tools";
import { ReminderRow } from "./ReminderRow";
import { NotesView } from "./Notes";
import { GroupSheet, ReminderSheet, sameTime } from "./ReminderSheet";
import { AddModal, InlineAdd, type AddTarget, type CreateFn } from "./AddModal";
import { SortableList } from "./Sortable";
import { savePrefs, toggleCollapsed, usePrefs } from "./prefs";
import { isCollection } from "@/lib/types";
import { homeLayout } from "@/lib/home";
import { isRestaurants } from "@/lib/restaurants";
import { HomeSectionEditor, type HomeEdit } from "./HomeSections";
import { AlarmClock, CalendarClock, CircleCheck, Inbox as InboxLucide, List as ListLucide, MapPin, Pencil, Star as StarLucide, Sun, Sunrise, type LucideIcon } from "lucide-react";
import { applySort, SortMenu, useSort, type SortPrefs } from "./sorting";

const SIMPLE = ["home", "inbox", "today", "upcoming", "calendar", "logbook", "focus", "alarms", "places", "all"] as const;
type View =
  | { kind: (typeof SIMPLE)[number] }
  | { kind: "category"; id: string }
  | { kind: "day"; date: string };

const viewToHash = (v: View) => (v.kind === "category" ? `#c/${v.id}` : v.kind === "day" ? `#d/${v.date}` : `#${v.kind}`);
function hashToView(h: string): View {
  const s = h.replace(/^#/, "");
  if (s.startsWith("c/")) return { kind: "category", id: s.slice(2) };
  if (/^d\/\d{4}-\d{2}-\d{2}$/.test(s)) return { kind: "day", date: s.slice(2) };
  if ((SIMPLE as readonly string[]).includes(s)) return { kind: s as "home" };
  return { kind: "home" };
}
const viewKey = (v: View) => (v.kind === "category" ? `c/${v.id}` : v.kind === "day" ? "day" : v.kind);

type Toast = { msg: string; action?: { label: string; run: () => void }; links?: WebLink[] } | null;

export default function App() {
  const [reminders, setReminders] = useState<ReminderDTO[]>([]);
  const patchSeq = useRef(new Map<string, number>());
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setViewState] = useState<View>({ kind: "home" });
  const [adding, setAdding] = useState<AddTarget | null>(null);
  const pendingDeletes = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [sort, setSort] = useSort(viewKey(view), { grouped: view.kind === "all" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [homeEdit, setHomeEdit] = useState<HomeEdit | null>(null);
  const [editingCat, setEditingCat] = useState<string | null>(null);
  // Reminder shown full-screen: from a tapped notification, or a timer that just ended.
  const [sheet, setSheet] = useState<{ id: string; heading?: string } | null>(null);
  const [alerted, setAlerted] = useState<Set<string>>(new Set());
  const [, setTick] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.reminders(), api.categories()]);
      // A delete still waiting on Undo isn't on the server yet: keep it hidden.
      setReminders(r.filter((x) => !pendingDeletes.current.has(x.id) && !(x.parentId && pendingDeletes.current.has(x.parentId))));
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
    window.addEventListener("focus", onVisible);
    const timer = setInterval(() => {
      setTick((t) => t + 1); // re-evaluate "overdue" labels
      // Only while you're using it: a tab left open in the background shouldn't
      // keep the database awake all day.
      if (document.visibilityState === "visible" && document.hasFocus()) refresh();
    }, 60_000);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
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
    if (params.has("summary")) setSummaryOpen(true);
    if (params.has("r") || params.has("summary")) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "open-reminder") open(e.data.reminderId);
      if (e.data?.type === "open-summary") setSummaryOpen(true);
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [refresh]);

  // While the app is open: several reminders due the same minute pop up together.
  const dueSoon = reminders.some((r) => !r.alarm && !r.completedAt && r.dueAt && Math.abs(+new Date(r.dueAt) - Date.now()) < 3_600_000);
  useEffect(() => {
    if (!dueSoon) return;
    const check = () => {
      const now = Date.now();
      const fresh = reminders.filter(
        (r) => !r.alarm && !r.completedAt && !r.parentId && r.dueAt && +new Date(r.dueAt) <= now && now - +new Date(r.dueAt) < 60_000,
      );
      const byMinute = new Map<number, ReminderDTO[]>();
      for (const r of fresh) {
        const k = Math.floor(+new Date(r.dueAt!) / 60_000);
        byMinute.set(k, [...(byMinute.get(k) ?? []), r]);
      }
      for (const [k, g] of byMinute) {
        if (g.length < 2 || alerted.has(`group:${k}`)) continue;
        setAlerted((a) => new Set(a).add(`group:${k}`));
        setSheet((s) => s ?? { id: g[0].id });
        navigator.vibrate?.([300, 150, 300]);
      }
    };
    check();
    const id = setInterval(check, 10_000);
    return () => clearInterval(id);
  }, [dueSoon, reminders, alerted]);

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
    const t = setTimeout(() => setToast(null), toast.links?.length ? 12000 : toast.action ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const setView = (v: View) => {
    window.location.hash = viewToHash(v);
    setViewState(v);
    setDrawer(false);
    setOpenId(null);
    setTab("all");
  };

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const currentCategory = view.kind === "category" ? catById.get(view.id) ?? null : null;
  const parentCategory = currentCategory?.parentId ? catById.get(currentCategory.parentId) ?? null : null;
  const sections = currentCategory ? sectionsOf(categories, currentCategory.id) : [];
  // Places to Go: which section's pins the map shows, and grouping by cuisine.
  const [mapShow, setMapShow] = useState("all");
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
    ["today", "upcoming", "day", "calendar", "focus", "alarms", "all"].includes(view.kind) ||
    (view.kind === "inbox" && !r.categoryId) || (view.kind === "category" && !!r.categoryId && familyIds.has(r.categoryId));

  /** Go to the reminder's list and open its details. */
  function reveal(r: ReminderDTO) {
    if (!isHere(r)) setView(r.categoryId ? { kind: "category", id: r.categoryId } : { kind: "inbox" });
    setTimeout(() => setOpenId(r.id), 0);
  }

  /** Read a recipe's page into ingredient and step items under it. */
  async function importRecipe(r: ReminderDTO, url?: string) {
    try {
      const res = await fetch(`/api/reminders/${r.id}/recipe`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(url ? { url } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn’t read that recipe");
      const got = [data.reminder, ...data.steps].filter(Boolean) as ReminderDTO[];
      const ids = new Set(got.map((x) => x.id));
      setReminders((rs) => [...rs.filter((x) => !ids.has(x.id)), ...got.map((x) => ({ ...x, photos: rs.find((o) => o.id === x.id)?.photos }))]);
      setToast({ msg: `Brought in ${data.ingredients} ingredients and ${data.stepCount} steps` });
    } catch (e) {
      setToast({ msg: (e as Error).message });
    }
  }

  /** A recipe's ingredients onto the grocery list. */
  async function addToGroceries(items: string[]) {
    const groc = categories.find((c) => c.kind === "groceries" && !c.parentId);
    const made: ReminderDTO[] = [];
    for (const t of items) {
      // Plain text: no #tags or dates read from an ingredient like "1 can (15 oz)".
      const r = await api.add(t.replace(/#/g, ""), groc?.id ?? null, { title: t }).catch(() => null);
      if (r) made.push(r);
    }
    setReminders((rs) => [...rs, ...made]);
    setToast({
      msg: `Added ${made.length} to ${groc?.name ?? "Inbox"}`,
      ...(groc ? { action: { label: "Show", run: () => setView({ kind: "category", id: groc.id }) } } : {}),
    });
  }

  /** Places to Go: find a new place on the map (and its website). */
  async function locate(r: ReminderDTO) {
    const [hit] = await findSpots(r.title, centerOf(reminders)).catch(() => []);
    if (!hit) {
      setToast({ msg: `Couldn’t find “${r.title}” on the map`, action: { label: "Search", run: () => reveal(r) } });
      return;
    }
    const food = isRestaurants(catById.get(r.categoryId ?? ""));
    patch(r.id, { spot: hit.spot, ...(hit.website && !r.url ? { url: hit.website } : {}), ...(food && hit.cuisine && !r.cuisine ? { cuisine: hit.cuisine } : {}) });
  }

  /** New reminder, then any settings the add form chose (alarm, nudge, focus, a hand-picked date). */
  const create: CreateFn = async (text, categoryId, opts) => {
    try {
      let r = await api.add(text, categoryId, { day: opts.day, creator: opts.creator, year: opts.year, parentId: opts.parentId, media: opts.media, exact: opts.exact });
      if (opts.patch && Object.keys(opts.patch).length) r = { ...r, ...(await api.update(r.id, opts.patch)).reminder };
      setReminders((rs) => [...rs, r]);
      const cat = await categoryOf(r);
      if (!isHere(r) && !opts.parentId) setToast({ msg: `Added to ${cat ? catLabel(cat, categories) : "Inbox"}` });
      if (cat && (cat.kind === "places" || catById.get(cat.parentId ?? "")?.kind === "places") && !r.spot) locate(r);
      // A recipe added with its link: break it down into ingredients and steps.
      if (cat?.kind === "recipes" && r.url && !opts.parentId) void importRecipe(r);
      return r;
    } catch (e) {
      setToast({ msg: (e as Error).message });
      throw e;
    }
  };

  /** A pasted link: the server reads the page and files it. */
  async function shareLink(url: string, categoryId: string | null) {
    try {
      const res = await api.share(url, "", categoryId);
      setReminders((rs) => [...rs, res.reminder]);
      setToast({ msg: `Added “${res.reminder.title}” to ${res.where}${res.detail ? ` · ${res.detail}` : ""}` });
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
      const sorted = await sortScreenshot(ocr);
      const m = sorted.matches[0];
      // Sent to Media (or from home): file it in the matching section.
      let dest = categoryId;
      if (sorted.section && !/(^|\s)#[\p{L}\p{N}_-]+/u.test(text)) {
        const root = mediaRoot(categories, categoryId) ?? (!categoryId ? categories.find((c) => c.kind === "media" && !c.parentId) ?? null : null);
        if (root) dest = sectionTarget(categories, root.id, sorted.section);
      }
      status("Saving…");
      const blob = await shrinkImage(file);
      const r = await api.add(text, dest, { title: sorted.title, notes: sorted.notes || undefined, cover: sorted.cover ?? undefined, release: m?.release ?? undefined });
      let photo: PhotoDTO;
      try {
        photo = await uploadPhoto(r.id, blob, ocr);
      } catch (e) {
        await api.remove(r.id).catch(() => {});
        throw e;
      }
      if (sorted.matches.length) recentMatches.set(r.id, sorted.matches);
      const full = { ...r, photos: [photo] };
      setReminders((rs) => [...rs, full]);
      const cat = await categoryOf(r);
      const where = isHere(r) ? "" : ` to ${cat ? catLabel(cat, categories) : "Inbox"}`;
      const detail = m ? describeSuggestion(m) : sorted.section ? SECTION_LABEL[sorted.section] : null;
      setToast({
        msg: `Added “${r.title}”${where}${detail ? ` · ${detail}` : ""}`,
        links: sorted.links.slice(0, 4),
        action: m ? { label: "Not it?", run: () => reveal(full) } : { label: "Edit", run: () => reveal(full) },
      });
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

  /** Deletes after a few seconds, so the toast's Undo can bring it back. */
  function remove(id: string) {
    const gone = reminders.find((r) => r.id === id);
    if (!gone) return;
    if (openId === id) setOpenId(null);
    setReminders((rs) => rs.filter((r) => r.id !== id));
    const timer = setTimeout(async () => {
      try {
        await api.remove(id);
      } catch (e) {
        setReminders((rs) => [...rs, gone]);
        setToast({ msg: (e as Error).message });
      } finally {
        // Only now: a refresh while the delete is on its way mustn't bring it back.
        pendingDeletes.current.delete(id);
      }
    }, 5000);
    pendingDeletes.current.set(id, timer);
    setToast({
      msg: `Deleted “${gone.title}”`,
      action: {
        label: "Undo",
        run: () => {
          clearTimeout(pendingDeletes.current.get(id));
          pendingDeletes.current.delete(id);
          setReminders((rs) => [...rs, gone]);
        },
      },
    });
  }
  // Leaving the page: don't lose deletes that are still waiting on Undo.
  useEffect(() => {
    const flush = () => {
      for (const [id, t] of pendingDeletes.current) {
        clearTimeout(t);
        fetch(`/api/reminders/${id}`, { method: "DELETE", keepalive: true });
      }
      pendingDeletes.current.clear();
    };
    // A home-screen app is often closed without "pagehide", so send them as
    // soon as it goes to the background too.
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  async function createCategory(name: string) {
    const c = await api.addCategory(name);
    setCategories((cs) => [...cs, c]);
    return c;
  }

  // ---- derived lists ---------------------------------------------------
  // Steps (subtasks) show inside their reminder, not in lists.
  const visible = (r: ReminderDTO) => (!r.completedAt || lingering.has(r.id)) && !r.parentId;
  // Notes have no dates or checkboxes: they stay on the Notes page, out of the reminder lists.
  const noteKind = (id: string | null) => {
    const c = id ? catById.get(id) : null;
    return !!c && (c.kind === "notes" || catById.get(c.parentId ?? "")?.kind === "notes");
  };
  const notesAll = reminders.filter((r) => noteKind(r.categoryId) && !r.parentId && !r.completedAt);
  const open = reminders.filter((r) => visible(r) && !noteKind(r.categoryId));
  const eod = endOfToday();
  // Food that expires today (or already has) belongs in Today even if its reminder time passed.
  const todayStr = todayLocal();
  const today = open.filter((r) => (r.dueAt && new Date(r.dueAt) <= eod) || (!!r.expiresOn && r.expiresOn <= todayStr));
  const isLate = (r: ReminderDTO) =>
    r.dueAt
      ? new Date(r.dueAt) < startOfDay(new Date()) || (!r.allDay && new Date(r.dueAt) < new Date())
      : !!r.expiresOn && r.expiresOn < todayStr;
  const inbox = open.filter((r) => !r.categoryId);
  // Kitchen items' reminder dates just follow when they expire: keep them
  // out of Upcoming and the calendar (they still show in Today when due).
  const isKitchen = (r: ReminderDTO) => !!r.categoryId && catById.get(r.categoryId)?.kind === "kitchen";
  // Daily items repeat every day, so they'd dot every day of the calendar; they show in Today instead.
  const onCalendar = (r: ReminderDTO) => !!r.dueAt && !r.parentId && !isKitchen(r) && catById.get(r.categoryId ?? "")?.kind !== "daily";
  const overdueCount = today.filter(isLate).length;

  const stepsOf = new Map<string, ReminderDTO[]>();
  for (const r of reminders)
    if (r.parentId) stepsOf.set(r.parentId, [...(stepsOf.get(r.parentId) ?? []), r].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)));
  const prefs = usePrefs();
  const folded = new Set(prefs.collapsed ?? []);
  const [tab, setTab] = useState<string>("all");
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
    steps: stepsOf.get(r.id) ?? [],
    onAddStep: (title: string) => void create(title, r.categoryId, { parentId: r.id }).catch(() => {}),
    onPatchStep: (id: string, p: Patch) => patch(id, p),
    onDeleteStep: (id: string) => remove(id),
    onAddToGroceries: addToGroceries,
    onImportRecipe: (url?: string) => importRecipe(r, url),
  });
  const reorderReminders = (ids: string[]) => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    setReminders((rs) => rs.map((r) => (pos.has(r.id) ? { ...r, position: pos.get(r.id)! } : r)));
    api.reorder("reminders", ids).catch((e) => setToast({ msg: (e as Error).message }));
  };
  const listProps = { row: rowProps, reorder: sort.order === "manual" ? reorderReminders : undefined };

  const byDue = (a: ReminderDTO, b: ReminderDTO) =>
    (a.dueAt ? +new Date(a.dueAt) : Infinity) - (b.dueAt ? +new Date(b.dueAt) : Infinity) ||
    +new Date(a.createdAt) - +new Date(b.createdAt);
  const order = treeOrder(categories);
  const catRank = (id: string | null) => (id ? order.findIndex((o) => o.c.id === id) : -1);
  const sorted = (items: ReminderDTO[], p: SortPrefs = sort) => applySort(items, p, catRank);
  const inline = (target: AddTarget, placeholder?: string) => (
    <InlineAdd
      target={target}
      onCreate={create}
      onMore={setAdding}
      placeholder={placeholder}
      mediaKind={target.categoryId ? mediaKindOf(catById.get(target.categoryId)) : null}
    />
  );
  const dayStr = (d: Date) => format(d, "yyyy-MM-dd");
  const focusList = open.filter((r) => r.focused);
  const alarmList = open.filter((r) => r.alarm);
  const placeList = open.filter((r) => r.place);

  let title = "";
  let canSort = true;
  let body: React.ReactNode = null;
  let fabTarget: AddTarget = { categoryId: null };
  // Lists that mix categories: what they show, for "Group by category".
  let mixed: ReminderDTO[] | null = null;
  switch (view.kind) {
    case "home":
      canSort = false;
      body = (
        <Home
          counts={{
            today: today.length,
            overdue: overdueCount,
            upcoming: open.filter((r) => r.dueAt && new Date(r.dueAt) > eod && !isKitchen(r)).length,
            focus: focusList.length,
            alarms: alarmList.length,
            places: placeList.length,
            inbox: inbox.length,
            all: open.length,
          }}
          calendar={
            <CalendarView
              compact
              reminders={reminders.filter(onCalendar)}
              categories={categories}
              onPickDay={(d) => setView({ kind: "day", date: dayStr(d) })}
            />
          }
          categories={categories}
          countFor={(ids) => [...open, ...notesAll].filter((r) => r.categoryId && ids.has(r.categoryId)).length}
          go={setView}
          onNewCategory={newCategory}
          onSummary={() => setSummaryOpen(true)}
          onReorder={reorderCategories}
          onEditHome={setHomeEdit}
        />
      );
      break;
    case "inbox":
      title = "Inbox";
      body = (
        <>
          <List {...listProps} items={sorted(inbox)} empty="Inbox zero. Anything you add without a list, by email or with Siri lands here." />
          {inline({ categoryId: null })}
        </>
      );
      break;
    case "today": {
      title = "Today";
      fabTarget = { categoryId: null, day: dayStr(new Date()) };
      const sod = startOfDay(new Date());
      const before = (r: ReminderDTO) => (r.dueAt ? new Date(r.dueAt) < sod : !!r.expiresOn && r.expiresOn < todayStr);
      const overdue = sorted(today.filter(before));
      const rest = sorted(today.filter((r) => !before(r)));
      mixed = today;
      body = (
        <>
          {overdue.length > 0 && (
            <>
              <SectionHead className="text-[#e4572e]">Overdue</SectionHead>
              <List {...listProps} items={overdue} />
              <SectionHead>Today</SectionHead>
            </>
          )}
          <List {...listProps} items={rest} empty={overdue.length ? undefined : "Nothing due today."} />
          {inline(fabTarget, "Add for today")}
        </>
      );
      break;
    }
    case "upcoming": {
      title = "Upcoming";
      const later = open.filter((r) => r.dueAt && new Date(r.dueAt) > eod && !isKitchen(r));
      mixed = later;
      if (sort.order !== "due") {
        body = <List {...listProps} items={sorted(later)} empty="Nothing scheduled after today." />;
        break;
      }
      const groups: { label: string; day: string; items: ReminderDTO[] }[] = [];
      for (const r of later.sort(byDue)) {
        const d = new Date(r.dueAt!);
        const rel = dayLabel(d);
        const label = /^[A-Z][a-z]+day$|^Tomorrow$/.test(rel) ? `${rel} · ${format(d, "MMM d")}` : rel;
        const g = groups.at(-1);
        if (g && g.label === label) g.items.push(r);
        else groups.push({ label, day: dayStr(d), items: [r] });
      }
      body = groups.length ? (
        groups.map((g) => (
          <div key={g.label}>
            <SectionHead>{g.label}</SectionHead>
            <List {...listProps} items={g.items} />
            {inline({ categoryId: null, day: g.day }, `Add for ${g.label.split(" · ")[0]}`)}
          </div>
        ))
      ) : (
        <p className="px-2 py-10 text-center text-sm text-neutral-400">Nothing scheduled after today.</p>
      );
      break;
    }
    case "day": {
      const d = new Date(`${view.date}T12:00:00`);
      title = format(d, "EEEE, MMM d");
      fabTarget = { categoryId: null, day: view.date };
      const items = reminders.filter((r) => r.dueAt && !r.parentId && (!r.completedAt || lingering.has(r.id)) && dayStr(new Date(r.dueAt)) === view.date);
      mixed = items;
      body = (
        <>
          <List {...listProps} items={sorted(items)} empty="Nothing on this day." />
          {inline(fabTarget, `Add for ${format(d, "EEE, MMM d")}`)}
        </>
      );
      break;
    }
    case "focus":
      title = "Focus";
      fabTarget = { categoryId: null, focused: true };
      mixed = focusList;
      body = (
        <>
          <List {...listProps} items={sorted(focusList)} empty="Nothing in Focus. Open a reminder and tap ☆ to add it here." />
          {inline(fabTarget, "Add a focus task")}
        </>
      );
      break;
    case "alarms":
      title = "Alarms";
      fabTarget = { categoryId: null, alarm: true };
      mixed = alarmList;
      body = (
        <>
          <List {...listProps} items={sorted(alarmList)} empty="No alarms. Turn on Alarm when you add a reminder, or type “!alarm”." />
          {inline(fabTarget, "Add an alarm, e.g. “6:30am gym”")}
        </>
      );
      break;
    case "places":
      title = "Places";
      mixed = placeList;
      body = (
        <>
          <List {...listProps} items={sorted(placeList)} />
          <p className="px-2 py-6 text-center text-sm text-neutral-400">
            {placeList.length ? "" : "No location reminders yet. "}Reminders for when you arrive at or leave a place are set in the iPhone app.
          </p>
        </>
      );
      break;
    case "all": {
      title = "All";
      if (!sort.grouped) {
        body = (
          <>
            <List {...listProps} items={sorted(open)} empty="Nothing to do. Nice." />
            {inline({ categoryId: null })}
          </>
        );
        break;
      }
      const groups: { c: CategoryDTO | null; depth: number }[] = [{ c: null, depth: 0 }, ...order];
      body = groups.map(({ c, depth }, i) => {
        const items = open.filter((r) => r.categoryId === (c?.id ?? null));
        if (!items.length && depth) return null;
        return (
          <div key={c?.id ?? "inbox"} className={!depth && i ? "mt-4 border-t-2 border-black/10 pt-1 dark:border-white/10" : ""}>
            <SectionHead className={depth ? "pl-6 font-bold text-neutral-700 dark:text-neutral-300" : "text-neutral-800 dark:text-neutral-200"}>
              <button onClick={() => setView(c ? { kind: "category", id: c.id } : { kind: "inbox" })} className="inline-flex items-center gap-2 hover:underline">
                {c ? <CatIcon c={c} size={depth ? 9 : 12} faded={!!depth} /> : <InboxIcon width={14} height={14} className="text-teal-600" />}
                {c?.name ?? "Inbox"}
              </button>
            </SectionHead>
            <List {...listProps} items={sorted(items)} showCategory={false} />
            {inline({ categoryId: c?.id ?? null }, `Add to ${c?.name ?? "Inbox"}`)}
          </div>
        );
      });
      break;
    }
    case "calendar":
      title = "Calendar";
      canSort = false;
      body = (
        <CalendarView
          reminders={reminders.filter(onCalendar)}
          categories={categories}
          renderList={(items, projected, day) => (
            <>
              <List {...listProps} items={items.sort(byDue)} empty={projected.length ? undefined : "Nothing on this day."} />
              {projected.map((e) => (
                <div key={e.r.id + e.at.toISOString()} className="flex items-center gap-3 px-2 py-2 text-neutral-400">
                  <span className="h-[22px] w-[22px] rounded-[7px] border-2 border-dashed border-neutral-300 dark:border-neutral-700" />
                  <span className="text-[15px]">{e.r.title}</span>
                  <span className="text-xs">repeats</span>
                </div>
              ))}
              {inline({ categoryId: null, day: dayStr(day) }, `Add for ${format(day, "EEE, MMM d")}`)}
            </>
          )}
        />
      );
      break;
    case "logbook": {
      title = "Done";
      canSort = false;
      const done = reminders
        .filter((r) => r.completedAt && !r.parentId)
        .sort((a, b) => +new Date(b.completedAt!) - +new Date(a.completedAt!));
      body = <List {...listProps} items={done} empty="Completed reminders from the last 30 days show up here." />;
      break;
    }
    case "category":
      title = currentCategory?.name ?? "Category";
      if (currentCategory && noteKind(currentCategory.id)) canSort = false;
      fabTarget = { categoryId: currentCategory?.id ?? null };
      body = currentCategory && noteKind(currentCategory.id) ? (
        <NotesView
          items={notesAll.filter((r) => r.categoryId && familyIds.has(r.categoryId))}
          sections={[currentCategory, ...sections].map((c) => ({ c, items: notesAll.filter((r) => r.categoryId === c.id) }))}
          onCreate={async (t, body, categoryId) => {
            try {
              return (await create(t, categoryId ?? currentCategory.id, { exact: true, ...(body ? { patch: { notes: body } } : {}) })) as ReminderDTO;
            } catch {
              return null;
            }
          }}
          onPatch={(id, p) => patch(id, p)}
          onDelete={(id) => remove(id)}
        />
      ) : currentCategory?.kind === "kitchen" ? (
        <>
          <KitchenView row={rowProps} items={open.filter((r) => r.categoryId && familyIds.has(r.categoryId))} />
          {inline(fabTarget, "Add food, e.g. “milk exp 12/20”")}
        </>
      ) : currentCategory?.kind === "places" ? (
        (() => {
          const all = open.filter((r) => r.categoryId && familyIds.has(r.categoryId));
          const onMap = mapShow === "all" || !familyIds.has(mapShow) ? all : all.filter((r) => r.categoryId === mapShow);
          // Restaurants and the like: grouped by the kind of food when asked.
          const placeList = (items: ReminderDTO[], where: CategoryDTO, empty?: string) => {
            const food = isRestaurants(where);
            if (sort.order !== "cuisine" || !food || !items.length) return <List {...listProps} items={sorted(items)} showCategory={false} compact showCuisine={food} empty={empty} />;
            const kinds = [...new Set(items.map((r) => r.cuisine ?? ""))].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
            return kinds.map((k) => (
              <div key={k || "none"}>
                <div className="px-2 pb-0.5 pt-2 text-[11px] font-bold uppercase tracking-wide text-neutral-400">{k || "No cuisine"}</div>
                <List {...listProps} items={sorted(items.filter((r) => (r.cuisine ?? "") === k))} showCategory={false} compact showCuisine />
              </div>
            ));
          };
          return (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                {sections.length > 0 && (
                  <>
                    <span className="mr-0.5 text-xs font-medium text-neutral-500">Map:</span>
                    {[{ id: "all", name: "All" }, ...sections].map((s) => (
                      <button
                        key={s.id}
                        onClick={() => setMapShow(s.id)}
                        className={`rounded-full px-2.5 py-1 text-xs font-bold ${(mapShow === s.id || (s.id === "all" && !familyIds.has(mapShow))) ? "bg-teal-600 text-white" : "bg-white ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10"}`}
                      >
                        {s.name}
                      </button>
                    ))}
                  </>
                )}
              </div>
              <PlacesMap items={onMap} onOpen={(r) => setOpenId(r.id)} />
              {placeList(all.filter((r) => r.categoryId === currentCategory.id), currentCategory, sections.length ? undefined : "No places yet.")}
              {inline(fabTarget, sections.length ? `Add to ${currentCategory.name}` : "Add a place, e.g. “Blue Bottle Coffee Oakland”")}
              {sections.map((s) => (
                <div key={s.id} className="mt-3 border-t-2 border-black/10 pt-1 dark:border-white/10">
                  <SectionHead className="font-bold text-neutral-800 dark:text-neutral-200">
                    <button onClick={() => setView({ kind: "category", id: s.id })} className="inline-flex items-center gap-2 hover:underline">
                      <CatIcon c={s} size={9} faded />
                      {s.name}
                    </button>
                  </SectionHead>
                  {placeList(all.filter((r) => r.categoryId === s.id), s)}
                  {inline({ categoryId: s.id }, `Add a place to ${s.name}`)}
                </div>
              ))}
              {!currentCategory.parentId && <AddSection parent={currentCategory} onAdd={addSection} />}
            </>
          );
        })()
      ) : currentCategory?.kind === "groceries" ? (
        <>
          {inline(fabTarget, "Add an item, e.g. “2 lbs chicken breast”")}
          <GroceriesView row={rowProps} items={open.filter((r) => r.categoryId && familyIds.has(r.categoryId))} />
        </>
      ) : currentCategory && sections.length && currentCategory.subLayout === "row" ? (
        <>
          <SectionLayoutToggle c={currentCategory} onChange={(subLayout) => updateCategoryLocal(currentCategory, { subLayout })} />
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {[{ id: "all", name: "All" }, { id: currentCategory.id, name: "General" }, ...sections].map((s) => (
              <button
                key={s.id}
                onClick={() => setTab(s.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${tab === s.id ? "bg-teal-600 text-white" : "bg-white ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10"}`}
              >
                {s.name}
                <span className="ml-1.5 font-normal opacity-60">
                  {open.filter((r) => (s.id === "all" ? r.categoryId && familyIds.has(r.categoryId) : r.categoryId === s.id)).length}
                </span>
              </button>
            ))}
          </div>
          <List
            {...listProps}
            items={sorted(open.filter((r) => r.categoryId && (tab === "all" || !familyIds.has(tab) ? familyIds.has(r.categoryId) : r.categoryId === tab)))}
            showCategory={tab === "all" || !familyIds.has(tab)}
            empty="Nothing here yet."
          />
          {inline({ categoryId: familyIds.has(tab) ? tab : currentCategory.id }, `Add to ${familyIds.has(tab) ? catById.get(tab)?.name : currentCategory.name}`)}
          <AddSection parent={currentCategory} onAdd={addSection} />
        </>
      ) : currentCategory && sections.length ? (
        <>
          <SectionLayoutToggle c={currentCategory} onChange={(subLayout) => updateCategoryLocal(currentCategory, { subLayout })} />
          <List {...listProps} items={sorted(open.filter((r) => r.categoryId === view.id))} showCategory={false} />
          {inline(fabTarget, `Add to ${currentCategory.name}`)}
          {sections.map((s) => {
            const items = sorted(open.filter((r) => r.categoryId === s.id));
            return (
              <div key={s.id} className="mt-3 border-t-2 border-black/10 pt-1 dark:border-white/10">
                <SectionHead className="font-bold text-neutral-800 dark:text-neutral-200">
                  <button onClick={() => setView({ kind: "category", id: s.id })} className="inline-flex items-center gap-2 hover:underline">
                    <CatIcon c={s} size={9} faded />
                    {s.name}
                  </button>
                </SectionHead>
                <List {...listProps} items={items} showCategory={false} />
                {inline({ categoryId: s.id }, `Add to ${s.name}`)}
              </div>
            );
          })}
          <AddSection parent={currentCategory} onAdd={addSection} />
        </>
      ) : currentCategory ? (
        <>
          <List
            {...listProps}
            items={sorted(open.filter((r) => r.categoryId === view.id))}
            showCategory={false}
            empty={`Nothing in ${currentCategory.name} yet.`}
          />
          {inline(fabTarget, `Add to ${currentCategory.name}`)}
          {!currentCategory.parentId && <AddSection parent={currentCategory} onAdd={addSection} />}
        </>
      ) : loaded ? (
        <p className="py-10 text-center text-sm text-neutral-400">This category no longer exists.</p>
      ) : null;
      break;
  }

  // "Group by category": each category's reminders under its name and color.
  if (mixed && sort.grouped && loaded) {
    const items = sorted(mixed);
    const groups: { c: CategoryDTO | null; depth: number }[] = [{ c: null, depth: 0 }, ...order];
    const shown = groups.filter(({ c }) => items.some((r) => r.categoryId === (c?.id ?? null)));
    body = shown.length ? (
      shown.map(({ c, depth }, i) => (
        <div key={c?.id ?? "inbox"} className={i ? "mt-3 border-t-2 border-black/10 pt-1 dark:border-white/10" : ""}>
          <SectionHead className="text-neutral-800 dark:text-neutral-200">
            <span className="inline-flex items-center gap-2">
              {c ? <CatIcon c={c} size={depth ? 9 : 12} /> : <InboxIcon width={14} height={14} className="text-teal-600" />}
              <span style={c ? { color: c.color } : undefined}>{c ? catLabel(c, categories) : "Inbox"}</span>
              <span className="font-normal text-neutral-400">{items.filter((r) => r.categoryId === (c?.id ?? null)).length}</span>
            </span>
          </SectionHead>
          <List {...listProps} items={items.filter((r) => r.categoryId === (c?.id ?? null))} showCategory={false} />
        </div>
      ))
    ) : (
      <p className="px-2 py-10 text-center text-sm text-neutral-400">Nothing here.</p>
    );
  }

  /** Categories (or one category's sections) dragged into a new order. */
  function reorderCategories(ids: string[]) {
    const pos = new Map(ids.map((id, i) => [id, i]));
    setCategories((cs) => cs.map((c) => (pos.has(c.id) ? { ...c, position: pos.get(c.id)! } : c)));
    api.reorder("categories", ids).catch((e) => setToast({ msg: (e as Error).message }));
  }

  async function updateCategoryLocal(c: CategoryDTO, p: Partial<CategoryDTO>) {
    setCategories((cs) => cs.map((x) => (x.id === c.id ? { ...x, ...p } : x)));
    await api.updateCategory(c.id, p).catch((e) => setToast({ msg: (e as Error).message }));
  }

  async function newCategory() {
    const name = prompt("New category name");
    if (name?.trim()) {
      const c = await createCategory(name.trim());
      setView({ kind: "category", id: c.id });
    }
  }

  const nav = (
    <nav className="flex h-full flex-col gap-0.5 p-3 text-[14px]">
      <button onClick={() => setView({ kind: "home" })} className="mb-3 px-2 pt-1 text-left">
        <Wordmark className="text-2xl" />
      </button>
      <NavItem active={view.kind === "home"} onClick={() => setView({ kind: "home" })} icon={<HomeIcon className="text-teal-600" />}>Home</NavItem>
      <GroupHead k="lists" folded={folded}>Lists</GroupHead>
      {!folded.has("lists") && (<>
      <NavItem active={view.kind === "today"} onClick={() => setView({ kind: "today" })} icon={<StarIcon className="text-amber-500" />} count={today.length} alert={overdueCount > 0}>Today</NavItem>
      <NavItem active={view.kind === "upcoming"} onClick={() => setView({ kind: "upcoming" })} icon={<UpcomingIcon className="text-rose-500" />}>Upcoming</NavItem>
      <NavItem active={view.kind === "focus"} onClick={() => setView({ kind: "focus" })} icon={<StarLucide size={18} className="text-amber-500" aria-hidden />} count={focusList.length}>Focus</NavItem>
      <NavItem active={view.kind === "alarms"} onClick={() => setView({ kind: "alarms" })} icon={<AlarmClock size={18} className="text-red-600" aria-hidden />} count={alarmList.length}>Alarms</NavItem>
      <NavItem active={view.kind === "places"} onClick={() => setView({ kind: "places" })} icon={<MapPin size={18} className="text-green-700" aria-hidden />} count={placeList.length}>Places</NavItem>
      <NavItem active={view.kind === "inbox"} onClick={() => setView({ kind: "inbox" })} icon={<InboxIcon className="text-teal-600" />} count={inbox.length}>Inbox</NavItem>
      <NavItem active={view.kind === "all"} onClick={() => setView({ kind: "all" })} icon={<LogIcon className="text-[#0b2545] dark:text-sky-300" />} count={open.length}>All</NavItem>
      <NavItem active={view.kind === "calendar"} onClick={() => setView({ kind: "calendar" })} icon={<CalendarIcon className="text-violet-500" />}>Calendar</NavItem>
      </>)}

      {(["categories", "collections"] as const).map((group) => (
        <div key={group}>
          <GroupHead k={group} folded={folded}>{group === "categories" ? "Categories" : "Collections"}</GroupHead>
          {!folded.has(group) &&
            order
              .filter(({ c, depth }) => {
                const top = depth ? catById.get(c.parentId!) : c;
                return !!top && isCollection(top.kind) === (group === "collections") && !(depth && folded.has(c.parentId!));
              })
              .map(({ c, depth }, i) => {
                const secs = depth === 0 ? sectionsOf(categories, c.id) : [];
                const ids = new Set([c.id, ...secs.map((s) => s.id)]);
                return (
                  <div key={c.id} className={`flex items-center ${depth ? "pl-5 font-semibold" : i ? "mt-1 border-t border-black/10 pt-1 dark:border-white/10" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <NavItem
                        active={view.kind === "category" && view.id === c.id}
                        onClick={() => setView({ kind: "category", id: c.id })}
                        icon={<span className="flex w-[18px] justify-center"><CatIcon c={c} size={depth ? 8 : 12} faded={!!depth} /></span>}
                        count={open.filter((r) => r.categoryId && ids.has(r.categoryId)).length}
                      >
                        {c.name}
                      </NavItem>
                    </div>
                    {secs.length > 0 && (
                      <button
                        onClick={() => toggleCollapsed(c.id)}
                        aria-label={folded.has(c.id) ? `Show sections of ${c.name}` : `Hide sections of ${c.name}`}
                        aria-expanded={!folded.has(c.id)}
                        className="rounded-md px-1.5 py-1 text-xs text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        <span className={`inline-block transition-transform ${folded.has(c.id) ? "" : "rotate-90"}`}>›</span>
                      </button>
                    )}
                  </div>
                );
              })}
        </div>
      ))}
      <button
        onClick={newCategory}
        className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10"
      >
        <PlusIcon width={16} height={16} /> New category
      </button>

      <div className="mt-auto space-y-0.5 pt-4">
        <NavItem active={view.kind === "logbook"} onClick={() => setView({ kind: "logbook" })} icon={<LogIcon className="text-green-600" />}>Done</NavItem>
        <Link href="/settings" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-black/5 dark:hover:bg-white/10">
          <GearIcon className="text-neutral-500" /> Settings
        </Link>
      </div>
    </nav>
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-[#f6f1e7] text-neutral-900 dark:bg-[#0a141f] dark:text-neutral-100">
      <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-black/5 bg-[#efe6d6] md:block dark:border-white/10 dark:bg-[#0e1c2b]">
        {nav}
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-black/30" />
          <aside
            className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-[#efe6d6] pt-[env(safe-area-inset-top)] shadow-xl dark:bg-[#0e1c2b]"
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
          {view.kind === "home" ? (
            <h1 className="flex flex-1 justify-center pr-8 md:pr-0">
              <Wordmark className="text-3xl md:text-4xl" />
            </h1>
          ) : (
          <h1 className="flex min-w-0 flex-1 items-center gap-2 text-2xl font-bold tracking-tight md:text-3xl">
            {currentCategory && <CatIcon c={currentCategory} size={14} />}
            {parentCategory && (
              <button
                onClick={() => setView({ kind: "category", id: parentCategory.id })}
                className="font-semibold text-neutral-400 hover:text-neutral-600"
              >
                {parentCategory.name} ›
              </button>
            )}
            <span className="truncate">{title}</span>
            {currentCategory && (
              <button onClick={() => setEditingCat(currentCategory.id)} aria-label={`Edit ${currentCategory.name}`} title="Name, symbol and color" className="shrink-0 rounded-full p-1.5 text-neutral-400 hover:bg-black/5 hover:text-teal-700 dark:hover:bg-white/10">
                <Pencil size={16} aria-hidden />
              </button>
            )}
          </h1>
          )}
          {canSort && view.kind !== "home" && <SortMenu prefs={sort} onChange={setSort} orders={[...familyIds].some((id) => isRestaurants(catById.get(id))) ? ["cuisine", "title", "due", "newest", "oldest", "manual"] : undefined} canGroup={view.kind !== "category" && view.kind !== "calendar" && view.kind !== "inbox" && view.kind !== "logbook"} groupLabel={view.kind === "all" ? "Show all categories" : "Group by category"} />}
        </header>

        <div className="flex-1 overflow-y-auto px-3 pb-32 md:px-8">
          <div className="mx-auto max-w-2xl">
            {loaded ? body : <p className="py-10 text-center text-sm text-neutral-400">Loading…</p>}
          </div>
        </div>
      </main>

      <button
        onClick={() => setAdding(fabTarget)}
        aria-label="New reminder"
        className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-30 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-teal-500 to-[#0b2545] text-white shadow-lg shadow-teal-900/30 transition hover:scale-105 active:scale-95 md:bottom-8 md:right-8"
      >
        <PlusIcon width={26} height={26} />
      </button>

      {adding && <AddModal target={adding} categories={categories} onClose={() => setAdding(null)} onCreate={create} onAddPhoto={addPhoto} onShare={shareLink} />}

      {sheet && (() => {
        const r = reminders.find((x) => x.id === sheet.id);
        if (!r) return null;
        const group = r.alarm ? [r] : sameTime(r, reminders.filter((x) => !x.alarm));
        if (group.length > 1)
          return (
            <GroupSheet
              items={group}
              onClose={() => setSheet(null)}
              onDone={(x) => patch(x.id, { completed: true })}
              onSnooze={(x, at) => patch(x.id, { snoozeUntil: at.toISOString() })}
            />
          );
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

      {editingCat && catById.get(editingCat) && (
        <CategoryEditModal c={catById.get(editingCat)!} onClose={() => setEditingCat(null)} onSave={(p) => updateCategoryLocal(catById.get(editingCat)!, p)} />
      )}
      {homeEdit && (
        <HomeSectionEditor edit={homeEdit} categories={categories} onClose={() => setHomeEdit(null)} onNewCategory={(name) => createCategory(name)} />
      )}
      {summaryOpen && (
        <MorningSummary
          onClose={() => setSummaryOpen(false)}
          onOpen={(r) => {
            setSummaryOpen(false);
            reveal(r);
          }}
          onDone={(r) => patch(r.id, { completed: true })}
        />
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-8" role="status">
          <div className="flex max-w-lg flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-neutral-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
            <span className="min-w-0 flex-1">{toast.msg}</span>
            {toast.action && (
              <button
                className="shrink-0 font-semibold text-teal-300 dark:text-teal-700"
                onClick={() => {
                  toast.action!.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
            {!!toast.links?.length && (
              <div className="flex w-full flex-wrap gap-1.5">
                {toast.links.map((l) => (
                  <a
                    key={l.url}
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium hover:bg-white/25 dark:bg-black/10 dark:hover:bg-black/20"
                  >
                    {l.label} ↗
                  </a>
                ))}
              </div>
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
  reorder,
  compact,
  showCuisine,
}: {
  items: ReminderDTO[];
  row: (r: ReminderDTO, showCategory: boolean) => RowProps;
  showCategory?: boolean;
  empty?: string;
  /** One-line rows (Places to Go). */
  compact?: boolean;
  /** Restaurants: show each one's cuisine. */
  showCuisine?: boolean;
  /** Set in "my order": drag handles, and the new order is saved. */
  reorder?: (ids: string[]) => void;
}) {
  if (items.length && reorder)
    return (
      <SortableList
        items={items}
        onReorder={reorder}
        className="divide-y divide-black/5 dark:divide-white/5"
        render={(r, handle) => <ReminderRow {...row(r, showCategory)} handle={handle} compact={compact} showCuisine={showCuisine} />}
      />
    );
  if (items.length)
    return (
      <ul className="divide-y divide-black/5 dark:divide-white/5">
        {items.map((r) => <ReminderRow key={r.id} {...row(r, showCategory)} compact={compact} showCuisine={showCuisine} />)}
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
      <button className="rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white">Add</button>
    </form>
  );
}

/** Groceries: sorted into store aisles, in the order you'd walk them. */
function GroceriesView({ items, row }: { items: ReminderDTO[]; row: (r: ReminderDTO, showCategory: boolean) => RowProps }) {
  if (!items.length)
    return <p className="px-2 py-10 text-center text-sm text-neutral-400">Your list is empty. Add things and they’re sorted by aisle.</p>;
  const by = new Map<string, ReminderDTO[]>();
  for (const r of items) {
    const k = aisleOf(r.title).key;
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return (
    <>
      {AISLES.map((a) => {
        const group = by.get(a.key);
        if (!group) return null;
        return (
          <div key={a.key}>
            <SectionHead>{a.icon} {a.name}</SectionHead>
            <List row={row} items={group.sort((x, y) => x.title.localeCompare(y.title))} showCategory={false} />
          </div>
        );
      })}
    </>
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

/** "anchor." in heavy lower-case, the period in tide teal. */
function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`wordmark text-[#0b2545] dark:text-white ${className}`}>
      anchor<span className="text-teal-600 dark:text-teal-400">.</span>
    </span>
  );
}

function HomeIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    </svg>
  );
}

type Counts = { today: number; overdue: number; upcoming: number; focus: number; alarms: number; places: number; inbox: number; all: number };

/** The home page: calendar, list tiles, and the categories. */
function Home({
  counts,
  calendar,
  categories,
  countFor,
  go,
  onNewCategory,
  onSummary,
  onReorder,
  onEditHome,
}: {
  onEditHome: (e: HomeEdit) => void;
  onSummary: () => void;
  onReorder: (ids: string[]) => void;
  counts: Counts;
  calendar: React.ReactNode;
  categories: CategoryDTO[];
  countFor: (ids: Set<string>) => number;
  go: (v: View) => void;
  onNewCategory: () => void;
}) {
  const tiles: { v: View; label: string; n?: number; color: string; Icon: LucideIcon; note?: string }[] = [
    { v: { kind: "today" }, label: "Today", n: counts.today, color: "#0F8B8D", Icon: Sun, note: counts.overdue ? `${counts.overdue} due` : undefined },
    { v: { kind: "upcoming" }, label: "Upcoming", n: counts.upcoming, color: "#e4572e", Icon: CalendarClock },
    { v: { kind: "focus" }, label: "Focus", n: counts.focus, color: "#f2a541", Icon: StarLucide },
    { v: { kind: "alarms" }, label: "Alarms", n: counts.alarms, color: "#c0392b", Icon: AlarmClock },
    { v: { kind: "places" }, label: "Places", n: counts.places, color: "#2e7d4f", Icon: MapPin },
    { v: { kind: "inbox" }, label: "Inbox", n: counts.inbox, color: "#14527a", Icon: InboxLucide },
    { v: { kind: "all" }, label: "All", n: counts.all, color: "#0b2545", Icon: ListLucide },
    { v: { kind: "logbook" }, label: "Done", color: "#6b7280", Icon: CircleCheck },
  ];
  const card = "rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 dark:bg-[#13233a] dark:ring-white/10";
  const prefs = usePrefs();
  const top = categories.filter((c) => !c.parentId).sort((a, b) => a.position - b.position);
  const layout = homeLayout(categories, prefs);
  const withSections = (c: CategoryDTO) => ({ ...c, sectionIds: c.parentId ? [] : sectionsOf(categories, c.id).map((x) => x.id) });
  const collections = layout.collections.map(withSections);
  const mediaTop = top.find((c) => c.kind === "media") ?? null;
  // Media's own row of buttons: Books, Movies, Shows, Music…
  const mediaSections = mediaTop ? sectionsOf(categories, mediaTop.id) : [];
  const plain = layout.plain;
  const reorderGroup = (id: string, ids: string[]) =>
    savePrefs({ homeGroups: (prefs.homeGroups ?? []).map((g) => (g.id === id ? { ...g, ids } : g)) });
  const editBtn = (e: HomeEdit, label: string) => (
    <button onClick={() => onEditHome(e)} aria-label={label} title={label} className="rounded-full p-1.5 text-neutral-400 hover:bg-black/5 hover:text-teal-700 dark:hover:bg-white/10">
      <Pencil size={14} aria-hidden />
    </button>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <p className="text-sm font-semibold text-neutral-500">{format(new Date(), "EEEE, MMMM d")}</p>
        <button onClick={onSummary} className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-200 dark:bg-amber-900/40 dark:text-amber-200">
          <Sunrise size={14} className="-mt-0.5 mr-1 inline" aria-hidden />Today’s summary
        </button>
      </div>
      <div className={card}>{calendar}</div>
      <SortableList
        as="div"
        grid
        wholeItem
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        items={inOrder(tiles.map((t) => ({ ...t, id: t.v.kind })), prefs.homeTiles)}
        onReorder={(ids) => savePrefs({ homeTiles: ids })}
        render={(t) => (
          <button onClick={() => go(t.v)} className={`${card} w-full p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md`}>
            <div className="flex items-start justify-between">
              <span className="grid h-8 w-8 place-items-center rounded-full text-white" style={{ background: t.color }}><t.Icon size={16} strokeWidth={2.5} aria-hidden /></span>
              {t.n !== undefined && <span className="text-2xl font-bold tabular-nums">{t.n}</span>}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-1">
              <span className="font-semibold">{t.label}</span>
              {t.note && <span className="text-xs font-bold text-[#e4572e]">{t.note}</span>}
            </div>
          </button>
        )}
      />
      <SortableList
        as="div"
        className="space-y-4"
        items={inOrder(
          [
            { id: "collections" },
            { id: "media" },
            ...layout.groups.map((g) => ({ id: `g:${g.group.id}` })),
            { id: "categories" },
          ].filter((x) => x.id !== "media" || mediaSections.length),
          prefs.homeCards,
        )}
        onReorder={(ids) => savePrefs({ homeCards: ids })}
        render={(x, handle) =>
          x.id === "collections" ? (
            <div className={card}>
              <CardHead handle={handle} action={editBtn({ kind: "collections" }, "Choose collections")}>Collections</CardHead>
              <TileGrid items={collections} onReorder={(ids) => (prefs.homeCollections ? savePrefs({ homeCollections: ids }) : onReorder(ids))} go={go} countFor={countFor} withSections />
              {!collections.length && <p className="py-2 text-sm text-neutral-400">None chosen.</p>}
            </div>
          ) : x.id.startsWith("g:") ? (
            (() => {
              const g = layout.groups.find((y) => `g:${y.group.id}` === x.id)!;
              return (
                <div className={card}>
                  <CardHead handle={handle} action={editBtn({ kind: "group", id: g.group.id }, `Edit ${g.group.name}`)}>{g.group.name}</CardHead>
                  <TileGrid items={g.items.map(withSections)} onReorder={(ids) => reorderGroup(g.group.id, ids)} go={go} countFor={countFor} withSections />
                  {!g.items.length && <p className="py-2 text-sm text-neutral-400">Nothing in it yet. Tap the pencil to choose.</p>}
                </div>
              );
            })()
          ) : x.id === "media" && mediaTop ? (
            <div className={card}>
              <CardHead handle={handle}>
                <button onClick={() => go({ kind: "category", id: mediaTop.id })} className="hover:underline">{mediaTop.name}</button>
              </CardHead>
              <TileGrid items={mediaSections} onReorder={onReorder} go={go} countFor={countFor} />
            </div>
          ) : (
            <div className={card}>
              <CardHead
                handle={handle}
                action={
                  <>
                    <button onClick={() => onEditHome({ kind: "new" })} className="rounded-full px-2 py-0.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950" title="A home section of your own, like Media">+ Section</button>
                    <button onClick={onNewCategory} className="rounded-full px-2 py-0.5 text-sm font-semibold text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950">+ New</button>
                  </>
                }
              >
                Categories
              </CardHead>
              <SortableList
                as="div"
                wholeItem
                items={plain}
                onReorder={onReorder}
                render={(c) => {
                  const secs = sectionsOf(categories, c.id);
                  const row = (x: CategoryDTO, depth: number, n: number) => (
                    <button
                      key={x.id}
                      onClick={() => go({ kind: "category", id: x.id })}
                      className={`flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5 ${depth ? "pl-8 font-bold" : ""}`}
                    >
                      <span className="flex w-5 justify-center"><CatIcon c={x} size={depth ? 10 : 16} faded={!!depth} /></span>
                      <span className={`min-w-0 flex-1 truncate ${depth ? "text-sm" : "font-medium"}`}>{x.name}</span>
                      {n > 0 && <span className="text-sm tabular-nums text-neutral-400">{n}</span>}
                    </button>
                  );
                  return (
                    <div className="border-t border-black/10 first:border-t-0 dark:border-white/10">
                      {row(c, 0, countFor(new Set([c.id, ...secs.map((x) => x.id)])))}
                      {secs.map((x) => row(x, 1, countFor(new Set([x.id]))))}
                    </div>
                  );
                }}
              />
              {!plain.length && <p className="py-3 text-sm text-neutral-400">No categories yet.</p>}
            </div>
          )
        }
      />
      <p className="text-center text-xs text-neutral-400">Drag (or press and hold) to rearrange anything on this page.</p>
    </div>
  );
}

/** Things in the order they were arranged; anything new goes at the end. */
function inOrder<T extends { id: string }>(items: T[], order: string[] | undefined) {
  if (!order?.length) return items;
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return [...items].sort((a, b) => rank(a.id) - rank(b.id));
}

function CardHead({ handle, action, children }: { handle: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="-ml-2 mb-2 flex items-center gap-1">
      {handle}
      <h2 className="flex-1 text-base font-bold">{children}</h2>
      {action}
    </div>
  );
}

/** Colored buttons for collections, or Media's sections (Books, Movies, Music…). */
function TileGrid({
  items,
  onReorder,
  go,
  countFor,
  withSections = false,
}: {
  items: (CategoryDTO & { sectionIds?: string[] })[];
  onReorder: (ids: string[]) => void;
  go: (v: View) => void;
  countFor: (ids: Set<string>) => number;
  withSections?: boolean;
}) {
  return (
    <SortableList
      as="div"
      grid
      wholeItem
      className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      items={items}
      onReorder={onReorder}
      render={(c) => {
        const n = countFor(new Set([c.id, ...(withSections ? c.sectionIds ?? [] : [])]));
        return (
          <button
            onClick={() => go({ kind: "category", id: c.id })}
            className="flex w-full items-center gap-2 rounded-2xl p-2.5 text-left transition hover:brightness-95"
            style={{ background: c.color + "1f" }}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white dark:bg-black/30">
              <CatIcon c={c} size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{c.name}</span>
              <span className="block text-xs text-neutral-500">{n} item{n === 1 ? "" : "s"}</span>
            </span>
          </button>
        );
      }}
    />
  );
}

/** A sidebar group title that folds its group away (remembered on the account, so every device matches). */
function GroupHead({ k, folded, children }: { k: string; folded: Set<string>; children: React.ReactNode }) {
  const isFolded = folded.has(k);
  return (
    <button
      onClick={() => toggleCollapsed(k)}
      aria-expanded={!isFolded}
      className="mb-1 mt-4 flex w-full items-center gap-1 px-2 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-400 hover:text-neutral-600"
    >
      <span className={`inline-block transition-transform ${isFolded ? "" : "rotate-90"}`}>›</span>
      {children}
    </button>
  );
}

/** Sections shown stacked, or as a row of tabs. */
function SectionLayoutToggle({ c, onChange }: { c: CategoryDTO; onChange: (l: "list" | "row") => void }) {
  return (
    <div className="mb-2 flex items-center justify-end gap-1 text-xs text-neutral-500">
      Sections:
      {(["list", "row"] as const).map((l) => (
        <button
          key={l}
          onClick={() => onChange(l)}
          aria-pressed={c.subLayout === l}
          className={`rounded-full px-2 py-0.5 font-semibold ${c.subLayout === l ? "bg-teal-600 text-white" : "hover:bg-black/5"}`}
        >
          {l === "list" ? "☰ Stacked" : "▭ Tabs"}
        </button>
      ))}
    </div>
  );
}

/** A category's name, symbol and color, from its own page. */
function CategoryEditModal({ c, onClose, onSave }: { c: CategoryDTO; onClose: () => void; onSave: (p: Partial<CategoryDTO>) => void }) {
  const [name, setName] = useState(c.name);
  const save = () => {
    if (name.trim() && name.trim() !== c.name) onSave({ name: name.trim() });
    onClose();
  };
  return (
    <Modal title={`Edit ${c.name}`} onClose={save}>
      <div className="space-y-4 p-4">
        <label className="block">
          <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-neutral-400">Name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            className="w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-[16px] md:text-sm dark:border-white/15 dark:bg-white/5"
          />
        </label>
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-neutral-500">Symbol</span>
            <IconPicker c={c} onPick={(icon) => onSave({ icon })} />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-neutral-500">Color</span>
            <ColorPicker value={c.color} label={`Color for ${c.name}`} onPick={(color) => onSave({ color })} />
          </div>
        </div>
        <p className="text-xs text-neutral-400">More (sections, list type, deleting) is in Settings → Categories.</p>
      </div>
    </Modal>
  );
}
