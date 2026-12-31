import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/character-editor/button";
import { FaceFocusRow } from "@/components/character-editor/face-focus-dialog";
import { Field } from "@/components/character-editor/field";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import type { TabProps } from "@/components/character-editor/types";
import { Input } from "@/components/ui/input";
import { MAIN_CAST_ID } from "@/lib/cast-assets";
import { IMAGE_CODE_MAX } from "@/lib/chat-markdown";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { DRAFT_LIMITS, newDraftId, newImageCode, type DraftImage } from "@/lib/validation/character";
import { mobileCoverId, mobileCoverUrl } from "@/lib/validation/mobile-studio";

/** 앱 제작 화면의 한 줄 입력칸. 편집기 상자(InputBox)와 같은 면과 모서리에 누름 자리 44px을 준다. */
export const inputBox = "h-11 rounded-xl bg-card px-3 dark:bg-card";

// 앱 이미지 ID만 보관한다. 편집기와 미리보기에 쓰는 임시 주소는 이 문서 안에서만 유효하다.
export function useStudioImages(images: DraftImage[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const assets = useRef(new Map<string, { abort: AbortController; url?: string }>());
  const keys = JSON.stringify(images.map(image => mobileCoverId(image.url)).filter(Boolean));
  useEffect(() => {
    const ids = new Set<string>(JSON.parse(keys));
    const map = assets.current;
    for (const [id, entry] of map) {
      if (ids.has(id)) continue;
      entry.abort.abort();
      if (entry.url) URL.revokeObjectURL(entry.url);
      map.delete(id);
    }
    const read = (window as Window & { readCover?: (path: string, signal: AbortSignal) => Promise<Blob> }).readCover;
    if (!read) return;
    for (const id of ids) {
      if (map.has(id)) continue;
      const abort = new AbortController();
      map.set(id, { abort });
      void read("/studio/covers/" + id, abort.signal).then(blob => {
        if (abort.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        map.set(id, { abort, url });
        setUrls(old => ({ ...old, [id]: url }));
      }).catch(() => {
        if (!abort.signal.aborted) setUrls(old => ({ ...old, [id]: "" }));
      });
    }
  }, [keys]);
  useEffect(() => {
    const map = assets.current;
    return () => {
      for (const item of map.values()) {
        item.abort.abort();
        if (item.url) URL.revokeObjectURL(item.url);
      }
      map.clear();
    };
  }, []);
  return images.map(image => ({ ...image, url: urls[mobileCoverId(image.url) ?? ""] ?? "" }));
}

export function appendImage(images: DraftImage[], coverId: string, primary: boolean): DraftImage[] {
  const url = mobileCoverUrl(coverId);
  if (primary) return [{ id: "cover", url, code: "cover", emotion: "표지" }, ...images.slice(1)];
  const code = newImageCode(images.map(i => i.code ?? ""));
  return [...images, { id: newDraftId(), url, code, emotion: "" }];
}

export function StudioImages({ draft, update, upload, primary = false }: TabProps & {
  upload: (file: File, primary: boolean) => void;
  primary?: boolean;
}) {
  const { images, cast } = draft;
  const [remove, setRemove] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const full = !primary && images.length >= CHARACTER_IMAGES_MAX;
  const patch = (id: string, change: Partial<DraftImage>) =>
    update(d => ({ images: d.images.map(image => image.id === id ? { ...image, ...change } : image) }));
  const move = (i: number, to: number) => update(d => {
    const items = [...d.images];
    if (to < 1 || to >= items.length) return {};
    [items[i], items[to]] = [items[to], items[i]];
    return { images: items };
  });
  return <section className="grid min-w-0 gap-4" id={primary ? "character-main-image" : "transfer-asset"}>
    <Field label={primary ? "대표 이미지" : "캐릭터 에셋"} required={primary}
      description="전체 이용가 이미지만 올려 주세요. AI 안전 검사 후 작품에 저장해요. 한 장에 최대 2MB예요.">
      <input ref={picker} type="file" aria-label={primary ? "표지 사진 선택" : "에셋 사진 선택"} hidden
        accept="image/jpeg,image/png,image/webp" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) upload(file, primary);
        }} />
      <Button variant="outline" id={primary ? "studio-cover" : "studio-asset"} type="button"
        disabled={full || (!primary && !images.length)} className="h-11" onClick={() => picker.current?.click()}>
        <Upload />{primary ? (images.length ? "대표 이미지 바꾸기" : "대표 이미지 업로드") : "이미지 추가"}
      </Button>
      {!primary && <p className="text-xs text-muted-foreground">{images.length
        ? `대표 이미지 포함 ${images.length} / ${CHARACTER_IMAGES_MAX}장 · 장면에 그림을 넣을 때 이미지 코드를 사용해요.`
        : "프로필에서 대표 이미지를 먼저 올려 주세요."}</p>}
    </Field>
    {images.map((image, i) => {
      if (primary !== (i === 0)) return null;
      return <article key={image.id} className="grid min-w-0 gap-3 rounded-card border bg-card p-4">
        {image.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image.url} alt={image.emotion || "등록한 그림"} className="mx-auto max-h-56 rounded-lg object-contain" />
        ) : <p className="text-xs text-muted-foreground">이미지를 표시할 수 없으면 작품을 다시 열어 주세요.</p>}
        {!primary && <>
          <Field label="감정·상황" htmlFor={"asset-emotion-" + image.id} required>
            <Input id={"asset-emotion-" + image.id} className={inputBox} value={image.emotion} maxLength={DRAFT_LIMITS.emotion}
              placeholder="예) 웃으며 인사하는 모습" onChange={e => patch(image.id, { emotion: e.target.value })} />
          </Field>
          <Field label="이미지 코드" htmlFor={"asset-code-" + image.id} required>
            <Input id={"asset-code-" + image.id} className={inputBox} value={image.code ?? ""} maxLength={IMAGE_CODE_MAX} onChange={e => patch(image.id, { code: e.target.value })} />
          </Field>
          <label className="grid gap-2 text-sm font-semibold">등장인물
            <select className="h-11 min-w-0 rounded-xl border border-input bg-card px-3 text-base font-normal" value={image.castId ?? ""}
              onChange={e => patch(image.id, { castId: e.target.value || undefined })}>
              <option value="">미분류</option><option value={MAIN_CAST_ID}>주인공</option>
              {cast.filter(m => m.name.trim()).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </>}
        {image.url && <FaceFocusRow image={image} label={image.emotion || "에셋"} update={update} />}
        {!primary && <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon-lg" aria-label="위로" disabled={i <= 1} onClick={() => move(i, i - 1)}><ArrowUp /></Button>
          <Button type="button" variant="outline" size="icon-lg" aria-label="아래로" disabled={i >= images.length - 1} onClick={() => move(i, i + 1)}><ArrowDown /></Button>
          <Button type="button" size="lg" className="ml-auto" variant="outline" onClick={() => setRemove(image.id)}><Trash2 />삭제</Button>
        </div>}
      </article>;
    })}
    <ConfirmDialog open={!!remove} onOpenChange={open => { if (!open) setRemove(undefined); }} title="이 그림을 뺄까요?"
      description="인물 카드에서 사용 중인 얼굴 연결도 해제돼요." confirmLabel="삭제" destructive onConfirm={() => update(d => ({
        images: d.images.filter(i => i.id !== remove),
        cast: d.cast.map(m => m.imageId === remove ? { ...m, imageId: undefined } : m),
      }))} />
  </section>;
}
