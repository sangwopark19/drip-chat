import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { ChargeGift } from "@/lib/coupon-gifts";
import { giftTerms, giftTitle } from "./charge-preview";
import { GiftTermList, GiftTicket } from "./gift-ticket";

/** 코드로 받은 충전 2배 쿠폰(크리스마스 쿠폰 밖)을 아직 쓰지 않은 계정에 보인다. 리워드 탭 쿠폰 칸 위 안내 */
export function ChargeGiftNotice({ gift, className, chargeHref }: { gift: ChargeGift; chargeHref: string; className?: string }) {
  return (
    <GiftTicket theme={gift.theme} state="held" title={giftTitle(gift)} className={className}>
      <p className="text-[13px] font-medium break-keep">원하는 충전에 한 번 쓸 수 있어요. 결제할 때 이번에 쓸지 아껴둘지 고르면 돼요.</p>
      <GiftTermList terms={giftTerms(gift)} className="text-muted-foreground" />
      <Button asChild size="sm" className="mt-1 h-10 self-start rounded-lg px-4">
        <Link href={chargeHref}>충전 상품 보기</Link>
      </Button>
    </GiftTicket>
  );
}
