"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Flag, Loader2, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { myImageWallet } from "@/app/(main)/ai-image/actions";
import { cssAspect, ImageApiError, requestImages, requestPromptSuggestion } from "@/components/ai-image/api";
import { IMAGE_PROMPT_MAX } from "@/components/ai-image/constants";
import {
  AspectPicker,
  ChipButton,
  CountPicker,
  ModelSelect,
  OptionRow,
  pickAspect,
  pickModel,
  StylePicker,
  usableModels,
} from "@/components/ai-image/options";
import { PaidOnlyNotice } from "@/components/ai-image/paid-only-notice";
import type { StudioConfig } from "@/components/ai-image/types";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { CharacterDraft, DraftDetails } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";
import { EmotionDrawer } from "./emotion-drawer";
import { EMOTION_PRESETS } from "./emotion-presets";
import { MAIN_IMAGE_EMOTION } from "./main-image";

const QUICK_EMOTIONS: readonly string[] = EMOTION_PRESETS.slice(0, 8);

export type AiImagePick = { url: string; emotion: string; hidden?: boolean };

/** 이미지 프롬프트 자동 생성에 보낼 캐릭터 정보 (상세 정보 칩은 쉼표로 잇고, 외모가 적힌 상세 프롬프트 앞부분을 함께 보낸다) */
function suggestDetails(details: DraftDetails, systemPrompt: string): Record<string, string> {
  const joined = (list?: string[]) => (list ?? []).join(", ");
  const entries: [string, string][] = [
    ["info", details.info ?? ""],
    ["height", details.height ?? ""],
    ["weight", details.weight ?? ""],
    ["job", joined(details.jobs)],
    ["interests", joined(details.interestTags)],
    ["likes", joined(details.likeTags)],
    ["prompt", systemPrompt.trim().slice(0, 300)],
  ];
  return Object.fromEntries(entries.filter(([, v]) => v.trim()));
}

/**
 * 캐릭터 제작 화면 안에서 AI 이미지를 만들어 바로 에셋(또는 대표 이미지)으로 넣는다.
 * 만든 이미지는 AI 이미지 라이브러리에도 남는다.
 */
export function AiImageDialog({
  open,
  onOpenChange,
  mode,
  draft,
  characterId,
  config,
  remaining,
  title,
  initialEmotion = "",
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "asset" | "main";
  draft: CharacterDraft;
  characterId?: string;
  config: StudioConfig;
  /** 더 넣을 수 있는 에셋 수 */
  remaining: number;
  /** 창 제목 (에셋 교체 등) */
  title?: string;
  /** 에셋 모드에서 처음 골라 둘 감정·상황 */
  initialEmotion?: string;
  onAdd: (picks: AiImagePick[]) => void;
}) {
  const allowAdult = config.canAdult && draft.isAdult;
  const [emotion, setEmotion] = useState(mode === "main" ? MAIN_IMAGE_EMOTION : initialEmotion);
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState("");
  const [aspect, setAspect] = useState("3:4");
  const [count, setCount] = useState(mode === "main" ? 1 : 2);
  const [modelId, setModelId] = useState("");
  const [adult, setAdult] = useState(false);
  const [results, setResults] = useState<{ id: string; url: string }[]>([]);
  const [resultAspect, setResultAspect] = useState("3:4");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [suggesting, setSuggesting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [confirmSuggest, setConfirmSuggest] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  /** 이미지는 충전 드립으로만 만든다. 충전 화면은 새 탭으로 열리므로 돌아오면(창 포커스) 다시 읽는다. */
  const [wallet, setWallet] = useState<{ paid: number; bonus: number } | null>(null);

  const models = useMemo(() => usableModels(config.models, adult && allowAdult), [config.models, adult, allowAdult]);
  const model = pickModel(models, modelId);
  const aspectRatio = pickAspect(model, aspect);
  const total = (model?.cost ?? 0) * count;
  const short = wallet !== null && total > wallet.paid;
  const used = useMemo(() => [...new Set(draft.images.map((i) => i.emotion.trim()).filter(Boolean))], [draft.images]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void myImageWallet().then((res) => {
        if (alive && res.ok) setWallet(res.data);
      });
    load();
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
    };
  }, []);

  async function suggest() {
    setSuggesting(true);
    try {
      const text = await requestPromptSuggestion({
        character: { name: draft.name, description: draft.description, details: suggestDetails(draft.details, draft.systemPrompt) },
        gender: "",
        scene: emotion && mode === "asset" ? `표정·상황: ${emotion}` : "캐릭터 프로필 대표 이미지",
      });
      setPrompt(text.slice(0, IMAGE_PROMPT_MAX));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "프롬프트를 만들지 못했어요");
    } finally {
      setSuggesting(false);
    }
  }

  async function generate() {
    if (!prompt.trim()) return void toast.error("프롬프트를 입력하거나 자동 생성해 주세요");
    if (!model) return void toast.error("사용할 수 있는 이미지 모델이 없어요");
    if (short) return void toast.error(`충전한 ${POINT_NAME}이 부족해요. 보너스 ${POINT_NAME}으로는 이미지를 만들 수 없어요`);
    setGenerating(true);
    try {
      const res = await requestImages({
        prompt: prompt.trim(),
        keywords: mode === "asset" && emotion ? [emotion] : [],
        gender: "",
        style,
        aspectRatio,
        count,
        modelId: model.id,
        characterId: characterId ?? null,
        adult: adult && allowAdult,
      });
      setResults(res.images);
      setResultAspect(res.aspectRatio);
      setWallet((w) => (w ? { ...w, paid: res.paidBalance } : w));
      setSelected(new Set(mode === "main" ? res.images.slice(0, 1).map((i) => i.id) : res.images.map((i) => i.id)));
      if (res.failed) toast.info(`${res.failed}장은 만들지 못해 ${POINT_NAME}을 돌려드렸어요`);
    } catch (err) {
      if (err instanceof ImageApiError && err.status === 402) {
        // 저장하지 않은 제작 내용을 잃지 않도록 충전 화면은 새 탭으로 연다.
        toast.error(err.message, { action: { label: "충전하기", onClick: () => window.open("/store", "_blank") } });
        void myImageWallet().then((r) => r.ok && setWallet(r.data));
      } else {
        toast.error(err instanceof Error ? err.message : "이미지를 만들지 못했어요");
      }
    } finally {
      setGenerating(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      if (mode === "main") return new Set([id]);
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < remaining) next.add(id);
      else toast.info(`에셋은 ${remaining}장 더 넣을 수 있어요`);
      return next;
    });
  }

  function add() {
    const label = mode === "main" ? MAIN_IMAGE_EMOTION : emotion.trim();
    const picks = results.filter((r) => selected.has(r.id)).map((r) => ({ url: r.url, emotion: label }));
    if (!picks.length) return void toast.error("넣을 이미지를 고르세요");
    onAdd(picks);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !generating && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title ?? (mode === "main" ? "AI로 대표 이미지 만들기" : "AI로 에셋 만들기")}</DialogTitle>
          <DialogDescription>
            캐릭터 정보로 프롬프트를 만들고 이미지를 생성해요. 장당 충전한 {POINT_NAME}이 차감되고, 만든 이미지는 AI 이미지
            라이브러리에도 저장돼요.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {mode === "asset" && (
            <OptionRow label="감정·상황" hint="이미지에 붙일 라벨이에요">
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_EMOTIONS.map((label) => (
                  <ChipButton key={label} active={emotion === label} onClick={() => setEmotion(label)} className="h-7 px-2.5">
                    {label}
                  </ChipButton>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={() => setDrawerOpen(true)}>
                  {emotion && !QUICK_EMOTIONS.includes(emotion) ? emotion : "더 보기"}
                </Button>
              </div>
            </OptionRow>
          )}

          <OptionRow
            label={<Label htmlFor="editor-image-prompt">프롬프트</Label>}
            hint={`${prompt.length.toLocaleString()} / ${IMAGE_PROMPT_MAX.toLocaleString()}`}
          >
            <Textarea
              id="editor-image-prompt"
              value={prompt}
              maxLength={IMAGE_PROMPT_MAX}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="외모, 표정, 옷차림, 배경을 적어 주세요. 비워 두고 자동 생성해도 돼요."
              className="min-h-24"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-fit text-primary"
              disabled={suggesting || (!draft.name.trim() && !draft.description.trim())}
              onClick={() => (prompt.trim() ? setConfirmSuggest(true) : void suggest())}
            >
              {suggesting ? <Loader2 className="animate-spin" /> : <Wand2 />}
              캐릭터 정보로 프롬프트 자동 생성
            </Button>
          </OptionRow>

          <OptionRow label="스타일">
            <StylePicker config={config} value={style} onChange={setStyle} />
          </OptionRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <OptionRow label="비율">
              <AspectPicker config={config} model={model} value={aspectRatio} onChange={setAspect} />
            </OptionRow>
            <OptionRow label="장수">
              <CountPicker max={config.maxCount} value={count} onChange={setCount} />
            </OptionRow>
          </div>
          <OptionRow label={<Label htmlFor="editor-image-model">모델</Label>}>
            <ModelSelect id="editor-image-model" models={models} value={model?.id ?? ""} onChange={setModelId} />
          </OptionRow>
          {allowAdult && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border px-3.5 py-2.5">
              <Label htmlFor="editor-image-adult" className="gap-1.5">
                성인 이미지 <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
              </Label>
              <Switch id="editor-image-adult" checked={adult} onCheckedChange={setAdult} />
            </div>
          )}

          {short && <PaidOnlyNotice paid={wallet.paid} bonus={wallet.bonus} required={total} newTab />}
          <div className="flex flex-col gap-1.5">
            <Button
              type="button"
              onClick={() => void generate()}
              disabled={generating || !model || short}
              className="bg-brand h-10 font-semibold text-white hover:brightness-110"
            >
              {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {generating ? "만드는 중… 창을 닫지 말아 주세요" : `${count}장 만들기 · ${total.toLocaleString()} ${POINT_NAME}`}
            </Button>
            {wallet && (
              <p className="text-center text-xs text-muted-foreground">
                보유 충전 {POINT_NAME} <span className="tabular-nums">{wallet.paid.toLocaleString()}</span> · 보너스 {POINT_NAME}은
                이미지에 쓸 수 없어요
                {!short && (
                  <>
                    {" · "}
                    <Link href="/store" target="_blank" className="text-primary underline-offset-2 hover:underline">
                      충전하기
                    </Link>
                  </>
                )}
              </p>
            )}
          </div>

          {results.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {results.map((img) => {
                const checked = selected.has(img.id);
                return (
                  <div key={img.id} className="relative">
                    <button
                      type="button"
                      onClick={() => toggle(img.id)}
                      aria-pressed={checked}
                      aria-label={checked ? "선택 해제" : "선택"}
                      className={cn(
                        "block w-full overflow-hidden rounded-xl bg-muted ring-offset-2 ring-offset-background",
                        checked && "ring-2 ring-primary",
                      )}
                      style={{ aspectRatio: cssAspect(resultAspect) }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt="" className="size-full object-cover" />
                      <span
                        className={cn(
                          "absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full border-2 border-white",
                          checked ? "bg-primary" : "bg-black/40",
                        )}
                      >
                        {checked && <Check className="size-3 text-white" />}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportId(img.id)}
                      className="absolute bottom-1.5 left-1.5 flex size-6 items-center justify-center rounded-full bg-black/55 text-white/80 hover:text-white"
                      aria-label="이미지 신고"
                    >
                      <Flag className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={generating}>
            닫기
          </Button>
          <Button type="button" onClick={add} disabled={!selected.size || generating}>
            {mode === "main" ? "대표 이미지로 설정" : `에셋에 추가 (${selected.size})`}
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={confirmSuggest}
          onOpenChange={setConfirmSuggest}
          title="프롬프트를 새로 만들까요?"
          description="지금 쓴 프롬프트가 자동 생성한 내용으로 바뀌어요."
          confirmLabel="새로 만들기"
          onConfirm={() => void suggest()}
        />
        <EmotionDrawer open={drawerOpen} onOpenChange={setDrawerOpen} value={emotion} used={used} onSelect={setEmotion} />
        {reportId && (
          <ReportDialog targetType="image" targetId={reportId} open onOpenChange={(v) => !v && setReportId(null)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
