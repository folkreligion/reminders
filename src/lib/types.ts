import type { Recurrence } from "./recurrence";

export type ReminderDTO = {
  id: string;
  categoryId: string | null;
  title: string;
  notes: string;
  dueAt: string | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  nag: boolean;
  nagMinutes: number;
  alarm: boolean;
  completedAt: string | null;
  source: string;
  timerStartedAt: string | null;
  snoozedFrom: string | null;
  createdAt: string;
};

export type CategoryDTO = {
  id: string;
  name: string;
  color: string;
  position: number;
};
