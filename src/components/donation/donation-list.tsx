import Link from "next/link";
import { AvatarImg } from "@/components/common/avatar-img";
import { CARD } from "@/components/home/home-sections";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import type { DonationItem } from "@/lib/queries/creator";
import { cn } from "@/lib/utils";

const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 후원 목록. direction=received면 보낸 사람과 적립 스타, sent면 받은 제작자와 후원 드립 */
export function DonationList({ items, direction }: { items: DonationItem[]; direction: "received" | "sent" }) {
  if (!items.length) {
    return (
      <p className={cn("rounded-card p-8 text-center text-sub text-muted-foreground", CARD)}>
        {direction === "received" ? "아직 받은 후원이 없어요." : "아직 보낸 후원이 없어요. 마음에 드는 제작자를 응원해 보세요."}
      </p>
    );
  }
  return (
    <ul className={cn("divide-y divide-border/60 rounded-card", CARD)}>
      {items.map((d) => (
        <li key={d.id} className="flex gap-3 px-4 py-3">
          {/* 사진은 바로 옆 이름과 같은 곳으로 간다. 키보드·스크린리더에는 이름 링크 하나만 둔다 */}
          <Link href={`/creator/${d.counterpart.id}`} tabIndex={-1} aria-hidden className="shrink-0 self-start">
            <AvatarImg src={d.counterpart.image} name={d.counterpart.name} className="size-11" />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5">
              <Link href={`/creator/${d.counterpart.id}`} className="flex min-h-11 max-w-full min-w-11 items-center text-body font-semibold hover:underline">
                <span className="truncate">{d.counterpart.name}</span>
              </Link>
              {d.character && (
                <Link href={`/character/${d.character.id}`} className="flex min-h-11 max-w-full min-w-11 items-center text-sub text-muted-foreground hover:text-foreground">
                  <span className="truncate">· {d.character.name}</span>
                </Link>
              )}
            </p>
            {d.message && <p className="whitespace-pre-wrap break-words text-sub text-foreground/85">“{d.message}”</p>}
            <p className="text-label tabular-nums text-muted-foreground">{dateFormat.format(d.createdAt)}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-0.5 pt-2.5 tabular-nums">
            {direction === "received" ? (
              <>
                <span className="text-body font-bold">
                  +{d.stars.toLocaleString()}
                  {STAR_NAME}
                </span>
                <span className="text-label text-muted-foreground">
                  후원 {d.amount.toLocaleString()}
                  {POINT_NAME}
                </span>
              </>
            ) : (
              <span className="text-body font-bold">
                {d.amount.toLocaleString()}
                {POINT_NAME}
              </span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
