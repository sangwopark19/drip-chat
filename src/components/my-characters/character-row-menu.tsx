"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Download, Eye, ImagePlus, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { copyMyCharacter, deleteMyCharacter } from "@/app/(main)/my/characters/actions";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const ITEM = "min-h-11 gap-2 px-3";

/**
 * 내 작품 줄의 더보기: 보기·AI 에셋·복사·내보내기·삭제.
 * 자주 쓰는 수정·통계는 줄에 버튼으로 두고, 나머지는 여기에 모은다. 삭제는 확인 창을 한 번 더 거친다.
 */
export function CharacterRowMenu({ id, name, assetHref }: { id: string; name: string; assetHref: string }) {
  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);

  // 복사본은 임시 저장 상태로 만들고 바로 편집 화면으로 간다.
  const copy = () =>
    startTransition(async () => {
      const res = await copyMyCharacter(id);
      if (!res.ok) return void toast.error(res.error);
      toast.success("복사본을 임시 저장으로 만들었어요");
      router.push(`/character/${res.data.id}/edit`);
    });

  const remove = () =>
    startTransition(async () => {
      const result = await deleteMyCharacter(id);
      if (!result.ok) return void toast.error(result.error);
      toast.success("작품을 삭제했어요");
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label={`${name} 더보기`}
            disabled={pending}
            className="-mr-2 text-muted-foreground hover:text-foreground sm:mr-0"
          >
            {pending ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem asChild className={ITEM}>
            <Link href={`/character/${id}`} prefetch={false}>
              <Eye /> 보기
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={ITEM}>
            <Link href={assetHref} prefetch={false}>
              <ImagePlus /> AI 에셋
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={copy} className={ITEM}>
            <Copy /> 복사
          </DropdownMenuItem>
          {/* 데이터 이동권: 설정·프롬프트·시작 상황·로어북을 파일로 내려받는다 (제작자 운영 정책 4절) */}
          <DropdownMenuItem asChild className={ITEM}>
            <a href={`/api/characters/${id}/export`} download>
              <Download /> 내보내기
            </a>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" className={ITEM} onSelect={() => setDeleteOpen(true)}>
            <Trash2 /> 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          // 확인 창은 메뉴에서 열려 돌아갈 자리를 모르므로, 닫히면 키보드 초점을 더보기 버튼으로 돌려 놓는다.
          if (!open) requestAnimationFrame(() => triggerRef.current?.focus());
        }}
        title="작품을 삭제할까요?"
        description={`'${name}' 작품이 목록과 검색에서 사라지고 새 대화를 시작할 수 없게 돼요. 이미 대화하던 사용자에게는 삭제된 캐릭터라고 안내되며, 되돌릴 수 없어요.`}
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />
    </>
  );
}
