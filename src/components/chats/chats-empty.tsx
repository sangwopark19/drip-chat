import Link from "next/link";
import { MessageCircle, MessageCircleDashed } from "lucide-react";
import { Marks, Pairings } from "@/components/home/home-sections";
import { publicText } from "@/lib/character-intro";
import type { QuotedCard } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

/*
 * 대화가 하나도 없을 때의 채팅 목록. 가입하자마자 '채팅' 탭을 누른 사람이 여기서 바로 첫 대화를 고르도록
 * 권할 캐릭터(lib/queries/home.ts firstChatPicks)를 대사 카드로 보여 준다. 카드는 캐릭터 상세로 가고, 대화는 거기서 시작한다.
 */

const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

export function ChatsEmpty({ picks }: { picks: QuotedCard[] }) {
  return (
    <>
      <h1 className="px-1 text-xl font-bold lg:text-2xl">채팅 목록</h1>
      <div className="flex flex-col items-center gap-3 pt-6 text-center lg:pt-10">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MessageCircleDashed className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">아직 시작한 대화가 없어요</p>
          <p className="text-sm text-muted-foreground">마음에 드는 캐릭터를 찾아 첫 마디를 건네 보세요.</p>
        </div>
      </div>
      {picks.length > 0 ? (
        <>
          <ul className="mt-2 grid gap-3 lg:mt-4 lg:grid-cols-3 lg:gap-4">
            {picks.map((c, i) => (
              <li key={c.id}>
                <StartCard c={c} primary={i === 0} />
              </li>
            ))}
          </ul>
          <Link href="/" className="mx-auto mt-1 text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
            캐릭터 둘러보기
          </Link>
        </>
      ) : (
        <Link href="/" className="bg-brand mx-auto rounded-xl px-4 py-2.5 text-sm font-semibold text-white">
          캐릭터 둘러보기
        </Link>
      )}
    </>
  );
}

/** 첫 대화로 권하는 캐릭터 한 장: 표지·명조 이름·대사 한 줄·'대화 시작하기'. 좁은 화면은 가로, 넓은 화면은 세 장이 나란히 세로로 선다 */
function StartCard({ c, primary }: { c: QuotedCard; primary: boolean }) {
  return (
    <Link
      href={`/character/${c.id}`}
      prefetch={false}
      className={cn("group flex h-full flex-col overflow-hidden rounded-2xl transition hover:shadow-md lg:rounded-[20px]", CARD)}
    >
      <div className="flex gap-3.5 p-3.5 lg:flex-col lg:gap-0 lg:p-0">
        <span className="block h-[104px] w-[78px] shrink-0 overflow-hidden rounded-xl bg-muted lg:h-44 lg:w-full lg:rounded-none">
          {c.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover object-top" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 lg:px-4 lg:pt-4">
          <p className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-serif text-lg font-bold">{c.name}</span>
            <Pairings pairing={c.pairing} />
            <Marks c={c} />
          </p>
          <p className={cn("line-clamp-2", c.quote ? "font-serif text-[15px] leading-snug tracking-tight" : "text-sm text-muted-foreground")}>
            {c.quote ? `“${c.quote}”` : publicText(c.description, c.name)}
          </p>
        </div>
      </div>
      <span
        className={cn(
          "mx-3.5 mb-3.5 mt-auto flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition lg:mx-4 lg:mb-4 lg:mt-4",
          primary ? "bg-brand text-white shadow-md shadow-primary/20" : "bg-accent text-accent-foreground group-hover:bg-accent/70",
        )}
      >
        <MessageCircle aria-hidden className="size-4" /> 대화 시작하기
      </span>
    </Link>
  );
}
