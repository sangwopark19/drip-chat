import { useId } from "react";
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
  // 같은 페이지에 여러 개(사이드바·모바일 헤더)가 있고 일부는 숨겨지므로 그라디언트 id를 인스턴스마다 따로 둔다.
  const gradientId = `drip-g-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand-from)" />
          <stop offset="1" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <path d="M16 2.5c5.6 7 9.5 12.2 9.5 17a9.5 9.5 0 0 1-19 0c0-4.8 3.9-10 9.5-17Z" fill={`url(#${gradientId})`} />
      <path d="M11.5 19.5a4.5 4.5 0 0 0 4.5 4.5" stroke="#fff" strokeOpacity=".75" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <IntentLink href="/" className={cn("flex items-end gap-2", className)} aria-label={`${APP_NAME} 홈`}>
      {/* 워드마크 바닥을 아이콘(글자 a) 바닥에 맞춘다. 아이콘 위쪽은 호가 차지한다 */}
      <AreunMark className="size-6" />
      <AreunWordmark className="h-4 text-foreground" />
    </IntentLink>
  );
}
