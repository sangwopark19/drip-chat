"use client";

import { useRouter } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MY_CHARACTER_SORTS, myCharactersHref, parseSort, type MyCharacterSort, type MyCharacterTab } from "./options";

export function SortSelect({ tab, sort }: { tab: MyCharacterTab; sort: MyCharacterSort }) {
  const router = useRouter();
  return (
    <Select value={sort} onValueChange={(v) => router.replace(myCharactersHref(tab, parseSort(v)), { scroll: false })}>
      {/* 목록 위 조용한 글자 선택 (상자 테두리 없이) */}
      <SelectTrigger
        size="sm"
        className="gap-1 border-transparent px-2 text-[13px] font-medium text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent dark:hover:bg-transparent"
        aria-label="정렬"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {MY_CHARACTER_SORTS.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            {s.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
