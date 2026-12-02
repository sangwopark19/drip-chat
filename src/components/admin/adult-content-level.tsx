import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime } from "@/components/admin/format";
import { Panel, Pill } from "@/components/admin/ui";
import { saveAdultContentLevel } from "@/lib/actions/admin-ops";
import {
  ADULT_CONTENT_LEVEL_INFO,
  ADULT_CONTENT_LEVELS,
  DEFAULT_ADULT_CONTENT_LEVEL,
  type AdultContentLevel,
} from "@/lib/adult-content";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";

/*
 * 관리자 설정: 성인 콘텐츠 수위 고르기와 바꾼 기록 (서버 컴포넌트).
 * 수위마다 카드 하나를 두고, 적용 중이 아닌 카드의 버튼으로 바꾼다(확인 창에서 사유를 받아 기록에 남긴다).
 */

/** 바꾸기 전 확인 창 안내 */
const CONFIRM_NOTE: Record<AdultContentLevel, string> = {
  explicit: "다음 답변·이미지부터 성인 대화에서 노골적 묘사와 노출 이미지가 다시 허용돼요. 결제대행사 계약 조건을 확인한 뒤 바꾸세요.",
  standard: "다음 답변·이미지부터 일반 수위로 묘사하고 이미지는 세이프 모드로 만들어요. 이미 만든 대화·이미지는 그대로 남아요.",
};

export type SettingHistoryItem = { id: string; action: string; note: string; adminName: string | null; createdAt: Date };

export function AdultContentLevelPanel({ current, history }: { current: AdultContentLevel; history: SettingHistoryItem[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        {ADULT_CONTENT_LEVELS.map((level) => {
          const info = ADULT_CONTENT_LEVEL_INFO[level];
          const active = level === current;
          const target = withJosa(info.label, "로");
          return (
            <div
              key={level}
              className={cn(
                "flex flex-col gap-3 rounded-2xl border p-4 sm:p-5",
                active ? "border-primary/60 bg-primary/5" : "border-border/70 bg-card",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{info.label}</h3>
                {active && <Pill tone="primary">적용 중</Pill>}
              </div>
              <p className="text-sm text-muted-foreground">{info.summary}</p>
              <ul className="flex flex-col gap-1.5 text-xs leading-relaxed text-muted-foreground">
                {info.points.map((point) => (
                  <li key={point} className="flex gap-1.5">
                    <span aria-hidden>·</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              {!active && (
                <ActionButton
                  action={saveAdultContentLevel.bind(null, level)}
                  confirm={{ title: `${target} 바꿀까요?`, description: CONFIRM_NOTE[level], confirmLabel: `${target} 바꾸기` }}
                  note={{ label: "바꾸는 이유", placeholder: "예: 결제대행사 심사 대응" }}
                  success={`${target} 바꿨어요`}
                  className="mt-auto w-fit"
                >
                  {target} 바꾸기
                </ActionButton>
              )}
            </div>
          );
        })}
      </div>

      <SettingHistoryPanel
        history={history}
        empty={`아직 바꾼 기록이 없어요. 바꾸기 전에는 기본값인 ${withJosa(ADULT_CONTENT_LEVEL_INFO[DEFAULT_ADULT_CONTENT_LEVEL].label, "로")} 운영해요.`}
      />
    </div>
  );
}

/** 관리자 설정을 바꾼 기록(admin_actions). 성인 콘텐츠 수위·노출 화면이 함께 쓴다 */
export function SettingHistoryPanel({ history, empty }: { history: SettingHistoryItem[]; empty: string }) {
  return (
    <Panel className="flex flex-col gap-2.5">
      <h3 className="text-sm font-semibold">바꾼 기록</h3>
      {history.length ? (
        <ul className="flex flex-col divide-y divide-border/60 text-sm">
          {history.map((h) => (
            <li key={h.id} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0 sm:flex-row sm:gap-3">
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums sm:pt-0.5">{formatDateTime(h.createdAt)}</span>
              <span className="min-w-0">
                {h.action}
                <span className="text-muted-foreground"> · {h.adminName ?? "알 수 없음"}</span>
                {h.note && <span className="block text-xs break-words text-muted-foreground">{h.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{empty}</p>
      )}
    </Panel>
  );
}
