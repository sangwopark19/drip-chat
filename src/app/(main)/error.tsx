"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h1 className="text-lg font-bold">문제가 생겼어요</h1>
      <p className="text-sm text-muted-foreground">잠시 후 다시 시도해 주세요.{error.digest ? ` (${error.digest})` : ""}</p>
      <Button onClick={reset}>다시 시도</Button>
    </div>
  );
}
