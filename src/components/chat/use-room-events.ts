"use client";

import { useEffect, useRef } from "react";
import type { RoomSync } from "@/lib/chat/room-event-types";

/** 화면이 숨겨진 뒤 이만큼 지나면 연결을 닫는다 (탭을 잠깐 오갈 때마다 다시 붙지 않게) */
const HIDDEN_CLOSE_MS = 30_000;

/**
 * 방 이벤트 SSE(`GET /api/chat/[roomId]/events`)를 화면이 보이는 동안만 열어 둔다.
 * 끊기면 EventSource가 마지막으로 받은 번호(Last-Event-ID)로 스스로 다시 붙고, 숨겨졌다 다시 보이면 그 번호부터 다시 연다.
 * 서버가 거절해 닫혔으면(로그인 만료·요청 제한 등) 간격을 늘려 가며 다시 연다.
 */
export function useRoomEvents(opts: { roomId: string; seq: number; enabled: boolean; onSync: (sync: RoomSync) => void }) {
  const { roomId, enabled } = opts;
  const seqRef = useRef(opts.seq);
  const onSyncRef = useRef(opts.onSync);
  useEffect(() => {
    onSyncRef.current = opts.onSync;
  });

  useEffect(() => {
    if (!enabled) return;
    let source: EventSource | null = null;
    let reopen: ReturnType<typeof setTimeout> | undefined;
    let hiddenClose: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;

    const close = () => {
      source?.close();
      source = null;
    };
    const open = () => {
      clearTimeout(reopen);
      if (stopped || source || document.visibilityState !== "visible") return;
      const es = new EventSource(`/api/chat/${encodeURIComponent(roomId)}/events?after=${seqRef.current}`);
      source = es;
      es.onopen = () => {
        failures = 0;
      };
      es.onmessage = (e: MessageEvent<string>) => {
        let sync: RoomSync;
        try {
          sync = JSON.parse(e.data) as RoomSync;
        } catch {
          return;
        }
        seqRef.current = sync.seq;
        onSyncRef.current(sync);
      };
      // 대화방이 지워졌다.
      es.addEventListener("gone", () => {
        stopped = true;
        close();
      });
      es.onerror = () => {
        if (es.readyState !== EventSource.CLOSED || source !== es) return;
        close();
        failures += 1;
        reopen = setTimeout(open, Math.min(60_000, 2000 * 2 ** Math.min(failures, 5)));
      };
    };
    const onVisibility = () => {
      clearTimeout(hiddenClose);
      if (document.visibilityState === "visible") return open();
      hiddenClose = setTimeout(close, HIDDEN_CLOSE_MS);
    };

    open();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      clearTimeout(reopen);
      clearTimeout(hiddenClose);
      close();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [roomId, enabled]);
}
