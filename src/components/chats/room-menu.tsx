"use client";

import { useState, useTransition } from "react";
import { Bookmark, Loader2, MoreVertical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ResumeDialog } from "./resume-dialog";
import { roomReadings } from "@/components/chat/room-reading";
import { deleteRoom } from "@/app/(main)/chats/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";

/**
 * 대화방 하나의 ⋮ 메뉴. 삭제는 확인 창을 거친다.
 * /chats는 방문 분석이 aria-label만 클릭 이름으로 남기므로(lib/analytics/shared.ts clickLabel) 버튼 이름에 캐릭터 이름을 넣지 않는다.
 */
export function RoomMenu({ roomId, characterName, hint, className }: { roomId: string; hint?: string | null; characterName: string; className?: string }) {
  const [resume, setResume] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  function onDelete() {
    startTransition(async () => {
      const result = await deleteRoom(roomId);
      if (!result.ok) return void toast.error(result.error);
      roomReadings.forget(roomId);
      toast.success("대화방을 삭제했어요");
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            disabled={pending}
            aria-label="대화방 메뉴"
            className={cn("shrink-0 rounded-full text-muted-foreground hover:text-foreground", className)}
          >
            {pending ? <Loader2 className="animate-spin" /> : <MoreVertical />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {hint !== undefined && (
            <DropdownMenuItem className="min-h-11 px-3" onSelect={() => setResume(true)}>
              <Bookmark />
              다음에 계속
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="min-h-11 px-3" variant="destructive" onSelect={() => setConfirm(true)}>
            <Trash2 />
            대화방 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {resume && <ResumeDialog roomId={roomId} hint={hint} onClose={() => setResume(false)} />}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화방을 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>{withJosa(characterName, "와")} 나눈 대화가 모두 사라지며 되돌릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
