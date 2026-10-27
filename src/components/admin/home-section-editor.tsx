"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { HOME_SECTION_KIND_HINT, HOME_SECTION_KIND_LABEL, HOME_SECTION_KINDS, type HomeSectionKind } from "@/lib/actions/admin-options";
import { saveHomeSection } from "@/lib/actions/admin-site";

export type HomeSectionDraft = { id?: string; title: string; kind: string; param: string; active: boolean };

const EMPTY: HomeSectionDraft = { title: "", kind: "trending", param: "", active: true };

export function HomeSectionEditor({
  section,
  categories,
  trigger,
}: {
  section?: HomeSectionDraft;
  categories: { id: string; name: string }[];
  trigger: ReactNode;
}) {
  const initial = section ?? EMPTY;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(initial.title);
  const [kind, setKind] = useState(initial.kind);
  const [param, setParam] = useState(initial.param);
  const [active, setActive] = useState(initial.active);
  const [pending, startTransition] = useTransition();

  function reset(d: HomeSectionDraft) {
    setTitle(d.title);
    setKind(d.kind);
    setParam(d.param);
    setActive(d.active);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const result = await saveHomeSection({ id: section?.id, title, kind: kind as HomeSectionKind, param, active });
      if (!result.ok) return void toast.error(result.error);
      toast.success(section?.id ? "섹션을 수정했어요" : "섹션을 추가했어요");
      setOpen(false);
      if (!section) reset(EMPTY);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (pending) return;
        setOpen(v);
        if (v && section) reset(section);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{section?.id ? "홈 섹션 수정" : "새 홈 섹션"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="section-title">섹션 제목</Label>
            <Input id="section-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} placeholder="예: 오늘 많이 찾은 캐릭터" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>목록 기준</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                setKind(v);
                setParam("");
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {HOME_SECTION_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {HOME_SECTION_KIND_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {kind in HOME_SECTION_KIND_HINT && (
              <p className="text-xs leading-relaxed text-muted-foreground">{HOME_SECTION_KIND_HINT[kind as HomeSectionKind]}</p>
            )}
          </div>
          {kind === "category" && (
            <div className="flex flex-col gap-1.5">
              <Label>카테고리</Label>
              <Select value={param} onValueChange={setParam}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="카테고리 선택" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {kind === "tag" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="section-tag">태그</Label>
              <Input id="section-tag" value={param} onChange={(e) => setParam(e.target.value)} maxLength={30} placeholder="# 없이 태그 이름" />
            </div>
          )}
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm">
            홈에 표시
            <Switch checked={active} onCheckedChange={setActive} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {section?.id ? "저장" : "추가"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
