import { unstable_rethrow } from "next/navigation";
import { toast } from "sonner";
import { fail, type ActionResult } from "@/lib/actions/result";

/*
 * 설정 화면의 저장.
 * 스위치와 고르기는 누르는 즉시 저장하고 settingSaved()로 알린다. 글을 쓰는 화면(기본 프로필)만 「저장」 버튼을 둔다.
 */

/** 저장됐다는 표시. 연달아 바꿔도 알림이 쌓이지 않고 하나만 남는다 */
export function settingSaved(message = "저장했어요") {
  toast.success(message, { id: "setting-saved", duration: 2000 });
}

export const SAVE_FAILED = "저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";

/** 서버 액션을 부른다. 연결이 끊겨 답을 못 받으면 오류 화면으로 넘어가지 않고 실패로 돌려준다 */
export async function saveSetting<T>(run: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await run();
  } catch (error) {
    unstable_rethrow(error);
    return fail(SAVE_FAILED);
  }
}
