import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** globals.css의 글자 단계(--text-*). 적어 두지 않으면 text-title 같은 크기를 글자색으로 보고 text-primary와 함께 쓸 때 지운다. */
export const TEXT_SIZES = ["display", "page", "title", "name", "body", "sub", "label", "line", "quote", "story"];

const twMerge = extendTailwindMerge({
  extend: { theme: { text: TEXT_SIZES, radius: ["poster", "card"], container: ["read", "chat"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
