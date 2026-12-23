"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readSaju, readStar, readTarot, type FortuneOutcome } from "@/lib/actions/fortune";
import type { ActionResult } from "@/lib/actions/result";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import { TAROT_TOPICS, type FortuneView, type SajuInput } from "@/lib/fortune/shared";
import { cn } from "@/lib/utils";
import { Check, DateSelects, dateNumbers, dateReady, EMPTY_DATE, Field, Segments, TimeInput } from "./fields";
import { Speech } from "./speech";

export type StepProps = { today: string; onReady: (view: FortuneView, input?: SajuInput) => void; onLimit: () => void };

/** 서버 액션을 부르고 결과를 나눈다. 별자리가 바뀌는 무렵이면 onCusp */
function useReading({ onReady, onLimit }: StepProps) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function run(call: () => Promise<ActionResult<FortuneOutcome>>, input?: SajuInput, onCusp?: () => void) {
    setError("");
    start(async () => {
      const result = await call().catch(() => null);
      if (!result) return setError("연결이 끊겼어요. 다시 눌러 주세요.");
      if (!result.ok) return setError(result.error);
      if (result.data.status === "ready") return onReady(result.data.view, input);
      if (result.data.status === "limit") return onLimit();
      onCusp?.();
    });
  }
  return { error, pending, run, setError };
}

function Submit({ pending, disabled, error, children }: { pending: boolean; disabled?: boolean; error: string; children: string }) {
  return (
    <>
      {error && <p role="alert" className="text-sm text-[#ff9d92]">{error}</p>}
      <Button type="submit" size="lg" className="h-12 w-full rounded-xl text-base" disabled={pending || disabled}>
        {pending && <Loader2 className="animate-spin" />}
        {children}
      </Button>
    </>
  );
}

const GENDERS = [["female", "여자"], ["male", "남자"], ["", "선택 안 함"]] as const;

export function SajuForm(props: StepProps) {
  const { error, pending, run, setError } = useReading(props);
  const [date, setDate] = useState(EMPTY_DATE);
  const [calendar, setCalendar] = useState<SajuInput["calendar"]>("solar");
  const [leap, setLeap] = useState(false);
  const [time, setTime] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [gender, setGender] = useState<SajuInput["gender"]>("");
  function submit() {
    if (!dateReady(date)) return setError("생년월일을 골라 주세요.");
    if (!time && !unknown) return setError("태어난 시각을 넣거나 '몰라요'를 눌러 주세요.");
    const input = { ...dateNumbers(date), calendar, leap: calendar === "lunar" && leap, time: unknown ? null : time, gender };
    run(() => readSaju(input), input);
  }
  return (
    <form data-track-mask className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Speech character={FORTUNE_CHARACTERS.saju}>태어난 날을 알려 주시겠습니까? 시간을 아시면 더 깊이 읽어 드릴 수 있습니다.</Speech>
      <Field label="생년월일">
        <Segments label="달력" value={calendar} options={[["solar", "양력"], ["lunar", "음력"]]} onChange={setCalendar} />
        <DateSelects value={date} thisYear={Number(props.today.slice(0, 4))} onChange={setDate} />
        {calendar === "lunar" && <Check checked={leap} onChange={setLeap}>윤달이에요</Check>}
      </Field>
      <Field label="태어난 시각">
        <TimeInput value={time} disabled={unknown} onChange={setTime} />
        <Check checked={unknown} onChange={setUnknown}>몰라요</Check>
      </Field>
      <Field label="성별" note="대운의 방향에만 써요">
        <Segments label="성별" value={gender} options={GENDERS} onChange={setGender} />
      </Field>
      <Submit pending={pending} error={error}>풀이 보기</Submit>
      <p className="text-center text-xs text-muted-foreground">넣은 생년월일은 결과를 계산하는 데만 쓰고, 저장하지 않으면 남기지 않아요.</p>
    </form>
  );
}

export function StarForm(props: StepProps) {
  const { error, pending, run, setError } = useReading(props);
  const [date, setDate] = useState(EMPTY_DATE);
  const [time, setTime] = useState("");
  const [cusp, setCusp] = useState(false);
  function submit() {
    if (!dateReady(date)) return setError("생년월일을 골라 주세요.");
    run(() => readStar({ ...dateNumbers(date), time: cusp && time ? time : null }, cusp), undefined, () => setCusp(true));
  }
  return (
    <form data-track-mask className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Speech character={FORTUNE_CHARACTERS.star}>생일이 언제예요? 별이 그날 어디 있었는지 볼게요.</Speech>
      <Field label="생년월일" note="양력">
        <DateSelects value={date} thisYear={Number(props.today.slice(0, 4))} onChange={(next) => { setDate(next); setCusp(false); }} />
      </Field>
      {cusp && (
        <>
          <Speech character={FORTUNE_CHARACTERS.star}>어, 별자리가 바뀌는 무렵에 태어났네요. 태어난 시각을 알면 정확히 볼 수 있어요. 몰라도 괜찮아요.</Speech>
          <Field label="태어난 시각" note="선택"><TimeInput value={time} onChange={setTime} /></Field>
        </>
      )}
      <Submit pending={pending} error={error}>{cusp ? "이대로 보기" : "풀이 보기"}</Submit>
      <p className="text-center text-xs text-muted-foreground">넣은 생년월일은 결과를 계산하는 데만 쓰고 남기지 않아요.</p>
    </form>
  );
}

const POSITIONS = ["지금", "걸림돌", "조언"];

export function TarotSteps(props: StepProps) {
  const { error, pending, run } = useReading(props);
  const [topic, setTopic] = useState<string | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (i: number) => setPicked((now) => (now.includes(i) ? now.filter((x) => x !== i) : now.length < 3 ? [...now, i] : now));
  const character = FORTUNE_CHARACTERS.tarot;
  if (!topic)
    return (
      <>
        <Speech character={character}>세 장만 뽑겠습니다. 지금, 걸림돌, 그리고 조언. 어떤 일로 오셨습니까?</Speech>
        <div className="grid grid-cols-2 gap-2">
          {TAROT_TOPICS.map((t) => (
            <Button key={t.id} type="button" variant="outline" className="h-14 rounded-xl text-base" onClick={() => setTopic(t.id)}>{t.label}</Button>
          ))}
        </div>
      </>
    );
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); run(() => readTarot(topic)); }}>
      <Speech character={character}>마음 가는 대로 세 장 고르세요. 지금, 걸림돌, 조언 순서로 놓겠습니다.</Speech>
      <div className="grid grid-cols-6 gap-1.5">
        {Array.from({ length: 22 }, (_, i) => {
          const order = picked.indexOf(i);
          return (
            <button key={i} type="button" aria-pressed={order >= 0} aria-label={`${i + 1}번째 카드`} onClick={() => toggle(i)}
              className={cn("flex aspect-[2/3] items-center justify-center rounded-lg border border-primary bg-[repeating-linear-gradient(45deg,#1c1b3d_0_6px,#241f4d_6px_12px)] text-xs font-bold text-accent-foreground transition-transform motion-reduce:transition-none", order >= 0 && "-translate-y-1.5 ring-2 ring-ring")}>
              {order >= 0 && POSITIONS[order]}
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="text-center text-sm text-muted-foreground">{picked.length < 3 ? `${3 - picked.length}장 더 골라 주세요` : "세 장을 다 골랐어요"}</p>
      <Submit pending={pending} disabled={picked.length < 3} error={error}>카드 펼치기</Submit>
      <Button type="button" variant="ghost" onClick={() => { setTopic(null); setPicked([]); }}>고민 다시 고르기</Button>
    </form>
  );
}
