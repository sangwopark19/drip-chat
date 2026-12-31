import { IntentLink } from "@/components/layout/intent-link";
import { MARK_A_PATH, MARK_ARC_PATH, MARK_COLORS, MARK_VIEWBOX, WORDMARK_PATH, WORDMARK_VIEWBOX } from "@/components/brand/logo-paths";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 아른 아이콘(글자 a와 호). 빈 이미지 자리·404 같은 브랜드 표시에 쓴다 */
export function AreunMark({ className }: { className?: string }) {
  return (
    <svg viewBox={MARK_VIEWBOX} aria-hidden className={cn("size-7", className)}>
      <path fill={MARK_COLORS.a} fillRule="evenodd" d={MARK_A_PATH} />
      <path fill={MARK_COLORS.arc} d={MARK_ARC_PATH} />
    </svg>
  );
}

/** 영문 워드마크 'areun'. 글자색은 currentColor라 어두운 화면에서는 밝은 글자색을 준다 */
export function AreunWordmark({ className }: { className?: string }) {
  return (
    <svg viewBox={WORDMARK_VIEWBOX} aria-hidden fill="currentColor" className={cn("aspect-[1858/344] h-4 w-auto", className)}>
      <path fillRule="evenodd" d={WORDMARK_PATH} />
    </svg>
  );
}

/** 재화(크라운) 표시: 지갑·충전 상품·잔액 옆 물방울. 서비스 로고는 AreunMark다 */
export function DripMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <path d="M16 2.5c5.6 7 9.5 12.2 9.5 17a9.5 9.5 0 0 1-19 0c0-4.8 3.9-10 9.5-17Z" fill="var(--primary)" />
      <path d="M11.5 19.5a4.5 4.5 0 0 0 4.5 4.5" stroke="var(--primary-foreground)" strokeOpacity=".75" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <IntentLink href="/" className={cn("flex min-h-11 items-center gap-[7px]", className)} aria-label={`${APP_NAME} 홈`}>
      <AreunMark className="size-[26px]" />
      <AreunWordmark className="h-[15px] text-foreground" />
    </IntentLink>
  );
}
