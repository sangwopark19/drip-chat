"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, Coins, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addImagesToCharacter, loadImageWorkspace, myImageWallet } from "@/app/(main)/ai-image/actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { POINT_NAME } from "@/lib/config";
import {
  DEFAULT_IMAGE_STYLE,
  IMAGE_GENDERS,
  IMAGE_MAX_COUNT,
  IMAGE_RATIO_LABELS,
  IMAGE_RATIOS,
  IMAGE_STYLES,
  normalizeImageStyle,
  type ImageGender,
  type ImageRatio,
} from "@/lib/image-styles";
import type { BatchImage, ImageBatch } from "@/lib/queries/images";
import { rememberStoreReturn } from "@/components/store/store-return";
import { cn } from "@/lib/utils";
import { ImageApiError, requestImages, requestPromptSuggestion, splitGenderPrefix, splitKeywords, type SuggestBody } from "./api";
import { IMAGE_KEYWORDS_MAX, IMAGE_PROMPT_MAX } from "./constants";
import { HistoryPanel } from "./history-panel";
import { AddToCharacterDialog } from "./image-actions";
import { KeywordForm } from "./keyword-form";
import { AdultSwitch, CountStepper, GenderToggle, RatioPills, Segmented, StepHeader, StyleCards } from "./option-pickers";
import { SceneCard } from "./scene-card";
import type { ImageForm, ImageTier, WorkspaceCharacter, WorkspaceConfig } from "./types";
import { WorkbenchResults, type ResultState } from "./workbench";

/**
 * 어디서 열었는지에 따라 「넣기」가 하는 일:
 * - editor: 캐릭터 제작 화면 위에 연 창. 고른 그림을 초안의 대표 이미지(main)·목록 썸네일(cover)·에셋(asset)으로 넣고 창을 닫는다.
 * - character: 내 작품 목록의 「에셋 만들기」(?from=character-asset). 그 작품의 에셋에 바로 넣고 돌아간다.
 * - 없으면 AI 이미지 화면: 넣을 작품과 감정 라벨을 고른다.
 */
export type WorkspaceTarget =
  | {
      kind: "editor";
      mode: "main" | "cover" | "asset";
      /** 장면 자동 작성에 쓸 저장 전 초안 정보 */
      character: NonNullable<SuggestBody["character"]>;
      /** 에셋 자리의 감정·상황 (자동 작성 장면 힌트) */
      emotion?: string;
      characterId?: string;
      /** 성인 캐릭터면 성인 그림도 넣을 수 있다 */
      allowAdult: boolean;
      /** 처음 고를 인물 성별 (GL 캐릭터는 여성). 없으면 남성 */
      defaultGender?: ImageGender;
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

const initialForm = (gender: ImageGender = "male"): ImageForm => ({
  mode: "pro",
  prompt: "",
  keywords: [],
  gender,
  style: DEFAULT_IMAGE_STYLE,
  aspectRatio: "3:4",
  count: 1,
  reference: null,
  adult: false,
});

const STEP_IDS = { style: "ai-step-style", scene: "ai-step-scene", frame: "ai-step-frame" } as const;

/**
 * AI 이미지 만들기 (2026-11 단계 카드형, 사용자가 고른 시안 B).
 * 데스크톱: 왼쪽에 「1 그림체 → 2 장면 → 3 구도와 장수」 단계 카드, 오른쪽에 결과·차감 계산·그리기 버튼이 있는 작업대.
 * 휴대폰: 위에 단계 진행 막대, 만든 그림은 단계 위에, 아래에 차감액과 그리기 버튼. 지난 작업은 헤더 버튼으로 연다.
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
  const [form, setForm] = useState<ImageForm>(() => initialForm(target?.kind === "editor" ? target.defaultGender : undefined));
  /** 직접 고른 단계. 그림체와 구도는 처음 값이 있어 값만으로는 골랐는지 알 수 없다 */
  const [chosen, setChosen] = useState({ style: false, frame: false });
  const [batches, setBatches] = useState<ImageBatch[] | null>(initialBatches);
  const [wallet, setWallet] = useState<Wallet | null>(initialWallet);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [result, setResult] = useState<ResultState>({ kind: "idle" });
  const [generating, setGenerating] = useState<{ startedAt: number } | null>(null);
  const [now, setNow] = useState(0);
  const [writing, setWriting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirm, setConfirm] = useState<"exit" | "reset" | null>(null);
  const [addFor, setAddFor] = useState<BatchImage | null>(null);
  const [adding, startAdding] = useTransition();
  const mainRef = useRef<HTMLElement>(null);

  const mode: ImageTier = form.mode === "normal" && config.normalCost !== null ? "normal" : "pro";
  const unit = (mode === "pro" ? config.proCost : config.normalCost) ?? 0;
  const total = unit * form.count;
  const short = wallet !== null && total > wallet.paid;
  const elapsed = generating ? Math.max(0, Math.round((now - generating.startedAt) / 1000)) : 0;
  const styleLabel = IMAGE_STYLES.find((s) => s.id === form.style)?.label ?? "";
  const genderLabel = IMAGE_GENDERS.find((g) => g.value === form.gender)?.label ?? "";
  const sceneDone = mode === "pro" ? form.prompt.trim().length > 0 : form.keywords.length > 0;
  const writeLabel = target ? "캐릭터 정보로 쓰기" : "대신 써 주기";
  const addLabel =
    target?.kind === "editor"
      ? target.mode === "main"
        ? "대표 이미지로"
        : target.mode === "cover"
          ? "썸네일로"
          : "에셋으로 넣기"
      : target
        ? "에셋으로 넣기"
        : "작품에 넣기";

  // 제작 화면에서 열면 지난 작업과 잔액을 불러온다. 충전 화면(새 탭)에서 돌아오면 잔액을 다시 읽는다.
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

  // 그리는 동안 걸린 시간을 1초마다 보여 주고, 새로고침·창 닫기를 하면 확인한다 (서버에서는 계속 그린다).
  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("beforeunload", handler);
    };
  }, [generating]);

  const openStore = useCallback(() => {
    // 제작 화면 위에서는 저장하지 않은 제작 내용을 잃지 않도록 충전 화면을 새 탭으로 연다.
    if (inEditor) window.open("/store", "_blank");
    else {
      rememberStoreReturn();
      router.push("/store");
    }
  }, [inEditor, router]);

  function patch(p: Partial<ImageForm>) {
    setForm((f) => ({ ...f, ...p }));
    if (p.style || p.gender) setChosen((c) => ({ ...c, style: true }));
    if (p.aspectRatio || p.count) setChosen((c) => ({ ...c, frame: true }));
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
    if (target?.kind === "editor") {
      const scene =
        target.mode === "main"
          ? "캐릭터 프로필 대표 이미지"
          : target.mode === "cover"
            ? "작품 목록 썸네일(세로 표지 그림, 작품 분위기가 한눈에 보이게)"
            : target.emotion
              ? `표정·상황: ${target.emotion}`
              : "캐릭터 감정 이미지";
      return `${scene}, ${styleLabel} 그림체`;
    }
    return `${styleLabel} 그림체의 매력적인 인물 일러스트`;
  }

  async function write() {
    setWriting(true);
    try {
      const base = { gender: form.gender, scene: sceneHint() };
      const text = await requestPromptSuggestion(
        target?.kind === "editor"
          ? { ...base, character: target.character }
          : target?.kind === "character"
            ? { ...base, characterId: target.characterId }
            : base,
      );
      patch({ prompt: text.slice(0, IMAGE_PROMPT_MAX) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "장면을 쓰지 못했어요");
    } finally {
      setWriting(false);
    }
  }

  function requestWrite() {
    if (form.prompt.trim() && !hidden(HIDE_KEY.reset)) setConfirm("reset");
    else void write();
  }

  async function generate() {
    if (generating) return;
    if (!sceneDone) {
      document.getElementById(STEP_IDS.scene)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return void toast.error(mode === "pro" ? "어떤 장면인지 적어 주세요" : "키워드를 하나 이상 골라 주세요");
    }
    if (short && wallet) {
      toast.error(`충전한 ${POINT_NAME}이 부족해요`, {
        description: `보너스 ${POINT_NAME}으로는 그림을 만들 수 없어요 (필요 ${total.toLocaleString()}, 충전 ${wallet.paid.toLocaleString()})`,
        action: { label: "충전하기", onClick: openStore },
      });
      return;
    }
    const adult = mode === "pro" && canAdult && form.adult;
    const startedAt = Date.now();
    setNow(startedAt);
    setGenerating({ startedAt });
    setChosen({ style: true, frame: true });
    setResult({ kind: "generating", count: form.count, aspectRatio: form.aspectRatio });
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const res = await requestImages({
        tier: mode,
        prompt: mode === "pro" ? form.prompt.trim() : "",
        keywords: mode === "pro" ? [] : form.keywords,
        gender: form.gender,
        style: form.style,
        aspectRatio: form.aspectRatio,
        count: form.count,
        characterId: target?.kind === "character" ? target.characterId : target?.kind === "editor" ? (target.characterId ?? null) : null,
        referenceUrl: mode === "pro" ? form.reference : null,
        adult,
      });
      const images: BatchImage[] = res.images.map((img) => ({ ...img, rating: null, feedback: "", isAdult: adult }));
      const batch: ImageBatch = {
        batchId: res.batchId,
        pro: mode === "pro" && !adult,
        prompt: res.prompt,
        modelId: res.model.id,
        modelName: res.model.name,
        aspectRatio: res.aspectRatio,
        style: form.style,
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
      setResult({ kind: "result", images, aspectRatio: res.aspectRatio });
      setWallet((w) => ({ paid: res.paidBalance, bonus: w?.bonus ?? 0 }));
      if (res.failed) toast.info(`${res.failed}장은 그리지 못해 ${POINT_NAME}을 돌려드렸어요`);
    } catch (err) {
      const status = err instanceof ImageApiError ? err.status : 500;
      if (status === 402) {
        setResult({ kind: "idle" });
        toast.error(err instanceof Error ? err.message : `충전한 ${POINT_NAME}이 부족해요`, { action: { label: "충전하기", onClick: openStore } });
        void myImageWallet().then((r) => r.ok && setWallet(r.data));
      } else if (status === 0 || status === 504) {
        setResult({ kind: "failed", title: "시간이 오래 걸리고 있어요", hint: "잠시 뒤 지난 작업에서 확인해 주세요" });
      } else {
        const hint = status >= 500 ? `${POINT_NAME}은 돌려드렸어요` : err instanceof Error ? err.message : "";
        setResult({ kind: "failed", title: "그리지 못했어요", hint, retry: () => void generate() });
      }
    } finally {
      setGenerating(null);
    }
  }

  function selectBatch(b: ImageBatch) {
    setSelectedId(b.batchId);
    setHistoryOpen(false);
    const { gender, prompt } = splitGenderPrefix(b.prompt);
    // 문장으로 만든 기록(성인 그림 포함)은 장면 설명으로, 키워드로 만든 기록은 키워드로 불러온다.
    const sentence = b.pro || b.isAdult || config.normalCost === null;
    setForm((f) => ({
      ...f,
      mode: sentence ? "pro" : "normal",
      prompt: sentence ? prompt.slice(0, IMAGE_PROMPT_MAX) : f.prompt,
      keywords: sentence ? f.keywords : splitKeywords(prompt).slice(0, IMAGE_KEYWORDS_MAX),
      gender: gender ?? f.gender,
      style: normalizeImageStyle(b.style) ?? f.style,
      aspectRatio: IMAGE_RATIOS.includes(b.aspectRatio as ImageRatio) ? (b.aspectRatio as ImageRatio) : f.aspectRatio,
      count: Math.min(Math.max(b.count, 1), IMAGE_MAX_COUNT),
      reference: null,
      adult: canAdult && b.isAdult,
    }));
    setChosen({ style: true, frame: true });
    setResult({ kind: "result", images: b.images, aspectRatio: b.aspectRatio });
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateImage(image: BatchImage) {
    const swap = (list: BatchImage[]) => list.map((i) => (i.id === image.id ? image : i));
    setBatches((list) => list?.map((b) => ({ ...b, images: swap(b.images) })) ?? list);
    setResult((r) => (r.kind === "result" ? { ...r, images: swap(r.images) } : r));
  }

  function removeImage(id: string) {
    const drop = (list: BatchImage[]) => list.filter((i) => i.id !== id);
    setBatches(
      (list) =>
        list?.map((b) => ({ ...b, images: drop(b.images), count: drop(b.images).length })).filter((b) => b.images.length > 0) ?? list,
    );
    setResult((r) => (r.kind === "result" ? { ...r, images: drop(r.images) } : r));
  }

  function removeBatches(ids: string[]) {
    const removed = new Set((batches ?? []).filter((b) => ids.includes(b.batchId)).flatMap((b) => b.images.map((i) => i.id)));
    setBatches((list) => list?.filter((b) => !ids.includes(b.batchId)) ?? list);
    setResult((r) => (r.kind === "result" ? { ...r, images: r.images.filter((i) => !removed.has(i.id)) } : r));
    if (selectedId && ids.includes(selectedId)) setSelectedId(null);
  }

  function addImage(image: BatchImage) {
    if (target?.kind === "editor") {
      if (image.isAdult && !target.allowAdult) return void toast.info("성인 그림은 성인 작품에만 넣을 수 있어요");
      target.onPick(image.url);
      onClose?.();
      return;
    }
    if (target?.kind === "character") {
      startAdding(async () => {
        const res = await addImagesToCharacter({ generationIds: [image.id], characterId: target.characterId, emotion: "기본" });
        if (!res.ok) return void toast.error(res.error || "그림을 넣지 못했어요. 잠시 후 다시 해 주세요");
        toast.success(`${target.characterName}에 에셋으로 넣었어요`);
        router.push(target.returnTo);
      });
      return;
    }
    setAddFor(image);
  }

  const results = <WorkbenchResults state={result} addLabel={addLabel} onAdd={addImage} onRated={updateImage} onDeleted={removeImage} />;
  const status =
    result.kind === "generating" ? `그리는 중 · ${elapsed}초` : result.kind === "result" && result.images.length ? `${result.images.length}장` : "";
  const generateLabel = generating ? `그리는 중 · ${elapsed}초` : short ? "충전하기" : `${form.count}장 그리기`;
  const settings = `${styleLabel} · ${genderLabel} 인물 · ${IMAGE_RATIO_LABELS[form.aspectRatio]}`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground lg:left-[var(--sidebar-width)]">
      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-2 lg:h-[60px] lg:gap-3 lg:px-6">
        <button
          type="button"
          onClick={requestExit}
          aria-label="뒤로"
          className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-6" />
        </button>
        <h1 className="min-w-0 truncate text-page">AI 이미지 만들기</h1>
        <Button type="button" variant="outline" size="lg" onClick={() => setHistoryOpen(true)} className="ml-auto px-4">
          지난 작업{batches?.length ? ` ${batches.length}` : ""}
        </Button>
        <button
          type="button"
          onClick={openStore}
          aria-label={`충전 ${POINT_NAME} ${wallet?.paid ?? 0}, 충전하기`}
          className="hidden h-11 items-center gap-1.5 rounded-full bg-secondary px-4 text-sub font-semibold tabular-nums lg:flex"
        >
          <Coins aria-hidden className="size-4 text-primary" />
          {wallet ? wallet.paid.toLocaleString() : "-"}
        </button>
      </header>

      <nav aria-label="진행 단계" className="flex shrink-0 gap-1.5 px-4 pb-1 lg:hidden">
        {(
          [
            ["style", "1 그림체", chosen.style],
            ["scene", "2 장면", sceneDone],
            ["frame", "3 구도·장수", chosen.frame],
          ] as const
        ).map(([key, label, done]) => (
          // 링크(#…)로 옮기면 방문 기록이 쌓여 뒤로 가기가 단계 사이를 오가므로 기록 없이 스크롤만 한다.
          <button
            key={key}
            type="button"
            onClick={() => document.getElementById(STEP_IDS[key])?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className={cn("flex min-h-11 flex-1 flex-col justify-center gap-1.5 text-left text-label", done ? "font-semibold text-primary" : "text-muted-foreground")}
          >
            <span aria-hidden className={cn("h-1 rounded-full", done ? "bg-primary" : "bg-secondary")} />
            <span>{label}{done && <span className="sr-only"> 고름</span>}</span>
          </button>
        ))}
      </nav>

      <div className="mx-auto flex min-h-0 w-full max-w-[79rem] flex-1 gap-8 lg:px-8 lg:py-7">
        <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8 lg:-mx-2 lg:px-2 lg:pb-0">
          <div className="mx-auto flex max-w-[820px] flex-col gap-7">
            {config.mock && (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-label text-amber-400">
                모의 모드에서는 예시 그림을 만들어요. {POINT_NAME}은 그대로 차감돼요.
              </p>
            )}
            {result.kind !== "idle" && (
              <section aria-label="작업대" className="flex flex-col gap-3 lg:hidden">
                <div className="flex items-center justify-between">
                  <span className="text-title">작업대</span>
                  <span className="text-label text-muted-foreground">{status}</span>
                </div>
                {results}
              </section>
            )}

            <Step
              id={STEP_IDS.style}
              step={1}
              title="그림체를 골라 주세요"
              aside={<GenderToggle value={form.gender} onChange={(gender) => patch({ gender })} />}
            >
              <div className="lg:hidden">
                <StyleCards compact gender={form.gender} value={form.style} onChange={(style) => patch({ style })} />
              </div>
              <div className="max-lg:hidden">
                <StyleCards gender={form.gender} value={form.style} onChange={(style) => patch({ style })} />
              </div>
            </Step>

            <Step
              id={STEP_IDS.scene}
              step={2}
              title="어떤 장면인가요?"
              aside={
                config.normalCost !== null && (
                  <Segmented
                    label="쓰는 방식"
                    value={mode}
                    options={[
                      { value: "pro", label: "문장으로" },
                      { value: "normal", label: `키워드로 · ${config.normalCost}` },
                    ]}
                    onChange={(m) => patch({ mode: m })}
                  />
                )
              }
            >
              {mode === "pro" ? (
                <SceneCard
                  value={form.prompt}
                  onChange={(prompt) => patch({ prompt })}
                  reference={form.reference}
                  onReferenceChange={(reference) => patch({ reference })}
                  writing={writing}
                  writeLabel={writeLabel}
                  onWrite={requestWrite}
                />
              ) : (
                <KeywordForm keywords={form.keywords} onChange={(keywords) => patch({ keywords })} />
              )}
            </Step>

            <Step id={STEP_IDS.frame} step={3} title="구도와 장수">
              <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
                <RatioPills value={form.aspectRatio} onChange={(aspectRatio) => patch({ aspectRatio })} />
                <CountStepper value={form.count} onChange={(count) => patch({ count })} />
              </div>
              {mode === "pro" && canAdult && <AdultSwitch checked={form.adult} onChange={(adult) => patch({ adult })} />}
            </Step>
          </div>
        </main>

        <aside aria-label="작업대" className="hidden w-[340px] xl:w-[400px] shrink-0 flex-col gap-4 rounded-card border border-border bg-card p-5 lg:flex">
          <div className="flex items-center justify-between">
            <span className="text-title">작업대</span>
            <span className="text-label text-muted-foreground">{status}</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">{results}</div>
          <p className="text-sub text-muted-foreground">이미지 생성에는 충전한 {POINT_NAME}만 쓸 수 있어요.</p>
          <dl className="flex flex-col gap-2 text-sub">
            <SummaryRow label="설정" value={settings} />
            <SummaryRow
              label="이번 차감"
              value={
                <>
                  {form.count}장 × {unit.toLocaleString()} ={" "}
                  <b>
                    {total.toLocaleString()}
                    {POINT_NAME}
                  </b>
                </>
              }
            />
            <SummaryRow
              label={`충전 ${POINT_NAME}`}
              value={
                !wallet ? (
                  "-"
                ) : short ? (
                  <span className="text-destructive">{wallet.paid.toLocaleString()} · 부족해요</span>
                ) : (
                  `${wallet.paid.toLocaleString()} → ${(wallet.paid - total).toLocaleString()}`
                )
              }
            />
          </dl>
          <Button
            type="button"
            onClick={() => (short ? openStore() : void generate())}
            disabled={generating !== null}
            size="cta"
          >
            {generating && <Loader2 className="animate-spin" />}
            {generateLabel}
          </Button>
        </aside>
      </div>

      <footer className="flex shrink-0 items-center gap-3 border-t border-border bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:hidden">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-label text-muted-foreground">
            <span className="hidden sm:inline">{IMAGE_RATIO_LABELS[form.aspectRatio]} · </span>
            충전 잔액 {wallet ? wallet.paid.toLocaleString() : "-"}{short && (wallet.bonus > 0 ? " · 보너스 제외" : " · 부족")}
          </span>
          <span className={cn("text-body font-bold tabular-nums", short && "text-destructive")}>
            이번 비용 {total.toLocaleString()}{POINT_NAME}
          </span>
        </div>
        <Button
          type="button"
          onClick={() => (short ? openStore() : void generate())}
          disabled={generating !== null}
          size="cta"
          className="min-w-24 flex-1 px-2"
        >
          {generating && <Loader2 className="animate-spin" />}
          {generateLabel}
        </Button>
      </footer>

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="right" className="w-[340px] gap-0 p-5 pt-12 sm:max-w-[340px]" aria-describedby={undefined}>
          <SheetTitle className="sr-only">지난 작업</SheetTitle>
          <HistoryPanel batches={batches} selectedId={selectedId} onSelect={selectBatch} onDeleted={removeBatches} />
        </SheetContent>
      </Sheet>

      <HideableConfirm
        open={confirm === "exit"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="그리는 중이에요"
        description={`지금 나가도 그림은 계속 그려져 지난 작업에 저장돼요. 쓴 ${POINT_NAME}은 돌려드리지 않아요.`}
        cancelLabel="계속 보기"
        confirmLabel="나가기"
        hideKey={HIDE_KEY.exit}
        onConfirm={exit}
      />
      <HideableConfirm
        open={confirm === "reset"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="지금 쓴 장면을 바꿀까요?"
        description="자동으로 쓴 내용으로 바뀌어요."
        cancelLabel="그대로 두기"
        confirmLabel="바꾸기"
        hideKey={HIDE_KEY.reset}
        onConfirm={() => void write()}
      />
      {addFor && (
        <AddToCharacterDialog
          open
          onOpenChange={(open) => !open && setAddFor(null)}
          imageIds={[addFor.id]}
          isAdult={addFor.isAdult}
          characters={characters}
          mode="asset"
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

function Step({ id, step, title, aside, children }: { id: string; step: number; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} id={id} className="flex scroll-mt-4 flex-col gap-3.5">
      <StepHeader step={step} title={title} id={`${id}-title`} aside={aside} />
      {children}
    </section>
  );
}

function SummaryRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="m-0 truncate text-right">{value}</dd>
    </div>
  );
}

/** 「다시 묻지 않기」가 있는 확인 창 (나가기·장면 바꾸기) */
function HideableConfirm({
  open,
  onOpenChange,
  title,
  description,
  cancelLabel,
  confirmLabel,
  hideKey,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  cancelLabel: string;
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
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Label className="flex min-h-11 cursor-pointer items-center gap-2 font-normal text-muted-foreground">
          <Checkbox checked={dontShow} onCheckedChange={(v) => setDontShow(v === true)} />
          다시 묻지 않기
        </Label>
        <DialogFooter className="flex-row gap-2 sm:justify-stretch">
          <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            size="lg"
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
