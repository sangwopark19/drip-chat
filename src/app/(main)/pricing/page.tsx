import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { giftTitle } from "@/components/store/charge-preview";
import { CostGuide } from "@/components/store/cost-guide";
import { formatDateTime } from "@/components/store/format";
import { Button } from "@/components/ui/button";
import { sceneEditModels } from "@/lib/chat/scene-image";
import { BONUS_TOTAL_CAP, CHARGE_PRODUCTS, MEMORY_CHUNKS_BASE, MEMORY_CHUNKS_STEP_COST, POINT_NAME, SIGNUP_BONUS, SIGNUP_BONUS_DAYS } from "@/lib/config";
import { chargeQuote } from "@/lib/charge-quote";
import { pendingChargeGift, publicChargeGift } from "@/lib/coupon-gifts";
import { imageTierPrices } from "@/lib/images";
import { PASS_PRODUCTS } from "@/lib/passes";
import { expectedStepUp, paymentProviderFor } from "@/lib/payments";
import { kstDay } from "@/lib/points";
import { PUBLIC_ORIGIN } from "@/lib/public-work";
import { listChatModels } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";
import { stepUpRateFor } from "@/lib/rewards-config";
import { getSetting, rewardSettings } from "@/lib/settings";
import { TOSS_CHARGE_LIMIT } from "@/lib/toss-review";
import { PriceComparison } from "./price-comparison";

const url = PUBLIC_ORIGIN + "/pricing";
const title = "요금 안내 · 모델별 대화 횟수와 크라운";
const description = "웹 단건 충전 금액별 예상 대화 횟수와 보너스, 메모리북과 세부기억, 선택 기능의 추가 요금을 확인하세요.";
export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, siteName: "아른", images: [PUBLIC_ORIGIN + "/opengraph-image"], type: "website", locale: "ko_KR" },
};

export default function PricingPage() {
  return (
    <article className="mx-auto w-full max-w-3xl space-y-6 px-5 py-8 text-sm leading-relaxed sm:py-12">
      <header>
        <p className="font-semibold text-primary">웹 단건 충전</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">얼마나 대화할 수 있나요?</h1>
        <p className="mt-2 text-muted-foreground">금액을 고르면 모델마다 받을 수 있는 기본 답변 수를 비교할 수 있어요.</p>
      </header>
      <Suspense fallback={<p role="status">현재 요금을 불러오고 있어요.</p>}>
        <CurrentPrices />
      </Suspense>
    </article>
  );
}

async function CurrentPrices() {
  await connection();
  const viewer = await getCurrentUser();
  const provider = paymentProviderFor(viewer);
  const now = new Date();
  const [models, imagePrices, editModels, editCost, signup, available, registered, rewards, rate] = await Promise.all([
    listChatModels(viewer?.clubTier), imageTierPrices(), sceneEditModels(), getSetting("chatImageEditCost"),
    getSetting("signupBonusEnabled"), publicChargeGift(now, viewer?.id),
    viewer ? pendingChargeGift(viewer.id, now) : null, rewardSettings(),
    viewer ? expectedStepUp(viewer.id, provider) : null,
  ]);
  const gift = registered ?? available;
  const stepUp = rate ?? stepUpRateFor(1, rewards.stepUpRates);
  const products = CHARGE_PRODUCTS.filter(p => provider !== "toss" || p.price < TOSS_CHARGE_LIMIT);
  const memory = PASS_PRODUCTS.find(p => p.onSale && p.kind === "memory_plus");
  return (
    <>
      <PriceComparison
        key={registered ? "registered" : "standard"}
        registered={!!registered}
        expires={gift?.endsAt?.getTime()}
        products={products.map(product => ({
          price: product.price, amount: product.amount, bonus: product.bonus,
          step: chargeQuote(product, null, stepUp).step, gift: gift ? chargeQuote(product, gift, 0).present : null,
        }))}
        models={models.map(({ id, name, cost, isDefault }) => ({ id, name, cost, isDefault }))}
        signup={signup ? SIGNUP_BONUS : 0}
      />
      <div className="space-y-2 break-keep text-muted-foreground">
        <p>잔액 0 기준으로 계산했어요. 보너스를 먼저 쓰며, 비상업 작품에는 보너스만 쓸 수 있어요. 출력량·생각·기억 설정이나 이미지에 따라 실제 횟수는 줄어들 수 있어요.</p>
        <p>웹 충전분은 {paidPointValidity(kstDay()).long} 쓸 수 있어요. 연장을 신청할 수 있고, 상품 보너스는 기한이 없어요. 앱 상품과 결제 조건은 다를 수 있어요.</p>
        {signup && <p>신규 가입 보너스는 계정당 한 번 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}을 드려요. 받은 날부터 {SIGNUP_BONUS_DAYS}일 동안 쓸 수 있어요.</p>}
        {rewards.stepUpRates.length > 0 && (
          <p>이달 누적 충전 횟수별 추가 보너스는 {rewards.stepUpRates.map(r => `${r.nth}회부터 ${r.rate}%`).join(", ")}예요.
            상품 보너스와 합쳐 충전 금액의 {Math.round(BONUS_TOTAL_CAP * 100)}%까지 받을 수 있어요. 실제 지급 단계는 결제할 때 정해져요.</p>
        )}
        {provider === "toss" && <p>이 계정의 하루 충전 합계는 한국 시각 기준 {TOSS_CHARGE_LIMIT.toLocaleString("ko-KR")}원 미만이에요.</p>}
      </div>
      {gift && (
        <aside className="space-y-1 rounded-2xl bg-primary/5 p-4">
          <h2 className="font-semibold text-primary">{giftTitle(gift)}</h2>
          <p>{registered ? "받아 둔 쿠폰이에요. 결제할 때 이번에 쓸지 고를 수 있어요." : "이메일 인증을 마친 계정에서 한 번 받을 수 있어요."} {gift.endsAt && `${formatDateTime(new Date(gift.endsAt.getTime() - 1))}(한국 시각)까지 `}
            원하는 충전 한 번에 쓰면 상품·누적 보너스 대신 충전한 만큼 한 번 더 받아요{gift.maxBonus !== null && ` (최대 ${gift.maxBonus.toLocaleString("ko-KR")}${POINT_NAME})`}. 선물은 {gift.bonusDays}일 동안 쓸 수 있어요.</p>
          {!registered && <Link href="/events/christmas-gift" className="inline-flex min-h-10 items-center gap-1 font-medium text-primary">쿠폰 받기 <ArrowRight className="size-4" /></Link>}
        </aside>
      )}
      <section className="space-y-2">
        <h2 className="text-xl font-bold">기억과 추가 요금</h2>
        <p>메모리북에서 대화 요약을 보고 수정할 수 있어요. AI가 과거 내용을 다르게 기억할 수 있으니 중요한 설정은 유저노트에 적어 두세요.</p>
        {memory && <p>{memory.name} 이용권({memory.price.toLocaleString("ko-KR")}원)은 오래된 대화에서 관련 요약을 찾는 세부기억을 제공해요. 한 번에 {MEMORY_CHUNKS_BASE}조각까지 포함되고 5조각씩 늘릴 때마다 답변당 {MEMORY_CHUNKS_STEP_COST}{POINT_NAME}이 추가돼요.</p>}
        <CostGuide models={models} imagePrices={imagePrices} sceneEditCost={editModels.length ? editCost : null} />
      </section>
      <section className="space-y-3 border-t pt-5">
        <h2 className="text-xl font-bold">읽던 방에서 이어가기</h2>
        <p>대화방에서 충전을 시작했다면 결제 결과에서 같은 계정으로 그 방에 돌아갈 수 있어요. 작성 중이던 글은 직접 보내야 해요. 결제 전 상품과 적용 혜택, 취소·환불 조건을 확인하세요.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild><Link href="/">작품 둘러보기</Link></Button>
          <Button asChild variant="outline"><Link href="/store">상점 보기</Link></Button>
          <Link className="self-center text-muted-foreground underline underline-offset-4" href="/policy/terms">이용약관과 환불 조건</Link>
        </div>
      </section>
    </>
  );
}
