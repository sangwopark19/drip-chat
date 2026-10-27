"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  BookOpen,
  BookUser,
  BrainCircuit,
  Download,
  Eraser,
  Images,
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
import { Checkbox } from "@/components/ui/checkbox";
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
import { deleteChatRoom, startChat } from "@/app/(main)/chat/actions";
import { relativeTime } from "@/lib/format";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { AlbumPanel } from "./panels/album-panel";
import { DetailedMemoryPanel } from "./panels/detailed-memory-panel";
import { MemoryBookPanel } from "./panels/memory-book-panel";
import { SettingsPanel } from "./panels/settings-panel";
import { UserNotesPanel } from "./panels/user-notes-panel";
import type { ChatCharacter, ImageRating, PersonaOption, RoomState, RoomSummary, UserNoteItem } from "./types";

type Panel = "rooms" | "persona" | "note" | "memoryBook" | "memory" | "album" | "settings" | "rename" | "reset" | "delete" | null;

export function ChatMenu(props: {
  room: RoomState;
  patchRoom: (patch: Partial<RoomState>, opts?: { local?: boolean }) => void;
  character: ChatCharacter;
  personas: PersonaOption[];
  rooms: RoomSummary[];
  notes: UserNoteItem[];
  setNotes: (updater: (notes: UserNoteItem[]) => UserNoteItem[]) => void;
  supportsReasoning: boolean;
  /** 지금 고른 모델의 기본 차감 (모르면 undefined) */
  modelCost: number | undefined;
  sceneImageCost: number | null;
  explicitScene: boolean;
  hasMemoryPass: boolean;
  readOnly: boolean;
  imageRatings: Record<string, ImageRating>;
  onImageRated: (generationId: string, rating: ImageRating) => void;
  onReset: (clearMemory: boolean) => Promise<boolean>;
  onSaveText: () => void;
}) {
  const { room, patchRoom, character, readOnly } = props;
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, startTransition] = useTransition();
  const [title, setTitle] = useState(room.title);
  const [personaId, setPersonaId] = useState(room.personaId ?? "");
  const [clearMemory, setClearMemory] = useState(false);
  const close = () => setPanel(null);
  const openPanel = (p: Panel) => () => setPanel(p);

  const newRoom = () => {
    const fd = new FormData();
    fd.set("characterId", character.id);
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
          <DropdownMenuItem onSelect={newRoom} disabled={pending || readOnly}>
            <MessageSquarePlus /> 새 대화 시작
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("rooms")}>
            <MessagesSquare /> 대화방 목록 ({props.rooms.length})
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => (setPersonaId(room.personaId ?? ""), setPanel("persona"))} disabled={readOnly}>
            <BookUser /> 페르소나
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("note")} disabled={readOnly}>
            <NotebookPen /> 유저노트
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("memoryBook")}>
            <BookOpen /> 메모리북
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("memory")}>
            <BrainCircuit /> 세부기억 {room.detailedMemory && <span className="ml-auto text-[10px] text-primary">켜짐</span>}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("album")}>
            <Images /> 이미지 앨범
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={openPanel("settings")} disabled={readOnly}>
            <Settings2 /> 채팅방 설정
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => (setTitle(room.title), setPanel("rename"))}>
            <PencilLine /> 대화방 이름 변경
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={props.onSaveText}>
            <Download /> 대화 저장 (텍스트)
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/character/${character.id}`}>
              <Info /> 캐릭터 정보
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => (setClearMemory(false), setPanel("reset"))} disabled={readOnly}>
            <Eraser /> 대화 초기화
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={openPanel("delete")}>
            <Trash2 /> 대화방 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={panel === "rooms"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{withJosa(character.name, "와")}의 대화방</DialogTitle>
            <DialogDescription>대화방마다 이야기가 따로 이어져요.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            {props.rooms.map((r, i) => (
              <Link
                key={r.id}
                href={`/chat/${r.id}`}
                onClick={close}
                className={cn("flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-accent", r.id === room.id && "bg-accent")}
              >
                <span className="truncate font-medium">{r.title || `대화방 ${props.rooms.length - i}`}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {r.messageCount}개 · {relativeTime(r.lastMessageAt)}
                </span>
              </Link>
            ))}
          </div>
          <DialogFooter>
            <Button onClick={newRoom} disabled={pending || readOnly}>
              <MessageSquarePlus /> 새 대화 시작
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={panel === "persona"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>페르소나</DialogTitle>
            <DialogDescription>이 대화방에서 캐릭터가 나를 어떤 사람으로 알아볼지 골라요.</DialogDescription>
          </DialogHeader>
          <RadioGroup value={personaId} onValueChange={setPersonaId} className="max-h-72 gap-1 overflow-y-auto">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-accent">
              <RadioGroupItem value="" className="mt-0.5" />
              <div className="text-sm">
                <p className="font-medium">기본 설정 사용</p>
                <p className="text-xs text-muted-foreground">기본 페르소나가 없으면 내 기본 프로필(닉네임·상세정보)을 써요.</p>
              </div>
            </label>
            {props.personas.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-accent">
                <RadioGroupItem value={p.id} className="mt-0.5" />
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    {p.name} {p.isDefault && <span className="text-xs text-primary">기본</span>}
                    {room.personaId === p.id && <span className="ml-1 text-xs text-muted-foreground">적용 중</span>}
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
            <Button
              disabled={pending}
              onClick={() => {
                patchRoom({ personaId: personaId || null });
                toast.success("페르소나를 바꿨어요");
                close();
              }}
            >
              적용
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UserNotesPanel
        open={panel === "note"}
        onOpenChange={(o) => !o && close()}
        room={room}
        patchRoom={patchRoom}
        characterId={character.id}
        characterName={character.name}
        notes={props.notes}
        setNotes={props.setNotes}
        readOnly={readOnly}
      />

      <MemoryBookPanel
        open={panel === "memoryBook"}
        onOpenChange={(o) => !o && close()}
        roomId={room.id}
        auto={room.memoryBookAuto}
        onAutoChange={(v) => patchRoom({ memoryBookAuto: v })}
        messageCount={room.messageCount}
        readOnly={readOnly}
      />

      <DetailedMemoryPanel
        open={panel === "memory"}
        onOpenChange={(o) => !o && close()}
        room={room}
        patchRoom={patchRoom}
        hasPass={props.hasMemoryPass}
        readOnly={readOnly}
      />

      <AlbumPanel
        open={panel === "album"}
        onOpenChange={(o) => !o && close()}
        roomId={room.id}
        images={character.images}
        lockedCount={character.lockedImages}
        ratings={props.imageRatings}
        onRated={props.onImageRated}
      />

      <SettingsPanel
        open={panel === "settings"}
        onOpenChange={(o) => !o && close()}
        room={room}
        patchRoom={patchRoom}
        character={character}
        supportsReasoning={props.supportsReasoning}
        modelCost={props.modelCost}
        sceneImageCost={props.sceneImageCost}
        explicitScene={props.explicitScene}
      />

      <Dialog open={panel === "rename"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>대화방 이름 변경</DialogTitle>
            <DialogDescription>대화방 목록에서 구분하기 쉬운 이름을 붙여 보세요.</DialogDescription>
          </DialogHeader>
          <Input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder={character.name} />
          <DialogFooter>
            <Button
              onClick={() => {
                patchRoom({ title: title.trim() });
                toast.success("이름을 바꿨어요");
                close();
              }}
            >
              저장
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={panel === "reset"} onOpenChange={(o) => !o && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화를 처음부터 다시 시작할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              대화방과 설정은 그대로 두고 주고받은 메시지를 모두 지워요. 지운 메시지는 되돌릴 수 없고, 사용한 드립도 돌려드리지 않아요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Label className="flex items-start gap-2.5 rounded-lg bg-muted px-3 py-2.5 font-normal">
            <Checkbox checked={clearMemory} onCheckedChange={(v) => setClearMemory(v === true)} className="mt-0.5" />
            <span className="text-sm leading-relaxed">
              메모리북과 세부기억도 함께 지우기
              <span className="block text-xs text-muted-foreground">체크하지 않으면 지금까지의 기억을 안고 새로 시작해요.</span>
            </span>
          </Label>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  if (await props.onReset(clearMemory)) close();
                })
              }
            >
              초기화
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={panel === "delete"} onOpenChange={(o) => !o && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화방을 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>대화 내용과 기억이 모두 삭제되며 되돌릴 수 없어요.</AlertDialogDescription>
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
