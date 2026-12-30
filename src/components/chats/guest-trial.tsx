import Link from "next/link";
import { withNext } from "@/components/auth/safe-next";
import { GuestResume } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { discoverSettings } from "@/lib/settings";

/** 체험하던 비회원이 채팅·마이를 눌렀을 때. 로그인보다 하던 대화를 먼저 보여 주고, 가입하면 그 대화가 이어진다. */
export async function GuestTrial({ trial }: { trial: Parameters<typeof GuestResume>[0]["trial"] & { save: string } }) {
  const { signupBonusEnabled } = await discoverSettings();
  return (
    <div className="flex w-full max-w-[27rem] flex-col gap-3">
      <GuestResume trial={trial} />
      <Button asChild variant="outline" className="h-12 rounded-2xl text-[15px] font-semibold">
        <Link href={withNext("/signup", trial.save)} prefetch={false}>
          가입하고 저장하기
          {signupBonusEnabled && <span className="text-primary">+{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</span>}
        </Link>
      </Button>
      <Link href={withNext("/login", trial.save)} prefetch={false}
        className="inline-flex min-h-11 items-center self-center px-3 text-sm text-muted-foreground underline underline-offset-4">로그인</Link>
    </div>
  );
}
