import type { BodyImages } from "@/lib/chat-markdown";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";

/**
 * 첫 상황(지문). 첫 대사와 같은 마크다운 렌더(표·코드 블록·줄바꿈·이미지 규칙)를 쓰고, 지문답게 흐리게 기울여 보여 준다.
 * HTML 문자열을 쓰지 않으므로 첫 대사와 같은 방식으로 안전하다.
 */
export function SituationBody({ text, images, className }: { text: string; images?: BodyImages; className?: string }) {
  return <MessageBody text={text} images={images} className={cn("italic text-muted-foreground [&_code]:not-italic [&_pre]:not-italic", className)} />;
}
