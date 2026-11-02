"use client";

import { useState, useTransition } from "react";
import { Brain, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { updateModel } from "@/app/(main)/admin/actions";
import { MODEL_BADGE_LABEL, MODEL_BADGES, type ModelBadge } from "@/lib/actions/admin-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export type AdminModel = {
  id: string;
  name: string;
  description: string;
  tier: string;
  cost: number;
  enabled: boolean;
  isDefault: boolean;
  sortOrder: number;
  badge: string;
  listCost: number | null;
  /** 아른 클럽 선공개 최소 등급('' | earl | marquis)과 끝나는 날(YYYY-MM-DD, KST) */
  earlyTier: string;
  earlyUntil: string;
  supportsReasoning: boolean;
  contextTokens: number;
  maxOutputTokens: number;
  /** updatedAt 타임스탬프. 서버 값이 바뀌면 행을 다시 초기화하는 key로 쓴다 */
  version: number;
};

const TIERS = [
  { value: "free", label: "무료" },
  { value: "standard", label: "일반" },
  { value: "premium", label: "프리미엄" },
] as const;

export function ModelTable({ models }: { models: AdminModel[] }) {
  if (models.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        등록된 모델이 없어요. <code className="rounded bg-muted px-1">pnpm db:seed</code> 또는 아래 동기화로 모델을 추가하세요.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-2xl border">
      <table className="w-full min-w-[1120px] text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">모델</th>
            <th className="w-32 px-3 py-2.5 text-left font-medium">등급</th>
            <th className="w-24 px-3 py-2.5 text-left font-medium">차감</th>
            <th className="w-28 px-3 py-2.5 text-left font-medium">배지</th>
            <th className="w-24 px-3 py-2.5 text-left font-medium">할인 전</th>
            <th className="w-16 px-3 py-2.5 text-center font-medium">활성</th>
            <th className="w-16 px-3 py-2.5 text-center font-medium">기본</th>
            <th className="w-24 px-3 py-2.5 text-left font-medium">정렬</th>
            <th className="w-20 px-3 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {models.map((m) => (
            <ModelRow key={`${m.id}:${m.version}`} model={m} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModelRow({ model }: { model: AdminModel }) {
  const [name, setName] = useState(model.name);
  const [description, setDescription] = useState(model.description);
  const [tier, setTier] = useState(model.tier);
  const [cost, setCost] = useState(String(model.cost));
  const [enabled, setEnabled] = useState(model.enabled);
  const [isDefault, setIsDefault] = useState(model.isDefault);
  const [sortOrder, setSortOrder] = useState(String(model.sortOrder));
  const [badge, setBadge] = useState<ModelBadge>((MODEL_BADGES as readonly string[]).includes(model.badge) ? (model.badge as ModelBadge) : "");
  const [listCost, setListCost] = useState(model.listCost === null ? "" : String(model.listCost));
  const [earlyTier, setEarlyTier] = useState(model.earlyTier);
  const [earlyUntil, setEarlyUntil] = useState(model.earlyUntil);
  const [pending, startTransition] = useTransition();

  const dirty =
    name !== model.name ||
    description !== model.description ||
    tier !== model.tier ||
    cost !== String(model.cost) ||
    enabled !== model.enabled ||
    isDefault !== model.isDefault ||
    sortOrder !== String(model.sortOrder) ||
    badge !== model.badge ||
    listCost !== (model.listCost === null ? "" : String(model.listCost)) ||
    earlyTier !== model.earlyTier ||
    earlyUntil !== model.earlyUntil;
  const costInvalid = !/^\d+$/.test(cost.trim());
  const listCostInvalid = listCost.trim() !== "" && (!/^\d+$/.test(listCost.trim()) || Number(listCost) <= Number(cost));
  const sortInvalid = !/^-?\d+$/.test(sortOrder.trim());

  function onSave() {
    if (costInvalid) return void toast.error("차감 크라운은 0 이상의 정수로 입력하세요");
    if (sortInvalid) return void toast.error("정렬 순서는 정수로 입력하세요");
    if (listCostInvalid) return void toast.error("할인 전 차감은 현재 차감보다 큰 정수로 입력하세요");
    if (earlyTier && !earlyUntil) return void toast.error("선공개 끝나는 날을 정하세요");
    startTransition(async () => {
      const result = await updateModel({
        id: model.id,
        name,
        description,
        tier: tier as (typeof TIERS)[number]["value"],
        cost: Number(cost),
        enabled,
        isDefault,
        sortOrder: Number(sortOrder),
        badge,
        listCost: listCost.trim() === "" ? null : Number(listCost),
        earlyTier: earlyTier as "" | "earl" | "marquis",
        earlyUntil: earlyTier ? earlyUntil : null,
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${name.trim() || model.id} 저장됨`);
    });
  }

  return (
    <tr className={cn("align-top transition-colors", dirty && "bg-primary/[0.04]", !enabled && "text-muted-foreground")}>
      <td className="px-3 py-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 font-medium" aria-label="모델 이름" />
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="사용자에게 보일 한 줄 설명"
            className="h-7 text-xs"
            aria-label="모델 설명"
          />
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
            <code className="rounded bg-muted px-1 py-px">{model.id}</code>
            <span>컨텍스트 {model.contextTokens.toLocaleString()}</span>
            <span>출력 {model.maxOutputTokens.toLocaleString()}</span>
            {model.supportsReasoning && (
              <span className="flex items-center gap-0.5">
                <Brain className="size-3" /> 추론
              </span>
            )}
          </p>
        </div>
      </td>
      <td className="px-3 py-3">
        <Select value={tier} onValueChange={setTier}>
          <SelectTrigger size="sm" className="w-full" aria-label="등급">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {TIERS.map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td className="px-3 py-3">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          aria-invalid={costInvalid}
          aria-label="메시지당 차감 크라운"
          className="h-7 tabular-nums"
        />
      </td>
      <td className="px-3 py-3">
        <div className="flex flex-col gap-1.5">
          <Select value={badge || "none"} onValueChange={(v) => setBadge(v === "none" ? "" : (v as ModelBadge))}>
            <SelectTrigger size="sm" className="w-full" aria-label="배지">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {MODEL_BADGES.map((b) => (
                <SelectItem key={b || "none"} value={b || "none"}>
                  {MODEL_BADGE_LABEL[b]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* 아른 클럽 선공개: 끝나는 날까지 이 등급 이상만 목록에서 보고 쓴다 */}
          <Select value={earlyTier || "none"} onValueChange={(v) => setEarlyTier(v === "none" ? "" : v)}>
            <SelectTrigger size="sm" className="w-full" aria-label="아른 클럽 선공개">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="none">선공개 없음</SelectItem>
              <SelectItem value="earl">백작 선체험</SelectItem>
              <SelectItem value="marquis">후작 독점</SelectItem>
            </SelectContent>
          </Select>
          {earlyTier && (
            <Input type="date" value={earlyUntil} onChange={(e) => setEarlyUntil(e.target.value)} aria-label="선공개 끝나는 날" className="h-7" />
          )}
        </div>
      </td>
      <td className="px-3 py-3">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={listCost}
          onChange={(e) => setListCost(e.target.value)}
          placeholder="없음"
          aria-invalid={listCostInvalid}
          aria-label="할인 전 차감 크라운"
          className="h-7 tabular-nums"
        />
      </td>
      <td className="px-3 py-3 text-center">
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="활성화" className="mt-1.5" />
      </td>
      <td className="px-3 py-3 text-center">
        <Switch checked={isDefault} onCheckedChange={setIsDefault} aria-label="기본 모델" className="mt-1.5" />
      </td>
      <td className="px-3 py-3">
        <Input
          type="number"
          inputMode="numeric"
          step={1}
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          aria-invalid={sortInvalid}
          aria-label="정렬 순서"
          className="h-7 tabular-nums"
        />
      </td>
      <td className="px-3 py-3 text-right">
        <Button type="button" size="sm" onClick={onSave} disabled={!dirty || pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          저장
        </Button>
      </td>
    </tr>
  );
}
