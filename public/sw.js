// Service worker: shows reminder notifications and handles their buttons.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data && event.data.text() };
  }
  const title = data.title || "Reminder";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag,
      renotify: !!data.renotify,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/", reminderId: data.reminderId, alarm: !!data.alarm, alertAt: data.alertAt || null },
      actions: data.reminderId
        ? [
            { action: "done", title: "Mark done" },
            { action: "snooze", title: data.alarm || data.alertAt ? "Snooze 10 min" : "Snooze 1 hr" },
          ]
        : [],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const { url, reminderId, alarm, alertAt } = event.notification.data || {};
  event.notification.close();

  const patch = (body) =>
    fetch(`/api/reminders/${reminderId}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  if (reminderId && event.action === "done") return event.waitUntil(patch({ completed: true }));
  if (reminderId && event.action === "snooze") {
    // An early alert ("1 hour before"): ring again in 10 minutes, the reminder keeps its time.
    if (alertAt) {
      const until = new Date(Date.now() + 600_000).toISOString();
      return event.waitUntil(patch({ dismissAlert: alertAt, alertSnoozeUntil: until }));
    }
    // Alarms snooze briefly, other reminders for an hour; repeats keep their schedule.
    const until = new Date(Date.now() + (alarm ? 600_000 : 3600_000)).toISOString();
    return event.waitUntil(patch({ snoozeUntil: until }));
  }

  // Open (or switch the open app to) this reminder, where Done and Snooze are.
  const target = new URL(url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (list) => {
      for (const c of list) {
        if ("focus" in c) {
          await c.focus();
          c.postMessage(String(url || "").includes("summary=1") ? { type: "open-summary" } : { type: "open-reminder", reminderId });
          return;
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
