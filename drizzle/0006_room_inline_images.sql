-- 성인 장면 모드의 본문 장면 이미지(출시 때 기본 꺼짐). 테스트 기간에 만든 방은 지금처럼 켜 두고, 새 방부터 꺼진 채로 시작한다.
ALTER TABLE "chat_rooms" ADD COLUMN "inline_images" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_rooms" ALTER COLUMN "inline_images" SET DEFAULT false;
