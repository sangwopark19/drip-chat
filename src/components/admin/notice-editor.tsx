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
import { Textarea } from "@/components/ui/textarea";
import { NOTICE_CATEGORIES, NOTICE_CATEGORY_LABEL, type NoticeCategory } from "@/lib/actions/admin-options";
import { saveNotice } from "@/lib/actions/admin-site";
import { fromLocalInput, toLocalInput } from "./format";

export type NoticeDraft = {
  id?: string;
  category: string;
  title: string;
  body: string;
  pinned: boolean;
  published: boolean;
  publishedAt: string | null;
};

const EMPTY: NoticeDraft = { category: "notice", title: "", body: "", pinned: false, published: true, publishedAt: null };

/** 공지 작성·수정 창 */
export function NoticeEditor({ notice, trigger }: { notice?: NoticeDraft; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const initial = notice ?? EMPTY;
  const [category, setCategory] = useState(initial.category);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [pinned, setPinned] = useState(initial.pinned);
  const [published, setPublished] = useState(initial.published);
  const [publishedAt, setPublishedAt] = useState(toLocalInput(initial.publishedAt));
  const [pending, startTransition] = useTransition();

  function reset() {
    setCategory(initial.category);
    setTitle(initial.title);
    setBody(initial.body);
    setPinned(initial.pinned);
    setPublished(initial.published);
    setPublishedAt(toLocalInput(initial.publishedAt));
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    startTransition(async () => {
      const result = await saveNotice({
        id: notice?.id,
        category: category as NoticeCategory,
        title,
        body,
        pinned,
        published,
        publishedAt: fromLocalInput(publishedAt),
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(notice?.id ? "공지를 수정했어요" : "공지를 등록했어요");
      setOpen(false);
      if (!notice) reset();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (pending) return;
        setOpen(v);
        if (v && notice) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{notice?.id ? "공지 수정" : "새 공지"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex max-h-[70dvh] flex-col gap-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="flex flex-col gap-1.5">
              <Label>분류</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {NOTICE_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {NOTICE_CATEGORY_LABEL[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notice-title">제목</Label>
              <Input id="notice-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="notice-body">내용</Label>
            <Textarea
              id="notice-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={12}
              maxLength={20_000}
              placeholder="줄바꿈은 그대로 보여요."
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="notice-at">게시일</Label>
              <Input id="notice-at" type="datetime-local" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} />
              <span className="text-[11px] text-muted-foreground">비우면 지금 시각</span>
            </div>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm">
              공개
              <Switch checked={published} onCheckedChange={setPublished} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm">
              상단 고정
              <Switch checked={pinned} onCheckedChange={setPinned} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {notice?.id ? "저장" : "등록"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
