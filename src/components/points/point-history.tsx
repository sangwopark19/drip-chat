import {
  CalendarCheck,
  Coins,
  Disc3,
  Gift,
  HandHeart,
  Hourglass,
  ImageIcon,
  MessageCircle,
  PartyPopper,
  Repeat,
  RotateCcw,
  ScrollText,
  Shield,
  Sparkles,
  Ticket,
  TicketPercent,
  UserPlus,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { formatDateTime } from "@/components/store/format";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import type { PointTxType } from "@/lib/points";
import { cn } from "@/lib/utils";

export type PointHistoryItem = {
  id: string;
  type: string;
  description: string;
  amount: number;
  /** amount 중 보너스 드립 몫 (적립·사용 모두 같은 부호) */
  bonusAmount: number;
  balanceAfter: number;
  createdAt: Date;
};

/** 드립 거래 유형 라벨 (lib/points.ts PointTxType 전부) */
export const POINT_TX_TYPES: Record<PointTxType, { label: string; icon: LucideIcon }> = {
  signup: { label: "가입 보너스", icon: Gift },
  beta_creator: { label: "베타 제작자 지원", icon: Gift },
  checkin: { label: "출석 체크", icon: CalendarCheck },
  charge: { label: "충전", icon: Coins },
  chat: { label: "채팅", icon: MessageCircle },
  length: { label: "답변 길이", icon: ScrollText },
  refund: { label: "환불", icon: RotateCcw },
  order_refund: { label: "결제 환불 회수", icon: RotateCcw },
  order_refund_release: { label: "환불 보류 해제", icon: RotateCcw },
  admin: { label: "운영 조정", icon: Shield },
  generate: { label: "AI 제작 도우미", icon: Sparkles },
  roulette: { label: "룰렛", icon: Disc3 },
  coupon: { label: "쿠폰", icon: TicketPercent },
  referral: { label: "친구 초대", icon: UserPlus },
  donation: { label: "후원", icon: HandHeart },
  exchange: { label: `${STAR_NAME} 교환`, icon: Repeat },
  expire: { label: "기간 만료", icon: Hourglass },
  image: { label: "AI 이미지", icon: ImageIcon },
  tts: { label: "음성 듣기", icon: Volume2 },
  pass: { label: "이용권", icon: Ticket },
  event: { label: "이벤트", icon: PartyPopper },
  event_reward: { label: "이벤트 혜택", icon: Gift },
};

function typeMeta(type: string) {
  return POINT_TX_TYPES[type as PointTxType] ?? { label: type, icon: Coins };
}

/** 이 거래의 보너스·충전 몫 설명 */
function splitLabel(tx: PointHistoryItem) {
  if (tx.type === "beta_creator") return "개발용";
  // 이벤트 혜택은 종류(개발용·보너스)를 설명에 적는다 (lib/event-rewards.ts)
  if (tx.type === "event_reward") return null;
  const bonus = Math.abs(tx.bonusAmount);
  const total = Math.abs(tx.amount);
  if (bonus === 0) return tx.amount > 0 ? null : `충전 ${total.toLocaleString()}`;
  if (bonus >= total) return "보너스";
  return `보너스 ${bonus.toLocaleString()} · 충전 ${(total - bonus).toLocaleString()}`;
}

export function PointHistory({ items }: { items: PointHistoryItem[] }) {
  if (items.length === 0) {
    return <p className="rounded-2xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">아직 이용 내역이 없어요.</p>;
  }
  return (
    <ul className="-my-1 divide-y divide-border/60">
      {items.map((tx) => {
        const meta = typeMeta(tx.type);
        const Icon = meta.icon;
        const positive = tx.amount > 0;
        const split = splitLabel(tx);
        return (
          <li key={tx.id} className="flex items-center gap-3 py-3">
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full",
                tx.type === "expire"
                  ? "bg-muted text-muted-foreground"
                  : positive
                    ? "bg-emerald-500/12 text-emerald-400"
                    : "bg-rose-500/12 text-rose-400",
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="truncate text-sm font-medium">
                {meta.label}
                {tx.description && tx.description !== meta.label && (
                  <span className="font-normal text-muted-foreground"> · {tx.description}</span>
                )}
              </p>
              <p className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-muted-foreground">
                {formatDateTime(tx.createdAt)}
                {split && <span className="rounded bg-muted px-1 text-[10px] font-medium">{split}</span>}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
              <span
                className={cn(
                  "text-sm font-semibold",
                  tx.type === "expire" ? "text-muted-foreground" : positive ? "text-emerald-400" : "text-rose-400",
                )}
              >
                {positive ? "+" : ""}
                {tx.amount.toLocaleString()}
              </span>
              <span className="text-[11px] text-muted-foreground">
                잔액 {tx.balanceAfter.toLocaleString()}
                {POINT_NAME}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
