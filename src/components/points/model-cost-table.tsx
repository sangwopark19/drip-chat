import type { PublicModel } from "@/lib/ai/models";
import { maxMessageCost } from "@/lib/chat/pricing";
import { OUTPUT_MULTIPLIERS, POINT_NAME } from "@/lib/config";
import { lengthPrice, replyChars } from "@/lib/model-output";

/** 값이 다른 길이만 보여 준다. 1배보다 짧게 골라도 값은 1배와 같다 */
const LENGTHS = OUTPUT_MULTIPLIERS.filter((m) => m >= 1);

/**
 * 모델별 메시지 1회 값: 길이마다 실제로 나가는 총액(모델 + 길이)과, 모든 옵션을 켰을 때의 최대 금액.
 * 휴대폰에서도 가로로 밀지 않게 모델 이름을 한 줄로 올리고 그 아래에 길이별 값을 놓는다.
 */
export function ModelCostTable({ models }: { models: PublicModel[] }) {
  if (models.length === 0) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">사용 가능한 모델이 아직 없어요.</p>;
  }
  return (
    <table className="w-full table-fixed border-b text-center tabular-nums">
      <caption className="sr-only">모델과 답변 길이별 메시지 1회 {POINT_NAME}</caption>
      <thead className="border-y bg-muted/60 text-xs text-muted-foreground">
        <tr>
          {LENGTHS.map((m) => (
            <th key={m} scope="col" className="py-2 font-medium">
              {m === 1 ? "기본 1배" : `${m}배`}
            </th>
          ))}
        </tr>
      </thead>
      {models.map((model) => {
        const chars = replyChars(model.id);
        return (
          <tbody key={model.id} className="border-t first-of-type:border-t-0">
            <tr>
              <th scope="rowgroup" colSpan={LENGTHS.length} className="px-1.5 pt-3 text-left font-normal">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-semibold break-keep">
                    {model.name}
                    {model.isDefault && <span className="ml-1.5 text-xs text-primary">기본 모델</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {chars && `기본 답변 약 ${chars.toLocaleString("ko-KR")}자 · `}
                    {model.cost > 0 ? `최대 ${maxMessageCost(model).toLocaleString("ko-KR")}` : "무료"}
                  </span>
                </span>
              </th>
            </tr>
            <tr>
              {LENGTHS.map((m) => (
                <td key={m} className={m === 1 ? "pt-1 pb-3 text-base font-bold text-primary" : "pt-1 pb-3 text-sm"}>
                  {model.cost > 0 ? (model.cost + lengthPrice(model, m)).toLocaleString("ko-KR") : m === 1 ? "0" : "–"}
                </td>
              ))}
            </tr>
          </tbody>
        );
      })}
    </table>
  );
}
