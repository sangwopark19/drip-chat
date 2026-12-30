import type { Metadata } from "next";
import Link from "next/link";
import { companyEmail } from "@/components/legal/company";
import { SettingsCard, SettingsPage } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { POINT_NAME, REJOIN_BLOCK_DAYS, STAR_NAME, WITHDRAWAL_GRACE_DAYS } from "@/lib/config";

export const metadata: Metadata = {
  title: "계정과 데이터 삭제",
  description: "아른 회원 탈퇴 신청 방법과 삭제되는 데이터, 보관 기간을 확인하세요.",
};

export default function DeleteAccountPage() {
  const email = companyEmail();
  return (
    <SettingsPage
      title="아른 계정과 데이터 삭제"
      description="앱이 없어도 여기서 회원 탈퇴를 신청할 수 있어요."
      back={{ href: "/", label: "아른" }}
    >
      <SettingsCard title="탈퇴 신청 방법">
        <ol className="mb-5 list-decimal space-y-2 pl-5 text-sm leading-relaxed">
          <li>아래 버튼으로 계정 설정을 열고 삭제할 계정으로 로그인해 주세요.</li>
          <li>
            화면 아래의 <strong>회원 탈퇴</strong>를 누르고 잔액과 삭제 안내를 확인해 주세요.
          </li>
          <li>
            탈퇴 사유를 고르고 비밀번호나 확인 문구를 입력한 뒤 동의하고 <strong>탈퇴 신청</strong>을 눌러 주세요.
          </li>
        </ol>
        <Button asChild size="lg">
          <Link href="/settings/account" prefetch={false}>
            계정 설정에서 탈퇴 신청하기
          </Link>
        </Button>
        {email && (
          <p className="mt-4 text-sm text-muted-foreground">
            로그인할 수 없다면{" "}
            <a className="underline underline-offset-4" href={"mailto:" + email}>
              {email}
            </a>
            로 계정 삭제를 요청해 주세요.
          </p>
        )}
      </SettingsCard>
      <SettingsCard title="신청한 뒤에는">
        <div className="space-y-3 text-sm leading-relaxed">
          <p>
            모든 기기에서 로그아웃되고 공개 캐릭터는 비공개로 바뀌며 자동 충전 카드는 삭제돼요. 신청 후{" "}
            {WITHDRAWAL_GRACE_DAYS}일 안에 다시 로그인하면 탈퇴를 철회하거나 캐릭터 데이터를 내려받을 수 있어요.
          </p>
          <p>
            대기 기간이 지나면 계정과 내가 만든 캐릭터, 대화 기록, 남은 {POINT_NAME}·{STAR_NAME}과 이용권은 복구할 수
            없어요. 환불과 정산이 필요하면 탈퇴 전에 신청해 주세요. 대기 기간에는 이메일로 유료 {POINT_NAME} 환불을
            신청할 수 있어요.
          </p>
        </div>
      </SettingsCard>
      <SettingsCard title="삭제 후에도 남는 기록">
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
          <li>다른 이용자가 내 캐릭터와 나눈 대화와 캐릭터 이름은 그 이용자가 대화방을 지울 때까지 남아요.</li>
          <li>
            같은 이메일로 {REJOIN_BLOCK_DAYS}일 동안 다시 가입할 수 없어요. 재가입 제한 확인이 끝날 때까지 이메일
            해시값과 탈퇴 사유를 보관해요.
          </li>
          <li>계약·결제·공급·제작자 정산 기록은 5년, 소비자 불만·분쟁 처리 기록은 3년 동안 보관해요.</li>
        </ul>
        <div className="mt-2 -mb-2 flex flex-wrap gap-x-4 text-sm underline underline-offset-4">
          <Link href="/policy/privacy" className="flex min-h-11 items-center">개인정보처리방침에서 보관 기간 보기</Link>
          <Link href="/policy/terms" className="flex min-h-11 items-center">이용약관</Link>
        </div>
      </SettingsCard>
    </SettingsPage>
  );
}
