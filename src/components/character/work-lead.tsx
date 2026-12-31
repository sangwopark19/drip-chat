import { cardLine } from "@/lib/character-intro";
import { cn } from "@/lib/utils";

/**
 * 작품 이름 아래의 이야기 글. 앱 웹뷰의 작품 상세와 제작 미리보기가 쓴다.
 * 웹 작품 상세처럼 카드와 같은 한 줄(cardLine)을 명조 세 줄까지 보이고, 쓸 만한 글이 없으면 대표 대사를 보인다.
 */
export function WorkLead({ name, tagline, description, quote, className }: {
  name: string;
  tagline: string;
  description?: string;
  quote: string | null;
  className?: string;
}) {
  const line = cardLine({ name, tagline, description }) || (quote && `“${quote}”`);
  if (!line) return null;
  return <p className={cn("line-clamp-3 min-w-0 font-serif text-story text-pretty break-words text-muted-foreground", className)}>{line}</p>;
}
