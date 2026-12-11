import { Brain } from "lucide-react";
import type { PublicModel } from "@/lib/ai/models";
import { POINT_NAME } from "@/lib/config";
import { outputBaseTokens, outputTokenPrice, thinkingTokenPrice } from "@/lib/model-output";
import { cn } from "@/lib/utils";
import { TierBadge } from "./tier-badge";

/**
 * 모델별 메시지 1회 차감 안내. lengthUnit: 출력량 추가 차감(기본 출력 토큰을 넘은 100토큰당, 생각 지원 모델은 생각 100토큰당)도 보여 준다.
 * 표 대신 격자 줄로 그려, 휴대폰 폭에서도 모델 이름이 한 글자씩 꺾이지 않는다.
 * 등급 칸은 화면 폭이 아니라 표 자신의 폭(@container, 32rem 이상)으로 따로 세운다. 상점 데스크톱은 사이드바·지갑 칸 때문에
 * 화면이 넓어도 표가 좁을 수 있다(1024px에서 약 330px).
 */
export function ModelCostTable({ models, lengthUnit = false }: { models: PublicModel[]; lengthUnit?: boolean }) {
  if (models.length === 0) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">사용 가능한 모델이 아직 없어요.</p>;
  }
  const cols = lengthUnit ? "grid-cols-[minmax(0,1fr)_auto_auto] @lg:grid-cols-[minmax(0,1fr)_5.5rem_auto_auto]" : "grid-cols-[minmax(0,1fr)_auto] @lg:grid-cols-[minmax(0,1fr)_5.5rem_auto]";
  return (
    <div role="table" aria-label="모델별 기본 차감" className="@container overflow-hidden rounded-2xl border border-border/70 text-sm">
      <div role="row" className={cn("grid items-center gap-x-4 bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground", cols)}>
        <span role="columnheader">모델</span>
        <span role="columnheader" className="hidden @lg:block">
          등급
        </span>
        <span role="columnheader" className="text-right">
          메시지당
        </span>
        {lengthUnit && (
          <span role="columnheader" className="text-right">
            넘친 100토큰당
          </span>
        )}
      </div>
      <div role="rowgroup" className="divide-y divide-border/70">
        {models.map((m) => (
          <div key={m.id} role="row" className={cn("grid items-center gap-x-4 px-4 py-3 transition-colors hover:bg-muted/30", cols)}>
            <div role="cell" className="flex min-w-0 flex-col gap-0.5">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium">
                <span className="break-keep">{m.name}</span>
                {m.supportsReasoning && <Brain className="size-3.5 text-muted-foreground" aria-label="추론 지원" />}
                {m.isDefault && <span className="rounded bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">기본</span>}
                <TierBadge tier={m.tier} className="@lg:hidden" />
              </span>
              {m.description && <span className="text-xs text-muted-foreground">{m.description}</span>}
            </div>
            <div role="cell" className="hidden @lg:block">
              <TierBadge tier={m.tier} />
            </div>
            <div role="cell" className="whitespace-nowrap text-right font-semibold tabular-nums">
              {m.cost === 0 ? (
                <span className="text-emerald-400">무료</span>
              ) : (
                <>
                  {m.cost.toLocaleString()}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">{POINT_NAME}</span>
                </>
              )}
            </div>
            {lengthUnit && (
              <div role="cell" className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                {m.cost === 0 ? (
                  "—"
                ) : (
                  <div className="flex flex-col items-end gap-0.5">
                    <span>{`+${outputTokenPrice(m.cost).toLocaleString()}${POINT_NAME}`}</span>
                    <span className="text-[11px]">{`기본 ${outputBaseTokens(m.id).toLocaleString()}토큰`}</span>
                    {thinkingTokenPrice(m) > 0 && <span className="text-[11px]">{`생각 +${thinkingTokenPrice(m)}${POINT_NAME}`}</span>}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
