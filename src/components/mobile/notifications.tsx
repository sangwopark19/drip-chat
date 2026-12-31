import { type CSSProperties, useEffect, useState } from "react";
import { CircleCheck, Info, OctagonX } from "lucide-react";

// WebView의 nonce 전용 스타일 정책을 유지한다. 동적 스타일 태그와 웹 토스트 포털은 사용하지 않는다.
type Kind = "success" | "error" | "info" | "message";
type Notice = { kind: Kind; text: string; description?: string; lift: number };
const icons = { success: CircleCheck, error: OctagonX, info: Info, message: null };
const listeners = new Set<(notice: Notice) => void>();
const show = (kind: Kind) => (text: string, options?: { description?: string }) => {
  const notice = { kind, text, description: options?.description, lift: barHeight() };
  for (const notify of listeners) notify(notice);
};
export const toast = { success: show("success"), error: show("error"), info: show("info"), message: show("message") };

/** 화면 바닥에 붙은 줄(대화방 입력창, 제작의 다음 버튼)이 보이는 화면 끝에서 차지하는 높이. 토스트를 그 위에 띄운다. */
function barHeight() {
  const view = window.visualViewport;
  const edge = view ? view.offsetTop + view.height : innerHeight;
  const bars = [...document.querySelectorAll("main :is(.sticky,.fixed):not([data-toast])")].map((el) => el.getBoundingClientRect())
    .filter((box) => box.height > 0 && box.height < edge / 2 && box.top < edge && box.bottom > edge - 80);
  return Math.max(0, ...bars.map((box) => edge - box.top));
}

/** 웹 토스트(components/ui/sonner.tsx)와 같은 모양. 떠 있는 하단 메뉴(--app-nav)와 바닥에 붙은 줄을 가리지 않는다. */
export function Notices() {
  const [notice, setNotice] = useState<Notice>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const notify = (next: Notice) => {
      setNotice(next);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(undefined), 4500);
    };
    listeners.add(notify);
    return () => { clearTimeout(timer); listeners.delete(notify); };
  }, []);
  if (!notice) return null;
  const Icon = icons[notice.kind];
  return (
    <button type="button" role="status" data-toast onClick={() => setNotice(undefined)} style={{ "--toast-lift": notice.lift + "px" } as CSSProperties}
      className="fixed inset-x-4 bottom-[calc(var(--view-bottom,0px)+max(var(--app-nav,0px),var(--toast-lift))+12px)] z-[100] mx-auto flex max-w-[356px] items-center gap-2 rounded-card border bg-popover p-4 text-left text-sub text-popover-foreground shadow-[0_4px_12px_rgb(0_0_0/.1)] duration-200 animate-in fade-in-0 slide-in-from-bottom-2">
      {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium">{notice.text}</span>
        {notice.description && <span className="text-muted-foreground">{notice.description}</span>}
      </span>
    </button>
  );
}
