import "server-only";
import { isUtf8 } from "node:buffer";
import { z } from "zod";
import { matchesImageSignature } from "@/lib/image-signature";
import { FEEDBACK_CATEGORIES, feedbackFileType, MAX_BODY, MAX_FILE_BYTES, MAX_TITLE, selectionError, type FeedbackCategory } from "./options";

export class FeedbackError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const feedbackId = z.uuid();

// multipart 경계·한글 본문을 위한 여유. Content-Length가 없는 요청에도 같은 한도를 적용한다.
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 64 * 1024;
export async function readFeedbackForm(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (!request.body || !type.toLowerCase().startsWith("multipart/form-data;")) throw new FeedbackError("첨부 양식을 확인해 주세요.");
  const tooLarge = () => new FeedbackError("첨부파일은 합계 4MB까지 보낼 수 있어요.", 413);
  if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) throw tooLarge();
  let size = 0;
  const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > MAX_REQUEST_BYTES) throw tooLarge();
      controller.enqueue(chunk);
    },
  }));
  try {
    return await new Response(limited, { headers: { "content-type": type } }).formData();
  } catch {
    if (size > MAX_REQUEST_BYTES) throw tooLarge();
    throw new FeedbackError("파일을 읽지 못했어요. 다시 선택해 주세요.");
  }
}

function checkedFile(file: File, bytes: Buffer) {
  const name = file.name.normalize("NFC").replace(/[\\/\p{Cc}\p{Cf}]/gu, "_").trim();
  if (!name || name.length > 180) throw new FeedbackError("파일 이름을 180자 이내로 줄여 주세요.");
  const contentType = feedbackFileType(name);
  if (!contentType) throw new FeedbackError("지원하지 않는 파일 형식이에요.");
  let valid: boolean;
  if (contentType.startsWith("image/")) valid = matchesImageSignature(bytes, contentType);
  else if (contentType === "application/pdf") valid = bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  else {
    valid = !bytes.includes(0) && isUtf8(bytes);
    if (!valid) throw new FeedbackError(`‘${name}’을 UTF-8 텍스트로 저장한 뒤 다시 첨부해 주세요.`);
  }
  if (!valid) throw new FeedbackError(`‘${name}’의 내용이 파일 형식과 맞지 않아요.`);
  return { name, contentType, bytes, size: bytes.length };
}

export async function parseFeedback(form: FormData) {
  const mode = form.get("mode");
  if (mode !== "new" && mode !== "followup" && mode !== "answer") throw new FeedbackError("작성 방식을 확인해 주세요.");
  const requestId = feedbackId.safeParse(form.get("requestId"));
  const threadId = mode === "new" ? requestId : feedbackId.safeParse(form.get("threadId"));
  if (!requestId.success || !threadId.success) throw new FeedbackError("피드백 주소를 확인해 주세요.");
  const category = form.get("category") ?? "other";
  if (typeof category !== "string" || !Object.hasOwn(FEEDBACK_CATEGORIES, category)) throw new FeedbackError("주제를 골라 주세요.");
  const body = form.get("body");
  const title = form.get("title") ?? "";
  if (typeof body !== "string" || body.length > MAX_BODY || typeof title !== "string" || title.length > MAX_TITLE) {
    throw new FeedbackError("제목과 내용의 글자 수를 확인해 주세요.");
  }
  if (body.includes("\0") || title.includes("\0")) throw new FeedbackError("내용에 사용할 수 없는 문자가 있어요.");
  const files = form.getAll("files");
  if (!files.every((file): file is File => file instanceof File)) throw new FeedbackError("첨부파일을 다시 선택해 주세요.");
  const error = selectionError(files);
  if (error) throw new FeedbackError(error);
  if (!body.trim() && !files.length) throw new FeedbackError("내용을 입력하거나 파일을 첨부해 주세요.");
  const attachments = await Promise.all(files.map(async (file) => checkedFile(file, Buffer.from(await file.arrayBuffer()))));
  return {
    mode, threadId: threadId.data, requestId: requestId.data, category: category as FeedbackCategory,
    title: title.trim() || body.trim().split(/\r?\n/, 1)[0].slice(0, MAX_TITLE) || attachments[0]?.name.slice(0, MAX_TITLE) || "첨부 피드백",
    body: body.trim(), attachments,
  } as const;
}

export type FeedbackInput = Awaited<ReturnType<typeof parseFeedback>>;
