-- 2026-10 BL·HL 여성향 전문 전환: 타깃 성별(target_gender) 대신 관계 장르(pairing)로 분류한다.
-- target_gender·preferred_gender는 배포 전 코드가 계속 읽으므로 이번에는 지우지 않는다.
ALTER TABLE "characters" ADD COLUMN "pairing" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "preferred_pairing" text DEFAULT 'all' NOT NULL;--> statement-breakpoint
-- 기존 캐릭터: 해시태그 BL·HL을 먼저 따르고, 없으면 여성향(남성 주인공)은 HL, 나머지는 커플링 없음으로 둔다.
UPDATE "characters" c SET "pairing" = CASE
  WHEN EXISTS (SELECT 1 FROM "character_tags" ct JOIN "tags" t ON t."id" = ct."tag_id" WHERE ct."character_id" = c."id" AND upper(t."name") = 'BL')
    AND EXISTS (SELECT 1 FROM "character_tags" ct JOIN "tags" t ON t."id" = ct."tag_id" WHERE ct."character_id" = c."id" AND upper(t."name") = 'HL') THEN 'both'
  WHEN EXISTS (SELECT 1 FROM "character_tags" ct JOIN "tags" t ON t."id" = ct."tag_id" WHERE ct."character_id" = c."id" AND upper(t."name") = 'BL') THEN 'bl'
  WHEN EXISTS (SELECT 1 FROM "character_tags" ct JOIN "tags" t ON t."id" = ct."tag_id" WHERE ct."character_id" = c."id" AND upper(t."name") = 'HL') THEN 'hl'
  WHEN c."target_gender" = 'female' THEN 'hl'
  ELSE 'none'
END;
