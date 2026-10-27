import { Infinity as InfinityIcon } from "lucide-react";
import { ModelCostTable } from "@/components/points/model-cost-table";
import type { PublicModel } from "@/lib/ai/models";
import { autoImageCost } from "@/lib/chat/pricing";
import {
  AUTO_IMAGE_DISCOUNT,
  LENGTH_INCLUDED_CHARS,
  LENGTH_UNIT_CHARS,
  LENGTH_UNIT_RATE,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  LOREBOOK_MAX_LIMIT,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_MAX,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_LEVELS,
  POINT_NAME,
  TRUNCATED_REFUND_CHARS,
  TTS_COST_PER_100,
  USER_NOTE_EXTEND_COST,
  USER_NOTE_EXTENDED_MAX,
  USER_NOTE_MAX,
} from "@/lib/config";
import type { PublicImageModel } from "@/lib/images";
import { PASS_KIND_INFO } from "@/lib/passes";
import { StoreSection } from "./section";

type Row = { name: string; hint?: string; cost: string };

/**
 * 차감 안내: 모델별 기본 차감(넘친 본문 100자당 답변 길이 추가 차감) + 부가 기능 추가 차감 + 무제한 이용권 적용 범위.
 * sceneEditCost: 대화 장면 이미지를 캐릭터 그림 참조 편집으로 그릴 때의 정가 (참조 편집을 끄면 null)
 */
export function CostGuide({
  models,
  imageModels,
  sceneEditCost,
}: {
  models: PublicModel[];
  imageModels: PublicImageModel[];
  sceneEditCost: number | null;
}) {
  const p = POINT_NAME;
  const included = LENGTH_INCLUDED_CHARS.toLocaleString();
  const chatRows: Row[] = [
    ...OUTPUT_LEVELS.map((l) =>
      l.billedChars > LENGTH_INCLUDED_CHARS
        ? {
            name: `답변 길이 · ${l.label}`,
            hint: `${l.hint} · ${included}자 넘은 본문을 ${l.billedChars.toLocaleString()}자까지 셈`,
            cost: `${LENGTH_UNIT_CHARS}자당 모델 가격의 ${LENGTH_UNIT_RATE * 100}%`,
          }
        : { name: `답변 길이 · ${l.label}`, hint: `${l.hint} · 길게 나와도 기본만`, cost: "추가 없음" },
    ),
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
    { name: "음성 듣기", hint: "같은 답변을 다시 들으면 무료", cost: `100자당 ${TTS_COST_PER_100}${p}` },
    ...(sceneEditCost !== null
      ? [
          {
            name: "대화 장면 이미지",
            hint: `캐릭터 그림을 참고해 그릴 때 · 자동 생성 장당 ${autoImageCost(sceneEditCost).toLocaleString()}${p}`,
            cost: `장당 ${sceneEditCost.toLocaleString()}${p}`,
          },
        ]
      : []),
    ...imageModels.map((m) => ({ name: `AI 이미지 · ${m.name}`, hint: m.description || undefined, cost: `장당 ${m.cost.toLocaleString()}${p}` })),
  ];

  return (
    <StoreSection
      title="차감 안내"
      description={`캐릭터가 답변할 때마다 모델별 기본 ${p}에 켜 둔 옵션의 추가 ${p}을 더해 차감하고, 긴 답변은 끝난 뒤 실제 글자 수로 더 받아요. 답변 생성에 실패하면 자동으로 돌려드려요.`}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">모델별 기본 차감</h3>
          <ModelCostTable models={models} lengthUnit />
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">대화 옵션 추가 차감 (메시지당)</h3>
          <CostRows rows={chatRows} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            답변 길이 추가 차감은 답변이 끝난 뒤 실제 본문 글자 수(상태 태그 제외, 공백 포함)로 받아요. 기본 차감에 본문 {included}자가 들어
            있고, &apos;길게&apos;·&apos;아주 길게&apos;에서 넘친 {LENGTH_UNIT_CHARS}자마다 모델 가격의 {LENGTH_UNIT_RATE * 100}%(최소 1{p})를
            더해요. 출력 상한·제한 시간에 끊긴 답변은 추가 차감이 없고, 본문이 {TRUNCATED_REFUND_CHARS.toLocaleString()}자보다 짧으면 기본
            차감도 돌려드려요. 무료 모델에는 붙지 않아요. 답변 분량은 유저노트·캐릭터 설정보다 답변 길이 설정을 따르니, 더 긴 답변은
            &apos;길게&apos;·&apos;아주 길게&apos;를 골라 주세요.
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
              프리미엄 모델, 대화 옵션 추가 차감(답변 길이·유저노트 확장·세부기억·로어북), 음성 듣기, AI 이미지는 이용권과 상관없이
              차감돼요.
            </p>
          </div>
        </div>
      </div>
    </StoreSection>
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
