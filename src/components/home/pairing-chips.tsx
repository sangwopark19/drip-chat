"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Chip, ChipRow } from "@/components/ui/chip";
import { writePairingCookie, type PairingFilter } from "@/lib/pairing";

/** 홈 맨 위 관계 칩. 설정 화면과 같은 값(쿠키)을 쓰고, 고르면 대표와 줄·격자를 그 관계로 다시 읽는다. */
export function PairingChips({ value, options }: { value: PairingFilter; options: { value: PairingFilter; label: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, select] = useOptimistic(value);
  if (options.length < 2) return null;
  return (
    <ChipRow label="관계">
      {options.map(option => (
        <Chip key={option.value} selected={selected === option.value} aria-busy={pending && selected === option.value || undefined}
          onClick={() => startTransition(() => {
            select(option.value);
            writePairingCookie(option.value);
            router.refresh();
          })}>
          {option.label}
        </Chip>
      ))}
    </ChipRow>
  );
}
