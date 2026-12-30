"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { addImagesToCharacter } from "@/app/(main)/ai-image/actions";
import { EMOTION_PRESETS, SITUATION_PRESETS } from "@/components/character-editor/emotion-presets";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { CHIP } from "./constants";
import type { WorkspaceCharacter } from "./types";

const QUICK_LABELS = [...EMOTION_PRESETS.slice(0, 16), ...SITUATION_PRESETS.slice(0, 4)];

/** 생성 이미지를 내 작품의 캐릭터 에셋(또는 대표 이미지)으로 넣는 다이얼로그 */
export function AddToCharacterDialog({
  open,
  onOpenChange,
  imageIds,
  isAdult,
  characters,
  mode,
  defaultCharacterId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageIds: string[];
  /** 고른 이미지 중 성인 이미지가 있는지 */
  isAdult: boolean;
  characters: WorkspaceCharacter[];
  mode: "asset" | "main";
  defaultCharacterId?: string | null;
  onDone?: (characterId: string) => void;
}) {
  const choices = characters.filter((c) => !isAdult || c.isAdult);
  const [characterId, setCharacterId] = useState<string>(() =>
    defaultCharacterId && choices.some((c) => c.id === defaultCharacterId) ? defaultCharacterId : (choices[0]?.id ?? ""),
  );
  const [emotion, setEmotion] = useState("");
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();
  const selected = choices.find((c) => c.id === characterId);
  const full = selected ? selected.imageCount + imageIds.length > CHARACTER_IMAGES_MAX : false;

  function submit() {
    if (!characterId) return void toast.error("작품을 선택하세요");
    if (mode === "asset" && !emotion.trim()) return void toast.error("감정·상황 라벨을 입력하세요");
    startTransition(async () => {
      const res = await addImagesToCharacter({
        generationIds: mode === "main" ? imageIds.slice(0, 1) : imageIds,
        characterId,
        emotion: mode === "main" ? "기본" : emotion.trim(),
        asMain: mode === "main",
        hidden: mode === "asset" ? hidden : false,
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success(mode === "main" ? "대표 이미지로 설정했어요" : `에셋 ${res.data.added}장을 추가했어요`);
      onOpenChange(false);
      onDone?.(characterId);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === "main" ? "대표 이미지로 설정" : "캐릭터 에셋에 추가"}</DialogTitle>
          <DialogDescription>
            {mode === "main"
              ? "고른 작품의 대표 이미지(첫 번째 이미지)로 넣어요. 기존 대표 이미지는 에셋으로 남아요."
              : `이미지 ${imageIds.length}장을 감정·상황 이미지로 추가해요.`}
          </DialogDescription>
        </DialogHeader>
        {choices.length === 0 ? (
          <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">
            {isAdult ? "성인 이미지는 성인 작품에만 넣을 수 있어요." : "먼저 작품을 만들어 주세요."}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="add-character">작품</Label>
              <Select value={characterId} onValueChange={setCharacterId}>
                <SelectTrigger id="add-character" className="w-full data-[size=default]:h-11">
                  <SelectValue placeholder="작품 선택" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {choices.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="min-h-11">
                      <span className="truncate">{c.name.trim() || "이름 없는 작품"}</span>
                      <span className="text-label text-muted-foreground">
                        {c.imageCount}/{CHARACTER_IMAGES_MAX}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {full && <p className="text-label text-destructive">에셋은 {CHARACTER_IMAGES_MAX}장까지 넣을 수 있어요.</p>}
            </div>
            {mode === "asset" && (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="add-emotion">감정·상황 라벨</Label>
                  <Input
                    id="add-emotion"
                    value={emotion}
                    maxLength={DRAFT_LIMITS.emotion}
                    onChange={(e) => setEmotion(e.target.value)}
                    placeholder="예: 미소, 당황, 비 오는 날"
                    className="h-11"
                  />
                  <div className="flex flex-wrap gap-2">
                    {QUICK_LABELS.map((label) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setEmotion(label)}
                        aria-pressed={emotion === label}
                        className={cn(
                          CHIP,
                          "border transition-colors",
                          emotion === label
                            ? "border-primary bg-primary/15 text-foreground"
                            : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <Label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border px-3 py-2.5 font-normal">
                  <Checkbox checked={hidden} onCheckedChange={(v) => setHidden(v === true)} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm">비공개 에셋으로 추가</span>
                    <span className="text-label text-muted-foreground">프로필에는 보이지 않고, 대화 중 등장하면 그 채팅방에서 해금돼요.</span>
                  </span>
                </Label>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" size="lg" onClick={submit} disabled={pending || !choices.length || full}>
            {pending && <Loader2 className="animate-spin" />}
            {mode === "main" ? "대표로 설정" : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
