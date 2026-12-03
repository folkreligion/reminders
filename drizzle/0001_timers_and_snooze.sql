ALTER TABLE "reminders" ADD COLUMN "timer_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reminders" ADD COLUMN "snoozed_from" timestamp with time zone;