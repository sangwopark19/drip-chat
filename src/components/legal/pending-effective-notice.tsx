"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";

const subscribe = () => () => {};

/** 한국 시각 기준 오늘 날짜 (YYYY-MM-DD) */
function todayInKorea() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 시행일이 아직 오지 않은 개정본에 붙는 안내.
 * 개정본을 공지 기간에 미리 올리면, 시행일 전에는 아직 적용 전이라는 점을 알린다(2026-12 전면 개정은 공지 기간 없이 바로 시행해 뜨지 않는다).
 * 개정 전 문서가 있으면(previousHref) 지금 적용되는 내용으로 바로 갈 수 있게 링크를 건다.
 * 오늘 날짜는 브라우저에서만 읽는다(서버·첫 렌더는 숨김). 정책 문서가 정적 문서로 프리렌더되게 두기 위해서다.
 */
export function PendingEffectiveNotice({ date, label, previousHref }: { date: string; label: string; previousHref?: string }) {
  const pending = useSyncExternalStore(
    subscribe,
    () => todayInKorea() < date,
    () => false,
  );
  if (!pending) return null;
  return (
    <p role="note" className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm leading-relaxed text-foreground/90">
      이 문서는 {label}부터 시행하는 개정본이에요. 시행일 전까지는{" "}
      {previousHref ? (
        <Link href={previousHref} className="font-medium underline underline-offset-2">
          개정 전 내용
        </Link>
      ) : (
        "개정 전 내용"
      )}
      이 적용되고, 바뀌는 내용은{" "}
      <Link href="/notices" className="font-medium underline underline-offset-2">
        공지사항
      </Link>
      에서 볼 수 있어요.
    </p>
  );
}
