import { Brain } from "lucide-react";
import type { PublicModel } from "@/lib/ai/models";
import { lengthUnitCost } from "@/lib/chat/pricing";
import { POINT_NAME } from "@/lib/config";
import { TierBadge } from "./tier-badge";

/** 모델별 메시지 1회 차감 안내. lengthUnit: 답변 길이 추가 차감(넘친 본문 100자당)도 보여 준다 */
export function ModelCostTable({ models, lengthUnit = false }: { models: PublicModel[]; lengthUnit?: boolean }) {
  if (models.length === 0) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">사용 가능한 모델이 아직 없어요.</p>;
  }
  return (
    <div className="overflow-hidden rounded-2xl border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 text-left font-medium">모델</th>
            <th className="hidden px-4 py-2.5 text-left font-medium sm:table-cell">등급</th>
            <th className="px-4 py-2.5 text-right font-medium">메시지당</th>
            {lengthUnit && <th className="px-4 py-2.5 text-right font-medium">넘친 100자당</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {models.map((m) => (
            <tr key={m.id} className="transition-colors hover:bg-muted/30">
              <td className="px-4 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 font-medium">
                    {m.name}
                    {m.supportsReasoning && <Brain className="size-3.5 text-muted-foreground" aria-label="추론 지원" />}
                    {m.isDefault && <span className="rounded bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">기본</span>}
                    <TierBadge tier={m.tier} className="sm:hidden" />
                  </span>
                  {m.description && <span className="text-xs text-muted-foreground">{m.description}</span>}
                </div>
              </td>
              <td className="hidden px-4 py-3 sm:table-cell">
                <TierBadge tier={m.tier} />
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">
                {m.cost === 0 ? (
                  <span className="text-emerald-400">무료</span>
                ) : (
                  <>
                    {m.cost.toLocaleString()}
                    <span className="ml-0.5 text-xs font-normal text-muted-foreground">{POINT_NAME}</span>
                  </>
                )}
              </td>
              {lengthUnit && (
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">
                  {m.cost === 0 ? "—" : `+${lengthUnitCost(m.cost).toLocaleString()}${POINT_NAME}`}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
