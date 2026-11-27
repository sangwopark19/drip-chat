import { redirect } from "next/navigation";
import { getPendingEmailVerification, getPendingWithdrawal } from "@/lib/session";

/**
 * 탈퇴 대기 중인 계정으로 로그인했으면 대기 화면(/withdrawal)으로 보낸다. 아니면 아무것도 그리지 않는다.
 * 요청 데이터를 읽으므로 <Suspense fallback={null}> 안에 둔다(스트리밍 중이면 클라이언트에서 이동한다).
 */
export async function WithdrawalGate() {
  if (await getPendingWithdrawal()) redirect("/withdrawal");
  if (await getPendingEmailVerification()) redirect("/verify-email");
  return null;
}
