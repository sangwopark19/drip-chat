"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Globe, Loader2, Pencil, Plus, Unlink } from "lucide-react";
import { toast } from "sonner";
import { getWorldDetail, listWorldOptions, type WorldOptions } from "@/app/(main)/my/worlds/actions";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { InfoTip } from "@/components/character-editor/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WORLD_PROMPT_MAX, type WorldDetail } from "@/lib/worlds/shared";
import { WorldPrivacyBadge, WorldPrivacyNote } from "./world-privacy";
import { useWorldReviewResult } from "./use-world-review";
import { WorldEditor } from "./world-editor";

/*
 * 작품 편집 화면 「캐릭터 설정」 탭의 「세계관 연결」.
 * 내 세계관 중 하나를 고르거나, 여기서 바로 만들고 고치거나, 연결을 푼다. 연결한 세계관의 설정 글과 로어북 수를 읽기 전용으로 보여 준다.
 * 세계관 자체는 작품 초안과 따로 저장된다(세계관을 고치면 연결한 모든 작품에 반영된다. 공개 작품에 연결한 세계관은 심사를 통과한 뒤에).
 * 작품에는 어느 세계관을 연결했는지만 남는다. 여기 미리 보기와 채팅 테스트는 심사 전이어도 최신 내용을 쓴다.
 */

const TIP =
  "세계관은 여러 작품이 함께 쓰는 배경 설정이에요.\n세계관 설정은 이 작품의 프롬프트 바로 앞에 더해지고, 세계관 로어북은 이 작품의 로어북 뒤에 이어서 적용돼요.\n세계관을 고치면 연결한 모든 작품에 반영돼요. 공개 작품에 연결한 세계관은 고친 내용이 심사를 통과한 뒤에 이용자 대화에 반영돼요.";

type Preview = { id: string; world: WorldDetail | null };
type EditorDialog = { mode: "new" } | { mode: "edit"; world: WorldDetail };

export function WorldLinkField({
  worldId,
  onChange,
  characterId,
}: {
  worldId: string | null;
  onChange: (worldId: string | null) => void;
  /** 편집 중인 작품. 관리자가 다른 제작자의 작품을 볼 때 그 제작자의 세계관을 보여 준다 */
  characterId?: string;
}) {
  const [options, setOptions] = useState<WorldOptions | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  // 닫히는 동안에도 대화상자 내용이 그대로 보이도록 열림 상태를 따로 둔다.
  const [dialog, setDialog] = useState<EditorDialog>({ mode: "new" });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogDirty, setDialogDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const loadOptions = useCallback(async () => {
    const res = await listWorldOptions(characterId);
    if (!res.ok) {
      toast.error(res.error);
      return { worlds: [], editable: false, max: 0 } satisfies WorldOptions;
    }
    return res.data;
  }, [characterId]);

  useEffect(() => {
    let cancelled = false;
    void loadOptions().then((next) => {
      if (!cancelled) setOptions(next);
    });
    return () => {
      cancelled = true;
    };
  }, [loadOptions]);

  // 연결한 세계관의 설정 글·로어북 수 (읽기 전용 미리 보기)
  useEffect(() => {
    if (!worldId) return;
    let cancelled = false;
    void getWorldDetail(worldId).then((res) => {
      if (!cancelled) setPreview({ id: worldId, world: res.ok ? res.data : null });
    });
    return () => {
      cancelled = true;
    };
  }, [worldId]);

  const loaded = worldId && preview?.id === worldId ? preview : null;
  const world = loaded?.world ?? null;
  const listed = options?.worlds.find((w) => w.id === worldId);
  /** 연결해 둔 세계관이 지워졌거나 내 것이 아니다 */
  const missing = Boolean(worldId) && ((loaded !== null && !world) || (options !== null && loaded === null && !listed));
  const loading = options === null || (Boolean(worldId) && !loaded && !missing);
  const editable = options?.editable ?? false;
  const full = options ? options.worlds.length >= options.max : true;
  const others = world ? world.linked.filter((w) => w.id !== characterId).length : 0;

  // 세계관 수정의 심사 결과가 나오면 미리 보기의 심사 상태를 바꾼다.
  useWorldReviewResult(world, (next) => setPreview((prev) => (prev?.id === next.id ? { id: next.id, world: next } : prev)));

  function openDialog(next: EditorDialog) {
    setDialog(next);
    setDialogDirty(false);
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setDialogDirty(false);
    setConfirmClose(false);
  }

  function refreshOptions() {
    void loadOptions().then(setOptions);
  }

  return (
    <div id="transfer-world" tabIndex={-1} className="flex flex-col gap-2">
      <div className="flex flex-col gap-1">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1">
            <span className="text-body font-semibold">세계관 연결</span>
            <InfoTip>{TIP}</InfoTip>
            <WorldPrivacyBadge />
          </span>
          {editable && (
            <Link href="/my/worlds" target="_blank" className="inline-flex min-h-11 items-center text-label font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
              내 세계관 관리
            </Link>
          )}
        </div>
        <WorldPrivacyNote pending={world?.reviewStatus === "pending"} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={listed ? listed.id : ""} onValueChange={(value) => onChange(value)} disabled={!options || options.worlds.length === 0}>
          <SelectTrigger aria-label="연결할 세계관" className="min-w-0 flex-1 basis-56 data-[size=default]:h-12">
            <SelectValue placeholder={!options ? "불러오는 중이에요" : options.worlds.length === 0 ? "만든 세계관이 없어요" : "연결할 세계관을 골라 주세요"} />
          </SelectTrigger>
          <SelectContent>
            {options?.worlds.map((w) => (
              <SelectItem key={w.id} value={w.id} className="min-h-11">
                {w.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {editable && (
          <Button
            type="button"
            variant="outline"
            onClick={() => (full ? toast.info(`세계관은 ${options?.max ?? 0}개까지 만들 수 있어요`) : openDialog({ mode: "new" }))}
            className="h-12 text-sm"
          >
            <Plus /> 새 세계관 만들기
          </Button>
        )}
      </div>

      {worldId && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card/60 p-3.5">
          {missing ? (
            <p className="flex items-start gap-1.5 text-label text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              연결한 세계관을 찾을 수 없어요. 다른 세계관을 고르거나 연결을 해제해 주세요
            </p>
          ) : loading || !world ? (
            <p className="flex items-center gap-2 text-label text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> 세계관을 불러오고 있어요
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                  <Globe className="size-4 shrink-0 text-primary" />
                  <span className="truncate">{world.name}</span>
                </span>
                <span className="text-label tabular-nums text-muted-foreground">
                  세계관 설정 {world.prompt.length.toLocaleString()}/{WORLD_PROMPT_MAX.toLocaleString()}자 · 세계관 로어북 {world.keywordBooks.length}개
                </span>
              </div>
              <p
                aria-label="세계관 설정 미리 보기"
                className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted/50 px-3 py-2.5 text-label text-muted-foreground"
              >
                {world.prompt || "세계관 설정 글이 없어요. 세계관 로어북만 적용돼요"}
              </p>
              <p className="text-label text-muted-foreground">
                세계관 설정은 이 작품의 프롬프트 글자 수에 포함되지 않아요. 세계관 로어북은 이 작품의 로어북 뒤에 이어서, 답변당 적용 개수 안에서
                함께 골라요.{others > 0 ? ` 다른 작품 ${others}개도 이 세계관을 쓰고 있어요.` : ""}
              </p>
              {world.reviewStatus !== "approved" && (
                <p
                  role="status"
                  className={
                    world.reviewStatus === "rejected"
                      ? "flex items-start gap-1.5 text-label text-destructive"
                      : "flex items-start gap-1.5 text-label text-amber-400"
                  }
                >
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                  {world.reviewStatus === "rejected"
                    ? "이 세계관의 고친 내용이 심사를 통과하지 못했어요. 이용자 대화에는 이전에 승인된 내용이 쓰이고, 채팅 테스트에는 위의 최신 내용이 쓰여요."
                    : "이 세계관의 고친 내용을 심사하고 있어요. 통과한 뒤에 이용자 대화에 반영되고, 채팅 테스트에는 위의 최신 내용이 쓰여요."}
                </p>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {editable && world && (
              <Button type="button" variant="outline" size="lg" className="px-4" onClick={() => openDialog({ mode: "edit", world })}>
                <Pencil /> 세계관 수정
              </Button>
            )}
            <Button type="button" variant="outline" size="lg" className="px-4" onClick={() => onChange(null)}>
              <Unlink /> 연결 해제
            </Button>
          </div>
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (open) return;
          if (dialogDirty) setConfirmClose(true);
          else closeDialog();
        }}
      >
        <DialogContent className="flex max-h-[90dvh] flex-col gap-5 overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">{dialog.mode === "edit" ? "세계관 수정" : "새 세계관 만들기"} <WorldPrivacyBadge /></DialogTitle>
            <DialogDescription>
              {dialog.mode === "edit"
                ? "고친 내용은 이 세계관을 연결한 모든 작품에 반영돼요(공개 작품에 연결돼 있으면 심사를 통과한 뒤). 작품의 임시 저장과 따로 저장돼요"
                : "만든 세계관은 이 작품에 바로 연결되고, 다른 작품에도 연결할 수 있어요"}
            </DialogDescription>
          </DialogHeader>
          <WorldEditor
            key={dialog.mode === "edit" ? dialog.world.id : "new"}
            world={dialog.mode === "edit" ? dialog.world : null}
            compact
            onDirtyChange={setDialogDirty}
            onSaved={(next, created) => {
              setPreview({ id: next.id, world: next });
              if (created) onChange(next.id);
              refreshOptions();
              closeDialog();
            }}
            onDeleted={(id) => {
              if (worldId === id) onChange(null);
              refreshOptions();
              closeDialog();
            }}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="저장하지 않고 닫을까요?"
        description="세계관에 저장하지 않은 내용이 있어요. 닫으면 사라져요."
        confirmLabel="닫기"
        destructive
        onConfirm={closeDialog}
      />
    </div>
  );
}
