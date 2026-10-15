"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Flag, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toggleUserBlock } from "@/lib/actions/blocks";
import { ConfirmAction } from "./confirm-action";

/** 크리에이터 프로필 더보기: 사용자 차단·신고 */
export function CreatorMenu({
  creatorId,
  creatorName,
  loggedIn,
  blocked,
}: {
  creatorId: string;
  creatorName: string;
  loggedIn: boolean;
  blocked: boolean;
}) {
  const router = useRouter();
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const requireLogin = (fn: () => void) => () => {
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent(`/creator/${creatorId}`)}`);
    fn();
  };

  const toggleBlock = () =>
    startTransition(async () => {
      const res = await toggleUserBlock(creatorId);
      if (!res.ok) return void toast.error(res.error);
      toast.success(res.data.blocked ? `${creatorName}님을 차단했어요` : "차단을 해제했어요");
      setBlockOpen(false);
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-lg" className="rounded-full" aria-label="더보기" disabled={pending}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onSelect={requireLogin(() => (blocked ? toggleBlock() : setBlockOpen(true)))}>
            <Ban /> {blocked ? "차단 해제" : "사용자 차단"}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={requireLogin(() => setReportOpen(true))}>
            <Flag /> 신고하기
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmAction
        open={blockOpen}
        onOpenChange={setBlockOpen}
        title={`${creatorName}님을 차단할까요?`}
        description="차단하면 이 사용자의 캐릭터·게시글·댓글이 보이지 않고, 서로 팔로우·후원·답글을 할 수 없어요. 언제든 해제할 수 있어요."
        confirmLabel="차단"
        destructive
        onConfirm={toggleBlock}
      />
      {loggedIn && <ReportDialog targetType="user" targetId={creatorId} open={reportOpen} onOpenChange={setReportOpen} />}
    </>
  );
}
