import { ActionButton } from "@/components/admin/action-button";
import { SettingHistoryPanel, type SettingHistoryItem } from "@/components/admin/adult-content-level";
import { Pill } from "@/components/admin/ui";
import { saveAdultContentVisible } from "@/lib/actions/admin-ops";
import { ADULT_CONTENT_VISIBILITY_INFO } from "@/lib/adult-content";
import { cn } from "@/lib/utils";

/*
 * 관리자 설정: 성인 콘텐츠 노출 켜고 끄기와 바꾼 기록 (서버 컴포넌트).
 * 상태마다 카드 하나를 두고, 적용 중이 아닌 카드의 버튼으로 바꾼다(확인 창에서 사유를 받아 기록에 남긴다).
 */

const STATES = [
  {
    visible: true,
    key: "on",
    button: "성인 콘텐츠 다시 노출하기",
    title: "성인 콘텐츠를 다시 노출할까요?",
    confirm: "다시 노출하기",
    note: "바로 성인 인증을 마치고 성인작 보기를 켠 이용자에게 성인 콘텐츠와 '짜릿한 19' 탭이 다시 보여요. 카드사·결제대행사 심사 조건을 확인한 뒤 바꾸세요.",
  },
  {
    visible: false,
    key: "off",
    button: "성인 콘텐츠 숨기기",
    title: "성인 콘텐츠를 숨길까요?",
    confirm: "숨기기",
    note: "바로 모든 이용자에게 '짜릿한 19' 탭·세이프티 필터 메뉴·성인 캐릭터·성인 게시글이 보이지 않아요. 지우지 않으니 다시 켜면 그대로 돌아와요.",
  },
] as const;

export function AdultContentVisibilityPanel({ visible, history }: { visible: boolean; history: SettingHistoryItem[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        {STATES.map((state) => {
          const info = ADULT_CONTENT_VISIBILITY_INFO[state.key];
          const active = state.visible === visible;
          return (
            <div
              key={state.key}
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
                  action={saveAdultContentVisible.bind(null, state.visible)}
                  confirm={{ title: state.title, description: state.note, confirmLabel: state.confirm }}
                  note={{ label: "바꾸는 이유", placeholder: "예: 카드사 심사 대응" }}
                  success={state.visible ? "성인 콘텐츠를 다시 노출했어요" : "성인 콘텐츠를 숨겼어요"}
                  className="mt-auto w-fit"
                >
                  {state.button}
                </ActionButton>
              )}
            </div>
          );
        })}
      </div>
      <SettingHistoryPanel history={history} empty="아직 바꾼 기록이 없어요. 바꾸기 전에는 기본값인 성인 콘텐츠 노출 상태로 운영해요." />
    </div>
  );
}
