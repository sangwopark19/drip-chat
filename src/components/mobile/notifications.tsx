import { useEffect, useState } from "react";

// WebView의 nonce 전용 스타일 정책을 유지한다. 동적 스타일 태그와 웹 토스트 포털은 사용하지 않는다.
const listeners = new Set<(message: string) => void>();
function show(text: string, options?: { description?: string }) {
  for (const notify of listeners) notify([text, options?.description].filter(Boolean).join(" "));
}
export const toast = { success: show, error: show, info: show, message: show };

export function Notices() {
  const [text, setText] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const notify = (message: string) => {
      setText(message);
      clearTimeout(timer);
      timer = setTimeout(() => setText(""), 4500);
    };
    listeners.add(notify);
    return () => { clearTimeout(timer); listeners.delete(notify); };
  }, []);
  if (!text) return null;
  return <button type="button" role="status" onClick={() => setText("")}
    className="fixed inset-x-4 top-3 z-[100] mx-auto max-w-sm rounded-xl border bg-card p-4 text-left text-sm font-medium shadow-md">{text}</button>;
}
