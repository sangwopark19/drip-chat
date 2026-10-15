/** 서버 액션 공통 반환 형태. 예외 대신 사용자에게 보여줄 메시지를 돌려준다. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export const ok = <T,>(data: T): ActionResult<T> => ({ ok: true, data });
export const fail = (error: string): ActionResult<never> => ({ ok: false, error });
