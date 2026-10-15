"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addPrimaryTag } from "@/lib/actions/admin-content";

/** 태그 이름으로 대표 태그 추가 (없는 태그면 새로 만든다) */
export function PrimaryTagAdd() {
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!name.trim()) return void toast.error("태그 이름을 입력하세요");
    startTransition(async () => {
      const result = await addPrimaryTag(name);
      if (!result.ok) return void toast.error(result.error);
      toast.success("대표 태그에 추가했어요");
      setName("");
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full gap-2 sm:max-w-sm">
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="# 없이 태그 이름" className="h-9 rounded-xl" aria-label="대표 태그 이름" />
      <Button type="submit" disabled={pending} className="h-9 rounded-xl px-3.5">
        {pending ? <Loader2 className="animate-spin" /> : <Plus />}
        추가
      </Button>
    </form>
  );
}
