type ReplyLimits = { maxChars: number; maxSentences?: number };

/**
 * 제작자 프롬프트의 본문·답변·응답에 붙은 명시적 한국어 상한만 읽는다.
 * 인물 수·파일 설명·예시 사용자 발화·최소 분량은 출력 상한으로 취급하지 않는다.
 * 해석할 수 없는 자연어는 원래 프롬프트에 남기며, 별도 스키마나 토큰/과금 상한은 바꾸지 않는다.
 */
export function characterReplyLimits(prompt: string, targetChars: number): ReplyLimits | undefined {
  const chars: number[] = [];
  const sentences: number[] = [];
  for (const clause of prompt.split(/[\n.!?。]/)) {
    if (/^\s*(?:사용자|유저|user|예시)\s*[:：]/i.test(clause)) continue;
    const subject = clause.match(/(?:본문|답변|응답)(?:\s*\([^)]{0,60}\))?\s*(?:(?:[은는을를]|의\s*(?:분량|길이)|분량|길이|공백|포함|합계|총|최대|전체|[:：])\s*)*(?=\d)/);
    if (!subject) continue;
    const instruction = clause.slice(subject.index);
    for (const match of instruction.matchAll(/(?:(최대)\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*(글자|자|문장)\s*(이내|이하)?/g)) {
      if (!match[1] && !match[4]) continue;
      const after = instruction.slice(match.index + match[0].length);
      if (/^\s*(?:로|를|은|는)?\s*(?:제한하지|쓰지|요구하지|정하지|아니)/.test(after)) continue;
      const value = Number(match[2].replaceAll(",", ""));
      if (!Number.isSafeInteger(value) || value <= 0) continue;
      (match[3] === "문장" ? sentences : chars).push(value);
    }
  }
  const platformMax = Math.round((targetChars * 1.1) / 50) * 50;
  const maxChars = Math.min(platformMax, ...chars);
  const maxSentences = sentences.length ? Math.min(...sentences) : undefined;
  if (maxChars === platformMax && !maxSentences) return undefined;
  return { maxChars, maxSentences };
}
