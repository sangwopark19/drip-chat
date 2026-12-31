"use client";

import { ArrowUpDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MY_CHARACTER_SORTS, myCharactersHref, parseSort, type MyCharacterSort, type MyCharacterTab } from "./options";

/** 분류 줄 오른쪽 끝의 정렬. 휴대폰은 분류가 먼저 보이도록 아이콘만 둔다 */
export function SortSelect({ tab, sort }: { tab: MyCharacterTab; sort: MyCharacterSort }) {
  const router = useRouter();
  const label = MY_CHARACTER_SORTS.find((s) => s.value === sort)?.label;
  return (
    <Select value={sort} onValueChange={(v) => router.replace(myCharactersHref(tab, parseSort(v)), { scroll: false })}>
      <SelectTrigger
        className="shrink-0 rounded-full border-transparent px-2 text-sub font-medium text-muted-foreground hover:text-foreground data-[size=default]:h-11 max-sm:-mr-2 max-sm:w-11 max-sm:justify-center max-sm:*:data-[slot=select-value]:sr-only max-sm:[&>svg:last-child]:hidden dark:bg-transparent dark:hover:bg-transparent"
        aria-label={`정렬 ${label}`}
      >
        <ArrowUpDown aria-hidden className="size-4 sm:hidden" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {MY_CHARACTER_SORTS.map((s) => (
          <SelectItem key={s.value} value={s.value} className="min-h-11">
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
