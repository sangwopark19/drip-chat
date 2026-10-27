"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Loader2, Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { savePinnedTag } from "@/lib/actions/admin-content";

/** 탐색 탭 줄에 고정할 태그 이름 저장·해제 */
export function PinnedTagForm({ current }: { current: string | null }) {
  const [name, setName] = useState(current ?? "");
  const [pending, startTransition] = useTransition();

  function save(value: string, success: string) {
    startTransition(async () => {
      const result = await savePinnedTag(value);
      if (!result.ok) return void toast.error(result.error);
      toast.success(success);
      if (!value) setName("");
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim()) return void toast.error("태그 이름을 입력하세요");
    save(name, "탐색 탭에 고정했어요");
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full flex-wrap gap-2 sm:max-w-md">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={30}
        placeholder="# 없이 태그 이름 (예: 순애)"
        className="h-9 min-w-0 flex-1 rounded-xl"
        aria-label="고정할 태그 이름"
      />
      <Button type="submit" disabled={pending} className="h-9 rounded-xl px-3.5">
        {pending ? <Loader2 className="animate-spin" /> : <Pin />}
        고정
      </Button>
      {current && (
        <Button type="button" variant="outline" disabled={pending} className="h-9 rounded-xl px-3.5" onClick={() => save("", "고정 탭을 없앴어요")}>
          <PinOff />
          해제
        </Button>
      )}
    </form>
  );
}
