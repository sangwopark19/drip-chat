"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Flag, MoreHorizontal, UserX } from "lucide-react";
import { toast } from "sonner";
import { ReportDialog } from "@/components/common/report-dialog";
import { ConfirmAction } from "@/components/creator/confirm-action";
import { withJosa } from "@/lib/josa";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toggleContentBlock, toggleUserBlock } from "@/lib/actions/blocks";

/** 제작자 줄 끝의 더보기 (신고·캐릭터 차단·제작자 차단). 내 작품에는 쓰지 않는다 */
export function CharacterActions({
  characterId,
  characterName,
  creatorId,
  creatorName,
  loggedIn,
}: {
  characterId: string;
  characterName: string;
  creatorId: string;
  creatorName: string;
  loggedIn: boolean;
}) {
  const router = useRouter();
  const [reportOpen, setReportOpen] = useState(false);
  const [confirm, setConfirm] = useState<"character" | "creator" | null>(null);
  const [pending, startTransition] = useTransition();
  const path = `/character/${characterId}`;

  const requireLogin = (fn: () => void) => () => {
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent(path)}`);
    fn();
  };

  const block = (kind: "character" | "creator") =>
    startTransition(async () => {
      const res =
        kind === "character" ? await toggleContentBlock({ kind: "character", value: characterId }) : await toggleUserBlock(creatorId);
      if (!res.ok) return void toast.error(res.error);
      setConfirm(null);
      toast.success(kind === "character" ? "캐릭터를 차단했어요. 홈과 목록에서 더 이상 보이지 않아요." : `${creatorName}님을 차단했어요.`);
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-lg" className="text-muted-foreground" aria-label="더보기" disabled={pending}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onSelect={requireLogin(() => setReportOpen(true))}>
            <Flag /> 캐릭터 신고
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={requireLogin(() => setConfirm("character"))}>
            <Ban /> 캐릭터 차단
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={requireLogin(() => setConfirm("creator"))}>
            <UserX /> 제작자 차단
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmAction
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === "creator" ? `${creatorName}님을 차단할까요?` : `${withJosa(`'${characterName}'`, "을")} 차단할까요?`}
        description={
          confirm === "creator"
            ? "이 제작자의 모든 캐릭터·게시글·댓글이 보이지 않아요. 설정에서 언제든 해제할 수 있어요."
            : "홈·검색·추천에서 이 캐릭터가 보이지 않아요. 설정에서 언제든 해제할 수 있어요."
        }
        confirmLabel="차단"
        destructive
        onConfirm={() => confirm && block(confirm)}
      />
      {loggedIn && <ReportDialog targetType="character" targetId={characterId} open={reportOpen} onOpenChange={setReportOpen} />}
    </>
  );
}
