"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ImageBatch, LibraryImage } from "@/lib/queries/images";
import { POINT_NAME } from "@/lib/config";
import { splitGenderPrefix } from "./api";
import { GeneratePanel } from "./generate-panel";
import { GenerationHistory } from "./history";
import { Library } from "./library";
import { ResultViewer, type AssetTarget } from "./result-viewer";
import type { GeneratedResult, ResultImage, StudioCharacter, StudioConfig, StudioForm } from "./types";

export type StudioTab = "generate" | "library" | "history";

export function ImageStudio({
  config,
  characters,
  images,
  batches,
  libraryLimit,
  balance: initialBalance,
  bonusBalance,
  initialTab,
  target,
}: {
  config: StudioConfig;
  characters: StudioCharacter[];
  images: LibraryImage[];
  batches: ImageBatch[];
  libraryLimit: number;
  /** 충전 드립 잔액 (이미지는 충전 드립으로만 만든다) */
  balance: number;
  /** 이미지에 쓸 수 없는 보너스 드립 (충전 드립이 모자랄 때 안내에 보여 준다) */
  bonusBalance: number;
  initialTab: StudioTab;
  target: AssetTarget | null;
}) {
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [form, setForm] = useState<StudioForm>(() => ({
    characterId: target?.characterId ?? null,
    prompt: "",
    keywords: [],
    gender: "male",
    style: "",
    aspectRatio: "3:4",
    count: 1,
    modelId: config.models.find((m) => m.isDefault)?.id ?? config.models[0]?.id ?? "",
    adult: false,
  }));
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<{ key: string; images: ResultImage[]; aspectRatio: string } | null>(null);
  // 생성 직후에는 응답의 잔액이 최신이고, 새로고침되면 서버 값이 다시 기준이 된다.
  const [balanceOverride, setBalanceOverride] = useState<{ server: number; value: number } | null>(null);
  const balance = balanceOverride && balanceOverride.server === initialBalance ? balanceOverride.value : initialBalance;

  function changeTab(next: StudioTab) {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "generate") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  function onGenerated(res: GeneratedResult) {
    setBalanceOverride({ server: initialBalance, value: res.paidBalance });
    setResult({
      key: res.images[0]?.id ?? String(Date.now()),
      aspectRatio: res.aspectRatio,
      images: res.images.map((img) => ({
        id: img.id,
        url: img.url,
        prompt: res.prompt,
        aspectRatio: res.aspectRatio,
        isAdult: form.adult && config.canAdult,
        rating: null,
        feedback: "",
      })),
    });
  }

  function reuse(source: {
    prompt: string;
    style: string;
    aspectRatio: string;
    modelId: string;
    characterId: string | null;
    isAdult: boolean;
    count?: number;
  }) {
    const { gender, prompt } = splitGenderPrefix(source.prompt);
    setForm((f) => ({
      ...f,
      prompt,
      keywords: [],
      gender: gender ?? f.gender,
      style: config.styles.some((s) => s.id === source.style) ? source.style : "",
      aspectRatio: source.aspectRatio,
      modelId: config.models.some((m) => m.id === source.modelId) ? source.modelId : f.modelId,
      characterId: source.characterId && characters.some((c) => c.id === source.characterId) ? source.characterId : f.characterId,
      adult: source.isAdult && config.canAdult,
      count: Math.min(Math.max(source.count ?? 1, 1), config.maxCount),
    }));
    changeTab("generate");
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast.success("같은 설정을 불러왔어요");
  }

  return (
    <Tabs value={tab} onValueChange={(v) => changeTab(v as StudioTab)} className="gap-5">
      <div className="flex items-center justify-between gap-3">
        <TabsList variant="line" className="h-10 gap-4 group-data-horizontal/tabs:h-10">
          <TabsTrigger value="generate" className="flex-none px-1 text-sm">
            생성
          </TabsTrigger>
          <TabsTrigger value="library" className="flex-none px-1 text-sm">
            라이브러리 <span className="text-xs tabular-nums text-muted-foreground">{images.length}</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="flex-none px-1 text-sm">
            생성 기록
          </TabsTrigger>
        </TabsList>
        <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-xs tabular-nums">
          충전 {balance.toLocaleString()} {POINT_NAME}
        </span>
      </div>

      {target && (
        <p className="rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-sm">
          <b>{target.characterName}</b>의 에셋을 만들고 있어요. 마음에 드는 이미지가 나오면 바로 추가하고 돌아갈 수 있어요.
        </p>
      )}

      <TabsContent value="generate">
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
          <GeneratePanel
            config={config}
            characters={characters}
            form={form}
            setForm={setForm}
            balance={balance}
            bonusBalance={bonusBalance}
            generating={generating}
            setGenerating={setGenerating}
            onGenerated={onGenerated}
          />
          <div className="lg:sticky lg:top-[calc(var(--header-height)+1rem)]">
            <ResultViewer
              key={result?.key ?? "empty"}
              images={result?.images ?? []}
              characters={characters}
              defaultCharacterId={form.characterId}
              target={target}
              generating={generating}
              pendingCount={form.count}
              aspectRatio={form.aspectRatio}
              onImageChange={(image) =>
                setResult((r) => (r ? { ...r, images: r.images.map((i) => (i.id === image.id ? image : i)) } : r))
              }
            />
          </div>
        </div>
      </TabsContent>
      <TabsContent value="library">
        <Library
          images={images}
          characters={characters}
          config={config}
          limit={libraryLimit}
          onReuse={(img) => reuse({ ...img, count: 1 })}
        />
      </TabsContent>
      <TabsContent value="history">
        <GenerationHistory batches={batches} config={config} onReuse={(b) => reuse({ ...b, count: b.count })} />
      </TabsContent>
    </Tabs>
  );
}
