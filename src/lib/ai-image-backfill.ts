import { createHash } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { embedAiImageMetadata, hasAiImageMetadata, sniffImageFormat, type ImageFormat } from "@/lib/ai-image-metadata";

/*
 * 이미 저장된 AI 이미지 파일에 'AI 생성' 메타데이터를 넣는 보정. 실행은 scripts/ops/backfill-ai-image-metadata.ts가 한다.
 * 새로 만드는 이미지는 저장 직전에 넣지만(lib/images.ts), 그 전에 만든 gen/<사용자>/ 파일과 시드·견본 이미지에는 표시가 없다.
 * - 표시가 없는 파일만 받아 embedAiImageMetadata로 넣고 같은 키·같은 content-type으로 다시 올린다. 표시가 있는 파일은 건드리지 않아
 *   몇 번을 돌려도 결과가 같다.
 * - 올리기 전에 넣은 파일을 다시 풀어 원본과 픽셀이 같은지 확인한다. 넣을 수 없거나(모르는 형식·깨진 파일) 확인하지 못한 파일은
 *   그대로 두고 목록으로 남긴다.
 * - apply가 아니면 아무것도 쓰지 않고 대상만 센다. 쓸 때는 원본을 백업 폴더에 먼저 남긴다(restoreAiImageBackfill로 되돌린다).
 * 앱 코드는 이 파일을 쓰지 않는다(스크립트·테스트 전용이라 Node 모듈과 sharp를 쓴다).
 */

/** 보정에 쓰는 저장소 기능. 앱 저장소(lib/storage의 StorageDriver)와 로컬 폴더(directoryStore)가 함께 맞춘다 */
export type BackfillStore = {
  /** 폴더(…/로 끝남) 바로 아래 파일 키 */
  list(folder: string): Promise<string[]>;
  /** 폴더 바로 아래 하위 폴더(…/로 끝남) */
  folders(folder: string): Promise<string[]>;
  /** 없는 파일이면 null. content-type을 기록하지 않는 저장소는 null */
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string | null } | null>;
  put(key: string, bytes: Uint8Array, contentType: string): Promise<unknown>;
};

const CONTENT_TYPES: Record<ImageFormat, string> = {
  webp: "image/webp",
  png: "image/png",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** root 안의 경로만 돌려준다 (키에 ..가 섞여 폴더 밖을 가리키면 멈춘다) */
function inside(root: string, key: string) {
  const full = path.resolve(root, key);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error(`폴더 밖 경로입니다: ${key}`);
  return full;
}

/**
 * 로컬 폴더를 저장소처럼 다룬다 (public/seed 같은 깃 추적 파일용). 키는 root 기준 상대 경로이고 root 자신은 ""다.
 * 숨김 파일(.DS_Store 등)은 보지 않는다.
 */
export function directoryStore(root: string): BackfillStore {
  const base = path.resolve(root);
  const entries = async (folder: string) => (await readdir(inside(base, folder), { withFileTypes: true })).filter((e) => !e.name.startsWith("."));
  return {
    list: async (folder) => (await entries(folder)).filter((e) => e.isFile()).map((e) => `${folder}${e.name}`),
    folders: async (folder) => (await entries(folder)).filter((e) => e.isDirectory()).map((e) => `${folder}${e.name}/`),
    async get(key) {
      const bytes = await readFile(inside(base, key)).catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return null;
        throw err;
      });
      return bytes && { bytes: new Uint8Array(bytes), contentType: null };
    },
    put: (key, bytes) => writeFile(inside(base, key), bytes),
  };
}

/** 폴더 아래 모든 파일 키 (하위 폴더까지, 이름순) */
export async function walkFiles(store: BackfillStore, folder: string): Promise<string[]> {
  const [files, folders] = await Promise.all([store.list(folder), store.folders(folder)]);
  const keys = [...files];
  for (const sub of folders) keys.push(...(await walkFiles(store, sub)));
  return keys.sort();
}

/** 두 파일을 풀어 낸 그림(크기·채널·픽셀)이 같은지. 어느 한쪽이라도 풀지 못하면 false */
export async function samePixels(a: Uint8Array, b: Uint8Array) {
  const decode = (bytes: Uint8Array) => sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  try {
    const [x, y] = await Promise.all([decode(a), decode(b)]);
    return x.info.width === y.info.width && x.info.height === y.info.height && x.info.channels === y.info.channels && x.data.equals(y.data);
  } catch {
    return false;
  }
}

async function pool<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
      while (next < items.length) await run(items[next++]);
    }),
  );
}

// ── 원본 백업 ───────────────────────────────────────────────────────────

/** 백업 한 건: 원본은 files/<키>에, 이 줄은 manifest.jsonl에 남는다 */
export type BackupEntry = {
  key: string;
  /** 다시 올릴 때 쓴 content-type (되돌릴 때도 이 값으로 올린다) */
  contentType: string;
  /** 원본 크기(바이트)와 해시 */
  bytes: number;
  sha256: string;
  /** 메타데이터를 넣어 올린 파일의 해시 (되돌릴 때 그 뒤로 바뀌지 않았는지 본다) */
  markedSha256: string;
};

const BACKUP_MANIFEST = "manifest.jsonl";
const backupFile = (dir: string, key: string) => inside(path.join(path.resolve(dir), "files"), key);

/**
 * 원본을 남기는 백업 폴더. save가 끝나야 저장소 파일을 바꾸므로, 여기서 실패하면 그 파일은 그대로 남는다.
 * - 원본은 임시 파일에 다 쓴 뒤 이름을 바꿔 넣는다. 쓰다 멈춰도(디스크가 가득 참·강제 종료) 덜 쓰인 파일이 원본 자리에 남지 않는다.
 * - 같은 키의 백업이 이미 있으면 지금 파일과 내용이 같을 때만 그대로 쓴다. 다르면 덮어쓰지 않고 멈춘다
 *   (되돌릴 수 있는 원본 없이 저장소 파일을 바꾸지 않는다).
 */
export function backupTo(dir: string) {
  let queue = Promise.resolve();
  let partials = 0;
  return {
    dir: path.resolve(dir),
    async save(key: string, contentType: string, original: Uint8Array, marked: Uint8Array) {
      const file = backupFile(dir, key);
      const hash = sha256(original);
      await mkdir(path.dirname(file), { recursive: true });
      const existing = await readFile(file).catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return null;
        throw err;
      });
      if (existing) {
        if (sha256(existing) !== hash) throw new Error("백업 폴더에 이 파일의 다른 원본이 이미 있어요. 다른 --backup-dir을 지정하세요");
      } else {
        const partial = `${file}.${process.pid}-${partials++}.partial`;
        try {
          await writeFile(partial, original, { flag: "wx", flush: true });
          await rename(partial, file);
        } catch (err) {
          await rm(partial, { force: true }).catch(() => {});
          throw err;
        }
      }
      const entry: BackupEntry = { key, contentType, bytes: original.length, sha256: hash, markedSha256: sha256(marked) };
      // 여러 파일을 함께 처리해도 줄이 섞이지 않게 차례로 쓴다. 줄 앞에도 줄바꿈을 둬서, 쓰다 멈춘 앞줄이 있어도 이 줄에 붙지 않게 한다.
      const written = queue.then(() => appendFile(path.join(path.resolve(dir), BACKUP_MANIFEST), `\n${JSON.stringify(entry)}\n`));
      queue = written.catch(() => {});
      await written;
    },
  };
}

export type Backup = ReturnType<typeof backupTo>;

/**
 * 백업 폴더의 기록 (같은 키가 여러 번 있으면 처음 것 = 맨 처음 원본).
 * 쓰다 멈춘 줄은 건너뛴다. 기록을 다 쓴 뒤에야 저장소 파일을 바꾸므로, 줄이 온전하지 않은 파일은 저장소에서 바뀌지 않았다.
 */
export async function readBackup(dir: string): Promise<BackupEntry[]> {
  const text = await readFile(path.join(path.resolve(dir), BACKUP_MANIFEST), "utf8");
  const entries = new Map<string, BackupEntry>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let entry: BackupEntry;
    try {
      entry = JSON.parse(line) as BackupEntry;
    } catch {
      continue;
    }
    if (typeof entry?.key !== "string" || typeof entry.sha256 !== "string" || typeof entry.markedSha256 !== "string") continue;
    if (!entries.has(entry.key)) entries.set(entry.key, entry);
  }
  return [...entries.values()];
}

// ── 보정 ────────────────────────────────────────────────────────────────

export type BackfillResult =
  /** 이미 표시가 있다 */
  | { key: string; status: "already"; format: ImageFormat }
  /** 표시가 없어 넣을 대상이다 (apply면 넣어서 올렸다) */
  | { key: string; status: "target"; format: ImageFormat; bytesBefore: number; bytesAfter: number }
  /** 넣을 수 없어 그대로 뒀다 */
  | { key: string; status: "unmarkable"; reason: string }
  /** 목록을 읽은 뒤 지워진 파일 */
  | { key: string; status: "gone" }
  /** 읽기·백업·쓰기 오류 (파일은 그대로이거나, 쓰기까지 갔다면 백업에 원본이 있다) */
  | { key: string; status: "error"; reason: string };

export type BackfillOptions = {
  /** true여야 파일을 쓴다. 기본은 대상만 세는 미리보기 */
  apply?: boolean;
  /** 함께 처리하는 파일 수 (기본 4) */
  concurrency?: number;
  /** 쓰기 전에 원본을 남길 곳 (apply일 때만 쓴다) */
  backup?: Backup;
  onResult?: (result: BackfillResult, done: number, total: number) => void;
};

export type BackfillReport = {
  applied: boolean;
  /** 확인한 파일 수 */
  scanned: number;
  /** 이미 표시가 있던 파일 수 */
  already: number;
  /** 표시를 넣을(apply면 넣은) 파일 */
  targets: Extract<BackfillResult, { status: "target" }>[];
  /** 대상의 형식별 수 */
  byFormat: Partial<Record<ImageFormat, number>>;
  /** 넣을 수 없어 건너뛴 파일 */
  unmarkable: { key: string; reason: string }[];
  /** 훑는 사이 지워진 파일 수 */
  gone: number;
  errors: { key: string; reason: string }[];
};

async function backfillOne(store: BackfillStore, key: string, options: BackfillOptions): Promise<BackfillResult> {
  try {
    const file = await store.get(key);
    if (!file) return { key, status: "gone" };
    const format = sniffImageFormat(file.bytes);
    if (!format) return { key, status: "unmarkable", reason: "이미지 형식을 알 수 없어요" };
    if (hasAiImageMetadata(file.bytes)) return { key, status: "already", format };
    const marked = embedAiImageMetadata(file.bytes);
    if (!marked || !hasAiImageMetadata(marked)) return { key, status: "unmarkable", reason: `파일 구조를 읽지 못했어요 (${format}, ${file.bytes.length}바이트)` };
    if (!(await samePixels(file.bytes, marked))) return { key, status: "unmarkable", reason: `넣은 뒤 그림이 원본과 같은지 확인하지 못했어요 (${format})` };
    if (options.apply) {
      const contentType = file.contentType ?? CONTENT_TYPES[format];
      await options.backup?.save(key, contentType, file.bytes, marked);
      await store.put(key, marked, contentType);
    }
    return { key, status: "target", format, bytesBefore: file.bytes.length, bytesAfter: marked.length };
  } catch (err) {
    return { key, status: "error", reason: message(err) };
  }
}

/** 폴더 아래(하위 폴더까지) 파일 중 AI 생성 표시가 없는 것에 메타데이터를 넣는다. apply가 아니면 대상만 센다 */
export async function backfillAiImageMetadata(store: BackfillStore, folder: string, options: BackfillOptions = {}): Promise<BackfillReport> {
  const keys = await walkFiles(store, folder);
  const report: BackfillReport = { applied: Boolean(options.apply), scanned: keys.length, already: 0, targets: [], byFormat: {}, unmarkable: [], gone: 0, errors: [] };
  let done = 0;
  await pool(keys, options.concurrency ?? 4, async (key) => {
    const result = await backfillOne(store, key, options);
    if (result.status === "already") report.already++;
    else if (result.status === "gone") report.gone++;
    else if (result.status === "target") {
      report.targets.push(result);
      report.byFormat[result.format] = (report.byFormat[result.format] ?? 0) + 1;
    } else if (result.status === "unmarkable") report.unmarkable.push({ key, reason: result.reason });
    else report.errors.push({ key, reason: result.reason });
    options.onResult?.(result, ++done, keys.length);
  });
  // 함께 처리해 끝난 순서가 섞이므로 키 순서로 맞춘다.
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  report.targets.sort(byKey);
  report.unmarkable.sort(byKey);
  report.errors.sort(byKey);
  return report;
}

// ── 되돌리기 ────────────────────────────────────────────────────────────

export type RestoreReport = {
  applied: boolean;
  /** 원본으로 되돌릴(apply면 되돌린) 파일 */
  restored: string[];
  /** 지금도 원본 그대로인 파일 */
  unchanged: string[];
  /** 되돌리지 않은 파일: 그사이 지워졌거나(다시 만들지 않는다) 보정 뒤 내용이 또 바뀐 파일 */
  skipped: { key: string; reason: string }[];
  errors: { key: string; reason: string }[];
};

/** 백업 폴더의 원본을 같은 키에 다시 올린다. 보정이 올린 파일 그대로일 때만 되돌리고, apply가 아니면 대상만 센다 */
export async function restoreAiImageBackfill(store: BackfillStore, dir: string, options: { apply?: boolean; concurrency?: number } = {}): Promise<RestoreReport> {
  const entries = await readBackup(dir);
  const report: RestoreReport = { applied: Boolean(options.apply), restored: [], unchanged: [], skipped: [], errors: [] };
  await pool(entries, options.concurrency ?? 4, async (entry) => {
    try {
      const current = await store.get(entry.key);
      if (!current) {
        report.skipped.push({ key: entry.key, reason: "지금은 없는 파일이에요 (보정 뒤 지워짐)" });
        return;
      }
      const hash = sha256(current.bytes);
      if (hash === entry.sha256) {
        report.unchanged.push(entry.key);
        return;
      }
      if (hash !== entry.markedSha256) {
        report.skipped.push({ key: entry.key, reason: "보정 뒤 내용이 바뀐 파일이에요" });
        return;
      }
      const original = new Uint8Array(await readFile(backupFile(dir, entry.key)));
      if (sha256(original) !== entry.sha256) throw new Error("백업한 원본이 기록과 달라요");
      if (options.apply) await store.put(entry.key, original, entry.contentType);
      report.restored.push(entry.key);
    } catch (err) {
      report.errors.push({ key: entry.key, reason: message(err) });
    }
  });
  const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
  report.restored.sort();
  report.unchanged.sort();
  report.skipped.sort(byKey);
  report.errors.sort(byKey);
  return report;
}
