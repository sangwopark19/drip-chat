import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  checksum,
  parseRelease,
  prepare,
  requiredChecks,
  simulate,
  validateEvidence,
  verifyPlan,
  type Manifest,
} from "./release";

const directory = ".data/mobile-rehearsals";
const git = (...args: string[]) => execFileSync("git", args, { stdio: ["ignore", "pipe", "pipe"] });
function source(sha: string) {
  git("merge-base", "--is-ancestor", sha, "refs/remotes/origin/main");
  const lockHash = checksum(git("show", sha + ":pnpm-lock.yaml"));
  const files = git("ls-tree", "-r", "--name-only", sha).toString().split("\n");
  const missing = [
    "apps/mobile/app.config.ts",
    "apps/mobile/package.json",
    "apps/mobile/Gemfile.lock",
    "apps/mobile/fastlane/Fastfile",
    "packages/mobile-contracts/package.json",
  ].filter((file) => !files.includes(file));
  return { lockHash, missing };
}
function read(id: string) {
  const saved = verifyPlan(JSON.parse(readFileSync(join(directory, id + ".json"), "utf8")));
  if (saved.id !== id) throw Error("id");
  return saved;
}
function persist(plan: Manifest) {
  const path = join(directory, plan.id + ".json");
  const temp = path + ".tmp-" + randomUUID();
  writeFileSync(temp, JSON.stringify(plan, null, 2), { flag: "wx", mode: 0o600 });
  renameSync(temp, path);
}
function run() {
  const opts = parseRelease(process.argv.slice(2));
  if (opts.resume === undefined && opts.dryRun) {
    const evidence = source(opts.sha);
    const plan = prepare(
      { id: randomUUID(), sha: opts.sha, version: opts.version, profile: opts.profile, lockHash: evidence.lockHash },
      opts.platforms,
      () => 0,
    );
    console.log(
      JSON.stringify(
        {
          mode: "계획만 확인",
          plan,
          missingAtCommit: evidence.missing,
          unverified: [...requiredChecks, "실제 서명", "스토어 빌드 번호"],
          realUpload: false,
        },
        null,
        2,
      ),
    );
    return;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, ".lock");
  const lock = openSync(path, "wx", 0o600);
  try {
    let plan: Manifest;
    if (opts.resume !== undefined) {
      plan = read(opts.resume);
      if (plan.lockHash !== source(plan.sha).lockHash) throw Error("source");
    } else {
      const { lockHash } = source(opts.sha);
      const history = readdirSync(directory)
        .filter((name) => /^[a-f0-9-]{36}\.json$/.test(name))
        .map((name) => read(name.slice(0, -5)))
        .filter((item) => item.profile === opts.profile);
      plan = prepare(
        { id: randomUUID(), sha: opts.sha, version: opts.version, profile: opts.profile, lockHash },
        opts.platforms,
        (os) =>
          Math.max(0, ...history.flatMap((item) => item.artifacts.filter((a) => a.platform === os).map((a) => a.build))),
      );
      persist(plan);
    }
    const now = Date.now();
    // 시뮬레이터만 받는 합성 근거다. 실제 CI나 인증서를 조회하지 않는다.
    validateEvidence(
      {
        sha: plan.sha,
        onMain: true,
        validUntil: now + 60_000,
        checks: Object.fromEntries(requiredChecks.map((name) => [name, { sha: plan.sha, passed: true }])),
      },
      now,
    );
    simulate(plan, opts.platforms, persist, opts.fault);
    console.log(JSON.stringify({ mode: "모의 내부 배포", realUpload: false, plan }, null, 2));
    if (plan.artifacts.some((a) => a.state !== "installable")) process.exitCode = 2;
  } finally {
    closeSync(lock);
    unlinkSync(path);
  }
}
try {
  run();
} catch {
  console.error(
    "내부 배포 리허설을 중단했어요. main 커밋 전체 SHA, 대상, 버전, 잠금과 저장 기록을 확인해 주세요. --dry-run 또는 --simulate만 지원합니다.",
  );
  process.exitCode = 1;
}
