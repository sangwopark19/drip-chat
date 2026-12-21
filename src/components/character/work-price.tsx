import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { FREE_DAILY_LIMIT, POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { listChatModels } from "@/lib/queries/chats";
import { getSetting } from "@/lib/settings";

export async function WorkPrice({ recommended, bonusOnly, clubTier }: {
  recommended: string | null; bonusOnly: boolean; clubTier?: string;
}) {
  const [models, signup] = await Promise.all([
    listChatModels(clubTier),
    !clubTier && getSetting("signupBonusEnabled"),
  ]);
  const model = models.find(m => m.id === recommended) ?? models.find(m => m.isDefault) ?? models[0];
  return (
    <Link href="/pricing" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[13px] text-muted-foreground">
      {model && <span>새 대화 · {model.name} 기본 {model.cost ? `${model.cost}${POINT_NAME}/회` : `하루 ${FREE_DAILY_LIMIT}회 무료`}</span>}
      {signup && model?.cost ? (
        <span>가입 보너스로 약 {Math.floor(SIGNUP_BONUS / model.cost)}회 ({SIGNUP_BONUS_DAYS}일)</span>
      ) : null}
      <span className="inline-flex items-center font-medium text-primary">
        {bonusOnly ? "보너스" : "요금"}·추가 차감 안내<ChevronRight className="size-3.5" />
      </span>
    </Link>
  );
}
