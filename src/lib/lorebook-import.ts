import { parse } from "csv-parse/browser/esm/sync";
import { importedLorebookSchema, type ImportedLorebook } from "@/lib/validation/character";

export const IMPORT_FILE_BYTES = 1024 * 1024;
type Preview = { books: ImportedLorebook[]; errors: string[] };

const columns = [
  ["제목", "title"],
  ["키워드", "keywords"],
  ["본문", "내용", "content"],
];

/** 표 안에서 따옴표로 감싼 탭이나 본문 줄바꿈은 구분자가 아니다. */
function tableDelimiter(text: string) {
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === "\t") return "\t";
    else if (!quoted && (char === "\n" || char === "\r")) break;
  }
  return ",";
}

function readTable(text: string): unknown[] {
  const rows: string[][] = parse(text, {
    delimiter: tableDelimiter(text), bom: true, skip_empty_lines: true, relax_column_count: true,
  });
  if (!rows.length) return [];
  const header = rows[0].map(value => value.trim().toLowerCase());
  const positions = columns.map(names => header.findIndex(value => names.includes(value)));
  const hasHeader = positions.every(index => index >= 0);
  if ((hasHeader && header.length !== columns.length) || (!hasHeader && positions.filter(index => index >= 0).length >= 2)) {
    throw new Error("표의 첫 행에는 제목, 키워드, 본문 세 열을 하나씩 넣어 주세요.");
  }
  const [title, keywords, content] = hasHeader ? positions : [0, 1, 2];
  return (hasHeader ? rows.slice(1) : rows).map((row, index) => {
    if (row.length !== (hasHeader ? header.length : columns.length)) {
      return { invalidColumns: index + 1 };
    }
    return { title: row[title], keywords: row[keywords].split(/[,|]/).map(k => k.trim()).filter(Boolean), content: row[content] };
  });
}

function readJson(text: string): unknown[] {
  const data = JSON.parse(text);
  const entries: unknown = Array.isArray(data) ? data : data?.character?.keywordBooks ?? data?.keywordBooks;
  if (!Array.isArray(entries)) throw new Error("로어북 배열 또는 아른에서 내보낸 캐릭터 JSON을 선택해 주세요.");
  return entries;
}

type ImportRow = {
  status: "가져올 수 있음" | "중복" | "길이 초과" | "확인 필요";
  title: string;
  reason?: string;
  book?: ImportedLorebook;
};

export function reviewLorebooks(text: string, existing: readonly { title: string }[] = []): { rows: ImportRow[]; errors: string[] } {
  const input = text.replace(/^\uFEFF/, "").trim();
  if (!input) return { rows: [], errors: [] };
  if (input.length > IMPORT_FILE_BYTES) return { rows: [], errors: ["가져올 내용이 너무 커요. 1MB 이하로 나눠 주세요."] };
  let rows: unknown[];
  try {
    const json = /^(?:\{\s*["}]|\[\s*(?:\{|\]))/.test(input);
    rows = json ? readJson(input) : readTable(input);
  } catch (error) {
    const message = error instanceof SyntaxError ? "JSON 형식을 확인해 주세요." :
      error instanceof Error && !("code" in error) ? error.message : "표 형식을 확인해 주세요. 셀 안의 큰따옴표는 두 번 적어 주세요.";
    return { rows: [], errors: [message] };
  }
  if (!rows.length) return { rows: [], errors: ["가져올 항목이 없어요."] };
  if (rows.length > 1000) return { rows: [], errors: ["한 번에 검토할 항목을 1,000개 이하로 나눠 주세요."] };
  const seen = new Set(existing.map(b => b.title.trim().toLowerCase()));
  const reviewed = rows.map((row, i): ImportRow => {
    const title = typeof row === "object" && row && "title" in row && typeof row.title === "string" ? row.title : `${i + 1}번째 항목`;
    if (row && typeof row === "object") {
      if ("invalidColumns" in row) return { title, status: "확인 필요", reason: "제목·키워드·본문 세 열을 확인해 주세요. 셀 안의 쉼표나 줄바꿈은 큰따옴표로 감싸 주세요." };
      const unknown = Object.keys(row).filter(key => !["id", "title", "keywords", "content"].includes(key));
      if (unknown.length) return { title, status: "확인 필요", reason: `지원하지 않는 필드가 있어요 · ${unknown.join(", ")}` };
    }
    const result = importedLorebookSchema.safeParse(row);
    if (!result.success) {
      const reason = result.error.issues.map(issue => issue.code === "invalid_type" ? "제목과 본문은 글, 키워드는 목록으로 입력해 주세요" : issue.message).join(" / ");
      return { title, status: result.error.issues.some(x => x.code === "too_big" && x.origin === "string") ? "길이 초과" : "확인 필요", reason };
    }
    const key = result.data.title.toLowerCase();
    const duplicate = seen.has(key);
    seen.add(key);
    return { title, status: duplicate ? "중복" : "가져올 수 있음", book: result.data };
  });
  return { rows: reviewed, errors: [] };
}

export function previewLorebookImport(text: string, remaining: number): Preview {
  const { rows, errors } = reviewLorebooks(text);
  if (rows.length > remaining) return { books: [], errors: [`가져올 항목은 ${rows.length}개이고 남은 자리는 ${remaining}개예요.`] };
  const books: ImportedLorebook[] = [];
  rows.forEach((row, i) => {
    if (row.book) books.push(row.book);
    else errors.push(`${i + 1}번째 항목 · ${row.reason}`);
  });
  return { books, errors };
}
