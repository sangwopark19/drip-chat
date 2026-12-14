import { ChevronDown, Infinity as InfinityIcon } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { ModelCostTable } from "@/components/points/model-cost-table";
import type { PublicModel } from "@/lib/ai/models";
import { autoImageCost } from "@/lib/chat/pricing";
import {
  AUTO_IMAGE_DISCOUNT,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  LOREBOOK_MAX_LIMIT,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_MAX,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_MULTIPLIERS,
  OUTPUT_TOKEN_RATE,
  OUTPUT_TOKEN_UNIT,
  POINT_NAME,
  THINKING_BASE_TOKENS,
  THINKING_TOKEN_RATE,
  TRUNCATED_REFUND_CHARS,
  TTS_COST_PER_100,
  USER_NOTE_EXTEND_COST,
  USER_NOTE_EXTENDED_MAX,
  USER_NOTE_MAX,
} from "@/lib/config";
import { PASS_KIND_INFO } from "@/lib/passes";
import { cn } from "@/lib/utils";

type Row = { name: string; hint?: string; cost: string };

/**
 * 차감 안내: 모델별 기본 차감(기본 출력 토큰을 넘은 100토큰당 출력량 추가 차감) + 부가 기능 추가 차감 + 무제한 이용권 적용 범위.
 * sceneEditCost: 대화 장면 이미지를 캐릭터 그림 참조 편집으로 그릴 때의 정가 (참조 편집을 끄면 null)
 * imagePrices: AI 이미지 생성 방식별 장당 가격 (일반 생성 모델이 없으면 normal은 null)
 */
export function CostGuide({
  models,
  imagePrices,
  sceneEditCost,
}: {
  models: PublicModel[];
  imagePrices: { pro: number; normal: number | null };
  sceneEditCost: number | null;
}) {
  const p = POINT_NAME;
  const multipliers = OUTPUT_MULTIPLIERS.map((m) => `${m}x`).join("·");
  const chatRows: Row[] = [
    {
      name: "출력량",
      hint: `${multipliers} · 모델 기본 출력 토큰(1x)을 넘은 출력`,
      cost: `${OUTPUT_TOKEN_UNIT}토큰당 모델 가격의 ${Math.round(OUTPUT_TOKEN_RATE * 100)}%`,
    },
    {
      name: "생각 (보통·깊음)",
      hint: `생각을 지원하는 모델 · ${THINKING_BASE_TOKENS}토큰을 넘은 추론`,
      cost: `${OUTPUT_TOKEN_UNIT}토큰당 모델 가격의 ${Math.round(THINKING_TOKEN_RATE * 100)}%`,
    },
    {
      name: "유저노트 확장",
      hint: `${USER_NOTE_MAX.toLocaleString()}자 → ${USER_NOTE_EXTENDED_MAX.toLocaleString()}자`,
      cost: `+${USER_NOTE_EXTEND_COST}${p}`,
    },
    {
      name: "세부기억 조각 늘리기",
      hint: `${PASS_KIND_INFO.memory_plus.label} 필요 · ${MEMORY_CHUNKS_BASE}조각까지 무료, 최대 ${MEMORY_CHUNKS_MAX}조각`,
      cost: `5조각마다 +${MEMORY_CHUNKS_STEP_COST}${p}`,
    },
    {
      name: "로어북 추가 적용",
      hint: `${LOREBOOK_FREE_ENTRIES}개까지 무료, 최대 ${LOREBOOK_MAX_LIMIT}개`,
      cost: `초과 1개당 +${LOREBOOK_EXTRA_COST}${p}`,
    },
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

  // 상품을 먼저 보이도록 접어 두고, 제목 줄을 누르면 펼친다(결제 유의사항과 같은 방식). 안의 문장은 그대로다.
  return (
    <details className={cn("group scroll-mt-20 rounded-3xl", CARD)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-3xl p-4 sm:p-6 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="font-serif text-base font-bold tracking-tight lg:text-lg">차감 안내</span>
          <span className="text-[13px] text-muted-foreground">모델별 메시지당 {p}과 옵션 추가 차감</span>
        </span>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-5 border-t border-border/60 px-4 pb-5 pt-4 sm:px-6 sm:pb-6">
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          캐릭터가 답변할 때마다 모델별 기본 {p}에 켜 둔 옵션의 추가 {p}을 더해 차감하고, 기본 출력량을 넘은 답변은 끝난 뒤 실제 토큰 수로 더 받아요. 답변
          생성에 실패하면 자동으로 돌려드려요.
        </p>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">모델별 기본 차감</h3>
          <ModelCostTable models={models} lengthUnit />
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">대화 옵션 추가 차감 (메시지당)</h3>
          <CostRows rows={chatRows} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            출력량 추가 차감은 답변이 끝난 뒤 실제 출력 토큰 수로 받아요. 기본 차감에 모델 기본 출력 토큰(1x, 모델표의 &apos;기본&apos;)이
            들어 있고, 출력량을 높여 넘친 {OUTPUT_TOKEN_UNIT}토큰마다 모델 가격의 {Math.round(OUTPUT_TOKEN_RATE * 100)}%(최소 1{p})를 더해요. 생각을
            &apos;보통&apos;·&apos;깊음&apos;으로 높이면 {THINKING_BASE_TOKENS}토큰을 넘은 추론 {OUTPUT_TOKEN_UNIT}토큰마다 모델 가격의{" "}
            {Math.round(THINKING_TOKEN_RATE * 100)}%를 더해요(Claude·GPT·Gemini 3.8 Flash·Gemini 4는 생각 미지원). 출력 상한·제한 시간에 끊긴 답변은 추가 차감이 없고,
            본문이 {TRUNCATED_REFUND_CHARS.toLocaleString()}자보다 짧으면 기본 차감도 돌려드려요.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">음성·이미지</h3>
          <CostRows rows={mediaRows} />
          <p className="text-xs text-muted-foreground">
            AI 이미지와 대화 장면 이미지는 충전한 {p}으로만 만들 수 있어요(출석·이벤트·충전 보너스 등 보너스 {p} 제외). 대화 장면 이미지를
            자동으로 만들면 {Math.round(AUTO_IMAGE_DISCOUNT * 100)}% 할인된 {p}이 차감돼요.
          </p>
        </div>

        <div className="flex gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
          <InfinityIcon className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
            <p className="text-sm font-semibold text-foreground">{PASS_KIND_INFO.unlimited.label} 적용 범위</p>
            <p>이용 기간 동안 스탠다드 등급 모델의 기본 차감이 0{p}이 돼요.</p>
            <p>
              프리미엄 모델, 대화 옵션 추가 차감(출력량·생각·유저노트 확장·세부기억·로어북), 음성 듣기, AI 이미지는 이용권과 상관없이
              차감돼요.
            </p>
          </div>
        </div>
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
