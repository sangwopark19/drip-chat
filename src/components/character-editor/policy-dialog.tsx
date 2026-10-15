"use client";

import { useState, useSyncExternalStore } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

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

const POLICY_ITEMS = [
  "미성년자이거나 미성년자로 보이는 인물을 성적으로 묘사하는 캐릭터는 만들 수 없어요.",
  "실존 인물을 사칭하거나, 다른 사람의 저작물·초상·상표 등 권리를 침해하는 캐릭터는 만들 수 없어요.",
  "불법 행위를 돕거나 조장하는 내용, 특정 대상에 대한 혐오·차별 표현은 허용되지 않아요.",
  "정책을 위반한 캐릭터는 사전 안내 없이 비공개 처리되거나 삭제될 수 있고, 반복되면 이용이 제한될 수 있어요.",
];

/** 처음 캐릭터를 만들 때 한 번 보여 주는 콘텐츠 정책 안내 */
export function PolicyDialog({ onLeave }: { onLeave: () => void }) {
  // 서버 렌더링에서는 동의한 것으로 보고, 브라우저에서 실제 값을 읽는다.
  const accepted = useSyncExternalStore(subscribe, readAccepted, () => true);
  const [checked, setChecked] = useState(false);

  return (
    <Dialog open={!accepted}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <div className="flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary">
            <ShieldCheck className="size-5" />
          </div>
          <DialogTitle className="text-lg">캐릭터를 만들기 전에 확인해 주세요</DialogTitle>
          <DialogDescription>
            모두가 안심하고 즐길 수 있도록 Drip Chat의 콘텐츠 정책을 지켜 주세요.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2.5 text-sm leading-relaxed">
          {POLICY_ITEMS.map((item) => (
            <li key={item} className="flex gap-2">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
              <span className="text-foreground/90">{item}</span>
            </li>
          ))}
        </ul>
        <Label htmlFor="creator-policy" className="mt-1 cursor-pointer gap-2.5 rounded-lg bg-muted/60 px-3 py-3 font-normal">
          <Checkbox id="creator-policy" checked={checked} onCheckedChange={(v) => setChecked(v === true)} />
          위 내용을 확인했고, 정책을 지켜 캐릭터를 만들게요.
        </Label>
        <DialogFooter>
          <Button variant="ghost" onClick={onLeave}>
            나가기
          </Button>
          <Button disabled={!checked} onClick={accept} className="bg-brand text-white">
            동의하고 시작하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
