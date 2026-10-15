"use client";

import { useRouter } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MY_CHARACTER_SORTS, myCharactersHref, parseSort, type MyCharacterSort, type MyCharacterTab } from "./options";

export function SortSelect({ tab, sort }: { tab: MyCharacterTab; sort: MyCharacterSort }) {
  const router = useRouter();
  return (
    <Select value={sort} onValueChange={(v) => router.replace(myCharactersHref(tab, parseSort(v)), { scroll: false })}>
      <SelectTrigger size="sm" className="w-28 rounded-lg" aria-label="정렬">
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
