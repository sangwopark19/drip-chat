"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  CheckSquare,
  ChevronDown,
  Copy,
  Crown,
  EllipsisVertical,
  GripVertical,
  ImageIcon,
  Loader2,
  Lock,
  LockOpen,
  Plus,
  ScanFace,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { releaseEditorUploads } from "@/lib/actions/uploads";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ALL_ASSETS, assignSelected, filterAssets, imageOwner, MAIN_CAST_ID, ownerCounts, UNCLASSIFIED } from "@/lib/cast-assets";
import { characterFileUrls } from "@/lib/character-files";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { newDraftId, type DraftImage } from "@/lib/validation/character";
import { Button } from "./button";
import { AiImageOverlay } from "./ai-image-overlay";
import { AiLibraryDialog } from "./ai-library-dialog";
import { pruneSelection, removeSelected, selectionState, setSelectedHidden, toggleAll, toggleSelection } from "./asset-selection";
import { UploadSourceDialog } from "./asset-upload-dialog";
import { ConfirmDialog } from "./confirm-dialog";
import { FilenameDialog } from "./filename-dialog";
import { availableUploads, type DeviceUpload } from "./filename-suggestions";
import { EmotionDrawer } from "./emotion-drawer";
import { FaceFocusDialog, setImageFace } from "./face-focus-dialog";
import { InfoTip, RequiredMark } from "./field";
import { appendImages, moveImage, promoteToMain, replaceImageUrl } from "./main-image";
import { MENU, TAP } from "./tap";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";

/** 에셋 삭제 「되돌리기」 알림. 저장하면 닫는다(저장 뒤 뺀 이미지의 업로드 한도를 돌려주며 파일을 지우므로) */
const undoToasts = new Set<string | number>();

export function dismissAssetUndo() {
  for (const id of undoToasts) toast.dismiss(id);
  undoToasts.clear();
}

/**
 * 지운 이미지 중 남은 목록에 없는 주소: 오늘 올렸고 어디서도 쓰지 않으면 서버가 파일을 지우고 업로드 한도를 돌려준다.
 * 같은 그림을 썸네일로도 쓰고 있으면 남긴다(아직 저장하지 않은 초안의 썸네일은 서버가 모른다).
 */
function releaseRemoved(removed: readonly DraftImage[], remaining: TabProps["draft"]) {
  const kept = new Set(characterFileUrls(remaining));
  const urls = [...new Set(removed.map((i) => i.url))].filter((url) => !kept.has(url));
  if (urls.length) void releaseEditorUploads(urls).catch(() => undefined);
}

/** 「업로드」·「AI 생성」을 새 에셋 추가로 쓸지, 한 장 교체로 쓸지 */
type Target = { kind: "add" } | { kind: "replace"; index: number };
type Dialog = "source" | "library" | "ai";

/** 사진 위 버튼: 누름 자리는 44px, 보이는 크기는 28px */
const PHOTO_BUTTON =
  "flex size-7 items-center justify-center rounded-md bg-black/60 text-white group-focus-visible/grip:ring-2 group-focus-visible/grip:ring-ring";

/** 3. 캐릭터 에셋: 상황별 에셋 (투킷과 같다). 대표 이미지(0번)는 맨 앞에 고정한다 */
export function AssetTab({
  draft,
  update,
  problems,
  imageConfig,
  characterId,
  uploads,
  onUpload,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string; uploads: DeviceUpload[]; onUpload: (file: DeviceUpload) => void }) {
  const [suggesting, setSuggesting] = useState(false);
  const addFileRef = useRef<HTMLInputElement>(null);
  const replaceFileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<Target>({ kind: "add" });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [replacing, setReplacing] = useState<number | null>(null);
  const [emotionIndex, setEmotionIndex] = useState<number | null>(null);
  /** 대화방 얼굴 위치를 조정 중인 그림 ID (순서가 바뀌어도 같은 그림을 가리키게 ID로 둔다) */
  const [faceId, setFaceId] = useState<string | null>(null);
  const [showCodes, setShowCodes] = useState(false);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  /** 일괄 선택 모드와 고른 이미지 ID */
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  /** 인물별 거르기(전체·본인·인물·미분류)와 검색어 */
  const [owner, setOwner] = useState<string>(ALL_ASSETS);
  const [query, setQuery] = useState("");

  const images = draft.images;
  const candidates = availableUploads(images, uploads);
  // 인물 카드가 있는 작품만 인물 분류를 쓴다 (이름이 있는 카드).
  const cast = useMemo(() => draft.cast.filter((m) => m.name.trim()), [draft.cast]);
  const castIds = useMemo(() => new Set(cast.map((m) => m.id)), [cast]);
  const mainName = draft.name.trim() || "캐릭터 본인";
  const ownerFilter = owner === ALL_ASSETS || owner === MAIN_CAST_ID || owner === UNCLASSIFIED || castIds.has(owner) ? owner : ALL_ASSETS;
  const shown = useMemo(
    () => filterAssets(images, { owner: ownerFilter, query, cast, mainName }),
    [images, ownerFilter, query, cast, mainName],
  );
  const shownImages = useMemo(() => shown.map((e) => e.image), [shown]);
  const filtered = ownerFilter !== ALL_ASSETS || query.trim() !== "";
  const counts = useMemo(() => ownerCounts(images, cast), [images, cast]);
  const ownerChips = [
    { value: ALL_ASSETS, label: "전체" },
    { value: MAIN_CAST_ID, label: mainName },
    ...cast.map((m) => ({ value: m.id, label: m.name })),
    { value: UNCLASSIFIED, label: "미분류" },
  ];
  const ownerName = (castId: string | undefined) =>
    castId === MAIN_CAST_ID ? mainName : castId && castIds.has(castId) ? (cast.find((m) => m.id === castId)?.name ?? "미분류") : "미분류";
  const hasMain = images.length > 0;
  const remaining = CHARACTER_IMAGES_MAX - images.length;
  const hiddenCount = images.filter((image, index) => index > 0 && image.hidden).length;
  const usedEmotions = useMemo(() => [...new Set(images.slice(1).map((i) => i.emotion.trim()).filter(Boolean))], [images]);
  const busy = progress !== null || replacing !== null;
  // 거르기·검색으로 보이는 에셋만 고른 것으로 친다 (안 보이는 에셋이 일괄 작업에 섞이지 않게).
  const selected = useMemo(() => pruneSelection(picked, shownImages), [picked, shownImages]);
  const allState = selectionState(selected, shownImages);
  const coverSelected = images.length > 0 && selected.has(images[0].id);
  const removableCount = selected.size - (coverSelected ? 1 : 0);

  function openAdd(next: Dialog) {
    if (!hasMain) return void toast.info("프로필 탭에서 대표 이미지를 먼저 등록해 주세요");
    if (remaining <= 0) return void toast.info(`에셋은 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어요`);
    setTarget({ kind: "add" });
    setDialog(next);
  }

  function openReplace(index: number, next: Dialog) {
    setTarget({ kind: "replace", index });
    setDialog(next);
  }

  /** 새 에셋을 뒤에 붙인다. 연속 업로드에서도 최신 목록에 붙도록 함수형 업데이트를 쓴다. 넣을 수 있는 개수를 돌려준다 */
  function append(added: Omit<DraftImage, "id">[]) {
    update((d) => {
      const result = appendImages(d.images, added);
      return result.added ? { images: result.images } : {};
    });
    return appendImages(images, added).added;
  }

  function replace(index: number, url: string) {
    const existing = images.findIndex((i) => i.url === url);
    if (existing >= 0 && existing !== index) return void toast.info("이미 에셋에 들어 있는 이미지예요");
    update((d) => ({ images: replaceImageUrl(d.images, index, url) }));
  }

  async function handleAddFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (addFileRef.current) addFileRef.current.value = "";
    if (!files.length) return;
    const batch = files.slice(0, Math.max(remaining, 0));
    if (files.length > batch.length) toast.info(`에셋은 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어 ${batch.length}장만 올려요`);
    if (!batch.length) return;
    setProgress({ done: 0, total: batch.length });
    for (const [i, file] of batch.entries()) {
      try {
        const url = await uploadImage(file);
        const id = newDraftId();
        update(d => ({ images: appendImages(d.images, [{ id, url, emotion: "" }]).images }));
        onUpload({ id, url, filename: file.name });
      } catch (error) {
        toast.error(`${i + 1}번째 그림 · ${error instanceof Error ? error.message : "이미지를 올리지 못했어요"}`);
      }
      setProgress({ done: i + 1, total: batch.length });
    }
    setProgress(null);
  }

  async function handleReplaceFile(file: File | undefined) {
    if (replaceFileRef.current) replaceFileRef.current.value = "";
    if (!file || target.kind !== "replace") return;
    const index = target.index;
    setReplacing(index);
    try {
      replace(index, await uploadImage(file));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
    } finally {
      setReplacing(null);
    }
  }

  function addFromAi(url: string) {
    if (target.kind === "replace") return replace(target.index, url);
    if (append([{ url, emotion: "" }])) toast.success("에셋에 넣었어요. 감정을 골라 주세요");
  }

  function addFromLibrary(urls: string[]) {
    if (target.kind === "replace") {
      if (urls[0]) replace(target.index, urls[0]);
      return;
    }
    append(urls.map((url) => ({ url, emotion: "" })));
  }

  function patchImage(index: number, patch: Partial<DraftImage>) {
    update((d) => ({ images: d.images.map((img, i) => (i === index ? { ...img, ...patch } : img)) }));
  }

  function remove(index: number) {
    const removed = images[index];
    const crop = draft.imageCrops?.assets?.find(c => c.url === removed?.url);
    if (index < 1 || !removed) return;
    update((d) => ({ images: d.images.filter((_, i) => i !== index) }));
    const toastId = toast("에셋을 삭제했어요", {
      onDismiss: () => undoToasts.delete(toastId),
      onAutoClose: () => undoToasts.delete(toastId),
      action: {
        label: "되돌리기",
        onClick: () =>
          update((d) =>
            d.images.some((i) => i.id === removed.id)
              ? {}
              : {
                  images: [...d.images.slice(0, index), removed, ...d.images.slice(index)].slice(0, CHARACTER_IMAGES_MAX),
                  ...(crop && { imageCrops: { ...d.imageCrops, assets: [...d.imageCrops?.assets ?? [], crop] } }),
                },
          ),
      },
    });
    undoToasts.add(toastId);
  }

  function exitSelecting() {
    setSelecting(false);
    setPicked(new Set());
  }

  function bulkHidden(hidden: boolean) {
    const result = setSelectedHidden(images, selected, hidden);
    update((d) => ({ images: setSelectedHidden(d.images, selected, hidden).images }));
    if (result.skippedCover) toast.info("대표 이미지는 늘 공개라 빼고 바꿨어요");
    if (result.changed) toast.success(`에셋 ${result.changed}장을 ${hidden ? "비공개" : "공개"}로 바꿨어요`);
    else if (!result.skippedCover) toast.info(`고른 에셋이 이미 모두 ${hidden ? "비공개" : "공개"}예요`);
  }

  function bulkRemove() {
    const result = removeSelected(images, selected);
    update((d) => ({ images: removeSelected(d.images, selected).images }));
    releaseRemoved(result.removed, { ...draft, images: result.images });
    setPicked(new Set());
    if (result.removed.length) toast.success(`에셋 ${result.removed.length}장을 삭제했어요`);
    if (result.skippedCover) toast.info("대표 이미지는 지우지 않았어요");
  }

  /** 고른 에셋을 한 사람에게 지정 (castId 없음 = 미분류) */
  function bulkAssign(castId: string | undefined) {
    const result = assignSelected(images, selected, castId);
    update((d) => ({ images: assignSelected(d.images, selected, castId).images }));
    if (result.skippedCover) toast.info("대표 이미지는 늘 캐릭터 본인이라 빼고 지정했어요");
    if (result.changed) toast.success(`에셋 ${result.changed}장을 ${castId ? `'${ownerName(castId)}'(으)로` : "미분류로"} 지정했어요`);
    else if (!result.skippedCover) toast.info("고른 에셋이 이미 모두 그렇게 지정돼 있어요");
  }

  function assignOne(index: number, castId: string | undefined) {
    update((d) => ({
      images: d.images.map((img, i) => {
        if (i !== index) return img;
        if (castId) return { ...img, castId };
        const rest = { ...img };
        delete rest.castId;
        return rest;
      }),
    }));
  }

  function makeMain(index: number) {
    update((d) => ({ images: promoteToMain(d.images, index) }));
    toast.success("대표 이미지로 설정됐어요");
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(`img:${code}`);
      toast.success("이미지 코드가 복사되었습니다");
    } catch {
      toast.error("복사하지 못했어요");
    }
  }

  // 끌어서 순서 바꾸기: 손잡이에서 포인터를 잡고(마우스·터치 공통) 놓은 카드 자리로 옮긴다.
  function onHandlePointerDown(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ from: index, over: index });
  }

  function onHandlePointerMove(e: PointerEvent<HTMLButtonElement>) {
    if (!drag) return;
    if (e.clientY < 80) window.scrollBy(0, -16);
    else if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 16);
    const card = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-asset-index]");
    const over = card ? Number(card.dataset.assetIndex) : drag.over;
    if (over >= 1 && over !== drag.over) setDrag({ ...drag, over });
  }

  function onHandlePointerUp() {
    if (drag && drag.from !== drag.over) update((d) => ({ images: moveImage(d.images, drag.from, drag.over) }));
    setDrag(null);
  }

  function onHandleKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    update((d) => ({ images: moveImage(d.images, index, index + delta) }));
  }

  const replaceIndex = target.kind === "replace" ? target.index : null;
  const emotionImage = emotionIndex !== null ? images[emotionIndex] : undefined;
  const faceImage = faceId ? images.find((i) => i.id === faceId) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-[15px] font-semibold">
          상황별 에셋
          <RequiredMark />
        </span>
        <p className="text-xs leading-relaxed text-muted-foreground">
          용량은 5MB 이하를 권장하며, 부적절한 이미지는 제한될 수 있어요
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button id="transfer-asset" type="button" variant="outline" disabled={busy} onClick={() => openAdd("source")} className="h-12 text-sm">
          {progress ? <Loader2 className="animate-spin" /> : <Plus />}
          {progress ? `업로드 중 ${progress.done}/${progress.total}` : "업로드"}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => openAdd("ai")} className="h-12 text-sm text-primary">
          <Sparkles /> AI 생성
        </Button>
      </div>

      {candidates.length > 0 && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => setSuggesting(true)} className="h-11">
          파일명으로 상황 채우기 · {candidates.length}장
        </Button>
      )}
      {suggesting && <FilenameDialog images={images} uploads={candidates} update={update} onClose={() => setSuggesting(false)} />}

      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-muted-foreground">
          <span>
            <b className="font-semibold text-foreground">{images.length}장</b> / {CHARACTER_IMAGES_MAX}장
          </span>
          <span aria-hidden className="h-3 w-px bg-border" />
          <span className="flex items-center gap-0.5">
            <LockOpen className="size-3" /> 공개 {images.length - hiddenCount}장
          </span>
          <span aria-hidden className="h-3 w-px bg-border" />
          <span className="flex items-center gap-0.5">
            <Lock className="size-3" /> 비공개 {hiddenCount}장
          </span>
        </p>
        <span className="flex shrink-0 items-center gap-2.5">
          <InfoTip label="이미지 코드 설명">
            <b className="text-foreground">이미지 코드(Slug)란?</b>
            {
              "\n캐릭터 이미지에 자동으로 붙는 고유 코드로 이미지를 정확히 불러오는 데 사용됩니다\n- 캐릭터 제작 시 자동 생성되며, 이미지와 1:1로 연결됩니다\n- 멀티 이미지 기능이 켜진 채팅방에서 자동 적용됩니다\n- 프롬프트나 답변에 img:코드를 쓰면 그 자리에 이미지가 보여요"
            }
          </InfoTip>
          <Label htmlFor="asset-codes" className="text-xs font-medium">
            이미지 코드
          </Label>
          <Switch id="asset-codes" size="sm" className={TAP} checked={showCodes} onCheckedChange={setShowCodes} />
        </span>
      </div>

      {images.length > 1 && (
        <div className="flex flex-col gap-2">
          <div className="relative">
            <label htmlFor="asset-search" className="sr-only">
              에셋 검색
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="asset-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={cast.length ? "감정·이미지 코드·인물 이름으로 찾기" : "감정·이미지 코드로 찾기"}
              className="h-11 pl-9 text-sm"
            />
          </div>
          {cast.length > 0 && (
            <div role="group" aria-label="인물별로 보기" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {ownerChips.map((chip) => {
                const active = ownerFilter === chip.value;
                return (
                  <button
                    key={chip.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOwner(chip.value)}
                    className={cn(
                      "flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
                      active ? "border-foreground bg-foreground text-background" : "border-border hover:bg-accent/50",
                    )}
                  >
                    <span className="max-w-32 truncate">{chip.label}</span>
                    <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>{counts[chip.value] ?? 0}</span>
                  </button>
                );
              })}
            </div>
          )}
          {filtered && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {shown.length}장 보는 중 · 거르는 동안은 순서를 바꿀 수 없어요
            </p>
          )}
        </div>
      )}

      {images.length > 1 &&
        (selecting ? (
          <div
            role="toolbar"
            aria-label="에셋 일괄 편집"
            className="sticky top-[calc(var(--header-height)+6.75rem)] z-10 flex flex-col gap-2 rounded-xl border border-border bg-background/95 p-2 backdrop-blur-md lg:top-[calc(var(--header-height)+11.25rem)]"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="asset-select-all" className="flex min-h-11 cursor-pointer items-center gap-2.5 px-2 text-sm font-medium">
                <Checkbox
                  id="asset-select-all"
                  checked={allState === "all" ? true : allState === "some" ? "indeterminate" : false}
                  onCheckedChange={() => setPicked(toggleAll(selected, shownImages))}
                  className={cn(TAP, "size-5")}
                />
                {filtered ? "보이는 에셋 모두 선택" : "전체 선택"}
              </label>
              <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
                {selected.size}장 선택됨
              </span>
              <Button type="button" variant="ghost" onClick={exitSelecting} className="h-11 px-3 text-sm">
                완료
              </Button>
            </div>
            <div className={cn("grid gap-2", cast.length ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
              {cast.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" disabled={!selected.size} className="h-11 text-sm">
                      <UserRound /> 인물 지정
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className={MENU}>
                    <OwnerMenuItems mainName={mainName} cast={cast} onSelect={bulkAssign} />
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button type="button" variant="outline" disabled={!selected.size} onClick={() => bulkHidden(false)} className="h-11 text-sm">
                <LockOpen /> 공개로
              </Button>
              <Button type="button" variant="outline" disabled={!selected.size} onClick={() => bulkHidden(true)} className="h-11 text-sm">
                <Lock /> 비공개로
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={removableCount < 1}
                onClick={() => setConfirmBulkDelete(true)}
                className="h-11 text-sm"
              >
                <Trash2 /> 삭제
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setSelecting(true)} className="h-11 self-start text-sm">
            <CheckSquare /> 여러 장 선택
          </Button>
        ))}

      {!hasMain ? (
        <EmptyState description="프로필 탭에서 대표 이미지를 먼저 등록하면 에셋을 추가할 수 있어요" />
      ) : images.length === 1 ? (
        <EmptyState description={"감정이나 상황을 골라 두면 대화에 맞는 그림이 나와요"} />
      ) : (
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" data-track-mask>
          {filtered && shown.length === 0 && (
            <li className="col-span-full rounded-xl bg-muted/40 px-4 py-8 text-center text-xs text-muted-foreground">조건에 맞는 에셋이 없어요</li>
          )}
          {shown.map(({ image, index }) => {
            const isMain = index === 0;
            const blank = !isMain && !image.emotion.trim();
            const invalid = !isMain && hasProblem(problems, "emotion", index);
            const isPicked = selecting && selected.has(image.id);
            const itemLabel = isMain ? "대표 이미지" : `${index}번 에셋`;
            const ownerId = imageOwner(image, index, castIds);
            return (
              <li
                key={image.id}
                data-asset-index={index}
                className={cn(
                  "flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card/60 p-1.5 transition",
                  drag?.from === index && "opacity-50",
                  drag && drag.over === index && drag.from !== index && "ring-2 ring-primary",
                  isPicked && "ring-2 ring-primary",
                  invalid ? "border-destructive" : blank ? "border-primary/70" : "border-border",
                )}
              >
                <div className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.url}
                    alt={image.emotion || `에셋 ${index}`}
                    loading="lazy"
                    draggable={false}
                    className={cn("size-full select-none object-cover", image.hidden && !isMain && "opacity-70")}
                  />
                  {replacing === index && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
                      <Loader2 className="size-6 animate-spin" />
                    </span>
                  )}

                  {selecting && (
                    <>
                      {/* 사진 아무 곳이나 눌러도 고른다 (키보드·화면 읽기 도구는 아래 체크박스를 쓴다) */}
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-hidden
                        onClick={() => setPicked(toggleSelection(selected, image.id))}
                        className="absolute inset-0"
                      />
                      <label
                        htmlFor={`asset-pick-${image.id}`}
                        className="absolute left-0 top-0 flex size-11 cursor-pointer items-center justify-center"
                      >
                        <Checkbox
                          id={`asset-pick-${image.id}`}
                          checked={selected.has(image.id)}
                          onCheckedChange={() => setPicked(toggleSelection(selected, image.id))}
                          aria-label={`${itemLabel} 선택`}
                          className={cn(TAP, "size-5 border-white/80 bg-black/45 shadow")}
                        />
                      </label>
                    </>
                  )}

                  {selecting ? (
                    isMain && (
                      <span className="absolute right-1.5 top-1.5 rounded-md bg-background/90 px-1.5 py-0.5 text-xs font-bold text-primary">
                        대표
                      </span>
                    )
                  ) : isMain ? (
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-background/90 px-1.5 py-0.5 text-xs font-bold text-primary">
                      대표
                    </span>
                  ) : filtered ? null : (
                    <button
                      type="button"
                      onPointerDown={(e) => onHandlePointerDown(e, index)}
                      onPointerMove={onHandlePointerMove}
                      onPointerUp={onHandlePointerUp}
                      onPointerCancel={() => setDrag(null)}
                      onKeyDown={(e) => onHandleKey(e, index)}
                      aria-label={`${index}번 에셋 순서 바꾸기 (끌거나 방향키)`}
                      className="group/grip absolute left-0 top-0 flex size-11 cursor-grab touch-none items-center justify-center outline-none active:cursor-grabbing"
                    >
                      <span className={PHOTO_BUTTON}><GripVertical className="size-4" /></span>
                    </button>
                  )}

                  {/* 교체·얼굴 위치·공개·삭제는 사진 메뉴 하나에 모은다 (손가락으로 잘못 누르지 않게) */}
                  {!selecting && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`${itemLabel} 메뉴 (교체·얼굴 위치${isMain ? "" : "·공개 여부·삭제"})`}
                          className="group/grip absolute right-0 top-0 flex size-11 items-center justify-center outline-none disabled:opacity-50"
                        >
                          <span className={PHOTO_BUTTON}><EllipsisVertical className="size-4" /></span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className={MENU}>
                        <DropdownMenuItem onSelect={() => openReplace(index, "source")}>
                          <Upload /> 업로드로 교체
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => openReplace(index, "ai")}>
                          <Sparkles /> AI 생성으로 교체
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setFaceId(image.id)}>
                          <ScanFace /> 대화방 얼굴 위치
                        </DropdownMenuItem>
                        {!isMain && (
                          <>
                            <DropdownMenuItem onSelect={() => makeMain(index)}>
                              <Crown /> 대표 이미지로 설정
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => patchImage(index, { hidden: !image.hidden })}>
                              {image.hidden ? <LockOpen /> : <Lock />} {image.hidden ? "공개로 바꾸기" : "비공개로 바꾸기"}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => remove(index)}>
                              <Trash2 /> 삭제
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {image.hidden && !isMain && (
                    <span className="pointer-events-none absolute bottom-1.5 right-1.5 flex h-6 items-center gap-1 rounded-md bg-black/65 px-1.5 text-xs text-white">
                      <Lock aria-hidden className="size-3" /> 비공개
                    </span>
                  )}

                  {showCodes && image.code && (
                    <button
                      type="button"
                      onClick={() => void copyCode(image.code ?? "")}
                      aria-label={`이미지 코드 ${image.code} 복사`}
                      className={cn("absolute bottom-0 left-0 flex h-11 min-w-11 items-end p-1.5", image.hidden && !isMain ? "max-w-[calc(100%-4.5rem)]" : "max-w-full")}
                    >
                      <span className="flex h-6 min-w-0 items-center gap-1 rounded-md bg-black/65 px-1.5 font-mono text-xs text-white">
                        <span className="truncate">{image.code}</span>
                        <Copy className="size-3 shrink-0" />
                      </span>
                    </button>
                  )}

                </div>

                {isMain ? (
                  <p className="flex h-11 items-center justify-center text-xs text-muted-foreground">대표 이미지</p>
                ) : (
                  <button
                    type="button"
                    id={`asset-emotion-${image.id}`}
                    aria-describedby={invalid ? "character-issues" : undefined}
                    onClick={() => setEmotionIndex(index)}
                    className={cn(
                      "flex h-11 items-center justify-between gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors hover:bg-accent/50",
                      invalid ? "border-destructive text-destructive" : blank ? "border-primary/70 text-muted-foreground" : "border-input",
                    )}
                  >
                    <span className="truncate">{image.emotion.trim() || "감정/상황 선택"}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                )}
                {(blank || invalid) && <p className="px-0.5 text-xs text-destructive">감정/상황을 선택해주세요.</p>}
                {cast.length > 0 &&
                  (isMain ? (
                    <p className="flex h-11 items-center justify-center gap-1 text-xs text-muted-foreground">
                      <UserRound className="size-3" /> {mainName}
                    </p>
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`${itemLabel} 인물: ${ownerName(image.castId)} (눌러서 바꾸기)`}
                          className={cn(
                            "flex h-11 items-center justify-between gap-1 rounded-lg border px-2.5 text-xs transition-colors hover:bg-accent/50",
                            ownerId === UNCLASSIFIED ? "border-dashed border-input text-muted-foreground" : "border-input",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1">
                            <UserRound className="size-3 shrink-0" />
                            <span className="truncate">{ownerName(image.castId)}</span>
                          </span>
                          <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className={MENU}>
                        <OwnerMenuItems mainName={mainName} cast={cast} current={ownerId} onSelect={(castId) => assignOne(index, castId)} />
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ))}
              </li>
            );
          })}

          {remaining > 0 && (
            <li className="flex min-h-36 flex-col items-stretch justify-center gap-2 rounded-xl border border-dashed border-input bg-muted/30 p-3">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => openAdd("source")} className="h-11">
                <Plus /> 업로드
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => openAdd("ai")} className="h-11 text-primary">
                <Sparkles /> AI 생성
              </Button>
            </li>
          )}
        </ul>
      )}

      <input
        ref={addFileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => void handleAddFiles(e.target.files)}
      />
      <input ref={replaceFileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => void handleReplaceFile(e.target.files?.[0])} />

      <UploadSourceDialog
        open={dialog === "source"}
        onOpenChange={(open) => !open && setDialog((d) => (d === "source" ? null : d))}
        title={replaceIndex === null ? "에셋 업로드" : "에셋 교체"}
        onDevice={() => (replaceIndex === null ? addFileRef : replaceFileRef).current?.click()}
        onLibrary={() => setDialog("library")}
      />
      <AiLibraryDialog
        open={dialog === "library"}
        onOpenChange={(open) => !open && setDialog(null)}
        mode={replaceIndex === null ? "asset" : "replace"}
        remaining={replaceIndex === null ? remaining : 1}
        allowAdult={draft.isAdult}
        existingUrls={images.map((i) => i.url)}
        onAdd={addFromLibrary}
        onGenerate={() => setDialog("ai")}
      />
      {dialog === "ai" && (
        <AiImageOverlay
          mode={replaceIndex === 0 ? "main" : "asset"}
          emotion={replaceIndex === null ? undefined : images[replaceIndex]?.emotion}
          draft={draft}
          characterId={characterId}
          config={imageConfig}
          onPick={addFromAi}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`고른 에셋 ${removableCount}장을 삭제할까요?`}
        description={
          coverSelected ? "대표 이미지는 지우지 않아요. 삭제한 에셋은 되돌릴 수 없어요" : "삭제한 에셋은 되돌릴 수 없어요"
        }
        confirmLabel="삭제"
        destructive
        onConfirm={bulkRemove}
      />
      {faceImage && (
        <FaceFocusDialog
          key={faceImage.url}
          url={faceImage.url}
          initial={faceImage.face}
          label={faceImage === images[0] ? "대표 이미지" : faceImage.emotion.trim() || "에셋"}
          onClose={() => setFaceId(null)}
          onApply={(face) => {
            setImageFace(update, faceImage.id, face);
            setFaceId(null);
          }}
        />
      )}
      <EmotionDrawer
        open={emotionImage !== undefined}
        onOpenChange={(open) => !open && setEmotionIndex(null)}
        value={emotionImage?.emotion ?? ""}
        used={usedEmotions}
        onSelect={(label) => emotionIndex !== null && patchImage(emotionIndex, { emotion: label })}
      />
    </div>
  );
}

/** 인물 지정 메뉴: 캐릭터 본인 · 인물 카드마다 · 미분류 */
function OwnerMenuItems({
  mainName,
  cast,
  current,
  onSelect,
}: {
  mainName: string;
  cast: { id: string; name: string }[];
  /** 에셋 하나의 메뉴: 지금 주인(MAIN_CAST_ID · 인물 카드 ID · UNCLASSIFIED). 여러 장 지정 메뉴에서는 비운다 */
  current?: string;
  onSelect: (castId: string | undefined) => void;
}) {
  // current: 에셋 하나의 메뉴에서 지금 주인(imageOwner 값). 여러 장 지정 메뉴에는 없다
  const item = (value: string | undefined, label: string) => {
    const now = current !== undefined && current === (value ?? UNCLASSIFIED);
    return (
      <DropdownMenuItem key={value ?? "none"} onSelect={() => onSelect(value)} aria-current={now ? "true" : undefined}>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {now && <span className="text-xs text-primary">지금</span>}
      </DropdownMenuItem>
    );
  };
  return (
    <>
      {item(MAIN_CAST_ID, `${mainName} (캐릭터 본인)`)}
      {cast.map((m) => item(m.id, m.name))}
      <DropdownMenuSeparator />
      {item(undefined, "미분류로 되돌리기")}
    </>
  );
}

function EmptyState({ description }: { description: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/40 px-4 py-10 text-center">
      <ImageIcon className="size-8 text-muted-foreground" />
      <p className="text-sm font-semibold">아직 추가된 에셋이 없어요</p>
      <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}
