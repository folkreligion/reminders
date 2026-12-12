"use client";
import type { CategoryDTO, Place, ReminderDTO, Spot } from "@/lib/types";
import type { Recurrence } from "@/lib/recurrence";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (res.status === 401 && typeof window !== "undefined") {
    window.location.href = "/login";
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export type Patch = Partial<{
  title: string;
  notes: string;
  dueAt: string | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  nag: boolean;
  nagMinutes: number;
  categoryId: string | null;
  completed: boolean;
  snoozeUntil: string;
  timerSeconds: number | null;
  alarm: boolean;
  alerts: number[];
  dismissAlert: number;
  alertSnoozeUntil: string | null;
  expiresOn: string | null;
  storage: "fridge" | "freezer" | "pantry" | null;
  place: Place | null;
  focused: boolean;
  position: number;
  parentId: string | null;
  url: string | null;
  spot: Spot | null;
  cover: string | null;
  cuisine: string | null;
}>;

export const api = {
  reminders: () => req<ReminderDTO[]>("/api/reminders"),
  categories: () => req<CategoryDTO[]>("/api/categories"),
  add: (text: string, categoryId: string | null, extra: { title?: string; notes?: string; creator?: string; day?: string; parentId?: string; cover?: string } = {}) =>
    req<ReminderDTO>("/api/reminders", { method: "POST", body: JSON.stringify({ text, categoryId, ...extra }) }),
  update: (id: string, patch: Patch) =>
    req<{ reminder: ReminderDTO; spawned: ReminderDTO | null }>(`/api/reminders/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  remove: (id: string) => req(`/api/reminders/${id}`, { method: "DELETE" }),
  addCategory: (name: string, parentId: string | null = null) =>
    req<CategoryDTO>("/api/categories", { method: "POST", body: JSON.stringify({ name, parentId }) }),
  updateCategory: (id: string, patch: Partial<Pick<CategoryDTO, "name" | "color" | "position" | "kind" | "parentId" | "icon" | "subLayout">>) =>
    req<CategoryDTO>(`/api/categories/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  reorder: (kind: "reminders" | "categories", ids: string[]) =>
    req("/api/reorder", { method: "POST", body: JSON.stringify({ kind, ids }) }),
  removeCategory: (id: string) => req(`/api/categories/${id}`, { method: "DELETE" }),
};
