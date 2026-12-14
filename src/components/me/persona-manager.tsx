"use client";

import { useState, useTransition } from "react";
import { Loader2, Pencil, Plus, Star, Trash2, UserRoundPlus } from "lucide-react";
import { toast } from "sonner";
import { createPersona, deletePersona, setDefaultPersona, updatePersona } from "@/app/(main)/me/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import {
  GENDER_OPTIONS,
  genderLabel,
  PERSONA_AGE_MAX,
  PERSONA_DESCRIPTION_MAX,
  PERSONA_NAME_MAX,
  PERSONAS_MAX,
  type GenderValue,
} from "./limits";

/** 빈 상태 흰 카드. 홈 CARD와 같은 값인데, 클라이언트 부품이라 홈 섹션 파일을 끌어오지 않게 따로 둔다(settings-shell SETTINGS_CARD와 같은 이유). */
const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

export type PersonaItem = {
  id: string;
  name: string;
  description: string;
  gender: string;
  age: string;
  isDefault: boolean;
};

export function PersonaManager({ personas }: { personas: PersonaItem[] }) {
  const [editing, setEditing] = useState<PersonaItem | "new" | null>(null);
  const full = personas.length >= PERSONAS_MAX;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          내 페르소나{" "}
          <span className="font-semibold tabular-nums text-foreground">
            {personas.length}/{PERSONAS_MAX}
          </span>
        </p>
        <Button
          type="button"
          onClick={() => setEditing("new")}
          disabled={full}
          className="bg-brand h-9 rounded-xl px-3.5 font-semibold text-white"
        >
          <Plus /> 새 페르소나
        </Button>
      </div>

      {personas.length === 0 ? (
        <div className={cn("flex flex-col items-center gap-3 rounded-3xl px-6 py-14 text-center", CARD)}>
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
            <UserRoundPlus className="size-6" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="font-semibold">아직 페르소나가 없어요</p>
            <p className="text-sm text-muted-foreground">이름과 간단한 설정만 있으면 캐릭터가 나를 더 잘 알아봐요.</p>
          </div>
          <Button type="button" variant="outline" onClick={() => setEditing("new")} className="mt-1 rounded-xl">
            <Plus /> 첫 페르소나 만들기
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {personas.map((p) => (
            <PersonaCard key={p.id} persona={p} onEdit={() => setEditing(p)} />
          ))}
        </ul>
      )}

      {full && <p className="text-xs text-muted-foreground">페르소나는 최대 {PERSONAS_MAX}개까지 만들 수 있어요.</p>}

      <PersonaDialog
        key={editing === "new" ? "new" : (editing?.id ?? "closed")}
        persona={editing}
        isFirst={personas.length === 0}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function PersonaCard({ persona, onEdit }: { persona: PersonaItem; onEdit: () => void }) {
  const [pending, startTransition] = useTransition();

  function toggleDefault() {
    startTransition(async () => {
      const result = await setDefaultPersona(persona.id, !persona.isDefault);
      if (!result.ok) return void toast.error(result.error);
      toast.success(persona.isDefault ? "기본 페르소나를 해제했어요" : `${withJosa(`'${persona.name}'`, "을")} 기본 페르소나로 정했어요`);
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deletePersona(persona.id);
      if (!result.ok) return void toast.error(result.error);
      toast.success("페르소나를 삭제했어요");
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4">
      <div className="flex items-center gap-2">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold">
          {persona.name.slice(0, 1)}
        </span>
        <p className="min-w-0 flex-1 truncate font-semibold">{persona.name}</p>
        {persona.isDefault && (
          <Badge className="bg-primary/15 text-primary">
            <Star className="fill-current" /> 기본
          </Badge>
        )}
      </div>
      {(persona.gender || persona.age) && (
        <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
          {persona.gender && <span className="rounded-md bg-muted px-1.5 py-0.5">{genderLabel(persona.gender)}</span>}
          {persona.age && <span className="rounded-md bg-muted px-1.5 py-0.5">{persona.age}</span>}
        </div>
      )}
      <p className="line-clamp-4 min-h-10 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
        {persona.description || "설정이 비어 있어요."}
      </p>
      <div className="mt-auto flex items-center justify-end gap-1 border-t pt-3">
        {pending && <Loader2 className="mr-auto size-4 animate-spin text-muted-foreground" />}
        <Button type="button" variant="ghost" size="sm" onClick={toggleDefault} disabled={pending}>
          <Star className={persona.isDefault ? "fill-current text-primary" : undefined} />
          {persona.isDefault ? "기본 해제" : "기본으로"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} disabled={pending}>
          <Pencil /> 수정
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 /> 삭제
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>페르소나를 삭제할까요?</AlertDialogTitle>
              <AlertDialogDescription>
                &apos;{persona.name}&apos; 페르소나를 삭제해요. 이 페르소나로 진행 중인 대화는 페르소나 없이 이어집니다.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>취소</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={remove}>
                삭제
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

function PersonaDialog({
  persona,
  isFirst,
  onClose,
}: {
  persona: PersonaItem | "new" | null;
  isFirst: boolean;
  onClose: () => void;
}) {
  const existing = persona && persona !== "new" ? persona : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [gender, setGender] = useState<GenderValue>(
    (GENDER_OPTIONS.find((g) => g.value === existing?.gender)?.value ?? "") as GenderValue,
  );
  const [age, setAge] = useState(existing?.age ?? "");
  const [isDefault, setIsDefault] = useState(existing ? existing.isDefault : isFirst);
  const [pending, startTransition] = useTransition();

  function onSave() {
    startTransition(async () => {
      const input = { name, description, gender, age, isDefault };
      const result = existing ? await updatePersona({ id: existing.id, ...input }) : await createPersona(input);
      if (!result.ok) return void toast.error(result.error);
      toast.success(existing ? "페르소나를 수정했어요" : "페르소나를 만들었어요");
      onClose();
    });
  }

  return (
    <Dialog open={persona !== null} onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "페르소나 수정" : "새 페르소나"}</DialogTitle>
          <DialogDescription>캐릭터는 대화할 때 이 이름과 설정으로 나를 인식해요.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="persona-name">이름</Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {name.trim().length}/{PERSONA_NAME_MAX}
              </span>
            </div>
            <Input
              id="persona-name"
              value={name}
              maxLength={PERSONA_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 서윤"
              className="h-10 rounded-xl px-3"
              autoFocus
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_8rem]">
            <div className="flex flex-col gap-2">
              <Label id="persona-gender-label">성별</Label>
              <div role="radiogroup" aria-labelledby="persona-gender-label" className="grid grid-cols-3 gap-1.5">
                {GENDER_OPTIONS.map((g) => (
                  <button
                    key={g.value || "none"}
                    type="button"
                    role="radio"
                    aria-checked={gender === g.value}
                    onClick={() => setGender(g.value)}
                    className={cn(
                      "h-10 rounded-xl border bg-muted/30 text-sm font-medium transition-colors hover:bg-muted/60",
                      gender === g.value && "border-primary/60 bg-primary/10 text-primary hover:bg-primary/10",
                    )}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="persona-age">나이</Label>
              <Input
                id="persona-age"
                value={age}
                maxLength={PERSONA_AGE_MAX}
                onChange={(e) => setAge(e.target.value)}
                placeholder="예: 24살"
                className="h-10 rounded-xl px-3"
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="persona-description">설정</Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {description.trim().length}/{PERSONA_DESCRIPTION_MAX}
              </span>
            </div>
            <Textarea
              id="persona-description"
              value={description}
              maxLength={PERSONA_DESCRIPTION_MAX}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={"예: 대학원생. 말수는 적지만 관찰력이 좋다.\n고양이를 키우고 비 오는 날을 좋아한다."}
              className="max-h-72 min-h-32 rounded-xl px-3"
            />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 p-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="persona-default">기본 페르소나</Label>
              <p className="text-xs text-muted-foreground">새 대화를 시작할 때 자동으로 선택돼요. 하나만 지정할 수 있어요.</p>
            </div>
            <Switch id="persona-default" checked={isDefault} onCheckedChange={setIsDefault} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              취소
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              {existing ? "저장" : "만들기"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
