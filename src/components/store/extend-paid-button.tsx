"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { extendMyPaidCrowns } from "@/lib/actions/paid-crowns";
import { POINT_NAME } from "@/lib/config";

/** 유효기간이 곧 끝나는 충전 크라운을 1년 늘리는 버튼 (끝나기 30일 전부터 보인다) */
export function ExtendPaidButton({ amount }: { amount: number }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      size="lg"
      variant="outline"
      className="px-4"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await extendMyPaidCrowns();
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          toast.success(`충전 ${POINT_NAME} ${result.data.amount.toLocaleString()}개를 ${result.data.until}까지 쓸 수 있어요.`);
        })
      }
    >
      {pending ? "연장하는 중…" : `${amount.toLocaleString()}개 1년 연장`}
    </Button>
  );
}
