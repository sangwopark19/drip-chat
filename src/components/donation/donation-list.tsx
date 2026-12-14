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
      <p className={cn("rounded-3xl p-8 text-center text-sm text-muted-foreground", CARD)}>
        {direction === "received" ? "아직 받은 후원이 없어요." : "아직 보낸 후원이 없어요. 마음에 드는 제작자를 응원해 보세요."}
      </p>
    );
  }
  return (
    <ul className="divide-y rounded-2xl border">
      {items.map((d) => (
        <li key={d.id} className="flex gap-3 px-4 py-3">
          <Link href={`/creator/${d.counterpart.id}`} className="shrink-0">
            <AvatarImg src={d.counterpart.image} name={d.counterpart.name} className="size-9" />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm">
              <Link href={`/creator/${d.counterpart.id}`} className="truncate font-medium">
                {d.counterpart.name}
              </Link>
              {d.character && (
                <Link href={`/character/${d.character.id}`} className="truncate text-xs text-muted-foreground hover:text-foreground">
                  · {d.character.name}
                </Link>
              )}
            </p>
            {d.message && <p className="whitespace-pre-wrap break-words text-sm text-foreground/85">“{d.message}”</p>}
            <p className="text-xs tabular-nums text-muted-foreground">{dateFormat.format(d.createdAt)}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
            {direction === "received" ? (
              <>
                <span className="text-sm font-semibold text-emerald-400">
                  +{d.stars.toLocaleString()}
                  {STAR_NAME}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  후원 {d.amount.toLocaleString()}
                  {POINT_NAME}
                </span>
              </>
            ) : (
              <span className="text-sm font-semibold">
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
