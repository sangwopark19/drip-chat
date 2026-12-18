import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// 시험 요청에서 생성된 재설정 링크는 응답·로그·외부 메일로 전달하지 않는다.
export const resetSink = new AsyncLocalStorage<(token: string) => void>();
