"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "./button";

const STORAGE_KEY = "drip.creatorPolicyAccepted";

// localStorage를 쓸 수 없는 환경(사파리 비공개 모드 등)에서도 이번 방문 동안은 동의를 기억한다.
let acceptedInMemory = false;
const listeners = new Set<() => void>();

function readAccepted() {
  if (acceptedInMemory) return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function accept() {
  acceptedInMemory = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // 저장소를 쓸 수 없으면 메모리에만 기억한다.
  }
  for (const listener of listeners) listener();
}

const BULLETS = [
  "과도한 선정성, 지나치게 공격적이거나 편향적인 표현",
  "저작권, 초상권 등 타인의 권리를 침해하는 행위",
  "딥페이크, 허위 정보, 미성년자 성적 대상화 등 비윤리적이거나 불법적인 행위",
];

const linkClass = "font-semibold text-primary underline-offset-2 hover:underline";

/** 처음 캐릭터를 만들 때 한 번 보여 주는 정책 안내 (투킷 info_drawer). 버튼 하나로 동의한다 */
export function PolicyDialog({ onCloseAutoFocus }: { onCloseAutoFocus?: (event: Event) => void } = {}) {
  // 서버 렌더링에서는 동의한 것으로 보고, 브라우저에서 실제 값을 읽는다.
  const accepted = useSyncExternalStore(subscribe, readAccepted, () => true);

  return (
    <Dialog open={!accepted}>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="gap-4 sm:max-w-md"
      >
        <DialogHeader>
          <div className="flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <DialogTitle className="text-lg">캐릭터 제작 시 반드시 유의해주세요!</DialogTitle>
          <DialogDescription className="leading-relaxed">
            <Link href="/policy" target="_blank" className={linkClass}>
              아른 운영 정책
            </Link>
            을 지켜주세요!
            <br />
            안전하고 즐거운 대화 환경을 위해 아른 운영진은 실시간으로 모니터링하며, 운영 정책 위반 시 캐릭터 삭제 및 계정 차단 조치를
            취할 수 있습니다.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1.5 rounded-xl bg-muted/60 px-4 py-3 text-sm leading-relaxed">
          {BULLETS.map((item) => (
            <li key={item}>- {item}</li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-muted-foreground">
          <Link href="/policy/character-creation" target="_blank" className={linkClass}>
            캐릭터 제작 정책
          </Link>
          을 포함한 운영정책을 반복적으로 위반할 경우, 제재 조치가 강화될 수 있습니다.
        </p>
        <DialogFooter>
          <Button onClick={accept} className="h-11 w-full font-semibold">
            동의하고 캐릭터 제작
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
