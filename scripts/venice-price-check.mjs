/**
 * Venice 공개 단가가 기준일과 달라졌는지 본다. 읽기만 하고 키·DB를 쓰지 않는다.
 *   node scripts/venice-price-check.mjs            기준 모델만
 *   node scripts/venice-price-check.mjs 모델ID     다른 모델도 지금 단가를 본다
 * 볼 날: 2027-01-01(Gemini 3.8 Flash 공식 단가 2배), 2027-01-12(Gemini 4 캐시 저장 요금 시작).
 * 바뀐 것이 있으면 종료 코드 2, 없으면 0, 확인하지 못했으면 1이다.
 */
const SOURCE = "https://api.venice.ai/api/v1/models?type=text";
const BASE_DATE = "2026-12-22";
/** 100만 토큰당 USD: 입력, 캐시 읽기, 캐시 쓰기(없으면 null), 출력 */
const BASE = {
  "gemini-3-8-flash": [0.9375, 0.09375, null, 4.6875],
  "gemini-4-carbon": [5, 0.25, null, 25],
  "gemini-helium": [1.875, 0.09375, null, 9.375],
  "gemini-4-hydrogen": [1.875, 0.09375, null, 9.375],
  "claude-opus-5-5": [4, 0.2, 5, 20],
  "claude-sonnet-5-5": [2, 0.1, 2.5, 10],
  "openai-gpt-6-luna": [0.1, 0.01, 0.125, 0.5],
  "openai-gpt-61-terra": [1, 0.05, 1.25, 5],
  "openai-gpt-6-sol": [2, 0.2, 2.5, 10],
};
const LABELS = ["입력", "캐시 읽기", "캐시 쓰기", "출력"];

const show = (v) => (v === null ? "없음" : `$${v}`);

/** 기준과 다른 항목을 글로 적는다 */
function differences(base, price) {
  return LABELS.flatMap((label, i) => {
    if (price[i] === base[i]) return [];
    const ratio = price[i] && base[i] ? ` (${Number((price[i] / base[i]).toFixed(2))}배)` : "";
    return [`${label} ${show(base[i])} → ${show(price[i])}${ratio}`];
  });
}

async function main() {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Venice 모델 목록 응답 ${res.status}`);
  const { data } = await res.json();
  if (!Array.isArray(data) || !data.length) throw new Error("Venice 모델 목록이 비어 있습니다");
  const specs = new Map(data.map((m) => [m.id, m.model_spec ?? {}]));
  const priceOf = (id) => {
    const p = specs.get(id)?.pricing;
    return p ? [p.input, p.cache_input, p.cache_write, p.output].map((v) => v?.usd ?? null) : null;
  };

  const checkedAt = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  console.log(`Venice 단가 확인 ${checkedAt} (기준 ${BASE_DATE}, 100만 토큰당)`);
  let changed = 0;
  for (const [id, base] of Object.entries(BASE)) {
    const price = priceOf(id);
    const notes = price ? differences(base, price) : ["목록에서 사라짐"];
    if (specs.get(id)?.offline) notes.push("지금 꺼져 있음");
    if (notes.length) changed++;
    console.log(`${notes.length ? "!" : " "} ${id.padEnd(20)} ${notes.length ? notes.join(", ") : `그대로 (${price.map(show).join(" / ")})`}`);
  }
  for (const id of process.argv.slice(2)) {
    if (id in BASE) continue;
    const price = priceOf(id);
    console.log(`  ${id.padEnd(20)} ${price ? price.map((v, i) => `${LABELS[i]} ${show(v)}`).join(", ") : "목록에 없음"}`);
  }
  // 기준 밖의 Gemini에도 저장 요금이 붙었는지 함께 본다.
  const charged = [...specs.keys()].filter((id) => id.startsWith("gemini-") && priceOf(id)?.[2]);
  console.log(`캐시 쓰기 요금이 있는 Gemini: ${charged.length ? charged.join(", ") : "없음"}`);
  console.log(changed ? `바뀐 모델 ${changed}개. 판매가와 켜 둔 모델을 다시 계산해 주세요.` : "바뀐 단가가 없습니다.");
  process.exitCode = changed ? 2 : 0;
}

main().catch((err) => {
  console.error("단가를 확인하지 못했습니다:", err.message);
  process.exitCode = 1;
});
