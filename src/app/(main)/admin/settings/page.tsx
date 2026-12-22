import { Suspense } from "react";
import type { Metadata } from "next";
import { AdultContentLevelPanel } from "@/components/admin/adult-content-level";
import { AdultContentVisibilityPanel } from "@/components/admin/adult-content-visibility";
import { PayRoutesPanel } from "@/components/admin/pay-routes";
import { ManualJobs, SettingsForm } from "@/components/admin/settings-form";
import { AdminHeader, AdminSection, AdminSkeleton, Panel, Pill } from "@/components/admin/ui";
import { ORDER_PROVIDER_LABEL } from "@/lib/actions/admin-options";
import { parseAdultContentLevel } from "@/lib/adult-content";
import { isMockMode } from "@/lib/ai/provider";
import { POINT_NAME } from "@/lib/config";
import { tagPromptModel } from "@/lib/images";
import { mailEnabled } from "@/lib/mail";
import { parsePayRoutes } from "@/lib/pay-methods";
import { firstPayTestMode, paymentProvider, realPaymentsOpen } from "@/lib/payments";
import { kstDay, shiftDay } from "@/lib/points";
import { adminAiModels, adminImageModels, adminSettingHistory } from "@/lib/queries/admin";
import { payMethodStats } from "@/lib/queries/pay-stats";
import { tossLiveState, tossReviewConfig } from "@/lib/toss-review";
import { requireAdmin } from "@/lib/session";
import { getAllSettings } from "@/lib/settings";

export const metadata: Metadata = { title: "운영 설정" };

const PAYMENT_HINT: Record<string, string> = {
  firstpay: "KPN 퍼스트페이 운영계 실결제",
  firstpay_test: "KPN 개발계라 가상 승인이에요. 운영에서는 관리자와 FIRSTPAY_TEST_EMAILS 계정만 결제해요",
  mock: "실제 결제 없이 바로 지급돼요",
  none: "충전·패스 구매를 할 수 없어요",
};

export default function AdminSettingsPage() {
  return (
    <>
      <AdminHeader title="설정" description="운영 중 바꾸는 값과 외부 연동 상태, 예약 작업을 수동으로 실행하는 곳이에요." />
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  await requireAdmin();
  const [settings, imageModels, chatModels, adultLevelHistory, adultVisibleHistory, payRoutesHistory, payStats] = await Promise.all([
    getAllSettings(),
    adminImageModels(),
    adminAiModels(),
    adminSettingHistory("adultContentLevel"),
    adminSettingHistory("adultContentVisible"),
    adminSettingHistory("payRoutes"),
    payMethodStats(),
  ]);
  const provider = paymentProvider();
  const firstPayTest = provider === "firstpay" && firstPayTestMode();
  const reviewEnabled = Boolean(tossReviewConfig());
  const mock = isMockMode();
  const mail = mailEnabled();

  return (
    <>
      <AdminSection
        title="성인 콘텐츠 노출"
        description="카드사·결제대행사 심사처럼 사이트에서 성인 콘텐츠와 관련 메뉴를 모두 빼야 할 때 숨기세요. 숨기면 바로 모든 이용자(관리자 포함)의 목록·탐색 탭·설정 메뉴에서 빠지고, 콘텐츠는 지우지 않아 다시 노출하면 그대로 돌아와요. 관리자는 캐릭터 주소로 직접 열거나 관리자 화면에서 계속 볼 수 있어요."
      >
        <AdultContentVisibilityPanel visible={settings.adultContentVisible} history={adultVisibleHistory} />
      </AdminSection>

      <AdminSection
        title="성인 콘텐츠 수위"
        description="성인 인증을 마치고 성인 콘텐츠 보기를 켠 사용자가 성인 캐릭터와 대화하거나 이미지를 만들 때 AI가 묘사하는 수위예요. 결제대행사 심사·계약 조건에 맞출 때는 일반 수위로 두세요. 바꾸면 다음 답변·이미지부터 적용되고, 이미 만든 대화·이미지와 제작자가 쓴 소개·첫 장면은 그대로 남아요."
      >
        <AdultContentLevelPanel current={parseAdultContentLevel(settings.adultContentLevel)} history={adultLevelHistory} />
      </AdminSection>

      <AdminSection
        title="웹 결제수단"
        description="상점과 대화방의 구매 창에 보일 간편결제를 정해요. 바꾸면 다시 배포하지 않아도 다음 결제부터 적용돼요. 새 수단은 관리자만으로 먼저 열어 결제와 환불을 확인한 뒤 모든 회원에게 여세요."
      >
        <PayRoutesPanel
          stages={parsePayRoutes(settings.payRoutes)}
          tossState={tossLiveState()}
          tossTestReady={reviewEnabled}
          firstPayReady={realPaymentsOpen()}
          stats={payStats}
          history={payRoutesHistory}
        />
      </AdminSection>

      <AdminSection title="연동 상태" description="환경 변수로 정해지는 값이에요. 바꾸려면 서버 설정을 고친 뒤 다시 배포하세요.">
        <Panel className="grid gap-3 sm:grid-cols-3">
          <Status
            label="기본 결제"
            value={provider === "none" ? "꺼짐" : (ORDER_PROVIDER_LABEL[firstPayTest ? "firstpay_test" : provider] ?? provider)}
            tone={provider === "none" ? "danger" : provider === "mock" || firstPayTest ? "warn" : "success"}
            hint={PAYMENT_HINT[firstPayTest ? "firstpay_test" : provider]}
          />
          <Status
            label="토스페이먼츠 심사"
            value={reviewEnabled ? "테스트 키 설정됨" : "꺼짐"}
            tone={reviewEnabled ? "success" : "warn"}
            hint="지정한 한 계정에서만 테스트 결제창을 열어요. 결제사 승인 여부는 별도로 확인해 주세요."
          />
          <Status
            label="AI 응답"
            value={mock ? "모의 모드" : "Venice 연결됨"}
            tone={mock ? "warn" : "success"}
            hint={mock ? "VENICE_API_KEY가 없어 모의 응답을 써요" : "실제 모델이 응답해요"}
          />
          <Status
            label="메일 발송"
            value={mail ? "켜짐" : "꺼짐"}
            tone={mail ? "success" : "warn"}
            hint={mail ? "Resend로 발송해요" : "RESEND_API_KEY가 없어 서버 로그로만 남겨요"}
          />
        </Panel>
      </AdminSection>

      <AdminSection title="운영 값">
        <Panel>
          <SettingsForm
            initial={settings}
            imageModels={imageModels.map((m) => ({
              id: m.id,
              name: `${m.name}${tagPromptModel(m.id) ? " · 태그 프롬프트" : ""}${m.enabled ? "" : " (숨김)"}`,
            }))}
            chatModels={chatModels.filter((m) => m.enabled && m.cost > 0).map((m) => ({ id: m.id, name: `${m.name} · 기본 ${m.cost.toLocaleString("ko-KR")}${POINT_NAME}` }))}
          />
        </Panel>
      </AdminSection>

      <AdminSection title="수동 작업" description="매일 09:00(한국 시간) 예약 작업과 같은 일을 지금 실행해요.">
        <ManualJobs yesterday={shiftDay(kstDay(), -1)} />
      </AdminSection>
    </>
  );
}

function Status({ label, value, tone, hint }: { label: string; value: string; tone: "success" | "warn" | "danger"; hint: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Pill tone={tone} className="w-fit text-xs">
        {value}
      </Pill>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </div>
  );
}
