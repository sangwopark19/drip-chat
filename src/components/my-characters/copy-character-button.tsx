"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { copyMyCharacter } from "@/app/(main)/my/characters/actions";
import { Button } from "@/components/ui/button";

/** 내 캐릭터를 임시 저장 상태로 복제하고 편집 화면으로 이동한다 */
export function CopyCharacterButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await copyMyCharacter(id);
          if (!res.ok) return void toast.error(res.error);
          toast.success("복사본을 임시 저장으로 만들었어요");
          router.push(`/character/${res.data.id}/edit`);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" /> : <Copy />}
      복사
    </Button>
  );
}
