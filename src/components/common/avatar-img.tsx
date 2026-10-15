import { cn } from "@/lib/utils";

/** 이미지가 없으면 이름 첫 글자를 그라디언트 원 안에 보여준다. */
export function AvatarImg({ src, name, className }: { src?: string | null; name?: string; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={cn("shrink-0 rounded-full bg-muted object-cover", className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn("bg-brand flex shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", className)}
    >
      {name?.trim().slice(0, 1) || "?"}
    </span>
  );
}
