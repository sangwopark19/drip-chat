import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CharacterChatSettings } from "@/db/schema";
import { FREE_DAILY_LIMIT, POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { chatOutputSettings, lengthPrice, multiplierLabel, thinkingPrice } from "@/lib/model-output";
import { listChatModels } from "@/lib/queries/chats";
import { getSetting } from "@/lib/settings";

type Priced = { recommended: string | null; settings: CharacterChatSettings | null; clubTier?: string };

/** 새 대화의 메시지 1회 값. 제작자가 긴 답변을 권장한 작품은 대화방과 같은 값이 보이게 그 몫까지 더한다 */
export async function workCost({ recommended, settings, clubTier }: Priced) {
  const models = await listChatModels(clubTier);
  const model = models.find(m => m.id === recommended) ?? models.find(m => m.isDefault) ?? models[0];
  const output = model && chatOutputSettings({ model, settings });
  const cost = model && output ? model.cost + lengthPrice(model, output.multiplier) + thinkingPrice(model, output.thinking) : 0;
  return { model, output, cost };
}

export async function WorkPrice({ bonusOnly, ...work }: Priced & { bonusOnly: boolean }) {
  const [{ model, output, cost }, signup] = await Promise.all([
    workCost(work),
    !work.clubTier && getSetting("signupBonusEnabled"),
  ]);
  return (
    <Link href="/pricing" className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[13px] text-muted-foreground">
      {model && <span>새 대화 · {model.name}{output && output.multiplier > 1 && ` 긴 답변 ${multiplierLabel(output.multiplier)}`} {cost ? `${cost}${POINT_NAME}/회` : `하루 ${FREE_DAILY_LIMIT}회 무료`}</span>}
      {signup && cost ? (
        <span>가입 보너스로 약 {Math.floor(SIGNUP_BONUS / cost)}회 ({SIGNUP_BONUS_DAYS}일)</span>
      ) : null}
      <span className="inline-flex items-center font-medium text-primary">
        {bonusOnly ? "보너스 사용 안내" : "답변이 길어져도 같은 값"}<ChevronRight className="size-3.5" />
      </span>
    </Link>
  );
}
