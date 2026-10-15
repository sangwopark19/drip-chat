"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, ImageIcon, Loader2, MessageCircle, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { deleteImages } from "@/app/(main)/ai-image/actions";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { LibraryImage } from "@/lib/queries/images";
import { POINT_NAME } from "@/lib/config";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cssAspect } from "./api";
import { feedbackLabel, IMAGE_DELETE_MAX } from "./constants";
import { ImageActionBar, ImageRating } from "./image-actions";
import type { ResultImage, StudioCharacter, StudioConfig } from "./types";

const ALL = "__all";
const NO_CHARACTER = "__none";

const SORTS = [
  { value: "recent", label: "최신순" },
  { value: "oldest", label: "오래된순" },
  { value: "rating", label: "별점순" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

export function toResultImage(img: LibraryImage): ResultImage {
  return {
    id: img.id,
    url: img.url,
    prompt: img.prompt,
    aspectRatio: img.aspectRatio,
    isAdult: img.isAdult,
    rating: img.rating,
    feedback: img.feedback,
  };
}

export function Library({
  images,
  characters,
  config,
  limit,
  onReuse,
}: {
  images: LibraryImage[];
  characters: StudioCharacter[];
  config: StudioConfig;
  limit: number;
  onReuse: (image: LibraryImage) => void;
}) {
  const [filter, setFilter] = useState<string>(ALL);
  const [sort, setSort] = useState<Sort>("recent");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filterOptions = useMemo(() => {
    const ids = new Set(images.map((i) => i.characterId).filter(Boolean));
    return characters.filter((c) => ids.has(c.id));
  }, [images, characters]);

  const visible = useMemo(() => {
    const list = images.filter((img) =>
      filter === ALL ? true : filter === NO_CHARACTER ? !img.characterId : img.characterId === filter,
    );
    if (sort === "oldest") return [...list].reverse();
    if (sort === "rating") return [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    return list;
  }, [images, filter, sort]);

  const detailIndex = detailId ? visible.findIndex((i) => i.id === detailId) : -1;
  const detail = detailIndex >= 0 ? visible[detailIndex] : null;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size >= IMAGE_DELETE_MAX) toast.info(`한 번에 ${IMAGE_DELETE_MAX}장까지 고를 수 있어요`);
      else next.add(id);
      return next;
    });
  }

  function stopEditing() {
    setEditing(false);
    setSelected(new Set());
  }

  function remove() {
    const ids = [...selected];
    startTransition(async () => {
      const res = await deleteImages(ids);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`${res.data.deleted}장을 삭제했어요`);
      stopEditing();
    });
  }

  if (!images.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <ImageIcon className="size-6" />
        </span>
        <p className="font-semibold">아직 만든 이미지가 없어요</p>
        <p className="text-sm text-muted-foreground">생성 탭에서 첫 이미지를 만들어 보세요.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger size="sm" className="w-40 rounded-lg" aria-label="캐릭터로 거르기">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value={ALL}>모든 이미지</SelectItem>
            <SelectItem value={NO_CHARACTER}>캐릭터 없음</SelectItem>
            {filterOptions.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name.trim() || "이름 없는 캐릭터"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
          <SelectTrigger size="sm" className="w-28 rounded-lg" aria-label="정렬">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {SORTS.map((s) => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{visible.length}장</span>
        <div className="ml-auto flex gap-1.5">
          {editing ? (
            <>
              <Button type="button" variant="ghost" size="sm" onClick={stopEditing}>
                <X /> 취소
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={!selected.size || pending}
                onClick={() => setConfirmDelete(true)}
              >
                {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
                삭제 {selected.size > 0 && `${selected.size}/${IMAGE_DELETE_MAX}`}
              </Button>
            </>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
              편집
            </Button>
          )}
        </div>
      </div>

      <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2 md:grid-cols-5">
        {visible.map((img) => {
          const checked = selected.has(img.id);
          return (
            <li key={img.id}>
              <button
                type="button"
                onClick={() => (editing ? toggle(img.id) : setDetailId(img.id))}
                className={cn(
                  "group relative block aspect-square w-full overflow-hidden rounded-xl bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  editing && checked && "ring-2 ring-primary",
                )}
                aria-label={editing ? (checked ? "선택 해제" : "선택") : "이미지 자세히 보기"}
                aria-pressed={editing ? checked : undefined}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt="" loading="lazy" className="size-full object-cover transition group-hover:scale-[1.03]" />
                {img.isAdult && (
                  <span className="absolute left-1 top-1 rounded bg-red-600 px-1 text-[10px] font-bold text-white">19</span>
                )}
                {img.fromChat && (
                  <span className="absolute bottom-1 left-1 flex items-center gap-0.5 rounded bg-black/60 px-1 py-0.5 text-[10px] text-white">
                    <MessageCircle className="size-3" /> 대화
                  </span>
                )}
                {editing && (
                  <span
                    className={cn(
                      "absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full border-2 border-white",
                      checked ? "bg-primary" : "bg-black/40",
                    )}
                  >
                    {checked && <Check className="size-3 text-white" />}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {images.length >= limit && (
        <p className="text-center text-xs text-muted-foreground">최근 {limit}장까지 보여 드려요.</p>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`이미지 ${selected.size}장을 삭제할까요?`}
        description={`삭제한 이미지는 되돌릴 수 없고, 차감된 ${POINT_NAME}도 돌려드리지 않아요. 캐릭터 에셋으로 이미 넣은 이미지는 캐릭터에 그대로 남아요.`}
        confirmLabel="삭제"
        destructive
        onConfirm={remove}
      />

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetailId(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>이미지 자세히 보기</DialogTitle>
                <DialogDescription>
                  {relativeTime(detail.createdAt)} · {detail.modelName}
                </DialogDescription>
              </DialogHeader>
              <div className="relative overflow-hidden rounded-xl bg-muted" style={{ aspectRatio: cssAspect(detail.aspectRatio) }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={detail.url} alt="" className="size-full object-contain" />
                {visible.length > 1 && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      disabled={detailIndex <= 0}
                      onClick={() => setDetailId(visible[detailIndex - 1]?.id ?? null)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 text-white hover:bg-black/70"
                      aria-label="이전 이미지"
                    >
                      <ChevronLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      disabled={detailIndex >= visible.length - 1}
                      onClick={() => setDetailId(visible[detailIndex + 1]?.id ?? null)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/55 text-white hover:bg-black/70"
                      aria-label="다음 이미지"
                    >
                      <ChevronRight />
                    </Button>
                  </>
                )}
              </div>
              <ImageSettings image={detail} config={config} />
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onReuse(detail);
                    setDetailId(null);
                  }}
                >
                  <RotateCcw /> 같은 설정으로 다시
                </Button>
              </div>
              <ImageActionBar image={toResultImage(detail)} characters={characters} defaultCharacterId={detail.characterId} />
              <ImageRating key={detail.id} image={toResultImage(detail)} />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 생성 당시 프롬프트·설정 */
export function ImageSettings({
  image,
  config,
}: {
  image: Pick<LibraryImage, "prompt" | "modelName" | "aspectRatio" | "style" | "cost" | "characterName" | "isAdult" | "feedback"> & {
    count?: number;
  };
  config: StudioConfig;
}) {
  const style = config.styles.find((s) => s.id === image.style)?.label ?? (image.style || "자유");
  const rows: [string, string][] = [
    ["모델", image.modelName],
    ["스타일", style],
    ["비율", config.aspectLabels[image.aspectRatio] ?? image.aspectRatio],
    ...(image.count ? ([["장수", `${image.count}장`]] as [string, string][]) : []),
    ["차감", `${image.cost.toLocaleString()} ${POINT_NAME}${image.count ? "" : " / 장"}`],
    ...(image.characterName ? ([["캐릭터", image.characterName]] as [string, string][]) : []),
    ...(image.isAdult ? ([["구분", "성인 이미지"]] as [string, string][]) : []),
    ...(image.feedback ? ([["남긴 의견", feedbackLabel(image.feedback)]] as [string, string][]) : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5 rounded-xl bg-muted/40 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">프롬프트</span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              void navigator.clipboard?.writeText(image.prompt).then(
                () => toast.success("프롬프트를 복사했어요"),
                () => toast.error("복사하지 못했어요"),
              );
            }}
          >
            <Copy /> 복사
          </Button>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{image.prompt}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-3">
        {rows.map(([k, v]) => (
          <div key={k} className="flex min-w-0 flex-col">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="truncate">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
