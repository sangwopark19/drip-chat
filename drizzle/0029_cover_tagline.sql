ALTER TABLE "characters" ADD COLUMN "tagline" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "characters" ADD COLUMN "cover_image" text DEFAULT '' NOT NULL;
-- 한 줄 소개·목록 표지(썸네일). 빈 글이 기본이라 기존 작품은 지금처럼 소개 앞부분·대표 이미지가 보이고, 이전 코드는 두 컬럼을 읽지도 쓰지도 않는다.
