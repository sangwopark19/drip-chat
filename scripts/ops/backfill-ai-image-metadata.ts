import "../env";
import path from "node:path";
import {
  backfillAiImageMetadata,
  backupTo,
  directoryStore,
  restoreAiImageBackfill,
  type BackfillReport,
  type BackfillStore,
  type RestoreReport,
} from "../../src/lib/ai-image-backfill";
import { localRoot, storage } from "../../src/lib/storage";

/**
 * 이미 저장된 AI 이미지 파일에 'AI 생성' 메타데이터(XMP, IPTC trainedAlgorithmicMedia)를 넣는 일회성 보정.
 * 새로 만드는 이미지는 저장할 때 넣지만(src/lib/images.ts), 그 전에 만든 gen/<사용자>/ 파일과 시드·견본 이미지에는 표시가 없다
 * (인공지능기본법 제31조제2항, 정리는 docs/ARCHITECTURE.md 'AI 생성 표시'). 그림은 다시 인코딩하지 않아 픽셀이 그대로다.
 *
 *   저장소의 gen/ (STORAGE_DRIVER가 가리키는 곳)
 *     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts                     미리보기: 대상 수·형식별 수·넣을 수 없는 파일
 *     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --apply            실제로 넣는다 (로컬 저장소)
 *     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --apply --remote   원격 저장소(Supabase·S3)에 넣는다
 *   로컬 폴더 (public/seed 같은 깃 추적 파일. 원본은 깃에 있어 따로 백업하지 않는다)
 *     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --dir public/seed [--dir …] [--apply]
 *   되돌리기 (백업 폴더의 원본을 같은 키에 다시 올린다. --apply가 없으면 미리보기)
 *     pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --restore <백업 폴더> [--apply] [--remote]
 *
 *   --prefix gen/<사용자>/   그 폴더만 본다 (gen/ 아래만. u/는 올린 사람이 만든 방법을 알 수 없어 넣지 않는다)
 *   --backup-dir <폴더>      원본을 남길 곳 (기본 .data/ai-image-backfill/<실행 시각>/). files/<키>에 원본, manifest.jsonl에 기록
 *                           원본을 다 남긴 뒤에야 저장소 파일을 바꾼다. 그 폴더에 같은 키의 다른 원본이 이미 있으면 그 파일은 바꾸지 않고 오류로 남긴다
 *   --concurrency <수>       함께 처리하는 파일 수 (기본 4)
 *
 * 표시가 이미 있는 파일은 건드리지 않아 몇 번을 돌려도 결과가 같다. 넣을 수 없는 파일(모르는 형식·깨진 파일·넣은 뒤 픽셀을 확인하지 못한
 * 파일)은 그대로 두고 목록으로 보여 준다. 운영 저장소에 --apply 하는 것은 운영 변경이라 사용자 승인을 받고 한다(docs/DEPLOYMENT.md).
 */

type Args = { apply: boolean; remote: boolean; dirs: string[]; restore: string | null; prefix: string; backupDir: string | null; concurrency: number };

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, remote: false, dirs: [], restore: null, prefix: "gen/", backupDir: null, concurrency: 4 };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const next = argv[++i];
      if (!next || next.startsWith("--")) throw new Error(`${flag} 뒤에 값이 필요합니다`);
      return next;
    };
    if (flag === "--apply") args.apply = true;
    else if (flag === "--remote") args.remote = true;
    else if (flag === "--dir") args.dirs.push(value());
    else if (flag === "--restore") args.restore = value();
    else if (flag === "--prefix") args.prefix = value();
    else if (flag === "--backup-dir") args.backupDir = value();
    else if (flag === "--concurrency") args.concurrency = Number(value());
    else throw new Error(`모르는 옵션입니다: ${flag}`);
  }
  if (!/^gen\/(?:[^/]+\/)*$/.test(args.prefix)) throw new Error("--prefix는 gen/ 또는 gen/<사용자>/ 꼴이어야 합니다");
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1 || args.concurrency > 16) throw new Error("--concurrency는 1~16입니다");
  if (args.dirs.length && args.restore) throw new Error("--dir과 --restore는 함께 쓸 수 없습니다");
  return args;
}

/** 지금 설정이 가리키는 저장소 (실행 전에 어디를 바꾸는지 보여 준다) */
function storageTarget() {
  const name = process.env.STORAGE_DRIVER === "s3" ? "s3" : process.env.STORAGE_DRIVER === "supabase" ? "supabase" : "local";
  if (name === "supabase") return { name, remote: true, where: `${process.env.SUPABASE_URL ?? "(SUPABASE_URL 없음)"} · 버킷 ${process.env.SUPABASE_STORAGE_BUCKET ?? "uploads"}` };
  if (name === "s3") return { name, remote: true, where: `${process.env.S3_ENDPOINT || "AWS S3"} · 버킷 ${process.env.S3_BUCKET ?? "(S3_BUCKET 없음)"}` };
  return { name, remote: false, where: localRoot() };
}

const count = (n: number) => n.toLocaleString("ko-KR");

function printReport(report: BackfillReport) {
  const formats = Object.entries(report.byFormat)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([format, n]) => `${format} ${count(n)}`)
    .join(" · ");
  const grown = report.targets.reduce((sum, t) => sum + (t.bytesAfter - t.bytesBefore), 0);
  console.log(`  확인한 파일       ${count(report.scanned)}`);
  console.log(`  이미 표시 있음    ${count(report.already)}`);
  console.log(`  ${report.applied ? "표시를 넣은 파일 " : "표시를 넣을 대상 "} ${count(report.targets.length)}${formats ? ` (${formats})` : ""}${grown ? ` · 늘어나는 크기 ${count(grown)}바이트` : ""}`);
  console.log(`  넣을 수 없음      ${count(report.unmarkable.length)}`);
  for (const u of report.unmarkable) console.log(`    - ${u.key}: ${u.reason}`);
  if (report.gone) console.log(`  훑는 사이 지워짐  ${count(report.gone)}`);
  console.log(`  오류              ${count(report.errors.length)}`);
  for (const e of report.errors) console.log(`    - ${e.key}: ${e.reason}`);
}

function printRestore(report: RestoreReport) {
  console.log(`  ${report.applied ? "원본으로 되돌린 파일" : "원본으로 되돌릴 대상"}  ${count(report.restored.length)}`);
  console.log(`  이미 원본 그대로      ${count(report.unchanged.length)}`);
  console.log(`  되돌리지 않음         ${count(report.skipped.length)}`);
  for (const s of report.skipped) console.log(`    - ${s.key}: ${s.reason}`);
  console.log(`  오류                  ${count(report.errors.length)}`);
  for (const e of report.errors) console.log(`    - ${e.key}: ${e.reason}`);
}

/** 100개마다 진행 상황을 한 줄로 알린다 */
const progress = (label: string) => (_: unknown, done: number, total: number) => {
  if (done % 100 === 0 && done < total) console.log(`[보정] ${label} ${count(done)}/${count(total)}`);
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.apply ? "실행" : "미리보기(파일을 바꾸지 않습니다. 실제로 하려면 --apply)";
  let failed = false;

  if (args.dirs.length) {
    // 로컬 폴더: 깃이 원본을 갖고 있어 --backup-dir을 줬을 때만 따로 남긴다.
    for (const dir of args.dirs) {
      const root = path.resolve(dir);
      console.log(`[보정] 로컬 폴더 ${root} · ${mode}`);
      const backup = args.apply && args.backupDir ? backupTo(path.join(args.backupDir, path.basename(root))) : undefined;
      const report = await backfillAiImageMetadata(directoryStore(root), "", { apply: args.apply, concurrency: args.concurrency, backup, onResult: progress(dir) });
      printReport(report);
      if (backup) console.log(`  원본 백업         ${backup.dir}`);
      failed ||= report.errors.length > 0;
    }
  } else {
    const target = storageTarget();
    console.log(`[보정] 저장소 ${target.name} (${target.where}) · ${mode}`);
    if (args.apply && target.remote && !args.remote) {
      throw new Error("원격 저장소를 바꾸려면 --remote를 함께 주세요. 운영 저장소는 사용자 승인을 받고 실행합니다 (docs/DEPLOYMENT.md)");
    }
    const store: BackfillStore = storage();
    if (args.restore) {
      console.log(`[보정] 되돌리기: 백업 폴더 ${path.resolve(args.restore)}`);
      const report = await restoreAiImageBackfill(store, args.restore, { apply: args.apply, concurrency: args.concurrency });
      printRestore(report);
      failed ||= report.errors.length > 0;
    } else {
      const backupDir = args.backupDir ?? path.join(".data", "ai-image-backfill", new Date().toISOString().replace(/[:.]/g, "-"));
      const backup = args.apply ? backupTo(backupDir) : undefined;
      if (backup) console.log(`[보정] 원본 백업 폴더 ${backup.dir}`);
      const report = await backfillAiImageMetadata(store, args.prefix, { apply: args.apply, concurrency: args.concurrency, backup, onResult: progress(args.prefix) });
      printReport(report);
      if (backup && report.targets.length) {
        console.log(`[보정] 되돌리려면: pnpm tsx --conditions=react-server scripts/ops/backfill-ai-image-metadata.ts --restore "${backup.dir}" --apply${target.remote ? " --remote" : ""}`);
      }
      failed ||= report.errors.length > 0;
    }
  }
  if (failed) {
    console.error("[보정] 오류가 난 파일이 있습니다. 같은 명령을 다시 실행하면 남은 파일만 다시 처리합니다.");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
