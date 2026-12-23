import type { KeywordBook } from "@/db/schema";
import type { LorebookLibrary } from "@/components/character-editor/lorebook-load-dialog";
import type { EditorRequest } from "@/components/character-editor/editor-request";
import type { Catalog } from "./studio-data";

export type Api = <T>(path: string, body?: unknown, method?: string, key?: string, signal?: AbortSignal) => Promise<T>;

const messages: Record<string, string> = {
  unchanged: "수정한 내용이 없어요.", stale: "다른 곳에서 수정했어요. 목록에서 최신 내용을 다시 열어 주세요.",
  unavailable: "지금은 사용할 수 없어요. 잠시 후 다시 열어 주세요.",
  identity_required: "제작자 본인확인이 필요해요.", age_required: "먼저 연령을 확인해 주세요.",
  unsafe_input: "전체 이용가에 적합한 내용인지 확인하고 외부 링크와 연락처를 빼 주세요.",
  unsafe_output: "전체 이용가 기준을 확인할 수 없어 결과를 적용하지 않았어요. 표현을 바꿔 다시 시도해 주세요.",
  invalid_output: "AI 응답을 읽지 못했어요. 내용을 조금 더 구체적으로 적고 다시 시도해 주세요.",
  restricted: "이 기능을 이용할 수 없어요. 계정과 AI 이용 설정을 확인해 주세요.",
  invalid_image: "한 변이 160픽셀 이상인 2MB 이하의 JPG, PNG, WebP 사진을 골라 주세요.",
  consent_required: "마이에서 대화와 기억에 대한 AI 전송 동의를 확인해 주세요.",
  image_not_approved: "전체 이용가 작품에 쓸 수 있는 사진을 골라 주세요.",
  invalid_input: "작품 정보와 시작 장면, 글자 수, 등록 설정을 확인해 주세요.",
  rate_limited: "요청이 많아요. 잠시 후 다시 시도해 주세요.",
  multiple_commands: "단축어는 한 번에 하나씩 사용할 수 있어요.",
};

export function explain(error: unknown) {
  return (error instanceof Error && messages[error.message]) || "연결을 확인한 뒤 다시 시도해 주세요.";
}

// 웹의 생성 도구와 같은 응답 계약을 사용하되, 네트워크는 문서에 귀속된 앱 브리지 한 곳에서만 처리한다.
export function studioRequest(api: Api): EditorRequest {
  return async (tool, input, signal) => {
    try {
      const data = await api("/studio/" + tool, input, "POST", undefined, signal);
      return Response.json(data);
    } catch (error) {
      return Response.json({ error: explain(error) }, { status: 400 });
    }
  };
}

export function studioLibrary(api: Api, catalog: Catalog): LorebookLibrary {
  return {
    async list() {
      const items = [
        ...catalog.items.map(item => ({ ...item, id: item.draftId, status: item.status === "draft" ? "draft" : "published" })),
        ...(catalog.webItems ?? []).map(item => ({ ...item, status: "published" })),
      ];
      return { ok: true, data: items.map(({ id, name, status, updatedAt, lorebookCount }) =>
        ({ id, name, status, updatedAt, lorebookCount, imageUrl: null })) };
    },
    async read(id) {
      try {
        const data = await api<{ books: KeywordBook[] }>("/studio/lorebooks/" + id);
        return { ok: true, data: data.books };
      } catch (error) { return { ok: false, error: explain(error) }; }
    },
  };
}
