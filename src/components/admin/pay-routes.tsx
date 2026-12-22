import { ActionButton } from "@/components/admin/action-button";
import { SettingHistoryPanel, type SettingHistoryItem } from "@/components/admin/adult-content-level";
import { FirstPayMethodsCheck } from "@/components/admin/firstpay-methods-check";
import { Panel, Pill, TableFrame } from "@/components/admin/ui";
import { savePayRoute } from "@/lib/actions/admin-payments";
import { PAY_METHOD_LABEL, PAY_ROUTES, PAY_STAGE_LABEL, PAY_STAGES, payRouteKey, type PayGateway, type PayRouteKey, type PayStage } from "@/lib/pay-methods";
import type { PayMethodStat } from "@/lib/queries/pay-stats";

/*
 * 관리자 설정: 웹 단건 결제에서 여는 결제수단 (서버 컴포넌트).
 * 결제사 키는 환경 변수로, 누구에게 여는지는 여기서 정한다. 끄면 다음 결제부터 바로 사라지고 이미 시작한 결제는 끝까지 처리한다.
 */

const GATEWAY: Record<PayGateway, string> = { toss: "토스페이먼츠", firstpay: "KPN 퍼스트페이" };

const CONFIRM: Record<PayStage, string> = {
  off: "다음 결제부터 이 수단이 바로 사라져요. 이미 결제창을 연 주문은 끝까지 처리하고, 지난 주문의 환불도 그대로 할 수 있어요.",
  admin: "관리자 계정의 구매 창에만 보여요. 실제로 청구되는 결제라 확인한 뒤 환불까지 해 보세요. 토스 심사 계정에는 청구되지 않는 테스트 결제로 보여요.",
  all: "모든 회원의 웹 구매 창에 바로 보여요. 관리자 결제와 환불을 확인한 뒤 여세요.",
};

const ACTION: Record<PayStage, string> = { off: "끄기", admin: "관리자만 열기", all: "모든 회원에게 열기" };

const TOSS_STATE = { ready: "설정됨", missing: "없음", invalid: "형식이 달라요" };

export function PayRoutesPanel({ stages, tossState, tossTestReady, firstPayReady, stats, history }: {
  stages: Partial<Record<PayRouteKey, PayStage>>;
  /** 토스 라이브 키 한 벌의 상태 */
  tossState: keyof typeof TOSS_STATE;
  /** 토스 심사 계정용 테스트 키 한 벌이 올바른지. 이것만 있으면 '관리자만'까지 열 수 있다(심사 계정에만 보임) */
  tossTestReady: boolean;
  /** 퍼스트페이 운영계 실결제인지 */
  firstPayReady: boolean;
  stats: PayMethodStat[];
  history: SettingHistoryItem[];
}) {
  const tossReady = tossState === "ready";
  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Pill tone={firstPayReady ? "success" : "warn"}>KPN 실결제 {firstPayReady ? "켜짐" : "꺼짐"}</Pill>
          <Pill tone={tossReady ? "success" : "warn"}>토스 라이브 키 {TOSS_STATE[tossState]}</Pill>
          <Pill tone={tossTestReady ? "success" : "default"}>토스 테스트 키 {tossTestReady ? "설정됨" : "없음"}</Pill>
          <span className="text-muted-foreground">KPN 신용카드와 자동 충전은 여기서 끄지 않아요.</span>
        </div>
        {tossState === "invalid" && (
          <p className="text-xs leading-relaxed text-muted-foreground">토스 개발자센터의 API 개별 연동 키가 필요해요. 클라이언트 키는 live_ck_, 시크릿 키는 live_sk_로 시작해요. 결제위젯 키나 테스트 키는 쓸 수 없어요.</p>
        )}
        <ul className="flex flex-col divide-y divide-border/60">
          {PAY_ROUTES.map((route) => {
            const key = payRouteKey(route);
            const current = stages[key] ?? "off";
            const ready = (stage: PayStage) => firstPayReady && (route.gateway === "firstpay" || tossReady || (stage === "admin" && tossTestReady));
            const name = `${GATEWAY[route.gateway]} ${PAY_METHOD_LABEL[route.method]}`;
            return (
              <li key={key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">{PAY_METHOD_LABEL[route.method]}</span>
                  <span className="text-xs text-muted-foreground">{GATEWAY[route.gateway]}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={name}>
                  {PAY_STAGES.map((stage) => stage === current ? (
                    <Pill key={stage} tone={stage === "all" ? "success" : stage === "admin" ? "warn" : "default"} className="px-3 py-1.5 text-xs">{PAY_STAGE_LABEL[stage]}</Pill>
                  ) : (
                    <ActionButton
                      key={stage}
                      action={savePayRoute.bind(null, key, stage)}
                      disabled={stage !== "off" && !ready(stage)}
                      confirm={{ title: `${name} ${ACTION[stage]}`, description: CONFIRM[stage], confirmLabel: ACTION[stage] }}
                      note={{ label: "바꾸는 이유", placeholder: "예: 토스 개통 확인" }}
                      success="결제수단 설정을 바꿨어요"
                    >
                      {PAY_STAGE_LABEL[stage]}
                    </ActionButton>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
        <FirstPayMethodsCheck />
      </Panel>

      <Panel className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold">최근 30일 결제수단별 결과</h3>
        {stats.length ? (
          <TableFrame>
            <table className="w-full min-w-[34rem] text-sm tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-border/60 text-right">
                  <th className="px-3 py-2 text-left font-medium">결제수단</th>
                  {["결제 시작(건)", "승인(건)", "취소(건)", "실패(건)", "미완료(건)", "승인 금액(원)"].map((h) => <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 text-right">
                {stats.map((s) => (
                  <tr key={s.gateway + s.method}>
                    <td className="px-3 py-2 text-left whitespace-nowrap">{PAY_METHOD_LABEL[s.method]} <span className="text-xs text-muted-foreground">{GATEWAY[s.gateway]}</span></td>
                    {[s.started, s.paid, s.canceled, s.failed, s.open, s.amount].map((n, i) => <td key={i} className="px-3 py-2">{n.toLocaleString()}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        ) : <p className="text-xs text-muted-foreground">최근 30일 동안 시작한 실결제가 없어요.</p>}
        <p className="text-xs text-muted-foreground">테스트 결제와 자동 충전은 뺐어요. 취소는 고객이 결제창이나 인증을 닫은 주문이에요.</p>
      </Panel>

      <SettingHistoryPanel history={history} empty="아직 바꾼 기록이 없어요. 바꾸기 전에는 KPN 신용카드만 받아요." />
    </div>
  );
}
