import { embedAiImageMetadata } from "../../src/lib/ai-image-metadata";

/**
 * 시드·견본 이미지 파일에 'AI 생성' 메타데이터를 넣는다. 앱이 만드는 AI 이미지와 같은 값이고(src/lib/ai-image-metadata.ts),
 * 다시 인코딩하지 않아 그림은 그대로다. 넣지 못하면 표시 없는 파일을 저장소에 남기지 않도록 멈춘다.
 */
export function markAiImage(bytes: Uint8Array): Uint8Array {
  const marked = embedAiImageMetadata(bytes);
  if (!marked) throw new Error("AI 생성 메타데이터를 넣지 못했습니다");
  return marked;
}
