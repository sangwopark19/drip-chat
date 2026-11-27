import { parse } from "csv-parse/browser/esm/sync";
import { importedLorebookSchema, type ImportedLorebook } from "@/lib/validation/character";

export const IMPORT_FILE_BYTES = 1024 * 1024;
type Preview = { books: ImportedLorebook[]; errors: string[] };

const columns = [
  ["제목", "title"],
  ["키워드", "keywords"],
  ["본문", "내용", "content"],
];

function readTable(text: string): unknown[] {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const rows: string[][] = parse(text, {
    delimiter: firstLine.includes("\t") ? "\t" : ",", bom: true, skip_empty_lines: true, relax_column_count: true,
  });
  if (!rows.length) return [];
  const header = rows[0].map(value => value.trim().toLowerCase());
  const positions = columns.map(names => header.findIndex(value => names.includes(value)));
  const hasHeader = positions.every(index => index >= 0);
  const [title, keywords, content] = hasHeader ? positions : [0, 1, 2];
  return (hasHeader ? rows.slice(1) : rows).map((row, index) => {
    if (row.length !== (hasHeader ? header.length : columns.length)) {
      throw new Error(`${index + 1}번째 항목의 열 수를 확인해 주세요. CSV 셀 안의 쉼표나 줄바꿈은 큰따옴표로 감싸 주세요.`);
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

export function previewLorebookImport(text: string, remaining: number): Preview {
  const input = text.replace(/^\uFEFF/, "").trim();
  if (!input) return { books: [], errors: [] };
  if (input.length > IMPORT_FILE_BYTES) return { books: [], errors: ["가져올 내용이 너무 커요. 1MB 이하로 나눠 주세요."] };
  let rows: unknown[];
  try {
    rows = /^[{\[]/.test(input) ? readJson(input) : readTable(input);
  } catch (error) {
    const message = error instanceof SyntaxError ? "JSON 형식을 확인해 주세요." :
      error instanceof Error && /[가-힣]/.test(error.message) ? error.message : "표 형식을 확인해 주세요. 셀 안의 큰따옴표는 두 번 적어 주세요.";
    return { books: [], errors: [message] };
  }
  const books: ImportedLorebook[] = [];
  const errors: string[] = [];
  if (!rows.length) errors.push("가져올 항목이 없어요.");
  if (rows.length > remaining) return { books, errors: [`가져올 항목은 ${rows.length}개이고 남은 자리는 ${remaining}개예요.`] };
  rows.forEach((row, index) => {
    const result = importedLorebookSchema.safeParse(row);
    if (result.success) books.push(result.data);
    else errors.push(`${index + 1}번째 항목 · ${result.error.issues.map(issue => issue.message).join(" / ")}`);
  });
  return { books, errors };
}
