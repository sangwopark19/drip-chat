"use client";

import { useState, useTransition } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { updateImageModel } from "@/app/(main)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export type AdminImageModel = {
  id: string;
  name: string;
  description: string;
  cost: number;
  enabled: boolean;
  isDefault: boolean;
  allowsAdult: boolean;
  aspectRatios: string[];
  sortOrder: number;
  sizing: string;
  /** updatedAt. 서버 값이 바뀌면 행을 다시 초기화한다 */
  version: number;
};

export function ImageModelTable({ models, ratios }: { models: AdminImageModel[]; ratios: { value: string; label: string }[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
      <Table className="min-w-[1040px]">
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">모델</TableHead>
            <TableHead className="w-24">장당 차감</TableHead>
            <TableHead>지원 비율</TableHead>
            <TableHead className="w-16 text-center">노출</TableHead>
            <TableHead className="w-16 text-center">기본</TableHead>
            <TableHead className="w-16 text-center">성인</TableHead>
            <TableHead className="w-20">정렬</TableHead>
            <TableHead className="w-20" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {models.map((m) => (
            <ImageModelRow key={`${m.id}:${m.version}`} model={m} ratios={ratios} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ImageModelRow({ model, ratios }: { model: AdminImageModel; ratios: { value: string; label: string }[] }) {
  const [name, setName] = useState(model.name);
  const [description, setDescription] = useState(model.description);
  const [cost, setCost] = useState(String(model.cost));
  const [aspectRatios, setAspectRatios] = useState(model.aspectRatios);
  const [enabled, setEnabled] = useState(model.enabled);
  const [isDefault, setIsDefault] = useState(model.isDefault);
  const [allowsAdult, setAllowsAdult] = useState(model.allowsAdult);
  const [sortOrder, setSortOrder] = useState(String(model.sortOrder));
  const [pending, startTransition] = useTransition();

  // 표준 비율 + 이 모델에만 있는 비율
  const options = [...ratios, ...model.aspectRatios.filter((r) => !ratios.some((o) => o.value === r)).map((r) => ({ value: r, label: r }))];

  const dirty =
    name !== model.name ||
    description !== model.description ||
    cost !== String(model.cost) ||
    enabled !== model.enabled ||
    isDefault !== model.isDefault ||
    allowsAdult !== model.allowsAdult ||
    sortOrder !== String(model.sortOrder) ||
    [...aspectRatios].sort().join() !== [...model.aspectRatios].sort().join();
  const costInvalid = !/^\d+$/.test(cost.trim());
  const sortInvalid = !/^-?\d+$/.test(sortOrder.trim());

  function onSave() {
    if (costInvalid) return void toast.error("장당 차감은 0 이상의 정수로 입력하세요");
    if (sortInvalid) return void toast.error("정렬 순서는 정수로 입력하세요");
    if (aspectRatios.length === 0) return void toast.error("지원 비율을 하나 이상 고르세요");
    startTransition(async () => {
      const result = await updateImageModel({
        id: model.id,
        name,
        description,
        cost: Number(cost),
        enabled,
        isDefault,
        allowsAdult,
        aspectRatios: options.map((o) => o.value).filter((v) => aspectRatios.includes(v)),
        sortOrder: Number(sortOrder),
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${name.trim() || model.id} 저장됨`);
    });
  }

  return (
    <TableRow className={cn("align-top", dirty && "bg-primary/[0.04]", !enabled && "text-muted-foreground")}>
      <TableCell className="min-w-64 whitespace-normal px-3 py-3">
        <div className="flex flex-col gap-1.5">
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 font-medium" aria-label="모델 이름" />
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="사용자에게 보일 한 줄 설명"
            className="h-7 text-xs"
            aria-label="모델 설명"
          />
          <p className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
            <code className="rounded bg-muted px-1 py-px">{model.id}</code>
            <span>{model.sizing === "pixel" ? "픽셀 크기 지정" : "비율 지정"}</span>
          </p>
        </div>
      </TableCell>
      <TableCell className="py-3">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          aria-invalid={costInvalid}
          aria-label="장당 차감 크라운"
          className="h-7 tabular-nums"
        />
      </TableCell>
      <TableCell className="whitespace-normal py-3">
        <ToggleGroup type="multiple" variant="outline" size="sm" value={aspectRatios} onValueChange={setAspectRatios} className="flex-wrap">
          {options.map((o) => (
            <ToggleGroupItem key={o.value} value={o.value} aria-label={o.label} className="px-2 text-xs">
              {o.value}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </TableCell>
      <TableCell className="py-3 text-center">
        <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="노출" className="mt-1.5" />
      </TableCell>
      <TableCell className="py-3 text-center">
        <Switch checked={isDefault} onCheckedChange={setIsDefault} aria-label="기본 모델" className="mt-1.5" />
      </TableCell>
      <TableCell className="py-3 text-center">
        <Switch checked={allowsAdult} onCheckedChange={setAllowsAdult} aria-label="성인 이미지 허용" className="mt-1.5" />
      </TableCell>
      <TableCell className="py-3">
        <Input
          type="number"
          inputMode="numeric"
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          aria-invalid={sortInvalid}
          aria-label="정렬 순서"
          className="h-7 tabular-nums"
        />
      </TableCell>
      <TableCell className="py-3 pr-3 text-right">
        <Button type="button" size="sm" onClick={onSave} disabled={!dirty || pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          저장
        </Button>
      </TableCell>
    </TableRow>
  );
}
