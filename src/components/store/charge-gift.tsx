import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { ChargeGift } from "@/lib/coupon-gifts";
import { giftTerms, giftTitle } from "./charge-preview";
import { GiftTermList, GiftTicket } from "./gift-ticket";

/** 코드로 받은 충전 2배 쿠폰(크리스마스 쿠폰 밖)을 아직 쓰지 않은 계정에 보인다. 리워드 탭 쿠폰 칸 위 안내 */
export function ChargeGiftNotice({ gift, className, chargeHref }: { gift: ChargeGift; chargeHref: string; className?: string }) {
  return (
    <GiftTicket theme={gift.theme} state="held" title={giftTitle(gift)} className={className}>
      <GiftTermList terms={giftTerms(gift)} className="text-muted-foreground" />
      <Button asChild size="sm" className="mt-1 h-10 self-start rounded-lg px-4">
        <Link href={chargeHref}>충전 상품 보기</Link>
      </Button>
    </GiftTicket>
  );
}
