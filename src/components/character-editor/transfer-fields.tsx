"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileUp, Gamepad2, LockKeyhole, MessagesSquare, Sparkles } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { AI_TRANSFER_LIMIT } from "@/lib/creation";
import { initialTransferChoices, reviewTransfer, transferPatch, TRANSFER_MAX_BYTES, type TransferMode } from "@/lib/character-transfer";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { OptionButton } from "./form-parts";
import { TAP } from "./tap";
import type { TabProps } from "./types";

const example = [
  "이름: 정하윤",
  "작품 소개: 자정에만 문을 여는 서점의 주인.",
  "설정: [user]에게 빌려준 책의 마지막 장에 비밀을 숨겼다.",
  "첫 상황: 서점 문이 열리자 작은 종이 울린다.",
  "첫 대사: 벌써 다 읽었어요?",
  "태그: 판타지, 재회",
].join("\n");

type SourceKind = "local" | "ai" | "mock";
type Preview = ReturnType<typeof reviewTransfer> & { kind: SourceKind; raw: string };

export type TransferProps = TabProps & {
  onDone: (mode: TransferMode) => void;
  onDirtyChange?: (dirty: boolean) => void;
};

export function TransferFields({ draft, update, onDone, onDirtyChange, requestAi, refine }: TransferProps & {
  requestAi?: (source: string, signal: AbortSignal) => Promise<Response>;
  refine?: (preview: ReturnType<typeof reviewTransfer>) => ReturnType<typeof reviewTransfer>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const version = useRef(0);
  const [source, setSource] = useState("");
  const [filename, setFilename] = useState("");
  const [reading, setReading] = useState(false);
  const [fixNames, setFixNames] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const request = useRef<AbortController | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmAi, setConfirmAi] = useState(false);
  const [fileChange, setFileChange] = useState<{ value: string; name: string }>();
  const [choices, setChoices] = useState<boolean[]>([]);
  const [mode, setMode] = useState<TransferMode>("character");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const selected = preview?.rows.filter((row, index) => choices[index] && (row.key !== "game" || mode === "game")) ?? [];
  const sceneCount = selected.filter(row => row.key === "scene").length;
  const replacements = selected.filter(row => row.previous && row.previous !== row.text);
  const rejected = preview?.rows.filter(row => row.error).length ?? 0;

  useEffect(() => () => {
    version.current++;
    request.current?.abort();
  }, []);
  useEffect(() => {
    if (!preview) return;
    reviewHeading.current?.focus({ preventScroll: true });
    reviewHeading.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [preview]);

  function cancelAi() {
    request.current?.abort();
    request.current = null;
    setSending(false);
  }

  function replaceSource(value: string, name = "") {
    cancelAi();
    version.current++;
    setReading(false);
    setSource(value);
    setFilename(name);
    setPreview(undefined);
    setError("");
    onDirtyChange?.(Boolean(value.trim()));
  }

  async function read(input: File) {
    cancelAi();
    const current = ++version.current;
    setReading(false);
    setError("");
    if (input.size > TRANSFER_MAX_BYTES) return setError("1MB 이하의 파일을 선택해 주세요.");
    if (!/\.(?:txt|md|json)$/i.test(input.name)) return setError("TXT, MD, JSON 파일만 사용할 수 있어요.");
    setReading(true);
    try {
      const contents = new TextDecoder("utf-8", { fatal: true }).decode(await input.arrayBuffer());
      if (current !== version.current) return;
      if (!contents.trim()) return setError("빈 파일이에요. 파일 내용을 확인해 주세요.");
      if (source.trim() && source !== contents) setFileChange({ value: contents, name: input.name });
      else replaceSource(contents, input.name);
    } catch {
      if (current === version.current) setError("파일을 읽지 못했어요. UTF-8로 저장한 파일을 선택해 주세요.");
    } finally {
      if (current === version.current) setReading(false);
    }
  }

  function review(raw: string, kind: SourceKind, fix = fixNames) {
    try {
      const parsed = reviewTransfer(raw, draft, fix, kind !== "local" || /\.json$/i.test(filename));
      const result = refine ? refine(parsed) : parsed;
      const sameSource = preview?.raw === raw && preview.kind === kind;
      setPreview({ ...result, kind, raw });
      if (sameSource) {
        // 이름 교정만 바꿀 때 직접 제외한 칸을 다시 선택하지 않는다.
        setChoices(result.rows.map((row, i) => !row.error && Boolean(choices[i])));
      } else {
        setChoices(initialTransferChoices(result.rows, kind !== "local", result.slots));
        setMode(draft.chatSettings.statusWindow ? "character" : draft.chatSettings.game ? "game" : result.recommendation.mode);
      }
      setError("");
    } catch (err) {
      setPreview(undefined);
      setError(err instanceof Error ? err.message : "원문 형식을 확인해 주세요.");
    }
  }

  async function organize() {
    if (!requestAi || request.current || !source.trim() || source.length > AI_TRANSFER_LIMIT) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setPreview(undefined);
    setError("");
    try {
      const response = await requestAi(source, controller.signal);
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !result?.data) {
        setError(typeof result?.error === "string" ? result.error : "항목을 나누지 못했어요. 다시 시도하거나 변환 미리보기를 이용해 주세요.");
        return;
      }
      review(JSON.stringify(result.data), result.mock ? "mock" : "ai");
    } catch {
      if (!controller.signal.aborted) setError("응답을 받지 못했어요. 원문은 그대로 있어요. 다시 시도해 주세요.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSending(false);
      }
    }
  }

  function apply() {
    try {
      update(transferPatch(draft, selected, mode));
    } catch (err) {
      setError(err instanceof Error ? err.message : "가져올 항목을 다시 확인해 주세요.");
      return;
    }
    onDirtyChange?.(false);
    onDone(mode);
  }

  return (
    <div className="flex min-w-0 flex-col gap-5 text-sm" data-track-mask>
      <div>
        <h2 className="text-lg font-bold tracking-tight">원문 가져오기</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          직접 만들었거나 허락받은 작품을 옮겨 주세요. 다른 플랫폼 계정에 연결하지 않아요. 기본 변환은 이 기기에서 처리해요.
        </p>
      </div>
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="transfer-source" className="font-semibold">작품 원문</label>
          <div className="flex gap-1">
            {!source && <Button type="button" variant="ghost" onClick={() => replaceSource(example)}>예시 넣기</Button>}
            <input ref={file} type="file" hidden accept=".txt,.md,.json" onChange={e => {
              const picked = e.target.files?.[0];
              if (picked) void read(picked);
              e.target.value = "";
            }} />
            <Button type="button" variant="outline" onClick={() => file.current?.click()}>
              <FileUp aria-hidden />{reading ? "읽는 중…" : "파일 선택"}
            </Button>
          </div>
        </div>
        <Textarea id="transfer-source" rows={7} className="min-h-44 max-h-72 resize-y p-3 leading-relaxed"
          value={source} onChange={e => replaceSource(e.target.value)}
          placeholder={"설정이나 캐릭터 카드 JSON을 붙여 넣어 주세요.\n\n" + example} />
        <p className="break-all text-xs leading-relaxed text-muted-foreground">
          {filename && <span className="block font-medium text-foreground">{filename}</span>}
          TXT · MD · JSON (UTF-8, 최대 1MB) · 항목 구분이 없는 글은 비공개 설정으로 옮겨요.
          링크와 이미지 주소는 원문에서 먼저 빼 주세요.
        </p>
        <label id="transfer-names" className="flex min-h-11 cursor-pointer items-center gap-2.5">
          <Checkbox className={TAP} checked={fixNames}
            onCheckedChange={v => {
              setFixNames(v === true);
              if (preview) review(preview.raw, preview.kind, v === true);
            }} disabled={sending} />
          <span>이름 표기를 {"{{user}}"} · {"{{char}}"}로 바꾸기</span>
        </label>
        {sending ? (
          <div className="flex items-center justify-between gap-2">
            <span role="status">AI가 원문을 정리하고 있어요…</span>
            <Button type="button" variant="outline" onClick={cancelAi}>취소</Button>
          </div>
        ) : (
          <div id="transfer-convert" className={requestAi ? "grid gap-2 sm:grid-cols-2" : "grid"}>
            <Button type="button" className="h-11" disabled={reading || !source.trim()} onClick={() => review(source, "local")}>
              변환 미리보기 <ArrowRight aria-hidden />
            </Button>
            {requestAi && <Button type="button" className="h-11" variant="outline"
              disabled={reading || !source.trim() || source.length > AI_TRANSFER_LIMIT} onClick={() => setConfirmAi(true)}>
              <Sparkles aria-hidden /> AI로 항목 나누기
            </Button>}
          </div>
        )}
        {requestAi && <><p className="text-xs leading-relaxed text-muted-foreground">
          {source.length > AI_TRANSFER_LIMIT ? `AI로 나누려면 원문을 ${AI_TRANSFER_LIMIT.toLocaleString("ko-KR")}자 이내로 줄여 주세요.` : "자유롭게 쓴 글은 AI로 나눌 수 있어요. 확인 후 원문을 AI에 보내요."}
        </p>
        <ConfirmDialog open={confirmAi} onOpenChange={setConfirmAi} title="원문을 AI에 보낼까요?"
          description="입력한 글 전체를 AI에 보내 항목별로 나눠요. 개인정보는 먼저 지워 주세요. AI가 일부 내용을 요약하거나 빠뜨릴 수 있어요."
          confirmLabel="AI에 보내기" onConfirm={() => void organize()} /></>}
        <ConfirmDialog open={Boolean(fileChange)} onOpenChange={open => { if (!open) setFileChange(undefined); }}
          title="원문을 새 파일로 바꿀까요?" description="지금 입력한 원문은 사라져요. 필요하면 취소한 뒤 따로 보관해 주세요."
          confirmLabel="바꾸기" onConfirm={() => { if (fileChange) replaceSource(fileChange.value, fileChange.name); }} />
      </div>
      {preview && <>
        <section className="grid min-w-0 gap-2">
          <h3 ref={reviewHeading} tabIndex={-1} className="scroll-mt-28 text-base font-semibold outline-none">작품 유형 선택</h3>
          <div role="group" aria-label="작품 유형" className="grid grid-cols-2 gap-2">
            {(["character", "game"] as const).map(key => {
              const Icon = key === "character" ? MessagesSquare : Gamepad2;
              return (
                <OptionButton key={key} selected={mode === key} className="flex-wrap"
                  disabled={key === "game" ? Boolean(draft.chatSettings.statusWindow) : Boolean(draft.chatSettings.game)}
                  onClick={() => { setMode(key); setError(""); }}>
                  <Icon className="size-4" aria-hidden /> {key === "character" ? "캐릭터챗" : "채팅 게임"}
                  {preview.recommendation.mode === key && <span className="text-xs font-semibold text-primary">추천</span>}
                </OptionButton>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {draft.chatSettings.statusWindow ? "기존 상태창이 있어 캐릭터챗으로만 옮길 수 있어요." : preview.recommendation.reason}
            {mode === "game" && " 게임 목표와 수치는 다음 화면에서 확인해 주세요."}
          </p>
        </section>
        <section className="grid min-w-0 gap-2">
          <h3 className="text-base font-semibold">
            {preview.kind === "local" ? preview.format : preview.kind === "mock" ? "모의 변환 결과" : "AI 정리 결과"} · 가져올 항목 선택
          </h3>
          {preview.kind !== "local" && <p className="rounded-lg bg-accent p-3 text-xs leading-relaxed text-accent-foreground">
            AI가 요약하거나 생략한 내용이 있을 수 있어요. 비공개 글이 노출되지 않도록 공개 항목은 확인한 뒤 직접 선택해 주세요.
          </p>}
          {preview.kind === "local" && preview.rows.some(row => row.manual && !row.error) && (
            <p className="rounded-lg bg-accent p-3 text-xs leading-relaxed text-accent-foreground">
              여러 줄로 된 공개 문구는 자동으로 선택하지 않았어요. 내용을 확인하고 옮길 항목을 골라 주세요.
            </p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            독자에게 보이는 글에 비밀 설정이 들어가지 않았는지 확인해 주세요. 원문을 고치면 다시 미리볼 수 있어요.
          </p>
          {preview.rows.some(row => row.key === "scene") && (
            <p role="status" className="text-xs font-medium text-primary">
              시작 장면 {sceneCount}개 선택 · 최대 {preview.slots}개
              {sceneCount > 0 && sceneCount === preview.slots && " · 다른 장면을 고르려면 선택을 먼저 해제해 주세요."}
            </p>
          )}
          <ul className="divide-y rounded-xl border px-3">
            {preview.rows.map((row, index) => <li key={index} className="min-w-0 pt-1 pb-3">
              <label className="flex min-h-11 items-start gap-2.5 py-2.5 font-semibold wrap-anywhere">
                <Checkbox className={cn(TAP, "mt-0.5")} disabled={Boolean(row.error)
                  || (row.key === "game" && mode !== "game") || (row.key === "scene" && !choices[index] && sceneCount >= preview.slots)}
                  checked={choices[index] && (row.key !== "game" || mode === "game")} onCheckedChange={v => {
                    setChoices(choices.map((value, i) => i === index ? v === true : value));
                    setError("");
                  }} />
                <span>{row.label}
                  <span className="ml-2 inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
                    {row.key === "game" ? "일부 공개" : row.private ? <><LockKeyhole className="size-3" aria-hidden />비공개 설정</> : "독자에게 보임"}
                  </span>
                </span>
              </label>
              <div className="ml-6.5 grid min-w-0 gap-1">
                {row.previous && <p className="text-xs text-primary">{row.previous === row.text ? "이미 같은 내용이 있어요." : "선택하면 기존 내용을 바꿔요."}</p>}
                {row.key === "game" && <p className="text-xs font-medium text-primary">
                  {mode !== "game" ? "캐릭터챗에서는 이 설정이 제외돼요." : choices[index]
                    ? "능력치와 아이템 이름, 수치는 게임에 표시돼요."
                    : "선택하지 않으면 원문의 게임 설정을 옮기지 않아요. 초안의 기본 수치를 사용해요."}
                </p>}
                {row.notice && !row.error && <p className="text-xs text-primary">{row.notice}</p>}
                {row.error && <p className="text-xs text-destructive">{row.error}</p>}
                <p className="max-h-36 overflow-auto leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                  {row.error && row.text.length > 240 ? row.text.slice(0, 240) + "… (일부만 표시)" : row.text}
                </p>
              </div>
            </li>)}
          </ul>
        </section>
        <div className="grid gap-1 text-xs leading-relaxed text-muted-foreground">
          {preview.warnings.map(warning => <p key={warning}>{warning}</p>)}
          <p>이미지와 공개 범위는 직접 설정해 주세요. 선택한 항목만 초안에 남으니 원본은 따로 보관해 주세요.</p>
          {rejected > 0 && <p role="status" className="text-destructive">확인이 필요한 항목 {rejected}개는 제외돼요.</p>}
        </div>
        <Button id="transfer-apply" type="button" className="h-11" disabled={reading || !selected.length}
          onClick={() => replacements.length ? setConfirm(true) : apply()}>
          선택한 {selected.length}개 항목 적용 <ArrowRight aria-hidden />
        </Button>
        <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="기존 내용을 바꿀까요?"
          description={replacements.map(row => row.label).join(", ") + " 항목에 있던 글은 사라져요."}
          confirmLabel="바꾸고 적용" onConfirm={apply} />
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
