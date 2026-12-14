import { Suspense } from "react";
import type { Metadata } from "next";
import { Crown, Gift, Info, Ticket } from "lucide-react";
import { SupporterBadgeSwitch } from "@/components/me/supporter-badge-switch";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { getClubSummary } from "@/lib/club";
import { atLeast, CLUB_OFFLINE_PERKS, CLUB_TIERS, CLUB_WINDOW_DAYS, nextTier, tierIndex, tierInfo, type ClubTierId } from "@/lib/club-tiers";
import { POINT_NAME } from "@/lib/config";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "아른 클럽" };

const won = (n: number) => `${n.toLocaleString()}원`;
const pct = (r: number) => `${Math.round(r * 100)}%`;

/** 결제 등급은 본인에게만 보인다. '다음 등급까지'도 이 화면에만 두고 푸시하지 않는다 (정책안 v2.8 원칙) */
export default function ClubPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold lg:text-2xl">아른 클럽</h1>
        <p className="text-sm text-muted-foreground">
          최근 {CLUB_WINDOW_DAYS}일 결제액으로 등급이 정해지고, 등급에 따라 페이백·출석 가산·무료 장면 이미지를 받아요. 등급은 나에게만 보여요.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-3xl" />}>
        <ClubContent />
      </Suspense>
    </div>
  );
}

async function ClubContent() {
  const me = await requireUser("/me/club");
  const club = await getClubSummary(me.id);
  const info = tierInfo(club.tier);
  const next = nextTier(club.tier, club.amount90);
  const best = tierInfo(club.best);

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-500/90 to-rose-500/80 p-6 text-white shadow-xl sm:p-8">
        <div className="relative flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <p className="text-sm text-white/85">나의 등급</p>
              <p className="flex items-center gap-2 text-3xl font-extrabold">
                <Crown className="size-7" /> {info.label}
              </p>
              <p className="text-xs text-white/85">
                최근 {CLUB_WINDOW_DAYS}일 결제 {won(club.amount90)}
                {tierIndex(club.best) > tierIndex(club.tier) && ` · 역대 최고 ${best.label}`}
              </p>
            </div>
            {club.best !== "knight" && (
              <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">평생 배지 · {best.label}</span>
            )}
          </div>
          {club.grace && (
            <p className="rounded-xl bg-black/20 p-3 text-xs leading-relaxed">
              지난 심사에서 등급 기준에 못 미쳐 이번 달은 유예 중이에요. 다음 달 1일 심사에서도 못 미치면 한 단계 내려가요.
            </p>
          )}
          {next ? (
            <div className="flex flex-col gap-1.5 rounded-2xl bg-black/15 p-4">
              <div className="flex justify-between text-xs">
                <span>{next.tier.label}까지</span>
                <span className="tabular-nums">{won(next.remaining)} 남음</span>
              </div>
              <Progress
                value={Math.min(100, (club.amount90 / next.tier.min) * 100)}
                className="h-1.5 bg-white/25 [&>[data-slot=progress-indicator]]:bg-white"
                aria-label="다음 등급 진행률"
              />
            </div>
          ) : (
            <p className="rounded-2xl bg-black/15 p-4 text-sm">
              {club.tier === "archduke" ? "초청으로 대공 등급을 받았어요." : "대공 등급은 운영 심사를 거쳐 초청으로만 받을 수 있어요."}
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Stat icon={Gift} label="월간 페이백" value={info.payback ? `지난달 결제의 ${pct(info.payback)}` : "남작부터"} />
        <Stat icon={Ticket} label="출석 가산" value={info.checkinBonus ? `출석마다 +${info.checkinBonus}${POINT_NAME}` : "남작부터"} />
        <Stat
          icon={Crown}
          label="이번 달 무료 장면 이미지"
          value={info.freeImages ? `${club.freeImagesLeft.toLocaleString()} / ${info.freeImages.toLocaleString()}장 남음` : "자작부터"}
        />
      </section>

      <section className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold">서포터 배지</span>
          <span className="text-xs text-muted-foreground">
            켜면 다른 이용자에게 등급 대신 &apos;서포터&apos; 배지 하나만 보여요. 남작부터 쓸 수 있어요.
          </span>
        </span>
        <SupporterBadgeSwitch on={club.supporter} disabled={!atLeast(club.tier, "baron")} />
      </section>

      <BenefitTable current={club.tier} />
      <OfflineTable current={club.tier} />

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">받은 클럽 보상</h2>
        {club.rewards.length === 0 ? (
          <p className="text-sm text-muted-foreground">아직 받은 보상이 없어요.</p>
        ) : (
          <ul className="divide-y rounded-2xl border text-sm">
            {club.rewards.map((r) => (
              <li key={r.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span>{rewardLabel(r.key)}</span>
                <span className="tabular-nums text-muted-foreground">
                  {r.amount ? `+${r.amount.toLocaleString()}${POINT_NAME}` : ""} · {r.createdAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ul className="flex flex-col gap-1 rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
        <li className="flex gap-1.5">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          결제하면 바로 승급하고, 매월 1일 심사에서 기준에 못 미치면 1개월 유예 뒤 한 단계씩 내려가요. 환불·취소한 결제는 빼고 세요.
        </li>
        <li>· 페이백·승급 축하·생일 선물·출석 가산은 보너스 {POINT_NAME}으로 드려요(30일 유효, 출석 가산은 7일).</li>
        <li>· 생일 선물은 설정 &gt; 프로필의 생년월일 기준으로 연 1회 드려요.</li>
        <li>· 오프라인 혜택은 아이콘스와 함께 운영하며 일정·좌석은 공지로 알려 드려요.</li>
      </ul>
    </>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Gift; label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border/70 bg-card p-4">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Icon className="size-3.5 text-amber-400" /> {label}
      </span>
      <span className="text-sm font-semibold">{value}</span>
    </div>
  );
}

function rewardLabel(key: string) {
  const [kind, value] = key.split(":");
  if (kind === "promotion") return `${tierInfo(value).label} 승급 축하`;
  if (kind === "payback") return `${value} 페이백`;
  if (kind === "birthday") return `${value}년 생일 선물`;
  return key;
}

const tiers = CLUB_TIERS.filter((t) => t.id !== "knight");

function BenefitTable({ current }: { current: string }) {
  const rows: { label: string; value: (t: (typeof tiers)[number]) => string }[] = [
    { label: "90일 결제", value: (t) => (t.id === "archduke" ? "초청제" : won(t.min)) },
    { label: "월간 페이백", value: (t) => pct(t.payback) },
    { label: "출석 가산", value: (t) => `+${t.checkinBonus}` },
    { label: "승급 축하 (1회)", value: (t) => t.promotion.toLocaleString() },
    { label: "생일 선물", value: (t) => t.birthday.toLocaleString() },
    { label: "무료 장면 이미지 (월)", value: (t) => (t.freeImages ? `${t.freeImages.toLocaleString()}장` : "-") },
    { label: "신규 모델·기능 선체험", value: (t) => (t.earlyAccess ? "●" : "-") },
    { label: "신규 프리미엄 모델 독점 선공개", value: (t) => (t.exclusivePreview ? "●" : "-") },
  ];
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">등급별 혜택</h2>
      <div className="overflow-x-auto rounded-2xl border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">혜택</th>
              {tiers.map((t) => (
                <th key={t.id} className={`px-3 py-2 text-right font-medium ${t.id === current ? "text-amber-400" : ""}`}>
                  {t.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {rows.map((r) => (
              <tr key={r.label}>
                <td className="px-3 py-2">{r.label}</td>
                {tiers.map((t) => (
                  <td key={t.id} className="px-3 py-2 text-right">
                    {r.value(t)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">공작·대공 페이백은 시작값이고, 운영 결과에 따라 7%·10%까지 올려요. 모든 등급은 본인 화면 등급 표시와 말풍선 테마를 써요.</p>
    </section>
  );
}

function OfflineTable({ current }: { current: string }) {
  const offline = tiers.filter((t) => tierIndex(t.id) >= tierIndex("viscount"));
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">ICONS 오프라인 혜택</h2>
      <div className="overflow-x-auto rounded-2xl border">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">혜택</th>
              {offline.map((t) => (
                <th key={t.id} className={`px-3 py-2 text-right font-medium ${t.id === current ? "text-amber-400" : ""}`}>
                  {t.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {CLUB_OFFLINE_PERKS.map((p) => (
              <tr key={p.label}>
                <td className="px-3 py-2">{p.label}</td>
                {offline.map((t) => (
                  <td key={t.id} className="px-3 py-2 text-right text-xs">
                    {atLeast(t.id, p.from) ? (p.note?.[t.id as ClubTierId] ?? "●") : "-"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
