"use client";

import { useId, useState } from "react";
import { UserRoundPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CHARACTER_PROMPT_MAX } from "@/lib/config";

const fields = [
  ["name", "이름", "서윤"],
  ["alias", "별칭", "윤 선배"],
  ["relationship", "관계와 호칭", "민재를 형이라고 부른다."],
  ["speech", "대표 대사", "형, 이건 내가 할게."],
  ["secret", "이 인물만 아는 사실", "다락방 열쇠를 누가 가져갔는지 안다."],
] as const;

export function CastCardDialog({ prompt, onAppend }: { prompt: string; onAppend: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState<Record<string, string>>({});
  const id = useId();
  const lines = fields.slice(1).filter(([key]) => card[key]?.trim()).map(([key, label]) => `- ${label}: ${card[key].trim()}`);
  const addition = [`### 등장인물 · ${card.name?.trim() ?? ""}`, ...lines].join("\n");
  const next = [prompt, addition].filter(Boolean).join("\n\n");
  const overflow = next.length - CHARACTER_PROMPT_MAX;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button type="button" variant="outline" className="self-start"><UserRoundPlus />등장인물 카드 추가</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>등장인물 카드</DialogTitle>
          <DialogDescription>입력한 인물을 메인 프롬프트 끝에 추가해요. 추가한 뒤에도 본문에서 수정할 수 있어요.</DialogDescription>
        </DialogHeader>
        {fields.map(([key, label, example]) => (
          <div key={key} className="grid gap-1.5">
            <Label htmlFor={id + key}>{label}{key === "name" && " (필수)"}</Label>
            <Input id={id + key} value={card[key] ?? ""} placeholder={example} onChange={e => setCard({ ...card, [key]: e.target.value })} />
          </div>
        ))}
        {overflow > 0 && <p role="alert" className="text-sm text-destructive">프롬프트 한도를 {overflow.toLocaleString()}자 초과했어요.</p>}
        <DialogFooter>
          <Button type="button" disabled={!card.name?.trim() || overflow > 0} onClick={() => { onAppend(next); setCard({}); setOpen(false); }}>프롬프트에 추가</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
