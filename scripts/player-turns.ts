/**
 * pnpm exec tsx --conditions=react-server scripts/player-turns.ts 07 MODEL [--live]
 * 기본은 요청 조립만. before01 / 01 / 07 각각 48건, opening은 1,000자와 2,000자 2건.
 */
import { streamText } from "ai";
import { playerBubbles, playerCases, playerRequest } from "@/lib/ai/__fixtures__/player-turns";
import { isMockMode, languageModel, veniceOptions } from "@/lib/ai/provider";
import { replyMaxTokens } from "@/lib/ai/reply-budget";
import { parseAssistantText } from "@/lib/chat-format";

async function main() {
  const [version = "07", model, flag] = process.argv.slice(2);
  if (version !== "before01" && version !== "01" && version !== "07" && version !== "opening") throw Error("비교할 버전을 확인하세요.");
  if (flag && flag !== "--live" && flag !== "--mock") throw Error("옵션을 확인하세요.");
  const live = flag === "--live";
  if (live && (!model || isMockMode())) throw Error("실측에는 모델 ID와 VENICE_API_KEY가 필요합니다.");
  if (flag === "--mock" && !isMockMode()) throw Error("모의 실행 시 VENICE_API_KEY를 해제하세요.");
  const id = model || "gemini-4-carbon";
  const jobs = version === "opening" ? [1000, 2000].map((n) => ({
    ...playerCases[0], situation: "늦은 밤 기차역에 비가 내린다. ".repeat(200).slice(0, n - 1) + "끝",
  })) : playerCases;
  for (const c of jobs) {
    const request = playerRequest(c, id, version === "opening" ? "07" : version);
    const row = { version, model: id, mode: flag ?? "dry-run", ...c, inputChars: request.instructions.length + request.messages.reduce((n, m) => n + m.content.length, 0) };
    if (!flag) {
      console.log(JSON.stringify({ ...row, request }));
      continue;
    }
    const start = performance.now();
    const result = streamText({
      ...request, model: languageModel(id), allowSystemInMessages: true, maxRetries: 0, temperature: 0.9,
      maxOutputTokens: replyMaxTokens({ model: { id }, multiplier: 1, thinking: "none" }),
      providerOptions: veniceOptions({ model: { id } }),
    });
    let firstTextMs: number | null = null;
    let raw = "";
    for await (const chunk of result.textStream) {
      if (chunk) firstTextMs ??= Math.round(performance.now() - start);
      raw += chunk;
    }
    const { body } = parseAssistantText(raw, { names: { char: "서하", user: "민준" } });
    const usage = await result.usage;
    console.log(JSON.stringify({
      ...row, raw, body, bubbles: playerBubbles(body, c.storyMode), finish: await result.finishReason,
      inputTokens: live ? usage.inputTokens : null, firstTextMs, totalMs: Math.round(performance.now() - start),
      // 문맥상 재언급과 대필을 단순 문자열 일치로 판정하지 않는다. 원문과 화면을 따로 채점한다.
      review: { newSpeech: null, newAction: null, emotionOrThought: null, repeatedSpeech: null, wrongSpeaker: null, jointNarration: null },
    }));
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
