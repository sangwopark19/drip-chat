ALTER TABLE "user" ADD COLUMN "creator_verified_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "creator_verification_deferred" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- 도입 시점에 한 번만 확정한다. 기수·등급·공개 여부와 무관하게 본인 작품을 저장한 이력이 기준이다.
-- 삭제 후에도 남은 저장 기록은 포함하되 탈퇴자의 작품을 넘겨받은 시스템 계정은 제외한다.
WITH existing_creators AS (
  UPDATE "user" AS u
     SET "creator_verification_deferred" = true
   WHERE u."role" <> 'system'
     AND NOT u."creator_verification_deferred"
     AND (EXISTS (SELECT 1 FROM "characters" AS c WHERE c."creator_id" = u."id")
       OR EXISTS (SELECT 1 FROM "character_drafts" AS d WHERE d."user_id" = u."id"))
  RETURNING u."id", u."adult_verified_at", u."creator_verified_at", u."deletion_requested_at"
)
INSERT INTO "notifications" ("user_id", "type", "title", "body", "href")
SELECT "id", 'system', '제작자 본인인증을 해 주세요',
       '기존 작품을 수정하거나 새 작품을 만드는 건 그대로 가능해요. 현금 정산을 받으려면 본인 명의 휴대폰으로 한 번 인증해 주세요.',
       '/me/earnings#payout'
  FROM existing_creators
 WHERE "adult_verified_at" IS NULL AND "creator_verified_at" IS NULL AND "deletion_requested_at" IS NULL;
