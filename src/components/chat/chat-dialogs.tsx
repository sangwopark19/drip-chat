"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { MESSAGE_FEEDBACK_REASONS, type MessageFeedbackReason } from "@/lib/chat/options";
import { AUTO_IMAGE_DISCOUNT, BRANCH_DAILY_LIMIT, POINT_NAME } from "@/lib/config";
import type { FreeReplies } from "@/lib/free-replies";
import { ModelList } from "./model-picker";
import type { ChatModelInfo, ChatPass } from "./types";

/** 원하는 방향으로 다시 생성 */
export function DirectionDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (direction: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>원하는 방향으로 다시 생성</DialogTitle>
          <DialogDescription>이번 답변을 어떻게 바꾸고 싶은지 짧게 알려 주세요. 다시 생성할 때만 쓰고 대화에는 남지 않아요.</DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 300))}
          className="min-h-28"
          placeholder="예) 조금 더 다정하게 말해 줘 / 갑자기 비가 쏟아지는 전개로"
          autoFocus
        />
        <p className="text-right text-xs text-muted-foreground">{text.length} / 300</p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={!text.trim()}
            onClick={() => {
              onSubmit(text.trim());
              setText("");
            }}
          >
            다시 생성
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 다른 모델로 다시 생성 */
export function ModelRegenerateDialog({
  open,
  onOpenChange,
  models,
  value,
  recommendedId,
  passes,
  freeReply,
  priceOf,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: ChatModelInfo[];
  value: string;
  recommendedId: string | null;
  passes: ChatPass[];
  freeReply: FreeReplies | null;
  priceOf: (model: ChatModelInfo) => number;
  onSubmit: (modelId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>다른 모델로 다시 생성</DialogTitle>
          <DialogDescription>고른 모델로 마지막 답변을 다시 쓰고, 이후 대화도 그 모델로 이어가요.</DialogDescription>
        </DialogHeader>
        <ModelList models={models} value={value} recommendedId={recommendedId} passes={passes} freeReply={freeReply} priceOf={priceOf} onChange={onSubmit} />
      </DialogContent>
    </Dialog>
  );
}

/** 아쉬워요 사유 */
export function FeedbackDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (reason: MessageFeedbackReason, detail: string) => void;
}) {
  const [reason, setReason] = useState<MessageFeedbackReason | "">("");
  const [detail, setDetail] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>어떤 점이 아쉬웠나요?</DialogTitle>
          <DialogDescription>보내 주신 의견은 모델 품질을 살피는 데만 써요.</DialogDescription>
        </DialogHeader>
        <RadioGroup value={reason} onValueChange={(v) => setReason(v as MessageFeedbackReason)} className="grid gap-1 sm:grid-cols-2">
          {MESSAGE_FEEDBACK_REASONS.map((r) => (
            <Label key={r.value} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 font-normal hover:bg-accent">
              <RadioGroupItem value={r.value} />
              {r.label}
            </Label>
          ))}
        </RadioGroup>
        {reason === "other" && (
          <Textarea
            value={detail}
            onChange={(e) => setDetail(e.target.value.slice(0, 300))}
            className="min-h-20"
            placeholder="아쉬웠던 점을 알려 주세요"
            autoFocus
          />
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button
            disabled={!reason || (reason === "other" && !detail.trim())}
            onClick={() => {
              if (!reason) return;
              onSubmit(reason, detail.trim());
              setReason("");
              setDetail("");
            }}
          >
            보내기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 여기까지 새 대화방으로 분기 */
export function BranchDialog({
  open,
  onOpenChange,
  defaultTitle,
  pending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTitle: string;
  pending: boolean;
  onSubmit: (title: string) => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setTitle(defaultTitle);
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>새 대화방으로 분기</DialogTitle>
          <DialogDescription>
            고른 메시지까지의 대화를 복사해 새 대화방을 만들어요. 페르소나·유저노트·메모리북·세부기억·해금 이미지도 함께 옮겨요.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="branch-title">새 대화방 이름</Label>
          <Input id="branch-title" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-300">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          메모리북은 지금 시점 기준이라 과거 시점에서 분기하면 일부 내용이 대화와 어긋날 수 있어요. 분기는 하루 {BRANCH_DAILY_LIMIT}번까지 할 수
          있어요.
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button disabled={pending} onClick={() => onSubmit(title.trim())}>
            분기하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 장면 이미지 생성 확인 (차감액, 다시 보지 않기). photo: 답변의 '사진 보기'에서 열었을 때 */
export function SceneImageConfirm({
  open,
  onOpenChange,
  cost,
  replacing,
  photo = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cost: number;
  replacing: boolean;
  photo?: boolean;
  onConfirm: (skipNext: boolean) => void;
}) {
  const [skip, setSkip] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {replacing ? "장면 이미지를 다시 만들까요?" : photo ? "사진을 볼까요?" : "장면 이미지를 만들까요?"}
          </DialogTitle>
          <DialogDescription>
            {photo && !replacing ? "캐릭터가 보여 준 사진을 이미지로 그려요." : "이 답변의 장면을 이미지로 그려요."} 1장에{" "}
            {cost.toLocaleString()}
            {POINT_NAME}이 차감되고, 만들지 못하면 차감하지 않아요.
            {replacing && " 지금 이미지는 대화에서 바뀌고 앨범에는 남아요."}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          <li>
            · 이미지는 충전한 {POINT_NAME}으로만 만들 수 있어요. 출석·이벤트로 받은 보너스 {POINT_NAME}은 쓰지 않아요.
          </li>
          <li>· 자동 생성을 켜면 새 답변마다 {Math.round(AUTO_IMAGE_DISCOUNT * 100)}% 할인된 가격으로 만들어요. (채팅방 설정)</li>
          <li>· 만드는 동안에도 대화를 이어갈 수 있어요.</li>
        </ul>
        <Label className="flex items-center gap-2 font-normal">
          <Checkbox checked={skip} onCheckedChange={(v) => setSkip(v === true)} /> 다시 묻지 않기
        </Label>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button onClick={() => onConfirm(skip)}>만들기</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
