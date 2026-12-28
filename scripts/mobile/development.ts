import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { z } from "zod";

type OS = "ios" | "android";
type Step = { platform: OS; cwd: "." | "android"; command: string; args: string[] };
const appId = "ai.areun.mobile.dev";
const root = resolve("apps/mobile");

export function developmentPlan(args: string[], generated: (os: OS) => boolean, architecture = process.arch) {
  const { values, tokens } = parseArgs({
    args,
    strict: true,
    tokens: true,
    options: {
      platform: { type: "string" },
      "dry-run": { type: "boolean" },
      build: { type: "boolean" },
    },
  });
  if (Boolean(values["dry-run"]) === Boolean(values.build) || tokens.length !== 2) throw Error("mode");
  const selected = z.enum(["ios", "android", "both"]).parse(values.platform);
  const platforms: OS[] = selected === "both" ? ["ios", "android"] : [selected];
  const steps: Step[] = [];
  for (const platform of platforms) {
    if (!generated(platform)) {
      steps.push({
        platform,
        cwd: ".",
        command: "pnpm",
        args: ["exec", "expo", "prebuild", "--no-install", "--platform", platform],
      });
    }
    if (platform === "ios") {
      steps.push({ platform, cwd: ".", command: "bundle", args: ["exec", "pod", "install", "--project-directory=ios"] });
      steps.push({
        platform,
        cwd: ".",
        command: "xcodebuild",
        args: [
          "-workspace",
          "ios/app.xcworkspace",
          "-scheme",
          "app",
          "-configuration",
          "Debug",
          "-sdk",
          "iphonesimulator",
          "-destination",
          "generic/platform=iOS Simulator",
          "-derivedDataPath",
          "../../.data/mobile-simulator",
          "CODE_SIGN_IDENTITY=-",
          "DEVELOPMENT_TEAM=",
          "build",
        ],
      });
    } else {
      steps.push({
        platform,
        cwd: "android",
        command: "./gradlew",
        args: [
          "--no-daemon",
          ":app:assembleDebug",
          "-PreactNativeArchitectures=" + (architecture === "arm64" ? "arm64-v8a" : "x86_64"),
        ],
      });
    }
  }
  return { dryRun: Boolean(values["dry-run"]), appId, platforms, steps };
}

/** 네이티브 프로젝트의 앱 ID가 모두 개발용인지 확인한다. */
export function checkAppId(os: OS, source: string) {
  const identifiers =
    os === "ios"
      ? // expo prebuild 직후에는 값에 따옴표가 있고 pod install이 떼어 낸다.
        [...source.matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*([^;]+);/g)].map((match) => match[1].replace(/^"(.*)"$/, "$1"))
      : [...source.matchAll(/applicationId\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
  if (!identifiers.length || identifiers.some((id) => id !== appId)) throw Error("appId");
}

function generated(os: OS) {
  const dir = join(root, os);
  if (!existsSync(dir)) return false;
  // 부분 생성 또는 다른 작업 폴더로 연결된 경로에서는 재생성이나 삭제를 시도하지 않는다.
  if (!lstatSync(dir).isDirectory()) throw Error("path");
  const project = os === "ios" ? "app.xcodeproj/project.pbxproj" : "app/build.gradle";
  checkAppId(os, readFileSync(join(dir, project), "utf8"));
  return true;
}

function localEnvironment() {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "development",
    CI: "1",
    EXPO_OFFLINE: "1",
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
    COCOAPODS_DISABLE_STATS: "true",
    BUNDLE_FROZEN: "true",
    BUNDLE_PATH: join(root, "vendor/bundle"),
    ANDROID_HOME: process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), "Library/Android/sdk"),
  };
  for (const key of ["HOME", "PATH", "LANG", "LC_ALL", "TMPDIR", "JAVA_HOME", "DEVELOPER_DIR", "USER", "SHELL"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

function run() {
  const plan = developmentPlan(process.argv.slice(2), generated);
  console.log(JSON.stringify({ ...plan, EXPO_OFFLINE: "1", upload: false }, null, 2));
  if (plan.dryRun) return;
  if (process.platform !== "darwin") throw Error("Mac required");
  const env = localEnvironment();
  const config = execFileSync("pnpm", ["exec", "expo", "config", "--type", "public", "--json"], {
    cwd: root,
    env,
    encoding: "utf8",
  });
  z.object({
    ios: z.object({ bundleIdentifier: z.literal(appId) }),
    android: z.object({ package: z.literal(appId) }),
    updates: z.object({ enabled: z.literal(false) }),
  }).parse(JSON.parse(config));
  for (const step of plan.steps) {
    const exists = generated(step.platform);
    if ((step.command === "pnpm") === exists) throw Error("native directory changed");
    execFileSync(step.command, step.args, { cwd: join(root, step.cwd), env, stdio: "inherit" });
  }
  for (const os of plan.platforms) {
    const output =
      os === "ios"
        ? "../../.data/mobile-simulator/Build/Products/Debug-iphonesimulator/app.app"
        : "android/app/build/outputs/apk/debug/app-debug.apk";
    if (!existsSync(join(root, output))) throw Error("artifact");
    console.log(join(root, output));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch {
    console.error(
      "개발용 빌드를 중단했어요. 개발 앱 ID, 생성 폴더와 도구를 확인해 주세요. --platform ios|android|both 와 --dry-run 또는 --build가 필요합니다.",
    );
    process.exitCode = 1;
  }
}
