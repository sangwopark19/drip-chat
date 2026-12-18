"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { CircleCheck, Crown } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { receiveEventReward } from "@/lib/actions/event-rewards";
import type { EventReward } from "@/lib/events";
import { cn } from "@/lib/utils";

/** guest: 로그인 전, open: 받을 수 있음, claimed: 받음, closed: 마감, upcoming: 아직 안 열림 */
export type RewardState = "guest" | "open" | "claimed" | "closed" | "upcoming";

const BOX = cn("flex scroll-mt-20 flex-col gap-4 rounded-2xl p-5 sm:p-6", CARD);
const PRIMARY = "bg-brand h-11 rounded-xl font-semibold text-white";

type Props = {
  slug: string;
  state: RewardState;
  title: string;
  amount: number;
  question: string;
  choices: EventReward["choices"];
  notes: EventReward["notes"];
  done: EventReward["done"];
  loginHref: string;
};

export function RewardCard(props: Props) {
  const [received, setReceived] = useState(false);
  const state = received ? "claimed" : props.state;
  return (
    <section id="reward" aria-label={props.title} className={BOX}>
      {state === "claimed" ? <Claimed done={props.done} /> : <Offer {...props} state={state} onReceived={() => setReceived(true)} />}
    </section>
  );
}

function Claimed({ done }: { done: EventReward["done"] }) {
  return (
    <>
      <p role="status" className="flex items-start gap-2.5 text-[15px] leading-relaxed">
        <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        {done.message}
      </p>
      <Button asChild className={PRIMARY}>
        <Link href={done.action.href}>{done.action.label}</Link>
      </Button>
      <Link href="/store?tab=history" className="text-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
        크라운 내역 보기
      </Link>
      {done.hint && <p className="text-[13px] leading-relaxed text-muted-foreground">{done.hint}</p>}
    </>
  );
}

function Offer({ slug, state, title, amount, question, choices, notes, loginHref, onReceived }: Props & { onReceived: () => void }) {
  const [choice, setChoice] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        <p className="flex items-center gap-1.5 text-2xl font-bold tabular-nums">
          <Crown aria-hidden className="size-5 text-primary" /> {amount.toLocaleString()}
          <span className="text-base font-semibold">크라운</span>
        </p>
      </div>
      <ul className="flex flex-col gap-1 text-[13px] leading-relaxed text-muted-foreground">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      {state === "upcoming" && <p className="text-sm font-medium">아직 신청을 받지 않아요.</p>}
      {state === "closed" && <p className="text-sm font-medium">신청이 마감됐어요.</p>}
      {state === "guest" && (
        <>
          <Button asChild className={PRIMARY}>
            <Link href={loginHref}>로그인하고 받기</Link>
          </Button>
          <p className="-mt-2 text-center text-[13px] text-muted-foreground">아직 계정이 없으면 가입하고 받을 수 있어요.</p>
        </>
      )}
      {state === "open" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!choice) return setMessage("받을 항목을 골라 주세요.");
            startTransition(async () => {
              const result = await receiveEventReward(slug, choice);
              if (!result.ok) return setMessage(result.error);
              setMessage("");
              onReceived();
            });
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 text-sm font-semibold">{question}</legend>
            {choices.map((c) => (
              <label
                key={c.value}
                className={cn(
                  "flex h-11 cursor-pointer items-center gap-3 rounded-xl border border-border/70 px-4 text-sm transition-colors",
                  choice === c.value && "border-primary bg-primary/[0.06] font-semibold",
                )}
              >
                <input type="radio" name="choice" value={c.value} checked={choice === c.value} onChange={() => setChoice(c.value)} className="accent-[var(--primary)]" />
                {c.label}
              </label>
            ))}
          </fieldset>
          <Button type="submit" disabled={pending || !choice} className={PRIMARY}>
            {amount.toLocaleString()}크라운 받기
          </Button>
        </form>
      )}
      <p role="status" aria-live="polite" className="-my-2 text-sm text-destructive">
        {message}
      </p>
    </>
  );
}
