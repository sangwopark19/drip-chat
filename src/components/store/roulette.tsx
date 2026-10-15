"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Disc3, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { spinRoulette } from "@/lib/actions/rewards";
import { POINT_NAME, ROULETTE_REWARDS } from "@/lib/config";
import { compactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const COUNT = ROULETTE_REWARDS.length;
const SEG = 360 / COUNT;
const R = 96;
const JACKPOT = Math.max(...ROULETTE_REWARDS.map((r) => r.amount));
const TOTAL_WEIGHT = ROULETTE_REWARDS.reduce((s, r) => s + r.weight, 0);

/** 위쪽(12시)에서 시계 방향으로 angle도 떨어진 원 위의 점 */
function polar(angle: number, radius: number) {
  const rad = ((angle - 90) * Math.PI) / 180;
  return [(100 + radius * Math.cos(rad)).toFixed(2), (100 + radius * Math.sin(rad)).toFixed(2)] as const;
}

/** i번째 칸이 12시 방향 바늘 아래 오도록 하는 회전각 */
function restAngle(index: number) {
  return 360 - (index + 0.5) * SEG;
}

type Phase = "idle" | "spinning" | "done";

export function Roulette({ spunToday, todayReward }: { spunToday: boolean; todayReward: number | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<Phase>(spunToday ? "done" : "idle");
  const [result, setResult] = useState<number | null>(todayReward);
  const [rotation, setRotation] = useState(() => {
    const index = ROULETTE_REWARDS.findIndex((r) => r.amount === todayReward);
    return spunToday && index >= 0 ? restAngle(index) : 0;
  });
  const [duration, setDuration] = useState(4.5);

  function onSpin() {
    startTransition(async () => {
      const res = await spinRoulette();
      if (!res.ok) {
        toast.error(res.error);
        router.refresh();
        return;
      }
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // 칸 안에서 조금씩 다른 곳에 멈추게 한다.
      const jitter = (Math.random() - 0.5) * SEG * 0.6;
      setDuration(reduced ? 0.6 : 4.5);
      setRotation((current) => current - (current % 360) + 360 * (reduced ? 1 : 6) + restAngle(res.data.index) + jitter);
      setResult(res.data.amount);
      setPhase("spinning");
    });
  }

  function onSpinEnd() {
    if (phase !== "spinning") return;
    setPhase("done");
    if (result !== null) toast.success(`축하해요! ${result.toLocaleString()}${POINT_NAME}에 당첨됐어요`);
    router.refresh();
  }

  // 다른 탭에서 이미 돌렸다면 새로고침된 서버 값으로 결과를 보여 준다.
  const done = phase === "done" || (phase === "idle" && spunToday);
  const shown = result ?? todayReward;

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative size-60 sm:size-64">
        {/* 바늘 */}
        <div aria-hidden className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1">
          <div className="size-0 border-x-[11px] border-t-[18px] border-x-transparent border-t-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
        </div>
        <div className="bg-brand size-full rounded-full p-1.5 shadow-xl shadow-primary/20">
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-label={done && shown !== null ? `룰렛 결과 ${shown}${POINT_NAME}` : "룰렛"}
            className="size-full rounded-full bg-card"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: phase === "spinning" ? `transform ${duration}s cubic-bezier(0.12, 0.8, 0.18, 1)` : "none",
            }}
            onTransitionEnd={onSpinEnd}
          >
            {ROULETTE_REWARDS.map((r, i) => {
              const [x0, y0] = polar(i * SEG, R);
              const [x1, y1] = polar((i + 1) * SEG, R);
              const mid = (i + 0.5) * SEG;
              const [tx, ty] = polar(mid, 64);
              const jackpot = r.amount === JACKPOT;
              return (
                <g key={r.amount}>
                  <path
                    d={`M100 100 L${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1} Z`}
                    className={cn(
                      "stroke-card stroke-[1.5]",
                      jackpot ? "fill-amber-400/45" : i % 2 === 0 ? "fill-primary/35" : "fill-primary/12",
                    )}
                  />
                  <text
                    x={tx}
                    y={ty}
                    transform={`rotate(${mid.toFixed(2)} ${tx} ${ty})`}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className={cn("text-[15px] font-extrabold", jackpot ? "fill-amber-200" : "fill-foreground")}
                  >
                    {compactNumber(r.amount)}
                  </text>
                </g>
              );
            })}
            <circle cx="100" cy="100" r="20" className="fill-card stroke-primary/60 stroke-2" />
          </svg>
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Disc3 className={cn("size-6 text-primary", phase === "spinning" && "animate-spin")} />
        </div>
      </div>

      <div aria-live="polite" className="flex min-h-10 flex-col items-center gap-1 text-center">
        {done && shown !== null ? (
          <>
            <p className="text-sm font-semibold">
              오늘의 결과 <span className="text-brand text-lg font-extrabold tabular-nums">{shown.toLocaleString()}</span>
              {POINT_NAME}
            </p>
            <p className="text-xs text-muted-foreground">내일 다시 도전해 보세요.</p>
          </>
        ) : (
          <Button
            type="button"
            onClick={onSpin}
            disabled={pending || phase === "spinning"}
            className="bg-brand h-10 rounded-xl px-6 font-semibold text-white"
          >
            {pending || phase === "spinning" ? <Loader2 className="animate-spin" /> : <Disc3 />}
            {phase === "spinning" ? "돌아가는 중…" : "룰렛 돌리기"}
          </Button>
        )}
      </div>

      <details className="group w-full max-w-sm rounded-xl border border-border/70 bg-muted/20 text-xs">
        <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
          당첨 확률 보기
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-border/70 px-3 py-2 tabular-nums">
          {ROULETTE_REWARDS.map((r) => (
            <li key={r.amount} className="flex justify-between gap-2">
              <span>
                {r.amount.toLocaleString()}
                {POINT_NAME}
              </span>
              <span className="text-muted-foreground">{((r.weight / TOTAL_WEIGHT) * 100).toFixed(1)}%</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
