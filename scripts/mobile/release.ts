import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { z } from "zod";

const platform = z.enum(["ios", "android"]);
const profile = z.enum(["beta", "rc"]);
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const version = z.string().regex(/^[1-9]\d{0,3}\.\d{1,3}\.\d{1,3}$/);
const id = z.uuid();
const destination = z.enum(["testflight-internal", "internal"]);
const state = z.enum(["prepared", "signed", "unknown", "uploaded", "processing", "installable"]);
const build = z.int().min(1).max(2_100_000_000);
const artifact = z.strictObject({
  platform,
  destination,
  build,
  state,
  appId: z.string(),
  server: z.string(),
  fingerprint: hash,
  sha256: hash,
  attempts: z.int().nonnegative(),
  lastObserved: z.enum(["absent", "unknown", "processing", "installable"]),
  recordedAt: z.iso.datetime(),
});
export const manifest = z.strictObject({
  id,
  simulation: z.literal(true),
  sha,
  version,
  profile,
  lockHash: hash,
  configHash: hash,
  artifacts: z.array(artifact).min(1).max(2),
});
export type Manifest = z.infer<typeof manifest>;
type Artifact = z.infer<typeof artifact>;
type Platform = z.infer<typeof platform>;
type Profile = z.infer<typeof profile>;
type Destination = z.infer<typeof destination>;
const profiles = {
  beta: { appId: "ai.areun.mobile.beta", server: "mobile.beta.invalid" },
  rc: { appId: "ai.areun.mobile", server: "mobile.rc.invalid" },
} as const;
const destinations = { ios: "testflight-internal", android: "internal" } satisfies Record<Platform, Destination>;
export const requiredChecks = ["린트·타입·테스트·빌드", "마이그레이션 리허설 (Postgres 17)", "모바일 계약·검사"] as const;
export const checksum = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

export function parseRelease(args: string[]) {
  const { values, tokens } = parseArgs({
    args,
    strict: true,
    tokens: true,
    options: {
      sha: { type: "string" },
      profile: { type: "string" },
      version: { type: "string" },
      platform: { type: "string" },
      resume: { type: "string" },
      "upload-only": { type: "boolean" },
      simulate: { type: "boolean" },
      "dry-run": { type: "boolean" },
      fault: { type: "string" },
    },
  });
  const flags = tokens.map((token) => (token.kind === "option" ? token.name : ""));
  if (new Set(flags).size !== flags.length) throw Error("duplicate");
  if (Boolean(values["dry-run"]) === Boolean(values.simulate)) throw Error("mode");
  const platforms: Platform[] = values.platform === "both" ? ["ios", "android"] : [platform.parse(values.platform)];
  if (values.resume !== undefined) {
    if (
      !values["upload-only"] ||
      !values.simulate ||
      values.sha !== undefined ||
      values.version !== undefined ||
      values.profile !== undefined ||
      values.fault !== undefined
    )
      throw Error("resume");
    return { resume: id.parse(values.resume), platforms } as const;
  }
  if (values["upload-only"]) throw Error("resume");
  if (
    values.fault !== undefined &&
    (!values.simulate ||
      !/^(ios|android):(lost|absent|processing)$/.test(values.fault) ||
      !platforms.includes(values.fault.split(":")[0] as Platform))
  )
    throw Error("fault");
  return {
    sha: sha.parse(values.sha),
    version: version.parse(values.version),
    profile: profile.parse(values.profile),
    dryRun: Boolean(values["dry-run"]),
    fault: values.fault,
    platforms,
  } as const;
}

export function validateEvidence(
  input: {
    sha: string;
    onMain: boolean;
    checks: Record<string, { sha: string; passed: boolean }>;
    validUntil: number;
  },
  now: number,
) {
  sha.parse(input.sha);
  if (
    !input.onMain ||
    !Number.isFinite(input.validUntil) ||
    input.validUntil <= now ||
    requiredChecks.some((key) => input.checks[key]?.sha !== input.sha || input.checks[key]?.passed !== true)
  ) {
    throw Error("evidence");
  }
}

function signingIdentity(profile: Profile, os: Platform) {
  return checksum("synthetic-signature/" + profile + "/" + os);
}

function syntheticBytes(
  plan: Pick<Manifest, "id" | "version" | "sha" | "profile" | "lockHash" | "configHash">,
  os: Platform,
  build: number,
) {
  return JSON.stringify([
    "simulation",
    plan.id,
    plan.sha,
    plan.version,
    plan.lockHash,
    plan.configHash,
    plan.profile,
    os,
    build,
    signingIdentity(plan.profile, os),
  ]);
}

export function prepare(
  input: Pick<Manifest, "id" | "sha" | "version" | "profile" | "lockHash">,
  targets: Platform[],
  highest: (os: Platform) => number,
): Manifest {
  const plan = { ...input, simulation: true, configHash: checksum(JSON.stringify(profiles[input.profile])) };
  return verifyPlan({
    ...plan,
    artifacts: targets.map((os) => {
      const number = build.parse(highest(os) + 1);
      return {
        platform: os,
        destination: destinations[os],
        build: number,
        state: "prepared",
        ...profiles[input.profile],
        fingerprint: signingIdentity(input.profile, os),
        attempts: 0,
        lastObserved: "absent",
        sha256: checksum(syntheticBytes(plan, os, number)),
        recordedAt: new Date().toISOString(),
      };
    }),
  });
}

export function verifyPlan(input: unknown) {
  const plan = manifest.parse(input);
  const expected = profiles[plan.profile];
  if (
    plan.configHash !== checksum(JSON.stringify(expected)) ||
    new Set(plan.artifacts.map((item) => item.platform)).size !== plan.artifacts.length
  )
    throw Error("config");
  for (const a of plan.artifacts) {
    if (
      a.appId !== expected.appId ||
      a.server !== expected.server ||
      a.destination !== destinations[a.platform] ||
      a.fingerprint !== signingIdentity(plan.profile, a.platform) ||
      a.sha256 !== checksum(syntheticBytes(plan, a.platform, a.build))
    )
      throw Error("artifact");
  }
  return plan;
}

// 외부 계정·인증서·바이너리 없이 검사한다. 전송 직전 unknown을 먼저 기록해 중단 직후에도 조회부터 진행한다.
export function simulate(plan: Manifest, selected: Platform[], persist: (plan: Manifest) => void, fault?: string) {
  verifyPlan(plan);
  const selectedRows = plan.artifacts.filter((a) => selected.includes(a.platform));
  if (!selectedRows.length || selectedRows.length !== selected.length) throw Error("platform");
  for (const a of selectedRows) {
    function advance(next: Artifact["state"]) {
      a.state = next;
      a.recordedAt = new Date().toISOString();
      persist(plan);
    }
    if (a.state === "installable") continue;
    if (a.state === "prepared") advance("signed");
    if (a.state === "unknown" && a.lastObserved === "unknown") continue;
    if (a.lastObserved === "absent") {
      verifyPlan(plan);
      a.attempts++;
      a.lastObserved = "unknown";
      advance("unknown");
      if (fault === a.platform + ":absent") {
        a.lastObserved = "absent";
        advance("unknown");
        continue;
      }
      a.lastObserved = "processing";
      if (fault === a.platform + ":lost") {
        advance("unknown");
        continue;
      }
      advance("uploaded");
    }
    advance("processing");
    if (fault === a.platform + ":processing") continue;
    a.lastObserved = "installable";
    advance("installable");
  }
  return plan;
}
