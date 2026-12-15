"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { BANNER_TYPE_LABEL, BANNER_TYPES, type BannerType } from "@/lib/actions/admin-options";
import { saveBanner } from "@/lib/actions/admin-site";
import { fromLocalInput, toLocalInput } from "./format";

export type BannerDraft = {
  id?: string;
  type: string;
  label: string;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  href: string;
  tags: string[];
  startsAt: string | null;
  endsAt: string | null;
  sortOrder: number;
  active: boolean;
};

const EMPTY: BannerDraft = {
  type: "hero",
  label: "",
  title: "",
  subtitle: "",
  imageUrl: null,
  href: "/",
  tags: [],
  startsAt: null,
  endsAt: null,
  sortOrder: 0,
  active: true,
};

export function BannerEditor({ banner, trigger }: { banner?: BannerDraft; trigger: ReactNode }) {
  const initial = banner ?? EMPTY;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => toForm(initial));
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      set("imageUrl", await uploadImage(file));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!/^-?\d+$/.test(draft.sortOrder.trim())) return void toast.error("정렬 순서는 정수로 입력하세요");
    startTransition(async () => {
      const result = await saveBanner({
        id: banner?.id,
        type: draft.type as BannerType,
        label: draft.label,
        title: draft.title,
        subtitle: draft.subtitle,
        imageUrl: draft.imageUrl,
        href: draft.href,
        tags: draft.tags
          .split(/[,\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        startsAt: fromLocalInput(draft.startsAt),
        endsAt: fromLocalInput(draft.endsAt),
        sortOrder: Number(draft.sortOrder),
        active: draft.active,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(banner?.id ? "배너를 수정했어요" : "배너를 추가했어요");
      setOpen(false);
      if (!banner) setDraft(toForm(EMPTY));
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (pending || uploading) return;
        setOpen(v);
        if (v && banner) setDraft(toForm(banner));
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{banner?.id ? "배너 수정" : "새 배너"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex max-h-[72dvh] flex-col gap-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
            <div className="flex flex-col gap-1.5">
              <Label>노출 위치</Label>
              <Select value={draft.type} onValueChange={(v) => set("type", v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {BANNER_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {BANNER_TYPE_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Field id="banner-label" label="라벨" hint="제목 위 작은 글씨 (예: 이벤트)">
              <Input id="banner-label" value={draft.label} onChange={(e) => set("label", e.target.value)} maxLength={20} />
            </Field>
          </div>
          <Field id="banner-title" label="제목" hint="상단 캐러셀은 그림에 글자가 들어 있으면 라벨, 제목, 부제, 태그를 모두 비워 두세요. 그림만 보여요">
            <Input id="banner-title" value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={80} required={draft.type !== "hero"} />
          </Field>
          <Field id="banner-subtitle" label="부제">
            <Input id="banner-subtitle" value={draft.subtitle} onChange={(e) => set("subtitle", e.target.value)} maxLength={120} />
          </Field>

          <div className="flex flex-col gap-1.5">
            <Label>이미지</Label>
            <div className="flex items-center gap-3">
              <div className="relative aspect-[16/9] w-40 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-muted">
                {draft.imageUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={draft.imageUrl} alt="" className="size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => set("imageUrl", null)}
                      className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
                      aria-label="이미지 빼기"
                    >
                      <X className="size-3.5" />
                    </button>
                  </>
                ) : (
                  <span className="flex size-full items-center justify-center text-xs text-muted-foreground">없음</span>
                )}
              </div>
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
                이미지 올리기
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="banner-href" label="링크" hint="/로 시작하는 경로 또는 https:// 주소">
              <Input id="banner-href" value={draft.href} onChange={(e) => set("href", e.target.value)} maxLength={500} required />
            </Field>
            <Field id="banner-tags" label="태그" hint="쉼표로 구분, 최대 5개">
              <Input id="banner-tags" value={draft.tags} onChange={(e) => set("tags", e.target.value)} placeholder="로맨스, 판타지" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="banner-start" label="시작" hint="비우면 바로">
              <Input id="banner-start" type="datetime-local" value={draft.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
            </Field>
            <Field id="banner-end" label="종료" hint="비우면 계속">
              <Input id="banner-end" type="datetime-local" value={draft.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="banner-sort" label="정렬 순서" hint="작을수록 앞">
              <Input
                id="banner-sort"
                type="number"
                inputMode="numeric"
                value={draft.sortOrder}
                onChange={(e) => set("sortOrder", e.target.value)}
              />
            </Field>
            <label className="flex items-center justify-between gap-2 self-end rounded-xl border border-border/70 px-3 py-2 text-sm">
              활성
              <Switch checked={draft.active} onCheckedChange={(v) => set("active", v)} />
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || uploading}>
              {pending && <Loader2 className="animate-spin" />}
              {banner?.id ? "저장" : "추가"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type FormState = Omit<BannerDraft, "tags" | "startsAt" | "endsAt" | "sortOrder" | "id"> & {
  tags: string;
  startsAt: string;
  endsAt: string;
  sortOrder: string;
};

function toForm(b: BannerDraft): FormState {
  return {
    type: b.type,
    label: b.label,
    title: b.title,
    subtitle: b.subtitle,
    imageUrl: b.imageUrl,
    href: b.href,
    tags: b.tags.join(", "),
    startsAt: toLocalInput(b.startsAt),
    endsAt: toLocalInput(b.endsAt),
    sortOrder: String(b.sortOrder),
    active: b.active,
  };
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}
