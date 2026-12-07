ALTER TABLE "dev_notes" ADD COLUMN "discord_posted_at" timestamp (3) with time zone;--> statement-breakpoint
-- 이 기능 전에 공개된 노트는 디스코드에 따로 올렸거나 올리지 않기로 한 것이라, 고쳐 저장해도 다시 올리지 않게 표시한다.
UPDATE "dev_notes" SET "discord_posted_at" = "published_at" WHERE "published";
