ALTER TABLE "reminders" ADD COLUMN "alarm" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "timer_alarm" boolean DEFAULT true NOT NULL;