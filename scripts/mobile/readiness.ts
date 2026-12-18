import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

// M22. 운영자에게 받은 증빙의 일관성만 검사한다. 인증서·스토어·계정에는 접속하지 않는다.
const platform = z.enum(["ios", "android"]);
const profile = z.enum(["beta", "rc"]);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const artifact = z.strictObject({
  platform,
  appId: z.string(),
  build: z.int().min(1).max(2100000000),
  version: z.string().regex(/^[1-9]\d{0,3}\.\d{1,3}\.\d{1,3}$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  sha256,
});
const common = {
  simulation: z.literal(false),
  internal: artifact,
  selected: artifact,
  physicalInstall: z.literal(true),
  sharedCritical: z.literal(0),
  platformCritical: z.literal(0),
  reports: z.record(z.string(), sha256),
};
const record = z.discriminatedUnion("profile", [
  z.strictObject({
    ...common,
    profile: z.literal("beta"),
    targetParticipants: z.int().min(10).max(20),
    isolatedData: z.literal(true),
    mockPurchasesOnly: z.literal(true),
    productionChanges: z.literal(0),
    externalPurchaseSheets: z.literal(0),
  }),
  z.strictObject({
    ...common,
    profile: z.literal("rc"),
    betaSha256: sha256,
    country: z.literal("KR"),
    ageRatingChecked: z.literal(true),
    pricesChecked: z.literal(true),
    consentsChecked: z.literal(true),
    login: z.literal(true),
    chat: z.literal(true),
    payment: z.literal(true),
    studio: z.literal(true),
    reporting: z.literal(true),
    recovery: z.literal(true),
  }),
]);

function cases(stage: "beta" | "rc") {
  const ids = Array.from({ length: 25 }, (_, index) => "V" + String(index + 1).padStart(2, "0"));
  return [...ids, stage === "beta" ? "V26" : "V27"];
}
export function blankReview(stage: string, os: string) {
  if (stage === "direct") return directTemplate(platform.parse(os));
  const kind = profile.parse(stage);
  const app = { platform: platform.parse(os), appId: "", build: null, version: "", commit: "", sha256: "" };
  return {
    profile: kind,
    simulation: null,
    internal: app,
    selected: { ...app },
    physicalInstall: null,
    sharedCritical: null,
    platformCritical: null,
    ...(kind === "beta"
      ? {
          targetParticipants: null,
          isolatedData: null,
          mockPurchasesOnly: null,
          productionChanges: null,
          externalPurchaseSheets: null,
        }
      : {
          betaSha256: "",
          country: "",
          ageRatingChecked: null,
          pricesChecked: null,
          consentsChecked: null,
          login: null,
          chat: null,
          payment: null,
          studio: null,
          reporting: null,
          recovery: null,
        }),
    reports: Object.fromEntries(cases(kind).map((id) => [id, ""])),
  };
}

export function checkReview(input: unknown, evidence: (id: string) => Buffer) {
  if (input && typeof input === "object" && "profile" in input && input.profile === "direct") return checkDirect(input, evidence);
  const parsed = record.safeParse(input);
  if (!parsed.success) throw Error("record");
  const { data } = parsed;
  const { internal, selected } = data;
  const expectedId = data.profile === "beta" ? "ai.areun.mobile.beta" : "ai.areun.mobile";
  if (selected.appId !== expectedId || JSON.stringify(internal) !== JSON.stringify(selected)) throw Error("build");
  if (data.profile === "rc" && data.betaSha256 === selected.sha256) throw Error("promotion");
  const ids = cases(data.profile);
  if (Object.keys(data.reports).length !== ids.length) throw Error("reports");
  for (const id of ids) {
    const bytes = evidence(id);
    if (!bytes.length || createHash("sha256").update(bytes).digest("hex") !== data.reports[id]) throw Error(id);
  }
  return {
    profile: data.profile,
    platform: selected.platform,
    build: selected.build,
    matched: ids.length,
    upload: false,
  };
}

const directIds = cases("rc").slice(0, 25);
const skipped = "사용자 지시로 생략";
const checkTypes = ["automatic", "simulator", "emulator", "signed", "external"] as const;
const evidenceRow = z.strictObject({
  date: z.iso.datetime({ offset: true }), environment: z.string().trim().min(1),
  build: z.int().positive(), methods: z.array(z.enum(checkTypes)).nonempty(), result: z.literal("passed"), sha256,
});
const direct = z.strictObject({
  profile: z.literal("direct"), simulation: z.literal(false), selected: artifact,
  country: z.literal("KR"), signingFingerprint: sha256, processingId: z.string().trim().min(1),
  storeRequirements: z.literal("confirmed"), policiesApproved: z.literal(true), pricesApproved: z.literal(true),
  releaseMode: z.enum(["manual", "first-publication-approved"]),
  sharedCritical: z.literal(0), platformCritical: z.literal(0),
  V26: z.literal(skipped),
  V27: z.strictObject({ physical: z.literal(skipped), untested: z.array(z.string().trim().min(1)).nonempty(),
    checks: z.strictObject({ login: sha256, chat: sha256, payment: sha256, studio: sha256, reporting: sha256, recovery: sha256 }) }),
  reports: z.record(z.string(), evidenceRow),
});

function directTemplate(os: "ios" | "android") {
  return {
    profile: "direct", simulation: null, selected: { platform: os, appId: "ai.areun.mobile", build: null, version: "", commit: "", sha256: "" },
    country: "KR", signingFingerprint: "", processingId: "", storeRequirements: "pending", policiesApproved: null, pricesApproved: null,
    releaseMode: os === "ios" ? "manual" : "pending", sharedCritical: null, platformCritical: null, V26: skipped,
    V27: { physical: skipped, untested: ["푸시 지연과 도달", "생체인증과 전환", "한글 조합", "인증 복귀", "사진 권한", "결제 복구", "메모리와 통신 전환"],
      checks: { login: "", chat: "", payment: "", studio: "", reporting: "", recovery: "" } },
    reports: Object.fromEntries(directIds.map(id => [id, { date: "", environment: "", build: null, methods: [], result: "pending", sha256: "" }])),
  };
}
function checkDirect(input: unknown, evidence: (id: string) => Buffer) {
  const result = direct.safeParse(input);
  if (!result.success) throw Error("record");
  const { selected, reports, V27, releaseMode } = result.data;
  const ios = selected.platform === "ios";
  if (selected.appId !== "ai.areun.mobile" || ios !== (releaseMode === "manual")) throw Error("build");
  if (Object.keys(reports).length !== directIds.length) throw Error("reports");
  const seen = new Set<string>();
  const verify = (id: string, expected: string) => {
    const bytes = evidence(id);
    if (!bytes.toString().trim() || createHash("sha256").update(bytes).digest("hex") !== expected) throw Error(id);
  };
  for (const id of directIds) {
    const row = reports[id];
    if (!row || row.build !== selected.build || row.methods.includes(ios ? "emulator" : "simulator")) throw Error(id);
    for (const method of row.methods) seen.add(method);
    verify(id, row.sha256);
  }
  if (!["automatic", "signed", "external", ios ? "simulator" : "emulator"].every(m => seen.has(m)) ||
      !reports.V07.methods.includes(ios ? "simulator" : "emulator") || !reports.V25.methods.includes("signed") ||
      !reports[ios ? "V17" : "V18"].methods.includes("external")) throw Error("reports");
  for (const [key, hash] of Object.entries(V27.checks)) verify("V27-" + key, hash);
  return { profile: "direct", platform: selected.platform, build: selected.build, matched: directIds.length + 6, upload: false };
}

function localFile(dir: string, file: string) {
  const path = join(dir, file);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw Error("file");
  return readFileSync(path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 3 && args[0] === "--template") {
      console.log(JSON.stringify(blankReview(args[1], args[2]), null, 2));
    } else {
      if (args.length !== 1 || !lstatSync(args[0]).isDirectory()) throw Error("directory");
      const input = JSON.parse(localFile(args[0], "review.json").toString("utf8"));
      const result = checkReview(input, (id) => localFile(args[0], id + ".txt"));
      console.log("기록과 파일 해시 일치. 공개 여부는 별도 검토가 필요합니다.", result);
    }
  } catch (error) {
    const code =
      error instanceof Error && /^(record|build|promotion|reports|V\d\d)$/.test(error.message)
        ? error.message
        : "input";
    console.error("검토 보류. 입력 형식, 선택한 빌드와 시험 기록을 확인해 주세요.", code);
    process.exitCode = 1;
  }
}
