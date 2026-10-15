"use client";

import { useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteMyCharacter } from "@/app/(main)/my/characters/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function DeleteCharacterButton({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();

  function onDelete() {
    startTransition(async () => {
      const result = await deleteMyCharacter(id);
      if (!result.ok) return void toast.error(result.error);
      toast.success("캐릭터를 삭제했어요");
    });
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={pending} className="text-destructive hover:text-destructive">
          {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
          삭제
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>캐릭터를 삭제할까요?</AlertDialogTitle>
          <AlertDialogDescription>
            &apos;{name}&apos; 캐릭터가 목록과 검색에서 사라지고 새 대화를 시작할 수 없게 돼요. 이미 대화하던 사용자에게는 삭제된
            캐릭터라고 안내되며, 되돌릴 수 없어요.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDelete}>
            삭제
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
