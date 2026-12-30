"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { MessageSquarePlus } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { deleteChatRoom, startChat } from "@/app/(main)/chat/actions";
import { relativeTime } from "@/lib/format";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { ResumeDialog } from "@/components/chats/resume-dialog";
import { AlbumPanel } from "./panels/album-panel";
import { DetailedMemoryPanel } from "./panels/detailed-memory-panel";
import { MemoryBookPanel } from "./panels/memory-book-panel";
import { SettingsPanel } from "./panels/settings-panel";
import { UserNotesPanel } from "./panels/user-notes-panel";
import type { ChatCharacter, ChatModelInfo, ImageRating, PersonaOption, RoomState, RoomSummary, UserNoteItem } from "./types";

/** 대화방 정보(room-info.tsx)에서 여는 패널·대화창 */
export type MenuPanel = "resume" | "newRoom" | "rooms" | "persona" | "note" | "memoryBook" | "memory" | "album" | "settings" | "rename" | "reset" | "delete";

/*
 * 대화방 메뉴의 패널·대화창. 어느 것을 열지는 대화방 화면이 정한다(panel) —
 * 넓은 화면의 옆 패널과 좁은 화면의 서랍이 같은 목록(room-info.tsx)으로 여기를 연다.
 * 대화창 안에서 고치는 값(페르소나·이름·기억 지우기)은 열 때마다 지금 값에서 시작한다(닫히면 내용이 사라진다).
 */
export function ChatMenu(props: {
  panel: MenuPanel | null;
  onPanelChange: (panel: MenuPanel | null) => void;
  room: RoomState;
  patchRoom: (patch: Partial<RoomState>, opts?: { local?: boolean }) => void;
  character: ChatCharacter;
  personas: PersonaOption[];
  rooms: RoomSummary[];
  notes: UserNoteItem[];
  setNotes: (updater: (notes: UserNoteItem[]) => UserNoteItem[]) => void;
  /** 지금 고른 모델 (모르면 undefined) */
  model: ChatModelInfo | undefined;
  sceneImageCost: number | null;
  explicitScene: boolean;
  hasMemoryPass: boolean;
  readOnly: boolean;
  imageRatings: Record<string, ImageRating>;
  onImageRated: (generationId: string, rating: ImageRating) => void;
  onReset: (clearMemory: boolean) => Promise<boolean>;
}) {
  const { panel, room, patchRoom, character, readOnly } = props;
  const [pending, startTransition] = useTransition();
  const close = () => props.onPanelChange(null);

  const newRoom = () => {
    const fd = new FormData();
    fd.set("characterId", character.id);
    fd.set("scenarioIndex", String(room.scenarioIndex));
    fd.set("newRoom", "1");
    startTransition(() => startChat(fd));
  };

  return (
    <>
      {panel === "resume" && !readOnly && (
        <ResumeDialog roomId={room.id} hint={room.resumeHint} onClose={close}
          onSave={resumeHint => patchRoom({ resumeHint }, { local: true })} />
      )}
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
                className={cn("flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-accent", r.id === room.id && "bg-accent")}
              >
                <span className="truncate font-medium">{r.title || `대화방 ${props.rooms.length - i}`}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {r.messageCount}개 · {relativeTime(r.lastMessageAt)}
                </span>
              </Link>
            ))}
          </div>
          <DialogFooter>
            <Button size="lg" onClick={() => props.onPanelChange("newRoom")} disabled={readOnly}>
              <MessageSquarePlus /> 새 대화 시작
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={panel === "newRoom"} onOpenChange={(o) => !o && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>새 대화를 시작할까요?</AlertDialogTitle>
            <AlertDialogDescription>지금 대화는 그대로 남아요. 채팅 목록에서 다시 열 수 있어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={e => { e.preventDefault(); newRoom(); }}>새로 시작</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={panel === "persona"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>페르소나</DialogTitle>
            <DialogDescription>이 대화방에서 캐릭터가 나를 어떤 사람으로 알아볼지 골라요.</DialogDescription>
          </DialogHeader>
          <PersonaForm
            room={room}
            personas={props.personas}
            onApply={(personaId) => {
              patchRoom({ personaId });
              toast.success("페르소나를 바꿨어요");
              close();
            }}
          />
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
        model={props.model}
        sceneImageCost={props.sceneImageCost}
        explicitScene={props.explicitScene}
      />

      <Dialog open={panel === "rename"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>대화방 이름 변경</DialogTitle>
            <DialogDescription>대화방 목록에서 구분하기 쉬운 이름을 붙여 보세요.</DialogDescription>
          </DialogHeader>
          <RenameForm
            room={room}
            placeholder={character.name}
            onSave={(title) => {
              patchRoom({ title });
              toast.success("이름을 바꿨어요");
              close();
            }}
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={panel === "reset"} onOpenChange={(o) => !o && close()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화를 처음부터 다시 시작할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              대화방과 설정은 그대로 두고 주고받은 메시지를 모두 지워요. 지운 메시지는 되돌릴 수 없고, 사용한 크라운도 돌려드리지 않아요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ResetForm onReset={props.onReset} onDone={close} />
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

/** 페르소나 고르기 (열 때마다 이 대화방의 지금 페르소나에서 시작한다) */
function PersonaForm({ room, personas, onApply }: { room: RoomState; personas: PersonaOption[]; onApply: (personaId: string | null) => void }) {
  const [personaId, setPersonaId] = useState(room.personaId ?? "");
  return (
    <>
      <RadioGroup value={personaId} onValueChange={setPersonaId} className="max-h-72 gap-1 overflow-y-auto">
        <label className="flex cursor-pointer items-start gap-3 rounded-lg p-3 hover:bg-accent">
          <RadioGroupItem value="" className="mt-0.5" />
          <div className="text-sm">
            <p className="font-medium">기본 설정 사용</p>
            <p className="text-xs text-muted-foreground">기본 페르소나가 없으면 방에서 정한 호칭이나 ‘나’를 써요.</p>
          </div>
        </label>
        {personas.map((p) => (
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
        <Button onClick={() => onApply(personaId || null)}>적용</Button>
      </DialogFooter>
    </>
  );
}

/** 대화방 이름 바꾸기 (열 때마다 지금 이름에서 시작한다) */
function RenameForm({ room, placeholder, onSave }: { room: RoomState; placeholder: string; onSave: (title: string) => void }) {
  const [title, setTitle] = useState(room.title);
  return (
    <>
      <Input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder} />
      <DialogFooter>
        <Button onClick={() => onSave(title.trim())}>저장</Button>
      </DialogFooter>
    </>
  );
}

/** 대화 초기화 (기억도 지울지는 열 때마다 꺼진 채로 시작한다) */
function ResetForm({ onReset, onDone }: { onReset: (clearMemory: boolean) => Promise<boolean>; onDone: () => void }) {
  const [clearMemory, setClearMemory] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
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
              if (await onReset(clearMemory)) onDone();
            })
          }
        >
          초기화
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
