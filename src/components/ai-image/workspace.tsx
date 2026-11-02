"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, History, Loader2, Plus, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { addImagesToCharacter, loadImageWorkspace, myImageWallet } from "@/app/(main)/ai-image/actions";
import { DripMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { POINT_NAME } from "@/lib/config";
import { DEFAULT_IMAGE_STYLE, IMAGE_MAX_COUNT, IMAGE_RATIOS, IMAGE_STYLES, normalizeImageStyle, type ImageRatio } from "@/lib/image-styles";
import type { BatchImage, ImageBatch } from "@/lib/queries/images";
import { cn } from "@/lib/utils";
import { ImageApiError, requestImages, requestPromptSuggestion, splitGenderPrefix, splitKeywords, type SuggestBody } from "./api";
import { IMAGE_KEYWORDS_MAX, IMAGE_PROMPT_MAX } from "./constants";
import { AddToCharacterDialog } from "./image-actions";
import { HistoryPanel } from "./history-panel";
import { KeywordForm } from "./keyword-form";
import { AdultSwitch, CountPicker, GenderPicker, RatioPicker, StylePicker } from "./option-pickers";
import { PaidOnlyNotice } from "./paid-only-notice";
import { PromptCard } from "./prompt-card";
import { ResultCard, type ResultState } from "./result-card";
import type { ImageTier, ProForm, WorkspaceCharacter, WorkspaceConfig } from "./types";

/**
 * 어디서 열었는지에 따라 「에셋 추가」가 하는 일:
 * - editor: 캐릭터 제작 화면 위에 연 창. 고른 이미지를 초안의 대표 이미지(main)나 에셋(asset)으로 넣고 창을 닫는다.
 * - character: 내 캐릭터 목록의 「에셋 만들기」(?from=character-asset). 그 캐릭터 에셋에 바로 넣고 돌아간다.
 * - 없으면 AI 이미지 화면: 넣을 캐릭터와 감정 라벨을 고른다.
 */
export type WorkspaceTarget =
  | {
      kind: "editor";
      mode: "main" | "asset";
      /** 프롬프트 자동 생성에 쓸 저장 전 초안 정보 */
      character: NonNullable<SuggestBody["character"]>;
      /** 에셋 자리의 감정·상황 (자동 생성 장면 힌트) */
      emotion?: string;
      characterId?: string;
      /** 성인 캐릭터면 성인 이미지도 넣을 수 있다 */
      allowAdult: boolean;
      onPick: (url: string) => void;
    }
  | { kind: "character"; characterId: string; characterName: string; returnTo: string };

type Wallet = { paid: number; bonus: number };

const HIDE_KEY = { exit: "drip.aiImage.hideExit", reset: "drip.aiImage.hidePromptReset" } as const;

function hidden(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function hide(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    // 저장소를 못 쓰면 다음에 다시 묻는다.
  }
}

const initialPro = (): ProForm => ({
  prompt: "",
  gender: "male",
  style: DEFAULT_IMAGE_STYLE,
  aspectRatio: "1:1",
  count: 1,
  reference: null,
  adult: false,
});

/**
 * 투킷 「AI 이미지 생성」 화면을 그대로 옮긴 전체 화면 (2026-11).
 * 헤더(뒤로·제목·충전 드립) / 왼쪽 AI 생성 기록 / 프로·일반 생성 탭 / 프로는 오른쪽 옵션 열 / 아래 고정 생성 막대.
 * 휴대폰은 스타일을 가로 스크롤로 위에 두고 성별·비율·장수는 「생성 세부 설정」 시트로 연다.
 */
export function AiImageWorkspace({
  config,
  characters = [],
  initialBatches = null,
  initialWallet = null,
  target = null,
  onClose,
}: {
  config: WorkspaceConfig;
  characters?: WorkspaceCharacter[];
  /** null이면 열 때 불러온다 (제작 화면에서 연 경우) */
  initialBatches?: ImageBatch[] | null;
  initialWallet?: Wallet | null;
  target?: WorkspaceTarget | null;
  /** 제작 화면 위에 연 창을 닫는다 (없으면 뒤로 가기) */
  onClose?: () => void;
}) {
  const router = useRouter();
  const inEditor = target?.kind === "editor";
  const canAdult = config.canAdult && (target?.kind !== "editor" || target.allowAdult);
  const [tab, setTab] = useState<ImageTier>("pro");
  const [pro, setPro] = useState<ProForm>(initialPro);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [batches, setBatches] = useState<ImageBatch[] | null>(initialBatches);
  const [wallet, setWallet] = useState<Wallet | null>(initialWallet);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<ImageTier, ResultState>>({ pro: { kind: "idle" }, normal: { kind: "idle" } });
  const [generating, setGenerating] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(true);
  const [sheet, setSheet] = useState<"history" | "options" | null>(null);
  const [confirm, setConfirm] = useState<"exit" | "reset" | null>(null);
  const [addFor, setAddFor] = useState<BatchImage | null>(null);
  const [adding, startAdding] = useTransition();

  const unit = tab === "pro" ? config.proCost : config.normalCost;
  const count = tab === "pro" ? pro.count : 1;
  const total = (unit ?? 0) * count;
  // 가입·출석 보너스로는 이미지를 만들 수 없다는 안내를 미리 띄운다 (2026-10-28 실사용 테스트에서 헷갈림).
  const paidNotice = wallet && unit !== null && total > wallet.paid && (
    <PaidOnlyNotice paid={wallet.paid} bonus={wallet.bonus} required={total} newTab={inEditor} />
  );

  // 제작 화면에서 열면 생성 기록과 잔액을 불러온다. 충전 화면(새 탭)에서 돌아오면 잔액을 다시 읽는다.
  useEffect(() => {
    let alive = true;
    if (initialBatches === null) {
      void loadImageWorkspace().then((res) => {
        if (!alive) return;
        if (!res.ok) return void setBatches([]);
        setBatches(res.data.batches);
        setWallet({ paid: res.data.paid, bonus: res.data.bonus });
      });
    }
    const reload = () =>
      void myImageWallet().then((res) => {
        if (alive && res.ok) setWallet(res.data);
      });
    window.addEventListener("focus", reload);
    return () => {
      alive = false;
      window.removeEventListener("focus", reload);
    };
  }, [initialBatches]);

  // 생성 중에 새로고침·창 닫기를 하면 확인한다 (서버에서는 생성이 계속된다).
  useEffect(() => {
    if (!generating) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [generating]);

  const openStore = useCallback(() => {
    // 제작 화면 위에서는 저장하지 않은 제작 내용을 잃지 않도록 충전 화면을 새 탭으로 연다.
    if (inEditor) window.open("/store", "_blank");
    else router.push("/store");
  }, [inEditor, router]);

  function setResult(tier: ImageTier, state: ResultState) {
    setResults((r) => ({ ...r, [tier]: state }));
  }

  function patchPro(patch: Partial<ProForm>) {
    setPro((p) => ({ ...p, ...patch }));
  }

  function exit() {
    if (onClose) return onClose();
    if (target?.kind === "character") return router.push(target.returnTo);
    if (window.history.length > 1) router.back();
    else router.push("/");
  }

  function requestExit() {
    if (generating && !hidden(HIDE_KEY.exit)) setConfirm("exit");
    else exit();
  }

  function sceneHint() {
    const style = IMAGE_STYLES.find((s) => s.id === pro.style)?.label ?? "";
    if (target?.kind === "editor") {
      const scene = target.mode === "main" ? "캐릭터 프로필 대표 이미지" : target.emotion ? `표정·상황: ${target.emotion}` : "캐릭터 감정 이미지";
      return `${scene}, ${style} 그림체`;
    }
    return `${style} 그림체의 매력적인 오리지널 캐릭터 일러스트`;
  }

  async function suggest() {
    setSuggesting(true);
    try {
      const base = { gender: pro.gender, scene: sceneHint() };
      const text = await requestPromptSuggestion(
        target?.kind === "editor"
          ? { ...base, character: target.character }
          : target?.kind === "character"
            ? { ...base, characterId: target.characterId }
            : base,
      );
      patchPro({ prompt: text.slice(0, IMAGE_PROMPT_MAX) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "프롬프트를 만들지 못했어요");
    } finally {
      setSuggesting(false);
    }
  }

  function requestSuggest() {
    if (pro.prompt.trim() && !hidden(HIDE_KEY.reset)) setConfirm("reset");
    else void suggest();
  }

  async function generate(tier: ImageTier) {
    if (generating) return;
    const isPro = tier === "pro";
    if (isPro ? !pro.prompt.trim() : !keywords.length) return void toast.error("필수 항목을 모두 입력해 주세요");
    const tierUnit = isPro ? config.proCost : config.normalCost;
    if (tierUnit === null) return void toast.error("지금은 일반 생성을 쓸 수 없어요");
    const n = isPro ? pro.count : 1;
    if (wallet && tierUnit * n > wallet.paid) {
      toast.error(`${POINT_NAME}이 부족해요. 충전 후 다시 시도해 주세요`, {
        description: `보너스 ${POINT_NAME}으로는 이미지를 만들 수 없어요 (필요 ${(tierUnit * n).toLocaleString()}, 충전 ${wallet.paid.toLocaleString()})`,
        action: { label: `${POINT_NAME} 충전`, onClick: openStore },
      });
      return;
    }
    const adult = isPro && canAdult && pro.adult;
    const aspectRatio = isPro ? pro.aspectRatio : "1:1";
    setGenerating(true);
    setResult(tier, { kind: "generating", count: n, aspectRatio });
    try {
      const res = await requestImages({
        tier,
        prompt: isPro ? pro.prompt.trim() : "",
        keywords: isPro ? [] : keywords,
        gender: isPro ? pro.gender : "",
        style: isPro ? pro.style : "",
        aspectRatio,
        count: n,
        characterId: target?.kind === "character" ? target.characterId : target?.kind === "editor" ? (target.characterId ?? null) : null,
        referenceUrl: isPro ? pro.reference : null,
        adult,
      });
      const images: BatchImage[] = res.images.map((img) => ({ ...img, rating: null, feedback: "", isAdult: adult }));
      const batch: ImageBatch = {
        batchId: res.batchId,
        pro: isPro && !adult,
        prompt: res.prompt,
        modelId: res.model.id,
        modelName: res.model.name,
        aspectRatio: res.aspectRatio,
        style: isPro ? pro.style : "",
        characterId: null,
        characterName: null,
        isAdult: adult,
        fromChat: false,
        count: images.length,
        totalCost: res.unitCost * images.length,
        createdAt: new Date().toISOString(),
        images,
      };
      setBatches((b) => [batch, ...(b ?? [])]);
      setSelectedId(batch.batchId);
      setResult(tier, { kind: "result", images });
      setWallet((w) => ({ paid: res.paidBalance, bonus: w?.bonus ?? 0 }));
      if (res.failed) toast.info(`${res.failed}장은 만들지 못해 ${POINT_NAME}을 돌려드렸어요`);
    } catch (err) {
      const status = err instanceof ImageApiError ? err.status : 500;
      if (status === 402) {
        setResult(tier, { kind: "idle" });
        toast.error(err instanceof Error ? err.message : `${POINT_NAME}이 부족해요`, { action: { label: `${POINT_NAME} 충전`, onClick: openStore } });
        void myImageWallet().then((r) => r.ok && setWallet(r.data));
      } else if (status === 0 || status === 504) {
        setResult(tier, { kind: "failed", title: "생성이 오래 걸리고 있어요", hint: "잠시 후 생성 기록에서 결과를 확인해 주세요" });
      } else {
        const hint = status >= 500 ? `${POINT_NAME}은 차감되지 않아요` : err instanceof Error ? err.message : "";
        setResult(tier, { kind: "failed", title: "이미지 생성에 실패했어요", hint, retry: () => void generate(tier) });
      }
    } finally {
      setGenerating(false);
    }
  }

  function selectBatch(b: ImageBatch) {
    setSelectedId(b.batchId);
    setSheet(null);
    const { gender, prompt } = splitGenderPrefix(b.prompt);
    // 프로 생성 기록(또는 성별 표현이 붙은 예전 기록·성인 이미지 기록)은 프로 탭에, 키워드만으로 만든 기록은 일반 탭에 불러온다.
    // 성인 이미지 여부도 그 기록대로 되돌려 다시 만들 때 같은 모델·세이프 모드로 그린다.
    if (b.pro || gender || b.isAdult) {
      setTab("pro");
      setPro((p) => ({
        ...p,
        prompt: prompt.slice(0, IMAGE_PROMPT_MAX),
        gender: gender ?? p.gender,
        style: normalizeImageStyle(b.style) ?? p.style,
        aspectRatio: IMAGE_RATIOS.includes(b.aspectRatio as ImageRatio) ? (b.aspectRatio as ImageRatio) : p.aspectRatio,
        count: Math.min(Math.max(b.count, 1), IMAGE_MAX_COUNT),
        reference: null,
        adult: canAdult && b.isAdult,
      }));
      setResult("pro", { kind: "result", images: b.images });
    } else {
      setTab("normal");
      setKeywords(splitKeywords(b.prompt).slice(0, IMAGE_KEYWORDS_MAX));
      setResult("normal", { kind: "result", images: b.images });
    }
  }

  function updateImage(image: BatchImage) {
    const swap = (list: BatchImage[]) => list.map((i) => (i.id === image.id ? image : i));
    setBatches((list) => list?.map((b) => ({ ...b, images: swap(b.images) })) ?? list);
    setResults((r) => ({
      pro: r.pro.kind === "result" ? { kind: "result", images: swap(r.pro.images) } : r.pro,
      normal: r.normal.kind === "result" ? { kind: "result", images: swap(r.normal.images) } : r.normal,
    }));
  }

  function removeImage(id: string) {
    const drop = (list: BatchImage[]) => list.filter((i) => i.id !== id);
    setBatches(
      (list) =>
        list
          ?.map((b) => ({ ...b, images: drop(b.images), count: drop(b.images).length }))
          .filter((b) => b.images.length > 0) ?? list,
    );
    setResults((r) => ({
      pro: r.pro.kind === "result" ? { kind: "result", images: drop(r.pro.images) } : r.pro,
      normal: r.normal.kind === "result" ? { kind: "result", images: drop(r.normal.images) } : r.normal,
    }));
  }

  function removeBatches(ids: string[]) {
    const removed = new Set((batches ?? []).filter((b) => ids.includes(b.batchId)).flatMap((b) => b.images.map((i) => i.id)));
    setBatches((list) => list?.filter((b) => !ids.includes(b.batchId)) ?? list);
    setResults((r) => ({
      pro: r.pro.kind === "result" ? { kind: "result", images: r.pro.images.filter((i) => !removed.has(i.id)) } : r.pro,
      normal: r.normal.kind === "result" ? { kind: "result", images: r.normal.images.filter((i) => !removed.has(i.id)) } : r.normal,
    }));
    if (selectedId && ids.includes(selectedId)) setSelectedId(null);
  }

  function addAsset(image: BatchImage) {
    if (target?.kind === "editor") {
      if (image.isAdult && !target.allowAdult) return void toast.info("성인 이미지는 성인 캐릭터에만 넣을 수 있어요");
      target.onPick(image.url);
      onClose?.();
      return;
    }
    if (target?.kind === "character") {
      startAdding(async () => {
        const res = await addImagesToCharacter({ generationIds: [image.id], characterId: target.characterId, emotion: "기본" });
        if (!res.ok) return void toast.error(res.error || "이미지를 추가하지 못했어요. 제작 화면에서 다시 시도해 주세요");
        toast.success("캐릭터 에셋에 업로드 완료됐어요");
        router.push(target.returnTo);
      });
      return;
    }
    setAddFor(image);
  }

  const options = (
    <div className="flex flex-col gap-6">
      <GenderPicker value={pro.gender} onChange={(gender) => patchPro({ gender })} />
      <RatioPicker value={pro.aspectRatio} onChange={(aspectRatio) => patchPro({ aspectRatio })} />
      <CountPicker value={pro.count} onChange={(c) => patchPro({ count: c })} />
      {canAdult && <AdultSwitch checked={pro.adult} onChange={(adult) => patchPro({ adult })} />}
    </div>
  );

  const result = (
    <ResultCard state={results[tab]} onAddAsset={addAsset} onRated={updateImage} onDeleted={removeImage} />
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      <header className="relative flex min-h-14 w-full shrink-0 items-center gap-1 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={requestExit}
          aria-label="뒤로"
          className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-6" />
        </button>
        <h1 className="truncate text-lg font-semibold max-lg:absolute max-lg:left-1/2 max-lg:-translate-x-1/2">AI 이미지 생성</h1>
        <div className="ml-auto flex items-center">
          <button
            type="button"
            onClick={openStore}
            aria-label={`충전 ${POINT_NAME} ${wallet?.paid ?? 0}, 충전하기`}
            className="hidden items-center gap-1 rounded-full border border-border px-2 py-1 transition-transform active:scale-95 lg:flex"
          >
            <DripMark className="size-5" />
            <span className="text-sm font-semibold tabular-nums">{wallet ? wallet.paid.toLocaleString() : "-"}</span>
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
              <Plus className="size-3" />
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSheet("history")}
            aria-label="AI 생성 기록"
            className="flex size-10 items-center justify-center rounded-md text-muted-foreground lg:hidden"
          >
            <History className="size-6" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 lg:px-5">
        <HistoryPanel
          className="max-lg:hidden"
          batches={batches}
          selectedId={selectedId}
          onSelect={selectBatch}
          onDeleted={removeBatches}
          collapsed={historyCollapsed}
          onCollapsedChange={setHistoryCollapsed}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div role="tablist" aria-label="생성 방식" className="mx-4 my-4 flex h-9 shrink-0 gap-4 shadow-[inset_0_-2px_0_var(--border)] lg:mx-5">
            {(["pro", "normal"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "inline-flex h-9 items-center border-b-2 py-1.5 text-base font-semibold transition-colors",
                  tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground/60 hover:text-muted-foreground",
                )}
              >
                {t === "pro" ? "프로 생성" : "일반 생성"}
              </button>
            ))}
          </div>

          {tab === "pro" ? (
            <div className="flex min-h-0 flex-1">
              <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pb-6 pt-0 lg:px-5 lg:py-4">
                {config.mock && <MockNotice />}
                {paidNotice}
                <div className="lg:hidden">
                  <StylePicker variant="row" gender={pro.gender} value={pro.style} onChange={(style) => patchPro({ style })} />
                </div>
                <PromptCard
                  value={pro.prompt}
                  onChange={(prompt) => patchPro({ prompt })}
                  reference={pro.reference}
                  onReferenceChange={(reference) => patchPro({ reference })}
                  suggesting={suggesting}
                  onAutoGenerate={requestSuggest}
                />
                {result}
              </div>
              <aside className="min-h-0 w-[380px] shrink-0 overflow-y-auto overscroll-contain px-5 py-4 max-lg:hidden">
                <div className="flex flex-col gap-6">
                  <GenderPicker value={pro.gender} onChange={(gender) => patchPro({ gender })} />
                  <StylePicker gender={pro.gender} value={pro.style} onChange={(style) => patchPro({ style })} />
                  <RatioPicker value={pro.aspectRatio} onChange={(aspectRatio) => patchPro({ aspectRatio })} />
                  <CountPicker value={pro.count} onChange={(c) => patchPro({ count: c })} />
                  {canAdult && <AdultSwitch checked={pro.adult} onChange={(adult) => patchPro({ adult })} />}
                </div>
              </aside>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 pb-6 lg:px-5 lg:py-4">
              {config.mock && <MockNotice />}
              {paidNotice}
              {config.normalCost === null && (
                <p className="rounded-lg bg-secondary px-3 py-2.5 text-sm text-muted-foreground">지금은 일반 생성을 쓸 수 없어요. 프로 생성을 이용해 주세요.</p>
              )}
              <KeywordForm keywords={keywords} onChange={setKeywords} />
              {result}
            </div>
          )}
        </div>
      </div>

      <footer className="flex shrink-0 items-center gap-3 border-t border-border bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:px-5 lg:py-5">
        <div className="flex flex-1 items-center gap-3 text-base max-lg:hidden">
          <span>{count}개 이미지 생성</span>
          <span className="h-3 w-px bg-border" />
          <span className="flex items-center gap-1">
            <DripMark className="size-6" />
            <span className="tabular-nums">{total.toLocaleString()}</span> {POINT_NAME}
          </span>
        </div>
        {tab === "pro" && (
          <button
            type="button"
            onClick={() => setSheet("options")}
            aria-label="생성 옵션"
            className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground lg:hidden"
          >
            <SlidersHorizontal className="size-6" />
          </button>
        )}
        <Button
          type="button"
          onClick={() => void generate(tab)}
          disabled={generating}
          className="h-12 rounded-lg px-6 text-base font-semibold max-lg:flex-1"
        >
          {generating && <Loader2 className="animate-spin" />}
          {tab === "pro" ? "이미지 생성" : "AI 이미지 생성"}
          <span className="flex items-center gap-1 lg:hidden">
            <DripMark className="size-5 [&_path:first-child]:fill-white [&_path:last-child]:stroke-primary" />
            {total.toLocaleString()} {POINT_NAME}
          </span>
        </Button>
      </footer>

      <Sheet open={sheet === "history"} onOpenChange={(open) => !open && setSheet(null)}>
        <SheetContent side="left" className="w-[300px] gap-0 p-0 pt-10 sm:max-w-[300px]" aria-describedby={undefined}>
          <SheetTitle className="sr-only">AI 생성 기록</SheetTitle>
          <HistoryPanel batches={batches} selectedId={selectedId} onSelect={selectBatch} onDeleted={removeBatches} className="w-full" />
        </SheetContent>
      </Sheet>
      <Sheet open={sheet === "options"} onOpenChange={(open) => !open && setSheet(null)}>
        <SheetContent side="bottom" className="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-lg p-0" aria-describedby={undefined}>
          <SheetTitle className="flex h-14 items-center justify-center text-lg font-semibold">생성 세부 설정</SheetTitle>
          <div className="flex flex-col gap-6 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
            {options}
            <Button type="button" onClick={() => setSheet(null)} className="h-14 rounded-lg text-lg">
              확인
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <HideableConfirm
        open={confirm === "exit"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="AI 생성 나가기"
        description={`AI 생성 페이지를 벗어나더라도\n이미지 생성은 진행되며, ${POINT_NAME}은 환불되지 않아요`}
        confirmLabel="나가기"
        hideKey={HIDE_KEY.exit}
        onConfirm={exit}
      />
      <HideableConfirm
        open={confirm === "reset"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="프롬프트 초기화"
        description={"새로운 내용으로 작성됩니다\n기존에 입력된 내용이 있는 상태에서\n자동 생성하면, 기존 내용은 삭제됩니다"}
        confirmLabel="확인"
        hideKey={HIDE_KEY.reset}
        onConfirm={() => void suggest()}
      />
      {addFor && (
        <AddToCharacterDialog
          open
          onOpenChange={(open) => !open && setAddFor(null)}
          imageIds={[addFor.id]}
          isAdult={addFor.isAdult}
          characters={characters}
          mode="asset"
          onDone={() => toast.success("캐릭터 에셋에 업로드 완료됐어요")}
        />
      )}
      {adding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <Loader2 className="size-8 animate-spin text-white" />
        </div>
      )}
    </div>
  );
}

function MockNotice() {
  return (
    <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
      모의 모드예요. VENICE_API_KEY가 없어 실제 이미지 대신 예시 이미지가 만들어지고, {POINT_NAME}은 그대로 차감돼요.
    </p>
  );
}

/** 「다시 보지 않기」가 있는 확인 창 (투킷 나가기·프롬프트 초기화) */
function HideableConfirm({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  hideKey,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  hideKey: string;
  onConfirm: () => void;
}) {
  const [dontShow, setDontShow] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="whitespace-pre-line">{description}</DialogDescription>
        </DialogHeader>
        <Label className="flex cursor-pointer items-center gap-2 font-normal text-muted-foreground">
          <Checkbox checked={dontShow} onCheckedChange={(v) => setDontShow(v === true)} />
          다시 보지 않기
        </Label>
        <DialogFooter className="flex-row gap-2 sm:justify-stretch">
          <Button type="button" variant="secondary" className="flex-1" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            type="button"
            className="flex-1"
            onClick={() => {
              if (dontShow) hide(hideKey);
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
