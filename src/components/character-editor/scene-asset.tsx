import { useState, type RefObject } from "react";
import { ImagePlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MULTI_IMAGE_MAX } from "@/lib/chat-markdown";
import { sceneImageIssues, sceneImages } from "@/lib/opening-scene";
import type { DraftImage } from "@/lib/validation/character";
import { Button } from "./button";
import { InfoTip } from "./field";

export function SceneAssetButton({ label, field, images, onChange }: {
  label: string; field: RefObject<HTMLTextAreaElement | null>; images: DraftImage[]; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const visible = new Set(sceneImages(images).assets.map(i => i.id));
  function insert(code: string) {
    const input = field.current;
    if (!input) return;
    const start = input.selectionStart;
    const before = input.value.slice(0, start);
    const prefix = /[\p{L}\p{N}_]$/u.test(before) ? " " : "";
    const mark = prefix + "img:[" + code + "]";
    // 삽입 위치에 선택한 글이 있어도 지우지 않는다.
    onChange(before + mark + input.value.slice(start));
    setOpen(false);
    requestAnimationFrame(() => {
      input.focus({ preventScroll: true });
      input.setSelectionRange(start + mark.length, start + mark.length);
    });
  }
  return (
    <>
      <Button type="button" size="sm" variant="outline" aria-label={label + " 에셋 삽입"} onClick={() => setOpen(true)}>
        <ImagePlus /> 에셋 삽입
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[80dvh] overflow-y-auto" onCloseAutoFocus={e => { e.preventDefault(); field.current?.focus({ preventScroll: true }); }}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-1">{label} 에셋 삽입
              <InfoTip label="상세에서 보이는 그림">각 칸의 공개 에셋은 상세에서 최대 {MULTI_IMAGE_MAX}장까지 보여요. 상세를 봐도 앨범은 열리지 않아요.</InfoTip>
            </DialogTitle>
            <DialogDescription>커서 위치에 그림 코드를 넣어요.</DialogDescription>
          </DialogHeader>
          {!images.length && <p className="text-sm">「캐릭터 에셋」 탭에서 그림을 먼저 올려 주세요.</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-track-mask>
            {images.map(i => (
              <button key={i.id} type="button" disabled={!i.code} className="min-w-0 rounded-lg p-1 text-sm hover:bg-accent disabled:opacity-50"
                onClick={() => i.code && insert(i.code)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.url} loading="lazy" alt="" className="mb-1 aspect-square w-full rounded-lg object-cover" />
                <span className="block truncate font-medium">{i.emotion || i.code}</span>
                <span className="text-xs text-muted-foreground">{!i.code ? "코드 필요" : visible.has(i.id) ? "상세에도 표시" : "대화방 전용"}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SceneAssetNotice({ value, images }: { value: string; images: DraftImage[] }) {
  if (!/img:|!\[/i.test(value)) return null;
  const { privateCount, missing, overflow } = sceneImageIssues(value, images);
  if (!privateCount && !missing && !overflow) return null;
  return (
    <p role="status" className="text-xs leading-relaxed text-muted-foreground">
      상세에서 제외돼요 · {[
        privateCount && `대화방 전용 ${privateCount}장`,
        missing && `삭제됐거나 코드를 찾을 수 없는 그림 ${missing}장`,
        overflow && `공개 ${MULTI_IMAGE_MAX}장 한도 초과 ${overflow}장`,
      ].filter(Boolean).join(" · ")}
    </p>
  );
}
