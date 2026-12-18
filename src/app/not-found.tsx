import Link from "next/link";
import { AreunMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <AreunMark className="size-14 opacity-80" />
      <h1 className="text-2xl font-bold tracking-tight">페이지를 찾을 수 없어요</h1>
      <p className="text-sm text-muted-foreground">삭제되었거나 비공개로 바뀐 페이지일 수 있어요.</p>
      <Button asChild className="min-h-11 rounded-full px-6">
        <Link href="/">홈으로</Link>
      </Button>
    </div>
  );
}
