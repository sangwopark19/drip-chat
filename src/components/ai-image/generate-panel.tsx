"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Sparkles, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { ImageApiError, requestImages, requestPromptSuggestion } from "./api";
import { IMAGE_GENDERS, IMAGE_KEYWORD_MAX_LENGTH, IMAGE_KEYWORDS_MAX, IMAGE_PROMPT_MAX } from "./constants";
import { KEYWORD_GROUPS, sampleKeywords } from "./keywords";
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
} from "./options";
import type { GeneratedResult, StudioCharacter, StudioConfig, StudioForm } from "./types";

const NONE = "__none";
const SAMPLE_SIZE = 10;

export function GeneratePanel({
  config,
  characters,
  form,
  setForm,
  balance,
  generating,
  setGenerating,
  onGenerated,
}: {
  config: StudioConfig;
  characters: StudioCharacter[];
  form: StudioForm;
  setForm: (update: (f: StudioForm) => StudioForm) => void;
  /** 충전 드립 잔액 (이미지는 충전 드립으로만 만든다) */
  balance: number;
  generating: boolean;
  setGenerating: (v: boolean) => void;
  onGenerated: (result: GeneratedResult) => void;
}) {
  const router = useRouter();
  const [groupId, setGroupId] = useState(KEYWORD_GROUPS[0].id);
  const [seed, setSeed] = useState(0.42);
  const [customKeyword, setCustomKeyword] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [confirmSuggest, setConfirmSuggest] = useState(false);

  const models = useMemo(() => usableModels(config.models, form.adult), [config.models, form.adult]);
  // 모델이 바뀌거나 성인 토글로 목록이 달라져도 쓸 수 있는 값으로 맞춰 보여 준다.
  const model = pickModel(models, form.modelId);
  const aspectRatio = pickAspect(model, form.aspectRatio);
  const unit = model?.cost ?? 0;
  const total = unit * form.count;
  const group = KEYWORD_GROUPS.find((g) => g.id === groupId) ?? KEYWORD_GROUPS[0];
  const samples = useMemo(() => sampleKeywords(group, SAMPLE_SIZE, seed), [group, seed]);
  const fullKeywords = form.keywords.length >= IMAGE_KEYWORDS_MAX;
  const character = characters.find((c) => c.id === form.characterId);

  // 생성 중에 새로고침·창 닫기를 하면 확인한다 (서버에서는 생성이 계속된다).
  useEffect(() => {
    if (!generating) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [generating]);

  function patch(p: Partial<StudioForm>) {
    setForm((f) => ({ ...f, ...p }));
  }

  function toggleKeyword(label: string, value: string) {
    setForm((f) => {
      if (f.keywords.some((k) => k.label === label)) return { ...f, keywords: f.keywords.filter((k) => k.label !== label) };
      if (f.keywords.length >= IMAGE_KEYWORDS_MAX) {
        toast.info(`키워드는 ${IMAGE_KEYWORDS_MAX}개까지 고를 수 있어요`);
        return f;
      }
      return { ...f, keywords: [...f.keywords, { label, value }] };
    });
  }

  function addCustomKeyword() {
    const text = customKeyword.trim().slice(0, IMAGE_KEYWORD_MAX_LENGTH);
    setCustomKeyword("");
    if (!text || form.keywords.some((k) => k.label === text)) return;
    toggleKeyword(text, text);
  }

  function onKeywordKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      addCustomKeyword();
    }
  }

  async function suggest() {
    setSuggesting(true);
    try {
      const prompt = await requestPromptSuggestion({
        characterId: form.characterId,
        keywords: form.keywords.map((k) => k.value),
        gender: form.gender,
      });
      patch({ prompt: prompt.slice(0, IMAGE_PROMPT_MAX) });
      toast.success("프롬프트를 만들었어요. 원하는 대로 다듬어 보세요");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "프롬프트를 만들지 못했어요");
    } finally {
      setSuggesting(false);
    }
  }

  async function generate() {
    if (generating) return;
    if (!form.prompt.trim() && !form.keywords.length) return void toast.error("프롬프트나 키워드를 입력하세요");
    if (!model) return void toast.error("사용할 수 있는 이미지 모델이 없어요");
    if (total > balance) {
      toast.error(`충전한 ${POINT_NAME}이 부족해요 (필요 ${total.toLocaleString()}, 보유 ${balance.toLocaleString()}${POINT_NAME})`, {
        description: `보너스 ${POINT_NAME}으로는 이미지를 만들 수 없어요.`,
        action: { label: "충전하기", onClick: () => router.push("/store") },
      });
      return;
    }
    setGenerating(true);
    try {
      const result = await requestImages({
        prompt: form.prompt.trim(),
        keywords: form.keywords.map((k) => k.value),
        gender: form.gender,
        style: form.style,
        aspectRatio,
        count: form.count,
        modelId: model.id,
        characterId: form.characterId,
        adult: form.adult,
      });
      onGenerated(result);
      toast.success(
        result.failed
          ? `${result.images.length}장을 만들었어요. 실패한 ${result.failed}장의 ${POINT_NAME}은 돌려드렸어요`
          : `${result.images.length}장을 만들었어요`,
      );
      router.refresh();
    } catch (err) {
      if (err instanceof ImageApiError && err.status === 402) {
        toast.error(err.message, { action: { label: "충전하기", onClick: () => router.push("/store") } });
      } else {
        toast.error(err instanceof Error ? err.message : "이미지를 만들지 못했어요");
      }
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      {config.mock && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
          모의 모드예요. VENICE_API_KEY가 없어 실제 이미지 대신 예시 이미지가 만들어지고, {POINT_NAME}은 그대로 차감돼요.
        </p>
      )}

      <OptionRow label="캐릭터" hint="고르면 캐릭터 정보로 프롬프트를 만들 수 있어요">
        <div className="flex gap-2">
          <Select value={form.characterId ?? NONE} onValueChange={(v) => patch({ characterId: v === NONE ? null : v })}>
            <SelectTrigger className="min-w-0 flex-1 data-[size=default]:h-10" aria-label="캐릭터 선택">
              <SelectValue placeholder="캐릭터 선택" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>선택 안 함</SelectItem>
              {characters.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <span className="truncate">{c.name.trim() || "이름 없는 캐릭터"}</span>
                  {c.status !== "published" && <span className="text-xs text-muted-foreground">임시 저장</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="secondary"
            className="h-10 text-primary"
            disabled={suggesting || (!character && !form.keywords.length)}
            onClick={() => (form.prompt.trim() ? setConfirmSuggest(true) : void suggest())}
          >
            {suggesting ? <Loader2 className="animate-spin" /> : <Wand2 />}
            <span className="hidden sm:inline">프롬프트 자동 생성</span>
            <span className="sm:hidden">자동 생성</span>
          </Button>
        </div>
      </OptionRow>

      <OptionRow
        label={<Label htmlFor="image-prompt">프롬프트</Label>}
        hint={`${form.prompt.length.toLocaleString()} / ${IMAGE_PROMPT_MAX.toLocaleString()}`}
      >
        <Textarea
          id="image-prompt"
          value={form.prompt}
          maxLength={IMAGE_PROMPT_MAX}
          onChange={(e) => patch({ prompt: e.target.value })}
          placeholder="성별, 얼굴, 표정, 포즈, 옷차림, 배경을 자세히 적을수록 원하는 이미지에 가까워져요. 영어로 쓰면 더 정확해요."
          className="min-h-28 leading-relaxed"
        />
      </OptionRow>

      <OptionRow label="키워드" hint={`${form.keywords.length} / ${IMAGE_KEYWORDS_MAX}`}>
        <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-input/30 px-2 py-1.5">
          {form.keywords.map((kw) => (
            <span key={kw.label} className="flex h-7 items-center gap-1 rounded-full bg-secondary pl-2.5 pr-1 text-xs font-medium">
              {kw.label}
              <button
                type="button"
                onClick={() => toggleKeyword(kw.label, kw.value)}
                className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label={`${kw.label} 빼기`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          <input
            value={customKeyword}
            onChange={(e) => setCustomKeyword(e.target.value)}
            onKeyDown={onKeywordKey}
            onBlur={addCustomKeyword}
            disabled={fullKeywords}
            maxLength={IMAGE_KEYWORD_MAX_LENGTH}
            placeholder={fullKeywords ? "키워드를 모두 골랐어요" : "직접 입력 후 Enter"}
            aria-label="키워드 직접 입력"
            className="h-7 min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex flex-col gap-2 rounded-xl bg-muted/30 p-2.5">
          <div className="flex items-center gap-1">
            <div className="scrollbar-none flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {KEYWORD_GROUPS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGroupId(g.id)}
                  className={cn(
                    "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium",
                    g.id === groupId ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <Button type="button" variant="ghost" size="xs" onClick={() => setSeed(Math.random())} className="shrink-0">
              <RefreshCw /> 새로 받기
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {samples.map((kw) => (
              <ChipButton
                key={kw.label}
                active={form.keywords.some((k) => k.label === kw.label)}
                onClick={() => toggleKeyword(kw.label, kw.value)}
                className="h-7 px-2.5"
              >
                {kw.label}
              </ChipButton>
            ))}
          </div>
        </div>
      </OptionRow>

      <div className="grid gap-5 sm:grid-cols-2">
        <OptionRow label="성별">
          <div className="flex gap-1.5">
            {IMAGE_GENDERS.map((g) => (
              <ChipButton key={g.value} active={form.gender === g.value} onClick={() => patch({ gender: g.value })} className="w-16">
                {g.label}
              </ChipButton>
            ))}
          </div>
        </OptionRow>
        <OptionRow label="장수">
          <CountPicker max={config.maxCount} value={form.count} onChange={(count) => patch({ count })} />
        </OptionRow>
      </div>

      <OptionRow label="스타일">
        <StylePicker config={config} value={form.style} onChange={(style) => patch({ style })} />
      </OptionRow>

      <OptionRow label="비율">
        <AspectPicker config={config} model={model} value={aspectRatio} onChange={(aspectRatio) => patch({ aspectRatio })} />
      </OptionRow>

      <OptionRow label={<Label htmlFor="image-model">모델</Label>} hint={model?.description}>
        <ModelSelect id="image-model" models={models} value={model?.id ?? ""} onChange={(modelId) => patch({ modelId })} />
      </OptionRow>

      {config.canAdult && (
        <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-3.5 py-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="image-adult" className="gap-1.5">
              성인 이미지
              <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              성인 인증 사용자만 쓸 수 있어요. 미성년자로 보이는 인물은 어떤 경우에도 만들 수 없어요.
            </p>
          </div>
          <Switch id="image-adult" checked={form.adult} onCheckedChange={(adult) => patch({ adult })} />
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-0.5 text-sm">
          <span>
            {form.count}장 생성 · <b className="tabular-nums">{total.toLocaleString()}</b> {POINT_NAME} 차감
          </span>
          <span className="text-xs text-muted-foreground">
            보유 충전 {POINT_NAME} {balance.toLocaleString()} · 보너스 {POINT_NAME}은 쓸 수 없어요
            {total > balance && (
              <>
                {" · "}
                <Link href="/store" className="text-primary underline-offset-2 hover:underline">
                  충전하러 가기
                </Link>
              </>
            )}
          </span>
        </div>
        <Button
          type="button"
          onClick={() => void generate()}
          disabled={generating || !model}
          className="bg-brand h-11 px-6 font-semibold text-white hover:brightness-110"
        >
          {generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {generating ? "만드는 중…" : "이미지 만들기"}
        </Button>
      </div>
      {generating && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          한 장에 수십 초가 걸릴 수 있어요. 페이지를 나가도 생성은 계속되고 결과는 라이브러리에 저장되지만, 차감된 {POINT_NAME}은
          돌려드리지 않아요.
        </p>
      )}

      <ConfirmDialog
        open={confirmSuggest}
        onOpenChange={setConfirmSuggest}
        title="프롬프트를 새로 만들까요?"
        description="지금 쓴 프롬프트가 자동 생성한 내용으로 바뀌어요."
        confirmLabel="새로 만들기"
        onConfirm={() => void suggest()}
      />
    </div>
  );
}
