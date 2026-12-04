"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getWorldDetail } from "@/app/(main)/my/worlds/actions";
import type { WorldDetail } from "@/lib/worlds/shared";

/** 심사 결과를 다시 읽는 간격과 횟수 (자동 심사는 보통 몇 초 안에 끝난다) */
const POLL_MS = 3000;
const POLL_TRIES = 10;

/**
 * 세계관 심사는 저장 응답 뒤에 돈다. 심사 중(pending, 대기 사유 없음)인 동안 잠깐씩 다시 읽어, 결과가 나오면(반영·반려·대기 사유) 알려 준다.
 * 저장할 때마다(updatedAt), 다시 심사를 요청할 때마다(restart) 다시 시작한다.
 * 정해진 횟수 안에 결과가 나오지 않으면 stalled가 된다(심사가 늦어지거나 끊겼다. 화면이 다시 심사 요청을 권한다).
 */
export function useWorldReviewResult(
  world: Pick<WorldDetail, "id" | "reviewStatus" | "reviewNote" | "updatedAt"> | null,
  onResult: (next: WorldDetail) => void,
) {
  const handler = useRef(onResult);
  useEffect(() => {
    handler.current = onResult;
  });

  const [round, setRound] = useState(0);
  const [stalledRun, setStalledRun] = useState<string | null>(null);
  const id = world?.id;
  const awaiting = world?.reviewStatus === "pending" && !world.reviewNote;
  const run = `${id}|${world?.updatedAt}|${round}`;
  useEffect(() => {
    if (!id || !awaiting) return;
    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = () => {
      timer = setTimeout(async () => {
        const res = await getWorldDetail(id).catch(() => null);
        if (cancelled) return;
        if (res?.ok && (res.data.reviewStatus !== "pending" || res.data.reviewNote)) return handler.current(res.data);
        if (++tries < POLL_TRIES) poll();
        else setStalledRun(run);
      }, POLL_MS);
    };
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, awaiting, run]);

  const restart = useCallback(() => setRound((n) => n + 1), []);
  return { stalled: Boolean(awaiting) && stalledRun === run, restart };
}
