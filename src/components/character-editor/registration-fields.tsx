"use client";

import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { CharacterDraft } from "@/lib/validation/character";
import { Field } from "./field";
import { OptionButton } from "./form-parts";
import { OPTIONS } from "./tap";
import type { EditorCategory, TabProps } from "./types";

export const VISIBILITY_OPTIONS = [
  { value: "public", label: "공개" },
  { value: "private", label: "비공개" },
  { value: "link", label: "링크 공개" },
] as const;

type Common = Pick<TabProps, "draft" | "update"> & { invalid?: boolean };

export function VisibilityField({ draft, update, invalid, options = VISIBILITY_OPTIONS }: Common & {
  options?: readonly { value: Exclude<CharacterDraft["visibility"], "">; label: string }[];
}) {
  return (
    <Field label="작품 공개 여부" required>
      <div id="character-visibility" className={options.length === 2 ? "grid grid-cols-2 gap-2" : "grid grid-cols-3 gap-2"} role="group" aria-label="작품 공개 여부">
        {options.map(o => (
          <OptionButton key={o.value} selected={draft.visibility === o.value} invalid={invalid}
            onClick={() => update({ visibility: o.value })}>{o.label}</OptionButton>
        ))}
      </div>
    </Field>
  );
}

/** 로맨스 계열을 앞에 둔다. 다른 화면의 카테고리 순서는 그대로다 */
const ROMANCE = ["romance", "rofan"];
function romanceFirst(categories: EditorCategory[]) {
  return [...categories.filter(c => ROMANCE.includes(c.id)), ...categories.filter(c => !ROMANCE.includes(c.id))];
}

export function CategoryField({ draft, invalid, categories, choose }: Pick<Common, "draft" | "invalid"> & {
  categories: EditorCategory[]; choose: (id: string) => void;
}) {
  return (
    <Field label="카테고리" htmlFor="character-category" required>
      <Select value={draft.categoryId ?? ""} onValueChange={choose}>
        <SelectTrigger id="character-category" aria-invalid={invalid || undefined} className="w-full data-[size=default]:h-11">
          <SelectValue placeholder="카테고리를 선택해 주세요" />
        </SelectTrigger>
        <SelectContent className={OPTIONS} position="popper">
          {romanceFirst(categories).map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function ModelField<T extends EditorCategory>({ draft, update, invalid, models, extra }: Common & {
  models: T[]; extra?: (model: T) => ReactNode;
}) {
  return (
    <Field label="권장 모델" htmlFor="character-model" required description="독자가 이 작품을 처음 시작할 때 권하는 모델이에요.">
      <Select value={draft.recommendedModel ?? ""} onValueChange={v => update({ recommendedModel: v || null })}>
        <SelectTrigger id="character-model" aria-invalid={invalid || undefined} className="w-full data-[size=default]:h-11">
          <SelectValue placeholder="권장 모델을 선택해주세요" />
        </SelectTrigger>
        <SelectContent className={OPTIONS} position="popper">
          {models.map(m => <SelectItem key={m.id} value={m.id}>{m.name}{extra?.(m)}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}
