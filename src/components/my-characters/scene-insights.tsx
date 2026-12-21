import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getCharacter } from "@/lib/queries/characters";
import { sceneInsights } from "@/lib/queries/scene-insights";
import { shareScenes } from "@/lib/queries/scene-share";
import { isPublicWork } from "@/lib/public-work";
import { getCurrentUser } from "@/lib/session";

const columns = {
  arrivals: "첫 방문 브라우저", shares: "공유·복사", newcomers: "신규 가입", joinedActive: "가입 후 새 답변",
  active: "새 답변", five: "한 방 5회", returning: "다음 날 같은 방", charged: "방에서 실충전", paid: "유료 사용",
};

export async function SceneInsights({ id }: { id: string }) {
  const [work, me] = await Promise.all([getCharacter(id), getCurrentUser()]);
  if (!me || !work || me.id !== work.creatorId || !isPublicWork(work)) return null;
  const { rows, from, until } = await sceneInsights(id, me.id, shareScenes(work));
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 text-sm sm:p-6" data-track-mask>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">어떤 장면에서 다시 대화했나요?</h2>
        <Link className="inline-flex min-h-10 items-center text-primary" href={`/character/${id}`}>작품에서 공유하기 <ArrowUpRight className="size-4" /></Link>
      </div>
      <p className="text-xs text-muted-foreground">{from} ~ {until} · 한국 시각, 매주 월요일에 지난 4주를 집계해요.</p>
      {rows.length ? rows.map((row, index) => (
        <div key={index + row.label} className="space-y-2">
          <h3 className="font-semibold">{row.label}</h3>
          <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-4 sm:grid-cols-3">
            {Object.entries(columns).map(([key, title]) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{title}</dt>
                <dd className="font-semibold tabular-nums">{row[key as keyof typeof columns]}</dd>
              </div>
            ))}
          </dl>
        </div>
      )) : <p className="rounded-xl bg-muted/50 p-4">작품으로 들어온 브라우저가 10개 이상 모이면 독자 흐름을 구간으로 보여 드려요.</p>}
      <details className="leading-relaxed text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground">집계와 개인정보 보호 기준</summary>
        <div className="mt-2 space-y-2 text-xs">
          <p>분석이 켜진 방문 중 작품으로 들어온 브라우저와 공유 또는 복사 횟수를 세요. 실제 게시 여부는 알 수 없어요. 장면은 공유 링크의 첫 설정이고, 독자가 다른 설정으로 바꿀 수도 있어요.</p>
          <p>나머지 값은 같은 기간에 로그인으로 연결된 계정 수예요. 첫 작품 유입 후 24시간 안에 가입한 계정과 그중 직접 새 답변을 받은 계정을 따로 세요. 전체 새 답변에는 기존 회원도 포함돼요. 5회와 다음 날은 첫 새 답변이 나온 방 기준이에요. 마지막 날의 다음 날은 포함되지 않아요.</p>
          <p>이 작품의 방에서 시작한 실제 단건 충전과 이 작품에서 유료분을 쓴 대화를 따로 세요. 테스트와 전액 환불 결제, 본인과 내부 계정은 제외해요. 일반 상점 충전은 방 충전에 포함되지 않아요.</p>
          <p>장면별 표본이 작으면 전체만 보여 드려요. 숫자는 5 단위로 묶고, 0을 포함해 적거나 개인을 짐작할 수 있는 값은 — 로 표시해요. 브라우저 전환, 기록 삭제, 측정 도입 전 대화로 누락될 수 있어요.</p>
        </div>
      </details>
    </section>
  );
}
