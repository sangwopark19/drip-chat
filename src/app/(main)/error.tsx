"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h1 role="alert" className="text-2xl font-bold">문제가 생겼어요</h1>
      <p className="text-sm text-muted-foreground">잠시 후 다시 시도해 주세요.{error.digest ? ` (${error.digest})` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" onClick={reset}>다시 시도</Button>
        <Button variant="outline" className="min-h-11" asChild><Link href="/">홈으로</Link></Button>
      </div>
    </div>
  );
}
