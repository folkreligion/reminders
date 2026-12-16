"use client";
import { MorningSettings } from "./Morning";
import { ALARM_SOUNDS, soundUrl } from "@/lib/sounds";
import { ColorPicker, IconPicker } from "./CatIcon";
import { SortableList } from "./Sortable";
import { NUDGE_CHOICES, nudgeLabel } from "./WhenSection";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CategoryDTO } from "@/lib/types";
import { api } from "./api";
import { ChevronLeft, TrashIcon } from "./Icons";
import { clockLabel } from "@/lib/alerts";
import { savePrefs, setAllDayTime, usePrefs } from "./prefs";
import { HomeSectionEditor, HomeSectionsSettings, type HomeEdit } from "./HomeSections";

type Me = {
  email: string;
  timezone: string;
  captureUrl: string;
  inboxEmail: string | null;
  vapidPublicKey: string | null;
  timerAlarm: boolean;
  allDayTime: string;
};

export default function Settings() {
  const [me, setMe] = useState<Me | null>(null);
  const [cats, setCats] = useState<CategoryDTO[]>([]);
  const [homeEdit, setHomeEdit] = useState<HomeEdit | null>(null);

  const load = useCallback(async () => {
    const [m, c] = await Promise.all([fetch("/api/me").then((r) => r.json()), api.categories()]);
    setMe(m);
    setCats(c);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!me) return <p className="p-10 text-center text-sm text-neutral-400">Loading…</p>;

  return (
    <main className="mx-auto max-w-2xl px-4 pb-24 pt-[max(1rem,env(safe-area-inset-top))] md:pt-10">
      <Link href="/" className="-ml-1 inline-flex items-center gap-1 text-sm text-teal-600">
        <ChevronLeft width={16} height={16} /> Back
      </Link>
      <h1 className="mb-6 mt-2 text-3xl font-bold tracking-tight">Settings</h1>

      <Section title="Add reminders from anywhere">
        <Capture me={me} onRotate={load} />
      </Section>

      <Section title="Notifications">
        <Notifications vapidKey={me.vapidPublicKey} />
      </Section>

      <Section title="All-day reminders" id="all-day">
        <AllDayTime initial={me.allDayTime} />
      </Section>

      <Section title="Nudges">
        <NudgeDefaults />
      </Section>

      <Section title="Morning summary">
        <MorningSettings />
      </Section>

      <Section title="Leftovers">
        <LeftoverDays />
      </Section>

      <Section title="Alarms">
        <AlarmInfo />
      </Section>

      <Section title="Typing shortcuts">
        <ul className="space-y-1.5 text-sm">
          <Tip ex="call dentist tomorrow 9am">Dates and times in plain English</Tip>
          <Tip ex="#work">Files it in a category (#wor works too). A new tag makes a new category</Tip>
          <Tip ex="every monday, every 2 weeks, on the 1st every month, weekdays">Repeats</Tip>
          <Tip ex="!nag">Keeps notifying until you mark it done</Tip>
          <Tip ex="laundry alarm 40 min, wake up 6am !alarm">Rings as an alarm until you stop or snooze it (also 1h30m)</Tip>
          <Tip ex="!quiet">No alarm, just a notification</Tip>
          <Tip ex="leftover chili, milk exp 12/20 #fridge">Kitchen: tracks when food expires and reminds you that morning</Tip>
          <Tip ex="📷 + #movies">Type a tag, then tap the camera to add a screenshot: it fills in the book or movie title</Tip>
          <Tip ex="pay rent on the 1st every month #home !nag">All together</Tip>
        </ul>
        <p className="mt-3 text-xs text-neutral-500">Without a #category, reminders go to your Inbox. A date with no time reminds you at {clockLabel(me.allDayTime)} (change it above). Tap a notification to snooze it or mark it done.</p>
      </Section>

      <Section title="Home page">
        <HomeSectionsSettings categories={cats} onEdit={setHomeEdit} />
        <p className="mt-3 text-xs text-neutral-500">
          Choose what’s under Collections, and make sections of your own (like a “House” section with its rooms) that show
          as a row of buttons on the home page, the way Media does.
        </p>
        {homeEdit && (
          <HomeSectionEditor
            edit={homeEdit}
            categories={cats}
            onClose={() => setHomeEdit(null)}
            onNewCategory={async (name) => {
              const c = await api.addCategory(name);
              setCats((cs) => [...cs, c]);
              return c;
            }}
          />
        )}
      </Section>

      <Section title="Categories">
        <Categories cats={cats} setCats={setCats} />
        <p className="mt-3 text-xs text-neutral-500">
          <b>List</b> hides dates, alerts and repeats behind a toggle (good for books and movies). <b>Kitchen</b> tracks
          expiration dates by fridge, freezer and pantry. <b>+ Section</b> splits a category up (House Work › Basement);
          file into one with <code>#basement</code> or <code>#house/basement</code>.
        </p>
      </Section>

      <Section title="Account">
        <TimeZone current={me.timezone} onSaved={load} />
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-neutral-500">Signed in as {me.email}</span>
          <button
            className="rounded-lg px-3 py-1.5 font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              window.location.href = "/login";
            }}
          >
            Sign out
          </button>
        </div>
        <ChangePassword />
        <div className="mt-4 border-t border-black/5 pt-4 text-sm dark:border-white/10">
          <button
            className="font-medium text-red-600"
            onClick={async () => {
              if (!confirm("Delete your account and all your reminders, photos and categories? This can't be undone.")) return;
              if (prompt('Type "delete" to confirm') !== "delete") return;
              const res = await fetch("/api/me", { method: "DELETE" });
              if (res.ok) window.location.href = "/signup";
              else alert("Couldn’t delete the account. Try again.");
            }}
          >
            Delete account…
          </button>
        </div>
      </Section>
    </main>
  );
}

function Section({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <section className="mb-8 scroll-mt-4" id={id}>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{title}</h2>
      <div className="rounded-2xl border border-black/10 p-4 dark:border-white/10">{children}</div>
    </section>
  );
}

function Tip({ ex, children }: { ex: string; children: React.ReactNode }) {
  return (
    <li>
      <code className="rounded bg-black/5 px-1.5 py-0.5 text-[13px] dark:bg-white/10">{ex}</code>
      <span className="ml-2 text-neutral-500">{children}</span>
    </li>
  );
}

function Copy({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg bg-black/5 px-2 py-1.5 text-xs dark:bg-white/10">{value}</code>
      <button
        className="shrink-0 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function Capture({ me, onRotate }: { me: Me; onRotate: () => void }) {
  return (
    <div className="space-y-5 text-sm">
      <div>
        <h3 className="font-semibold">Siri &amp; Shortcuts (iPhone)</h3>
        <p className="mb-2 mt-1 text-neutral-500">
          Say “Hey Siri, add reminder” or tap a home-screen button, speak or type, and it lands in your inbox.
        </p>
        <Copy value={me.captureUrl} />
        <details className="mt-2 text-neutral-600 dark:text-neutral-400">
          <summary className="cursor-pointer font-medium text-teal-600">How to set up the Shortcut</summary>
          <ol className="ml-5 mt-2 list-decimal space-y-1.5">
            <li>Copy the link above. Open the <b>Shortcuts</b> app and tap <b>+</b>.</li>
            <li>Add the action <b>Dictate Text</b> (or <b>Ask for Input</b> if you’d rather type).</li>
            <li>
              Add <b>Get Contents of URL</b>. Paste the link as the URL. Tap the arrow: Method <b>POST</b>, Request
              Body <b>JSON</b>, add a field with key <code>text</code> and choose the <b>Dictated Text</b> as its value.
            </li>
            <li>Add <b>Get Dictionary Value</b> for key <code>message</code>, then <b>Show Notification</b> with it, so you can see what was added.</li>
            <li>
              Optional, so a soon alarm rings even with the phone locked: add <b>If</b> <i>Dictionary Value</i> for key{" "}
              <code>timerMinutes</code> <b>has any value</b> → <b>Start Timer</b> for that many minutes. The iPhone’s own
              Clock goes off alongside the app’s alarm.
            </li>
            <li>Name the shortcut something you’ll say, like “Add reminder”. Tap the share icon to add it to your Home Screen too.</li>
          </ol>
        </details>
      </div>

      <div>
        <h3 className="font-semibold">Screenshots &amp; photos (iPhone share sheet)</h3>
        <p className="mt-1 text-neutral-500">
          Share a screenshot of a book, movie or show to the app. It reads the title, looks it up, and files it in the
          category you choose, with the screenshot attached. Uses the same link as above.
        </p>
        <details className="mt-2 text-neutral-600 dark:text-neutral-400">
          <summary className="cursor-pointer font-medium text-teal-600">How to set up the share Shortcut</summary>
          <ol className="ml-5 mt-2 list-decimal space-y-1.5">
            <li>
              In <b>Shortcuts</b>, tap <b>+</b>. Tap the <b>ⓘ</b> (or the name at the top) and turn on <b>Show in Share Sheet</b>.
              Set it to receive <b>Images</b>.
            </li>
            <li>Add <b>Convert Image</b>: convert <i>Shortcut Input</i> to <b>JPEG</b>. (Screenshots are too large otherwise.)</li>
            <li>Add <b>Extract Text from Image</b> with <i>Shortcut Input</i>. Your iPhone reads the text itself.</li>
            <li>
              Add <b>Get Contents of URL</b> with the link above. Method <b>POST</b>, Request Body <b>Form</b>, and three fields:
              <ul className="ml-4 mt-1 list-disc space-y-0.5">
                <li><code>photo</code>: type <b>File</b>, value <i>Converted Image</i></li>
                <li><code>imageText</code>: type <b>Text</b>, value <i>Text from Image</i></li>
                <li><code>text</code>: type <b>Text</b>, value your category tag, e.g. <code>#movies</code> (leave it out for the Inbox)</li>
              </ul>
            </li>
            <li>Add <b>Get Dictionary Value</b> for key <code>message</code>, then <b>Show Notification</b> with it.</li>
            <li>Name it something like “Add to Movies &amp; Books”. After taking a screenshot, tap its preview, then <b>Share</b> → your Shortcut.</li>
          </ol>
          <p className="mt-2">
            In the app, the 📷 button next to “Add” does the same for a photo on any device. If a match is wrong, open the
            reminder and tap <b>Find book or movie</b> to pick another, or just type the title.
          </p>
        </details>
      </div>

      <div>
        <h3 className="font-semibold">Email or text</h3>
        {me.inboxEmail ? (
          <>
            <p className="mb-2 mt-1 text-neutral-500">
              Send an email here, or text it from Messages (save it as a contact). The subject or first line becomes the reminder.
            </p>
            <Copy value={me.inboxEmail} />
          </>
        ) : (
          <p className="mt-1 text-neutral-500">
            Not set up on the server yet. Once an inbound email address is configured (see README), your personal address appears here.
          </p>
        )}
      </div>

      <button
        className="text-xs text-neutral-500 underline"
        onClick={async () => {
          if (!confirm("Make a new private link and email address? The old ones (and any Shortcut using them) stop working.")) return;
          await fetch("/api/me/rotate-token", { method: "POST" });
          onRotate();
        }}
      >
        Reset link &amp; address
      </button>
    </div>
  );
}

function urlB64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function Notifications({ vapidKey }: { vapidKey: string | null }) {
  const [state, setState] = useState<"unsupported" | "needs-install" | "off" | "on" | "denied" | "loading">("loading");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    (async () => {
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        return setState(ios && !standalone ? "needs-install" : "unsupported");
      }
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.ready;
      setState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })();
  }, []);

  async function enable() {
    if (!vapidKey) return setMsg("Push isn't set up on the server yet (VAPID keys missing; see README).");
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(vapidKey) });
    const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub) });
    if (res.ok) {
      setState("on");
      setMsg("");
    } else setMsg("Couldn't save this device. Try again.");
  }

  async function disable() {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch("/api/push/subscribe", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe();
    }
    setState("off");
  }

  async function test() {
    const res = await fetch("/api/push/test", { method: "POST" });
    const data = await res.json();
    setMsg(res.ok ? (data.sent ? "Sent! It should appear in a few seconds." : "No devices are subscribed.") : data.error);
  }

  return (
    <div className="text-sm">
      {state === "needs-install" && (
        <p className="text-neutral-600 dark:text-neutral-400">
          On iPhone, notifications only work from the installed app. In Safari, tap <b>Share</b> → <b>Add to Home Screen</b>, open it from your home screen, then come back here.
        </p>
      )}
      {state === "unsupported" && <p className="text-neutral-500">This browser doesn’t support notifications.</p>}
      {state === "denied" && <p className="text-neutral-500">Notifications are blocked. Allow them for this site in your browser or phone settings.</p>}
      {(state === "off" || state === "on") && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{state === "on" ? "On for this device." : "Off for this device."}</span>
          {state === "off" ? (
            <button onClick={enable} className="rounded-lg bg-teal-600 px-3 py-1.5 font-medium text-white">Turn on</button>
          ) : (
            <>
              <button onClick={test} className="rounded-lg bg-black/5 px-3 py-1.5 font-medium dark:bg-white/10">Send a test</button>
              <button onClick={disable} className="rounded-lg px-3 py-1.5 text-neutral-500">Turn off</button>
            </>
          )}
        </div>
      )}
      {msg && <p className="mt-2 text-neutral-500">{msg}</p>}
      <p className="mt-3 text-xs text-neutral-500">Turn it on for each device you want reminders on (phone, laptop).</p>
    </div>
  );
}

function ChangePassword() {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("Saving…");
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newPassword: pw }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return setMsg(data.error ?? "Couldn’t save. Try again.");
    setPw("");
    setMsg("Password changed. Use it to sign in on the iPhone app.");
  };
  return (
    <form onSubmit={save} className="mt-4 space-y-2 border-t border-black/5 pt-4 text-sm dark:border-white/10">
      <label className="block font-medium" htmlFor="new-password">Change password</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          placeholder="New password (8+ characters)"
          className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15"
        />
        <button
          type="submit"
          disabled={pw.length < 8}
          className="rounded-lg bg-teal-600 px-3 py-1.5 font-medium text-white disabled:opacity-30"
        >
          Save
        </button>
      </div>
      {msg && <p className="text-neutral-500" role="status">{msg}</p>}
    </form>
  );
}

function AllDayTime({ initial }: { initial: string }) {
  const [time, setTime] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState("");
  const save = async (next: string) => {
    if (!/^\d{2}:\d{2}$/.test(next) || next === saved) return;
    setSaved(next);
    setMsg("Saving…");
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ allDayTime: next }),
    });
    const data = (await res.json().catch(() => ({}))) as { moved?: number; error?: string };
    if (!res.ok) {
      setSaved(saved);
      return setMsg(data.error ?? "Couldn’t save. Try again.");
    }
    setAllDayTime(next);
    setMsg(`Saved. ${data.moved ? `Moved ${data.moved} reminder${data.moved === 1 ? "" : "s"} to ${clockLabel(next)}.` : ""}`);
  };
  return (
    <div className="space-y-2 text-sm">
      <label className="flex flex-wrap items-center gap-3">
        <span className="font-medium">Go off at</span>
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          onBlur={() => save(time)}
          className="rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15"
          aria-label="All-day reminder time"
        />
        <button
          onClick={() => save(time)}
          disabled={time === saved}
          className="rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-30"
        >
          Save
        </button>
      </label>
      <p className="text-neutral-500">
        For reminders with a date but no time (“dentist Friday”), and kitchen items. Changing it moves your existing all-day
        reminders too. Their alerts follow it: “1 day before” goes off the day before at this time.
      </p>
      {msg && <p className="text-neutral-500" role="status">{msg}</p>}
    </div>
  );
}

function AlarmSound() {
  const prefs = usePrefs();
  const current = prefs.alarmSound ?? "classic";
  const [playing, setPlaying] = useState<HTMLAudioElement | null>(null);
  const preview = (key: string) => {
    playing?.pause();
    const a = new Audio(soundUrl(key));
    a.play().catch(() => {});
    setPlaying(a);
    setTimeout(() => a.pause(), 4000);
  };
  return (
    <div className="mb-3 text-sm">
      <div className="mb-1.5 font-medium text-neutral-800 dark:text-neutral-200">Alarm sound</div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {ALARM_SOUNDS.map((s) => (
          <div key={s.key} className={`flex items-center rounded-lg ring-1 ${current === s.key ? "bg-teal-50 ring-teal-500 dark:bg-teal-950" : "ring-black/10 dark:ring-white/15"}`}>
            <button className="min-w-0 flex-1 px-2.5 py-2 text-left" onClick={() => { savePrefs({ alarmSound: s.key }); preview(s.key); }} aria-pressed={current === s.key}>
              {current === s.key ? "✓ " : ""}{s.label}
            </button>
            <button className="px-2 py-2 text-teal-700 dark:text-teal-300" onClick={() => preview(s.key)} aria-label={`Play ${s.label}`}>▶</button>
          </div>
        ))}
      </div>
      <p className="mt-1 text-xs text-neutral-500">Used on this website and the iPhone app.</p>
    </div>
  );
}

function AlarmInfo() {
  return (
    <div className="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
      <AlarmSound />
      <p>
        Turn on <b>Ring as alarm</b> in a reminder’s Alerts, or type <code>alarm</code> / <code>!alarm</code> when adding it. An
        alarm plays a loud sound with a full-screen <b>Stop</b> / <b>Snooze</b> screen, for its own time and for any earlier
        alerts you add. <code>!quiet</code> makes it a plain notification.
      </p>
      <p className="text-xs text-neutral-500">
        The sound plays while the app is open on screen. With the app closed, an alarm notifies you every minute until you stop
        it, and the notification’s <b>Snooze</b> snoozes it for 10 minutes. Phones don’t let web apps play sound in the
        background, so for an alarm that rings on a locked iPhone soon, use the Siri Shortcut step that starts a Clock timer.
      </p>
    </div>
  );
}

function Categories({ cats, setCats }: { cats: CategoryDTO[]; setCats: (c: CategoryDTO[]) => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const update = async (c: CategoryDTO, patch: Partial<CategoryDTO>) => {
    const before = cats;
    setErr("");
    setCats(cats.map((x) => (x.id === c.id ? { ...x, ...patch } : x)));
    try {
      await api.updateCategory(c.id, patch);
    } catch (e) {
      setCats(before);
      setErr((e as Error).message);
    }
  };
  const addSection = async (parent: CategoryDTO) => {
    const n = prompt(`New section of ${parent.name} (e.g. Basement)`);
    if (!n?.trim()) return;
    try {
      const c = await api.addCategory(n.trim(), parent.id);
      setCats([...cats, c]);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const top = cats.filter((c) => !c.parentId).sort((a, b) => a.position - b.position);
  const sectionsOf = (id: string) => cats.filter((c) => c.parentId === id).sort((a, b) => a.position - b.position);
  // Drag and drop among siblings.
  const reorder = async (ids: string[]) => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    setCats(cats.map((x) => (pos.has(x.id) ? { ...x, position: pos.get(x.id)! } : x)));
    await api.reorder("categories", ids).catch((e) => setErr((e as Error).message));
  };
  const row = (c: CategoryDTO, depth: number, handle: React.ReactNode) => {
        const hasSections = cats.some((x) => x.parentId === c.id);
        return (
          <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 py-1 ${depth ? "border-l-2 border-black/10 pl-4 dark:border-white/15" : ""}`}>
            {handle}
            <IconPicker c={c} onPick={(icon) => update(c, { icon })} />
            <ColorPicker
              label={`Color for ${c.name}`}
              value={c.color}
              onPick={async (color) => {
                await update(c, { color });
                // A main category's sections can follow its new color.
                const secs = cats.filter((x) => x.parentId === c.id && x.color !== color);
                if (!secs.length || !confirm(`Use this color for ${c.name}’s ${secs.length === 1 ? "section" : `${secs.length} sections`} too?`)) return;
                setCats(cats.map((x) => (x.id === c.id || x.parentId === c.id ? { ...x, color } : x)));
                await Promise.all(secs.map((x) => api.updateCategory(x.id, { color }))).catch((e) => setErr((e as Error).message));
              }}
            />
            <input
              defaultValue={c.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && update(c, { name: e.target.value.trim() })}
              aria-label="Name"
              className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm hover:border-black/10 focus:border-teal-500 focus:outline-none dark:hover:border-white/15"
            />
            <button
              aria-label={`Delete ${c.name}`}
              onClick={async () => {
                const msg = hasSections
                  ? `Delete “${c.name}”? Its reminders move to the Inbox, and its sections become their own categories.`
                  : `Delete “${c.name}”? Its reminders move to the Inbox.`;
                if (!confirm(msg)) return;
                setCats(cats.filter((x) => x.id !== c.id).map((x) => (x.parentId === c.id ? { ...x, parentId: null } : x)));
                await api.removeCategory(c.id);
              }}
              className="p-1 text-neutral-400 hover:text-red-600"
            >
              <TrashIcon width={15} height={15} />
            </button>
            <div className="flex w-full flex-wrap items-center gap-2 pl-8">
              <select
                aria-label={`Type of ${c.name}`}
                value={c.kind}
                onChange={(e) => update(c, { kind: e.target.value as CategoryDTO["kind"] })}
                className="rounded-lg border border-black/10 bg-transparent px-1.5 py-1 text-xs text-neutral-600 dark:border-white/15 dark:text-neutral-300"
              >
                <option value="normal">Reminders</option>
                <option value="list">List (dates hidden)</option>
                <option value="kitchen">Leftovers / kitchen</option>
                <option value="longterm">Long-term</option>
                <option value="daily">Daily</option>
                <option value="media">Media &amp; screenshots</option>
                <option value="places">Places to go</option>
                <option value="recipes">Recipes</option>
                <option value="groceries">Groceries</option>
                <option value="notes">Notes</option>
              </select>
              {!hasSections && (
                <select
                  aria-label={`Where ${c.name} goes`}
                  value={c.parentId ?? ""}
                  onChange={(e) => update(c, { parentId: e.target.value || null })}
                  className="rounded-lg border border-black/10 bg-transparent px-1.5 py-1 text-xs text-neutral-600 dark:border-white/15 dark:text-neutral-300"
                >
                  <option value="">Top level</option>
                  {top
                    .filter((p) => p.id !== c.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>Section of {p.name}</option>
                    ))}
                </select>
              )}
              {!depth && (
                <button onClick={() => addSection(c)} className="rounded-lg px-1.5 py-1 text-xs font-medium text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950">
                  + Section
                </button>
              )}
            </div>
          </div>
        );
  };
  return (
    <div className="space-y-2">
      <p className="text-xs text-neutral-500">Drag ⠿ to reorder categories, and sections within their category.</p>
      <SortableList
        as="div"
        items={top}
        onReorder={reorder}
        className="space-y-1"
        render={(c, handle) => (
          <div className="rounded-xl bg-black/[0.02] p-1 dark:bg-white/[0.03]">
            {row(c, 0, handle)}
            {sectionsOf(c.id).length > 0 && (
              <SortableList as="div" items={sectionsOf(c.id)} onReorder={reorder} className="ml-6" render={(s, h) => row(s, 1, h)} />
            )}
          </div>
        )}
      />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <form
        className="flex gap-2 pt-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const c = await api.addCategory(name.trim());
          setCats([...cats, c]);
          setName("");
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New category"
          className="min-w-0 flex-1 rounded-lg border border-black/10 bg-transparent px-2 py-1.5 text-sm dark:border-white/15"
        />
        <button className="rounded-lg bg-black/5 px-3 py-1.5 text-sm font-medium dark:bg-white/10">Add</button>
      </form>
    </div>
  );
}

function TimeZone({ current, onSaved }: { current: string; onSaved: () => void }) {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [current];
  const save = async (tz: string) => {
    await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ timezone: tz }) });
    onSaved();
  };
  return (
    <div className="text-sm">
      <label className="flex flex-wrap items-center gap-2">
        <span className="text-neutral-500">Time zone</span>
        <select value={current} onChange={(e) => save(e.target.value)} className="rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15">
          {zones.map((z) => (
            <option key={z} value={z}>{z.replace(/_/g, " ")}</option>
          ))}
        </select>
      </label>
      {device !== current && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
          This device is set to {device}.{" "}
          <button className="underline" onClick={() => save(device)}>Use that</button>
        </p>
      )}
      <p className="mt-2 text-xs text-neutral-500">Used to read times in reminders sent by email or Siri.</p>
    </div>
  );
}

/** Turn "nudge until done" on for new reminders, and how often it nudges. */
function NudgeDefaults() {
  const prefs = usePrefs();
  return (
    <div className="space-y-3 text-sm">
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-medium">Nudge new reminders automatically</span>
          <span className="block text-xs text-neutral-500">Anything with a time keeps reminding you until you check it off. You can still turn it off per reminder.</span>
        </span>
        <input type="checkbox" checked={!!prefs.autoNudge} onChange={(e) => savePrefs({ autoNudge: e.target.checked })} className="h-5 w-5 accent-teal-600" />
      </label>
      <label className="flex items-center justify-between gap-3">
        <span className="font-medium">Nudge every</span>
        <select
          value={prefs.nudgeMinutes ?? 60}
          onChange={(e) => savePrefs({ nudgeMinutes: Number(e.target.value) })}
          className="rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15"
        >
          {NUDGE_CHOICES.map((m) => (
            <option key={m} value={m}>{nudgeLabel(m)}</option>
          ))}
        </select>
      </label>
      <p className="text-xs text-neutral-500">Applies on this website and the iPhone app.</p>
    </div>
  );
}

function LeftoverDays() {
  const prefs = usePrefs();
  return (
    <div className="space-y-2 text-sm">
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-medium">Remind me about leftovers after</span>
          <span className="block text-xs text-neutral-500">Anything added to Leftovers gets a reminder this many days later. Change it per item in its details.</span>
        </span>
        <select
          value={prefs.leftoverDays ?? 4}
          onChange={(e) => savePrefs({ leftoverDays: Number(e.target.value) })}
          className="rounded-lg border border-black/10 bg-transparent px-2 py-1.5 dark:border-white/15"
        >
          {[1, 2, 3, 4, 5, 6, 7, 10, 14].map((d) => (
            <option key={d} value={d}>{d === 1 ? "1 day" : `${d} days`}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
