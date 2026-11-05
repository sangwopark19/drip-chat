"use client";

import { useState } from "react";
import { Check, MoreHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  moderateCharacter,
  restoreCharacter,
  reviewCharacter,
  softDeleteCharacter,
  setCharacterBoost,
  updateCharacterFlags,
} from "@/lib/actions/admin-content";
import { BOOST_DAYS, EXCLUSIVE_BONUS_RATE, EXCLUSIVE_NEW_BONUS_RATE, EXCLUSIVE_NEW_DAYS } from "@/lib/creator-rates";
import type { ActionResult } from "@/lib/actions/result";
import { ReasonDialog, type NoteOptions } from "./action-button";

export type CharacterAdminState = {
  id: string;
  name: string;
  status: string;
  visibility: string;
  isAdult: boolean;
  isOfficial: boolean;
  isExclusive: boolean;
  /** 신작 런칭 부스트 기간인지 */
  boosted: boolean;
  moderation: string;
  reviewStatus: string;
};

type Pending = {
  title: string;
  description?: string;
  confirmLabel: string;
  destructive?: boolean;
  note: NoteOptions;
  run: (note: string) => Promise<ActionResult<unknown>>;
  success: string;
};

const optionalNote: NoteOptions = { label: "조치 사유", placeholder: "기록과 제작자 알림에 남아요" };
const requiredNote: NoteOptions = { ...optionalNote, required: true };

/** 캐릭터 운영 조치 메뉴: 심사·운영 상태·성인·공개 범위·공식·드립 온리·삭제 */
export function CharacterAdminActions({ character: c }: { character: CharacterAdminState }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const deleted = c.status === "deleted";

  const ask = (p: Pending) => setPending(p);

  return (
    <div className="flex items-center justify-end gap-1.5">
      {c.reviewStatus === "pending" && !deleted && (
        <>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              ask({
                title: `'${c.name}' 심사 승인`,
                description: "승인하면 설정한 공개 범위로 바로 노출되고 제작자에게 알림이 가요.",
                confirmLabel: "승인",
                note: { label: "메모", placeholder: "제작자에게 함께 보낼 말 (선택)" },
                run: (n) => reviewCharacter(c.id, "approved", n),
                success: "심사를 승인했어요",
              })
            }
          >
            <Check /> 승인
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() =>
              ask({
                title: `'${c.name}' 심사 반려`,
                description: "반려 사유는 제작자 알림에 그대로 보여요.",
                confirmLabel: "반려",
                destructive: true,
                note: { label: "반려 사유", placeholder: "예: 실존 인물로 보이는 이미지가 포함되어 있어요", required: true },
                run: (n) => reviewCharacter(c.id, "rejected", n),
                success: "심사를 반려했어요",
              })
            }
          >
            <X /> 반려
          </Button>
        </>
      )}

      {/* modal={false}: 메뉴가 닫히며 열리는 확인 창과 포커스 잠금이 겹치지 않게 한다 */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="icon-sm" aria-label={`${c.name} 조치`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {deleted ? (
            <DropdownMenuItem
              onSelect={() =>
                ask({
                  title: `'${c.name}' 복구`,
                  confirmLabel: "복구",
                  note: optionalNote,
                  run: (n) => restoreCharacter(c.id, n),
                  success: "캐릭터를 복구했어요",
                })
              }
            >
              삭제 취소(복구)
            </DropdownMenuItem>
          ) : (
            <>
              {c.reviewStatus !== "pending" && (
                <>
                  <DropdownMenuLabel className="text-xs text-muted-foreground">심사</DropdownMenuLabel>
                  {c.reviewStatus !== "approved" && (
                    <DropdownMenuItem
                      onSelect={() =>
                        ask({
                          title: `'${c.name}' 심사 승인`,
                          confirmLabel: "승인",
                          note: { label: "메모", placeholder: "제작자에게 함께 보낼 말 (선택)" },
                          run: (n) => reviewCharacter(c.id, "approved", n),
                          success: "심사를 승인했어요",
                        })
                      }
                    >
                      승인으로 변경
                    </DropdownMenuItem>
                  )}
                  {c.reviewStatus !== "rejected" && (
                    <DropdownMenuItem
                      onSelect={() =>
                        ask({
                          title: `'${c.name}' 심사 반려`,
                          description: "반려하면 공개 목록에서 빠지고 제작자에게 사유가 전달돼요.",
                          confirmLabel: "반려",
                          destructive: true,
                          note: { label: "반려 사유", required: true },
                          run: (n) => reviewCharacter(c.id, "rejected", n),
                          success: "심사를 반려했어요",
                        })
                      }
                    >
                      반려로 변경
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                </>
              )}

              <DropdownMenuLabel className="text-xs text-muted-foreground">운영 상태</DropdownMenuLabel>
              {c.moderation !== "ok" && (
                <DropdownMenuItem
                  onSelect={() =>
                    ask({
                      title: `'${c.name}' 정상으로 되돌리기`,
                      confirmLabel: "정상 처리",
                      note: optionalNote,
                      run: (n) => moderateCharacter(c.id, "ok", n),
                      success: "정상 상태로 되돌렸어요",
                    })
                  }
                >
                  정상으로 되돌리기
                </DropdownMenuItem>
              )}
              {c.moderation !== "hidden" && (
                <DropdownMenuItem
                  onSelect={() =>
                    ask({
                      title: `'${c.name}' 숨김`,
                      description: "목록·검색에서 빠지지만 이미 대화 중인 사용자는 계속 대화할 수 있어요.",
                      confirmLabel: "숨기기",
                      destructive: true,
                      note: requiredNote,
                      run: (n) => moderateCharacter(c.id, "hidden", n),
                      success: "캐릭터를 숨겼어요",
                    })
                  }
                >
                  숨김
                </DropdownMenuItem>
              )}
              {c.moderation !== "violated" && (
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    ask({
                      title: `'${c.name}' 정책 위반 처리`,
                      description: "숨김에 더해 새 대화와 이어 대화가 모두 막혀요.",
                      confirmLabel: "위반 처리",
                      destructive: true,
                      note: requiredNote,
                      run: (n) => moderateCharacter(c.id, "violated", n),
                      success: "정책 위반으로 처리했어요",
                    })
                  }
                >
                  정책 위반 처리
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />

              <DropdownMenuLabel className="text-xs text-muted-foreground">설정</DropdownMenuLabel>
              <FlagItem
                label={c.isAdult ? "성인 지정 해제" : "성인 캐릭터로 지정"}
                onSelect={() =>
                  ask({
                    title: c.isAdult ? "성인 지정 해제" : "성인 캐릭터로 지정",
                    confirmLabel: "변경",
                    note: optionalNote,
                    run: (n) => updateCharacterFlags(c.id, { isAdult: !c.isAdult }, n),
                    success: "변경했어요",
                  })
                }
              />
              {(["public", "link", "private"] as const)
                .filter((v) => v !== c.visibility)
                .map((v) => (
                  <FlagItem
                    key={v}
                    label={v === "public" ? "전체 공개로 전환" : v === "link" ? "링크 공개로 전환" : "비공개로 전환"}
                    onSelect={() =>
                      ask({
                        title: v === "public" ? "전체 공개로 전환" : v === "link" ? "링크 공개로 전환" : "비공개로 전환",
                        confirmLabel: "전환",
                        note: optionalNote,
                        run: (n) => updateCharacterFlags(c.id, { visibility: v }, n),
                        success: "공개 범위를 바꿨어요",
                      })
                    }
                  />
                ))}
              <FlagItem
                label={c.isOfficial ? "공식 캐릭터 해제" : "공식 캐릭터로 지정"}
                onSelect={() =>
                  ask({
                    title: c.isOfficial ? "공식 캐릭터 해제" : "공식 캐릭터로 지정",
                    confirmLabel: "변경",
                    note: optionalNote,
                    run: (n) => updateCharacterFlags(c.id, { isOfficial: !c.isOfficial }, n),
                    success: "변경했어요",
                  })
                }
              />
              <FlagItem
                label={c.isExclusive ? "아른 온리 해제" : "아른 온리로 지정"}
                onSelect={() =>
                  ask({
                    title: c.isExclusive ? "아른 온리 해제" : "아른 온리로 지정",
                    description: `아른 온리 작품은 크리에이터 수익 배분율이 +${Math.round(EXCLUSIVE_BONUS_RATE * 100)}%p(공개 후 ${EXCLUSIVE_NEW_DAYS}일은 +${Math.round((EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE) * 100)}%p) 우대돼요.`,
                    confirmLabel: "변경",
                    note: optionalNote,
                    run: (n) => updateCharacterFlags(c.id, { isExclusive: !c.isExclusive }, n),
                    success: "변경했어요",
                  })
                }
              />
              <FlagItem
                label={c.boosted ? "신작 부스트 끄기" : `신작 부스트 ${BOOST_DAYS}일 켜기`}
                onSelect={() =>
                  ask({
                    title: c.boosted ? "신작 부스트 끄기" : `신작 부스트 ${BOOST_DAYS}일 켜기`,
                    description: "켜면 홈 '신작 부스트' 섹션에 14일 동안 보여요(주간 선정, 크리에이터 운영 정책).",
                    confirmLabel: "변경",
                    note: optionalNote,
                    run: (n) => setCharacterBoost(c.id, !c.boosted, n),
                    success: "변경했어요",
                  })
                }
              />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() =>
                  ask({
                    title: `'${c.name}' 삭제`,
                    description: "목록과 프로필에서 사라지고 대화를 이어 갈 수 없어요. 기록은 남아 복구할 수 있어요.",
                    confirmLabel: "삭제",
                    destructive: true,
                    note: requiredNote,
                    run: (n) => softDeleteCharacter(c.id, n),
                    success: "캐릭터를 삭제했어요",
                  })
                }
              >
                삭제
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {pending && (
        <ReasonDialog
          key={pending.title}
          open
          onOpenChange={(open) => !open && setPending(null)}
          title={pending.title}
          description={pending.description}
          confirmLabel={pending.confirmLabel}
          destructive={pending.destructive}
          note={pending.note}
          onConfirm={async (n) => {
            const result = await pending.run(n);
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            toast.success(pending.success);
            return true;
          }}
        />
      )}
    </div>
  );
}

function FlagItem({ label, onSelect }: { label: string; onSelect: () => void }) {
  return <DropdownMenuItem onSelect={onSelect}>{label}</DropdownMenuItem>;
}
