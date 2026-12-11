import Link from "next/link";
import { eq } from "drizzle-orm";
import { Ban } from "lucide-react";
import { companyEmail } from "@/components/legal/company";
import { db } from "@/db";
import { user } from "@/db/schema";
import { isSuspended } from "@/lib/moderation";
import { getCurrentUser } from "@/lib/session";

/** 50년 넘게 남은 정지는 영구 정지로 표시한다 (관리자 '영구' = 36,500일) */
const PERMANENT_MS = 50 * 365 * 86_400_000;

function untilLabel(until: Date) {
  if (until.getTime() - Date.now() > PERMANENT_MS) return "영구 정지";
  return `${until.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}까지`;
}

/** 이용 정지 안내 (표시만 담당) */
export function SuspendedNotice({ until, reason }: { until: Date; reason: string }) {
  const email = companyEmail();
  return (
    <div role="alert" className="border-b border-destructive/20 bg-destructive/[0.06] px-4 py-3 text-sm sm:px-6">
      <div className="mx-auto flex max-w-5xl items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/12">
          <Ban aria-hidden className="size-4 text-destructive" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5 pt-1">
          <p className="font-semibold text-destructive">
            이용이 제한된 계정이에요 <span className="font-normal text-foreground/80">· {untilLabel(until)}</span>
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {reason ? `사유: ${reason}. ` : ""}
            제한 기간에는 대화, 캐릭터 공개, 댓글, 결제 등 일부 기능을 쓸 수 없어요. 조치에 이의가 있으면{" "}
            {email ? (
              <a href={`mailto:${email}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                {email}
              </a>
            ) : (
              "고객센터"
            )}
            로 문의해 주세요.{" "}
            <Link href="/policy/community" className="underline-offset-2 hover:underline">
              운영 정책 보기
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * 로그인한 사용자가 이용 정지 중이면 안내를 보여 준다. 아니면 아무것도 그리지 않는다.
 * 요청 데이터를 읽으므로 <Suspense fallback={null}> 안에 둔다.
 */
export async function SuspendedBanner() {
  const current = await getCurrentUser();
  if (!current || !isSuspended(current) || !current.suspendedUntil) return null;
  const [row] = await db.select({ reason: user.suspendReason }).from(user).where(eq(user.id, current.id));
  return <SuspendedNotice until={current.suspendedUntil} reason={row?.reason ?? ""} />;
}
