import "server-only";
import { createUIMessageStream, streamText, toUIMessageStream, type LanguageModel, type ModelMessage } from "ai";
import { getBalance, type Executor } from "@/lib/points";
import {
  FAILED_MESSAGE,
  GENERATION_TIMEOUT_MS,
  trackGeneration,
  type ChatStreamChunk,
  type ChatStreamMessage,
} from "./generation";
import { finishGeneration, type ChatCharge, type PrepaidReply } from "./charge-recovery";
import type { GenerationInfo, ReplyReceipt } from "./generation-types";

type StreamTextOptions = Parameters<typeof streamText>[0];
type EndEvent = Parameters<NonNullable<StreamTextOptions["onEnd"]>>[0];

export type GenerationOutcome = {
  status: "done" | "stopped" | "failed";
  /** 저장한 답변 본문 (저장하지 않았으면 빈 문자열) */
  text: string;
  saved: boolean;
  refunded: boolean;
  /** 실패 처리 커밋 후 실제 잔액. 결제 환불로 보류된 몫은 포함하지 않는다. */
  refundBalance?: number;
  /** 원가 기록용 사유: empty(빈 답변) · stopped · timeout · save_failed · error */
  note: "" | "empty" | "stopped" | "timeout" | "save_failed" | "error";
  /** 정상 종료 이벤트 (사용량·원가 기록용) */
  event?: EndEvent;
  error?: unknown;
  /** 저장하며 정산한 차감 내역 (save가 돌려준 값) */
  receipt?: ReplyReceipt;
};

/** 저장할 답변이 어떻게 끝났는지 (차감 정산용) */
export type SaveEnd = {
  status: "done" | "stopped";
  /** 출력 상한(finishReason length)이나 제한 시간에 잘렸다. 사용자가 멈춘 것은 잘림이 아니다 */
  truncated: boolean;
  /**
   * 모델이 알려 준 출력 사용량 (정상 종료일 때만 있다). outputTokens는 추론을 포함한 전체 출력, reasoningTokens는 그중 추론이다.
   * 멈추거나 제한 시간에 끊긴 답변은 사용량을 받지 못해 없다 (정산이 본문 글자 수로 추정한다).
   */
  usage?: { outputTokens: number; reasoningTokens: number };
};

/** 정상 종료 이벤트의 출력 사용량. 공급사가 출력 토큰을 알려 주지 않았으면 없다 */
function outputUsage(event: EndEvent | undefined): SaveEnd["usage"] {
  const usage = event?.totalUsage;
  if (typeof usage?.outputTokens !== "number") return undefined;
  return { outputTokens: usage.outputTokens, reasoningTokens: usage.outputTokenDetails?.reasoningTokens ?? 0 };
}

/**
 * 답변 하나를 생성한다. 클라이언트 연결과 따로 끝까지 돌고(연결이 끊겨도 저장), 본문을 주기적으로 저장해 이어보기를 돕는다.
 * - 끝나면 답변을 저장(save)하고 생성 기록을 '끝남'으로 바꾼다. 빈 답변·오류는 저장하지 않고 돌려준다.
 * - 사용자가 중단을 누르거나 제한 시간이 지나면 모델 호출을 멈춘다. 본문이 나왔으면 받은 부분까지 저장하고 차감은 유지,
 *   본문이 나오기 전이면 돌려준다. 저장(save)은 어떻게 끝났는지(잘림 여부·모델 출력 사용량)를 받아 답변 뒤 차감을 정산하고 그 내역을 돌려준다.
 * - 결과는 정확히 한 번 정리된다 (오류 뒤 onEnd가 다시 불려도 두 번 저장·환불하지 않는다).
 * 스트림은 data-generation → start → head → 본문 → data-end → finish 순서다. 실패면 data-end·finish 대신 error를 보낸다.
 */
export function runGeneration(opts: {
  generation: GenerationInfo;
  charge: ChatCharge;
  call: {
    model: LanguageModel;
    instructions: string;
    messages: ModelMessage[];
    /** 턴 문맥을 따로 보내는 모델(GPT)에 서버가 만든 system 메시지를 넣을 때 */
    allowSystemInMessages?: boolean;
    temperature?: number;
    maxOutputTokens?: number;
    providerOptions?: StreamTextOptions["providerOptions"];
  };
  /** 이번 생성과 함께 저장한 사용자 메시지. 끝 이벤트에도 실어 시작 이벤트를 놓친 화면이 질문을 받게 한다 */
  userMessageId?: string;
  /** start 뒤에 먼저 보낼 data 파트 (잔액 등) */
  head?: ChatStreamChunk[];
  save: (tx: Executor, text: string, end: SaveEnd, prepaid: PrepaidReply) => Promise<ReplyReceipt | void>;
  timeoutMs?: number;
  flushMs?: number;
}): { stream: ReadableStream<ChatStreamChunk>; done: Promise<GenerationOutcome> } {
  const { generation, charge } = opts;
  const endEvent = opts.userMessageId ? { userMessageId: opts.userMessageId } : undefined;
  const controller = new AbortController();
  let abortReason: "stop" | "timeout" = "stop";
  const abort = (reason: "stop" | "timeout") => {
    if (controller.signal.aborted) return;
    abortReason = reason;
    controller.abort(reason);
  };
  const timer = setTimeout(() => abort("timeout"), opts.timeoutMs ?? GENERATION_TIMEOUT_MS);
  const tracker = trackGeneration(charge, { onStopRequested: () => abort("stop"), intervalMs: opts.flushMs });

  const fail = async (status: "failed" | "stopped", text: string) => {
    try {
      const result = await finishGeneration(charge, { status, text }, undefined, endEvent);
      return result?.refundBalance;
    } catch (err) {
      // 트랜잭션과 함께 예약도 원복된다. 다음 만료 정리에서 다시 시도한다.
      console.error("[chat] 생성 실패 처리를 마치지 못했어요", err);
      return undefined;
    }
  };

  let resolveDone!: (outcome: GenerationOutcome) => void;
  const done = new Promise<GenerationOutcome>((resolve) => (resolveDone = resolve));
  let settling: Promise<GenerationOutcome> | null = null;

  /** 결과를 한 번만 정리한다: 저장하거나 돌려주고 생성 기록을 끝 상태로 바꾼다. */
  const settle = (status: GenerationOutcome["status"], raw: string, extra: Pick<GenerationOutcome, "event" | "error"> = {}) =>
    (settling ??= (async (): Promise<GenerationOutcome> => {
      clearTimeout(timer);
      await tracker.close();
      const text = raw.trim();
      const stoppedNote = status === "stopped" ? (abortReason === "timeout" ? "timeout" : "stopped") : null;
      if (status === "failed" || !text) {
        // 오류·빈 답변·본문 전에 멈춤: 저장하지 않고 돌려준다.
        const final = status === "stopped" ? "stopped" : "failed";
        const refundBalance = await fail(final, text);
        return { ...extra, status: final, text: "", saved: false, refunded: refundBalance !== undefined, refundBalance, note: stoppedNote ?? (status === "failed" ? "error" : "empty") };
      }
      try {
        const usage = outputUsage(extra.event);
        const end: SaveEnd = {
          status,
          truncated: stoppedNote === "timeout" || extra.event?.finishReason === "length",
          ...(usage ? { usage } : {}),
        };
        const layout = generation.layout && (status === "stopped" || end.truncated) ? { ...generation.layout, incomplete: true } : generation.layout;
        const result = await finishGeneration(charge, { status, text, layout },
          (tx, prepaid) => opts.save(tx, text, end, prepaid), endEvent);
        if (result) {
          const { receipt, refunded } = result;
          return { ...extra, ...(receipt && { receipt }), status, text, saved: true, refunded, note: stoppedNote ?? "" };
        }
        console.error("[chat] 이미 정리된 생성이라 답변을 저장하지 않았어요", generation.id);
      } catch (err) {
        console.error("[chat] persist failed", err);
      }
      // 실패·방 삭제·커밋 응답 유실도 예약이 남아 있을 때만 사용 취소한다.
      const refundBalance = await fail("failed", text);
      return { ...extra, status: "failed", text: "", saved: false, refunded: refundBalance !== undefined, refundBalance, note: "save_failed" };
    })().then((outcome) => {
      resolveDone(outcome);
      return outcome;
    }));

  const result = streamText({
    ...opts.call,
    abortSignal: controller.signal,
    onChunk: ({ chunk }) => {
      if (chunk.type === "text-delta") tracker.append(chunk.text);
    },
    onEnd: async (event) => {
      // 스트림 중간 오류면 onError가 먼저 정리했다.
      if ((event as { finishReason?: string }).finishReason === "error") await settle("failed", tracker.text);
      else await settle("done", event.text, { event });
    },
    onError: async ({ error }) => {
      console.error("[chat] stream error", error instanceof Error ? error.name : "error");
      await settle("failed", tracker.text, { error });
    },
    onAbort: async () => {
      await settle("stopped", tracker.text);
    },
  });
  // 클라이언트 연결이 끊겨도 끝까지 생성·저장한다.
  result.consumeStream();

  const stream = createUIMessageStream<ChatStreamMessage>({
    execute: async ({ writer }) => {
      writer.write({ type: "data-generation", data: generation, transient: true });
      writer.write({ type: "start", messageId: generation.messageId });
      for (const chunk of opts.head ?? []) writer.write(chunk);
      // 모델 스트림을 직접 읽어 옮긴 뒤 결과를 보낸다 (순서 보장). 클라이언트가 끊어도 끝까지 읽는다 (쓰기는 무시된다).
      const reader = toUIMessageStream({
        stream: result.stream,
        sendStart: false,
        sendFinish: false,
        onError: () => FAILED_MESSAGE,
      }).getReader();
      for (;;) {
        const { done: finished, value } = await reader.read();
        if (finished) break;
        // 오류를 먼저 보내면 화면이 읽기를 멈춘다. 사용 취소가 끝난 뒤 잔액과 오류를 순서대로 보낸다.
        if (value.type !== "error") writer.write(value as ChatStreamChunk);
      }
      const outcome = await done;
      // 만료 정리가 이 서버보다 먼저 끝난 경우에도 지갑의 현재 값을 표시한다. 잔액으로 환불 여부를 추정하지 않는다.
      const balance = outcome.refundBalance ?? (!outcome.saved && charge.chargeId ? await getBalance(charge.userId).catch(() => undefined) : undefined);
      if (balance !== undefined) writer.write({ type: "data-balance", data: balance, transient: true });
      if (outcome.status === "failed" && outcome.note !== "empty") {
        writer.write({ type: "error", errorText: FAILED_MESSAGE });
        return;
      }
      writer.write({
        type: "data-end",
        data: { status: outcome.status, refunded: outcome.refunded, ...(outcome.receipt ? { receipt: outcome.receipt } : {}) },
        transient: true,
      });
      writer.write({ type: "finish" });
    },
    onError: (error) => {
      console.error("[chat]", error instanceof Error ? error.name : "error");
      void settle("failed", tracker.text, { error });
      return FAILED_MESSAGE;
    },
  });

  return { stream, done };
}
