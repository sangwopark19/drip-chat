import { revalidatePath } from "next/cache";
import { saveFeedback } from "@/lib/feedback/data";
import { FeedbackError, parseFeedback, readFeedbackForm } from "@/lib/feedback/input";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

export async function POST(request: Request) {
  // 사용자 지정 헤더는 외부 사이트의 HTML form으로 보낼 수 없다. 이 라우트는 CORS를 허용하지 않는다.
  if (request.headers.get("x-areun-feedback") !== "1" || request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "아른 피드백함에서 보내 주세요." }, { status: 403 });
  }
  const me = await getCurrentUser();
  if (!me) return Response.json({ error: "로그인한 뒤 다시 보내 주세요." }, { status: 401 });
  if (!(await rateLimit(`feedback-write:${me.id}`, me.role === "admin" ? 240 : 30, 3600))) {
    return Response.json({ error: "잠시 후 다시 보내 주세요. 시간당 작성 횟수를 넘었어요." }, { status: 429 });
  }
  try {
    const input = await parseFeedback(await readFeedbackForm(request));
    const id = await saveFeedback(me, input);
    revalidatePath("/feedback");
    revalidatePath(`/feedback/${id}`);
    revalidatePath("/admin/feedback-inbox");
    revalidatePath(`/admin/feedback-inbox/${id}`);
    return Response.json({ id });
  } catch (error) {
    if (error instanceof FeedbackError) return Response.json({ error: error.message }, { status: error.status });
    // 드라이버 오류에는 쿼리 매개변수로 비공개 본문·파일이 포함될 수 있다.
    console.error("[feedback] 저장 실패", (error as { cause?: { code?: string } })?.cause?.code ?? "unknown");
    return Response.json({ error: "피드백을 저장하지 못했어요. 다시 보내 주세요." }, { status: 500 });
  }
}
