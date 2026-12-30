import { ChevronDown } from "lucide-react";
import { ModelCostTable } from "@/components/points/model-cost-table";
import type { PublicModel } from "@/lib/ai/models";
import { autoImageCost } from "@/lib/chat/pricing";
import {
  AUTO_IMAGE_DISCOUNT,
  LOREBOOK_MAX_LIMIT,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_MAX,
  MEMORY_CHUNKS_STEP_COST,
  POINT_NAME,
  THINKING_PRICE_PERCENT,
  TRUNCATED_REFUND_CHARS,
  TTS_COST_PER_100,
  USER_NOTE_EXTEND_COST,
  USER_NOTE_EXTENDED_MAX,
  USER_NOTE_MAX,
} from "@/lib/config";
import { lengthNote, thinkingSupported } from "@/lib/model-output";

type Row = { name: string; hint?: string; cost: string };
type Props = {
  models: PublicModel[];
  /** AI 이미지 생성 방식별 장당 가격 (일반 생성 모델이 없으면 normal은 null) */
  imagePrices: { pro: number; normal: number | null };
  /** 대화 장면 이미지를 캐릭터 그림 참조 편집으로 그릴 때의 정가 (참조 편집을 끄면 null) */
  sceneEditCost: number | null;
};

/** 모델별 1회 값 표와 읽는 법 (상점·요금 안내 공용) */
export function ModelPrices({ models }: Pick<Props, "models">) {
  return (
    <div className="flex flex-col gap-2 break-keep">
      <ModelCostTable models={models} />
      <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
        <li>
          표의 숫자는 메시지 1회에 나가는 {POINT_NAME}이에요. 1배보다 짧게 골라도 1배와 같은 값이고, 답변이 고른 길이를 넘어도 더 받지 않아요.
        </li>
        <li>
          최대는 답변 길이 4배에 유저노트 확장과 세부기억 {MEMORY_CHUNKS_MAX}조각까지 모두 켰을 때 한 번에 나가는 값이에요. 장면 이미지와 음성은
          따로예요.
        </li>
        <li>글자 수는 공백을 포함한 어림값이에요. 작품과 대화에 따라 달라지고, Claude는 배율을 높여도 그만큼 길어지지 않는 편이라 더 적게 붙여요.{models.map((m) => lengthNote(m)).filter(Boolean).map((note) => ` ${note}`)}</li>
        <li>작품마다 제작자가 권장한 답변 길이로 시작해요. 보내기 전에 입력창 위에서 1회 값을 보고 채팅 설정에서 바꿀 수 있어요.</li>
      </ul>
    </div>
  );
}

/** 선택 옵션과 음성·이미지 값 (상점·요금 안내 공용) */
export function OptionPrices({ models, imagePrices, sceneEditCost }: Props) {
  const p = POINT_NAME;
  const chatRows: Row[] = [
    {
      name: "유저노트 확장",
      hint: `${USER_NOTE_MAX.toLocaleString()}자 → ${USER_NOTE_EXTENDED_MAX.toLocaleString()}자`,
      cost: `+${USER_NOTE_EXTEND_COST}${p}`,
    },
    {
      name: "세부기억 추가",
      hint: `메모리+ 이용권에 ${MEMORY_CHUNKS_BASE}조각 포함, 최대 ${MEMORY_CHUNKS_MAX}조각`,
      cost: `5조각마다 +${MEMORY_CHUNKS_STEP_COST}${p}`,
    },
    ...(models.some(thinkingSupported)
      ? [
          {
            name: "생각 (보통·깊음)",
            hint: "생각 단계를 고를 수 있는 모델만",
            cost: `모델 값의 ${THINKING_PRICE_PERCENT.mid}%·${THINKING_PRICE_PERCENT.high}%`,
          },
        ]
      : []),
    { name: "로어북", hint: `최대 ${LOREBOOK_MAX_LIMIT}개까지 몇 개를 적용해도 같아요`, cost: "무료" },
  ];
  const mediaRows: Row[] = [
    { name: "음성 듣기", hint: "같은 답변·모델·목소리로 다시 들으면 무료", cost: `100자당 ${TTS_COST_PER_100}${p}` },
    ...(sceneEditCost !== null
      ? [
          {
            name: "대화 장면 이미지",
            hint: `캐릭터 그림을 참고해 그릴 때 · 자동 생성 장당 ${autoImageCost(sceneEditCost).toLocaleString()}${p}`,
            cost: `장당 ${sceneEditCost.toLocaleString()}${p}`,
          },
        ]
      : []),
    { name: "AI 이미지 · 프로 생성", hint: "프롬프트·스타일·레퍼런스 이미지로 생성", cost: `장당 ${imagePrices.pro.toLocaleString()}${p}` },
    ...(imagePrices.normal !== null
      ? [{ name: "AI 이미지 · 일반 생성", hint: "키워드로 생성", cost: `장당 ${imagePrices.normal.toLocaleString()}${p}` }]
      : []),
  ];
  return (
    <>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">켰을 때만 붙는 값 (메시지 1회)</h3>
        <CostRows rows={chatRows} />
        <p className="text-xs leading-relaxed break-keep text-muted-foreground">
          답변을 만들지 못하면 모두 돌려드려요. 출력 상한이나 제한 시간에 걸려 {TRUNCATED_REFUND_CHARS.toLocaleString()}자보다 짧게 끊긴 답변도 모두
          돌려드리고, 그보다 길게 끊긴 답변은 긴 답변·생각에 붙은 값을 돌려드려요.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">음성·이미지</h3>
        <CostRows rows={mediaRows} />
        <p className="text-xs leading-relaxed break-keep text-muted-foreground">
          AI 이미지와 대화 장면 이미지는 충전한 {p}으로만 만들 수 있어요(출석·이벤트·충전 보너스 등 보너스 {p} 제외). 대화 장면 이미지를
          자동으로 만들면 {Math.round(AUTO_IMAGE_DISCOUNT * 100)}% 할인된 {p}이 차감돼요.
        </p>
      </div>
    </>
  );
}

/** 상점의 차감 안내. 상품을 먼저 보이도록 접어 두고, 제목 줄을 누르면 펼친다(결제 유의사항과 같은 방식). */
export function CostGuide(props: Props) {
  return (
    <details className="group min-w-0 scroll-mt-20 rounded-card border bg-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 text-body font-semibold [&::-webkit-details-marker]:hidden">
        모델별 1회 값
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-5 border-t border-border/60 px-4 pb-5 pt-4 sm:px-6 sm:pb-6">
        <p className="text-[13px] leading-relaxed break-keep text-muted-foreground">
          메시지를 보낼 때 정해진 값만 한 번 나가요. 답변이 길어져도 더 받지 않아요.
        </p>
        <ModelPrices models={props.models} />
        <OptionPrices {...props} />
      </div>
    </details>
  );
}

function CostRows({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/70">
      {rows.map((row) => (
        <li key={row.name} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{row.name}</span>
            {row.hint && <span className="text-xs text-muted-foreground">{row.hint}</span>}
          </span>
          <span className="shrink-0 text-right font-semibold tabular-nums">{row.cost}</span>
        </li>
      ))}
    </ul>
  );
}
