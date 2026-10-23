import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const metadata: Metadata = { title: "모의 본인확인", robots: { index: false, follow: false } };

/** 모의 결과를 받는 콜백 경로. 다른 곳으로는 돌려보내지 않는다 */
const MOCK_CALLBACK_PATH = "/api/identity/callback/mock";

/**
 * 로컬 개발용 모의 휴대폰 본인확인 화면(lib/identity/mock.ts). 운영 빌드나 IDENTITY_PROVIDER=mock이 아니면 404다.
 * 실제 본인확인 대신 생년월일과 DI를 골라 결과를 돌려보낸다. 같은 DI는 같은 사람으로 본다.
 */
export default function MockIdentityPage(props: PageProps<"/identity/mock">) {
  return (
    <Suspense fallback={null}>
      <MockIdentity searchParams={props.searchParams} />
    </Suspense>
  );
}

async function MockIdentity({ searchParams }: { searchParams: PageProps<"/identity/mock">["searchParams"] }) {
  await connection();
  if (process.env.NODE_ENV === "production" || process.env.IDENTITY_PROVIDER?.trim() !== "mock") notFound();
  const sp = await searchParams;
  const request = typeof sp.request === "string" ? sp.request : "";
  const returnUrl = typeof sp.return_url === "string" ? sp.return_url : "";
  let sameSiteCallback = false;
  try {
    sameSiteCallback = new URL(returnUrl).pathname === MOCK_CALLBACK_PATH;
  } catch {
    sameSiteCallback = false;
  }
  if (!/^[0-9a-f]{30}$/.test(request) || !sameSiteCallback) notFound();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-6 py-12">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-semibold text-amber-400">로컬 개발 전용</p>
        <h1 className="text-xl font-bold">모의 휴대폰 본인확인</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          실제 본인확인 대신 생년월일과 DI(중복가입확인정보)를 골라 결과를 돌려보내요. 같은 DI는 같은 사람으로 봐요.
        </p>
      </div>
      <form action={MOCK_CALLBACK_PATH} method="get" className="flex flex-col gap-4">
        <input type="hidden" name="request" value={request} />
        <input type="hidden" name="result" value="ok" />
        <div className="flex flex-col gap-2">
          <Label htmlFor="mock-birthdate">생년월일</Label>
          <Input id="mock-birthdate" name="birthdate" type="date" defaultValue="1995-03-24" required className="h-10 rounded-xl px-3" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mock-di">DI</Label>
          <Input id="mock-di" name="di" defaultValue="mock-di-1" required className="h-10 rounded-xl px-3" />
        </div>
        <Button type="submit" className="bg-brand h-10 rounded-xl font-semibold text-white">
          인증 완료
        </Button>
      </form>
      <form action={MOCK_CALLBACK_PATH} method="get">
        <input type="hidden" name="request" value={request} />
        <input type="hidden" name="result" value="cancel" />
        <Button type="submit" variant="outline" className="h-10 w-full rounded-xl">
          취소
        </Button>
      </form>
    </main>
  );
}
