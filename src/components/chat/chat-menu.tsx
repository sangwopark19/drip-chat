"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  BookUser,
  Info,
  MessageSquarePlus,
  MessagesSquare,
  MoreVertical,
  NotebookPen,
  PencilLine,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { deleteChatRoom, startChat, updateRoomSettings } from "@/app/(main)/chat/actions";
import { MEMORY_LIMITS, OUTPUT_LEVELS, THINKING_LEVELS, type OutputLevel, type ThinkingLevel } from "@/lib/config";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useChatSettings, type TextSize } from "./settings-store";

type Persona = { id: string; name: string; description: string; isDefault: boolean };
type RoomSummary = { id: string; title: string; lastMessageAt: Date | string; messageCount: number };
type Panel = "rooms" | "persona" | "note" | "settings" | "rename" | "delete" | null;

export function ChatMenu({
  room,
  characterId,
  characterName,
  personas,
  rooms,
  supportsReasoning,
}: {
  room: { id: string; title: string; userNote: string; personaId: string | null; scenarioIndex: number };
  characterId: string;
  characterName: string;
  personas: Persona[];
  rooms: RoomSummary[];
  supportsReasoning: boolean;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(room.title);
  const [note, setNote] = useState(room.userNote);
  const [personaId, setPersonaId] = useState(room.personaId ?? "");
  const settings = useChatSettings();
  const close = () => setPanel(null);

  const save = (input: Parameters<typeof updateRoomSettings>[1], message: string) =>
    startTransition(async () => {
      const res = await updateRoomSettings(room.id, input);
      if (!res.ok) return void toast.error(res.error);
      toast.success(message);
      close();
    });

  const newRoom = () => {
    const fd = new FormData();
    fd.set("characterId", characterId);
    fd.set("scenarioIndex", String(room.scenarioIndex));
    fd.set("newRoom", "1");
    startTransition(() => startChat(fd));
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="대화방 메뉴">
            <MoreVertical className="size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={newRoom} disabled={pending}>
            <MessageSquarePlus /> 새 대화 시작
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel("rooms")}>
            <MessagesSquare /> 대화방 목록 ({rooms.length})
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPanel("persona")}>
            <BookUser /> 페르소나
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel("note")}>
            <NotebookPen /> 유저노트
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel("settings")}>
            <Settings2 /> 채팅 설정
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPanel("rename")}>
            <PencilLine /> 대화방 이름 변경
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/character/${characterId}`}>
              <Info /> 캐릭터 정보
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setPanel("delete")}>
            <Trash2 /> 대화방 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={panel === "rooms"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{characterName}와의 대화방</DialogTitle>
            <DialogDescription>대화방마다 이야기가 따로 이어집니다.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {rooms.map((r, i) => (
              <Link
                key={r.id}
                href={`/chat/${r.id}`}
                onClick={close}
                className={cn(
                  "flex items-center justify-between rounded-lg px-3 py-2.5 text-sm hover:bg-accent",
                  r.id === room.id && "bg-accent",
                )}
              >
                <span className="truncate font-medium">{r.title || `대화방 ${rooms.length - i}`}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {r.messageCount}개 · {relativeTime(r.lastMessageAt)}
                </span>
              </Link>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={newRoom} disabled={pending}>
              <MessageSquarePlus /> 새 대화 시작
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "persona"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>페르소나</DialogTitle>
            <DialogDescription>이 대화방에서 캐릭터가 나를 어떤 사람으로 인식할지 고릅니다.</DialogDescription>
          </DialogHeader>
          <RadioGroup value={personaId} onValueChange={setPersonaId} className="max-h-72 gap-1 overflow-y-auto">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-accent">
              <RadioGroupItem value="" className="mt-0.5" />
              <div className="text-sm">
                <p className="font-medium">기본 설정 사용</p>
                <p className="text-xs text-muted-foreground">기본 페르소나가 없으면 닉네임을 씁니다.</p>
              </div>
            </label>
            {personas.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-accent">
                <RadioGroupItem value={p.id} className="mt-0.5" />
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    {p.name} {p.isDefault && <span className="text-xs text-primary">기본</span>}
                  </p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{p.description || "설정 없음"}</p>
                </div>
              </label>
            ))}
          </RadioGroup>
          <DialogFooter className="sm:justify-between">
            <Button variant="ghost" asChild>
              <Link href="/me/personas">페르소나 관리</Link>
            </Button>
            <Button disabled={pending} onClick={() => save({ personaId: personaId || null }, "페르소나를 바꿨어요")}>
              적용
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "note"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>유저노트</DialogTitle>
            <DialogDescription>캐릭터가 매 답변마다 참고할 메모입니다. 세계관 추가 설정, 관계, 기억해야 할 사실을 적어 보세요.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 2000))}
            className="min-h-48"
            placeholder="예) {{user}}는 사실 왕국의 잃어버린 왕자다. 아직 아무도 모른다."
          />
          <p className="text-right text-xs text-muted-foreground">{note.length} / 2000</p>
          <DialogFooter>
            <Button disabled={pending} onClick={() => save({ userNote: note }, "유저노트를 저장했어요")}>
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "settings"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>채팅 설정</DialogTitle>
            <DialogDescription>이 기기의 모든 대화에 적용됩니다.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-5">
            <SettingRow label="답변 길이">
              <Segmented
                value={String(settings.outputLevel)}
                options={OUTPUT_LEVELS.map((o) => ({ value: String(o.value), label: o.label }))}
                onChange={(v) => settings.set({ outputLevel: Number(v) as OutputLevel })}
              />
            </SettingRow>
            <SettingRow label="추론(생각) 수준" hint={supportsReasoning ? "높을수록 느리지만 전개가 치밀해집니다." : "현재 모델은 추론 설정을 지원하지 않아요."}>
              <Segmented
                value={settings.thinkingLevel}
                disabled={!supportsReasoning}
                options={THINKING_LEVELS.map((o) => ({ value: o.value, label: o.label }))}
                onChange={(v) => settings.set({ thinkingLevel: v as ThinkingLevel })}
              />
            </SettingRow>
            <SettingRow label="기억 범위" hint="모델에 보낼 최근 메시지 수입니다.">
              <Segmented
                value={String(settings.memoryLimit)}
                options={MEMORY_LIMITS.map((o) => ({ value: String(o.value), label: o.label.split(" ")[0] }))}
                onChange={(v) => settings.set({ memoryLimit: Number(v) })}
              />
            </SettingRow>
            <SettingRow label="글자 크기">
              <Segmented
                value={settings.textSize}
                options={[
                  { value: "sm", label: "작게" },
                  { value: "md", label: "보통" },
                  { value: "lg", label: "크게" },
                ]}
                onChange={(v) => settings.set({ textSize: v as TextSize })}
              />
            </SettingRow>
            <div className="flex items-center justify-between">
              <Label htmlFor="auto-scroll">답변 중 자동 스크롤</Label>
              <Switch id="auto-scroll" checked={settings.autoScroll} onCheckedChange={(v) => settings.set({ autoScroll: v })} />
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "rename"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>대화방 이름 변경</DialogTitle>
          </DialogHeader>
          <Input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder={characterName} />
          <DialogFooter>
            <Button disabled={pending} onClick={() => save({ title }, "이름을 바꿨어요")}>
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={panel === "delete"} onOpenChange={(o) => !o && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화방을 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>대화 내용이 모두 삭제되며 되돌릴 수 없습니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => startTransition(() => deleteChatRoom(room.id).then(() => undefined))}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Segmented({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn("grid gap-1 rounded-lg bg-muted p-1", disabled && "opacity-50")} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition",
            value === o.value && "bg-background text-foreground shadow",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
