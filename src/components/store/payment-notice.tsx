import { ChevronDown, Info } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { companyEmail } from "@/components/legal/company";
import { legacyPaidPointNote } from "@/components/legal/policies/paid-validity";
import { APP_NAME, PAID_POINT_CLAIM_YEARS, PAID_POINT_VALID_YEARS, POINT_NAME } from "@/lib/config";
import { EXPIRED_REFUND_RATE, REFUND_DUE_BUSINESS_DAYS, REFUND_FEE_MIN, REFUND_FEE_RATE } from "@/lib/refund-policy";
import { cn } from "@/lib/utils";

const NOTES = [
  `1${POINT_NAME}은 약 1원의 가치로, ${APP_NAME} 안의 채팅·이미지 생성·음성 듣기 등에만 쓸 수 있어요. 현금으로 바꾸거나 다른 사람에게 넘길 수 없어요.`,
  `충전 ${POINT_NAME}은 결제하면 바로 들어오고, 충전한 날부터 ${PAID_POINT_VALID_YEARS}년 동안 쓸 수 있어요. 유효기간이 끝나기 30일 전에 알려 드리고, 끝나기 전에 요청하면 ${PAID_POINT_VALID_YEARS}년씩 연장해 드려요(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년까지). 끝나기 30일 전부터는 이 화면의 '충전 ${POINT_NAME} 유효기간'에서 직접 연장할 수도 있어요.`,
  legacyPaidPointNote(POINT_NAME),
  `유효기간이 지난 충전 ${POINT_NAME}도 충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년 안에는 남은 금액의 ${Math.round(EXPIRED_REFUND_RATE * 100)}%를 환불받을 수 있어요.`,
  "결제일로부터 7일 이내이고 사용하지 않은 충전분에 한해 청약철회(결제 취소)를 요청할 수 있어요. 일부를 사용했다면 남은 충전분만 취소할 수 있어요.",
  `7일이 지난 뒤에도 남은 충전분은 환불을 신청할 수 있어요. 이때는 환불할 금액의 ${Math.round(REFUND_FEE_RATE * 100)}%(최소 ${REFUND_FEE_MIN.toLocaleString()}원)를 빼고 돌려드려요.`,
  `환불은 이용 내역 > 결제 내역에서 결제마다 신청하거나 ${companyEmail() ? `이메일(${companyEmail()})` : "이메일"}로 신청할 수 있고, 신청을 받은 날부터 ${REFUND_DUE_BUSINESS_DAYS}영업일 안에 결제한 수단으로 돌려드려요.`,
  `충전 보너스와 출석·룰렛·쿠폰·친구 초대로 받은 보너스 ${POINT_NAME}은 환불 대상이 아니에요. 결제를 취소하면 함께 받은 보너스도 회수돼요.`,
  "이용권은 결제 즉시 시작돼요. 같은 종류를 쓰고 있으면 지금 이용권이 끝나는 때부터 이어서 시작되고, 이용을 시작한 뒤에는 청약철회가 제한될 수 있어요.",
  `${POINT_NAME}을 쓸 때는 유효기간이 가까운 보너스 ${POINT_NAME}부터 차감되고, 그다음 충전 ${POINT_NAME}이 차감돼요. AI 이미지·대화 장면 이미지 생성과 후원에는 충전 ${POINT_NAME}만 쓸 수 있어요.`,
  "만 19세 미만 회원은 법정대리인의 동의를 받고 결제해 주세요. 동의 없이 결제했다면 본인이나 법정대리인이 결제를 취소할 수 있어요.",
  "결제 취소는 결제한 수단으로 돌려드리며, 카드사나 간편결제사에 따라 환불까지 영업일 기준 3~7일이 걸릴 수 있어요.",
  "디지털 콘텐츠 특성상 단순 변심이나 답변 품질 같은 주관적인 이유로는 사용한 분량을 환불하기 어려워요.",
];

/** 결제 유의사항 (접기) */
export function PaymentNotice({ className }: { className?: string }) {
  return (
    <details className={cn("group rounded-2xl", CARD, className)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-3.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <Info className="size-4 text-muted-foreground" />
          결제 유의사항
        </span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="flex flex-col gap-1.5 border-t border-border/60 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground">
        {NOTES.map((note) => (
          <li key={note} className="flex gap-1.5">
            <span aria-hidden>·</span>
            {note}
          </li>
        ))}
      </ul>
    </details>
  );
}
