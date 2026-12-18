import { execFileSync } from "node:child_process";
import { checkAppLinks, checkReaderApp } from "./bundle-checks.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const forbidden =
  /(?:from\s*|import\s*\(?|require\s*\()\s*["'](?:@\/|next[/"']|server-only|drizzle-orm|pg["']|postgres|(?:\.\.\/)+.*src\/(?:lib|db))|(?<!https:\/\/(?:m\.)?)\bareun\.ai|drip-chat\.vercel\.app|DATABASE_URL|PRIVATE KEY|_SECRET\b|_API_KEY\b|process\.env\.(?!(?:EXPO_PUBLIC_AREUN_(?:PROFILE|BUILD)|AREUN_GOOGLE_SERVICES)\b)/m;
for (const dir of [
  "apps/mobile/app",
  "apps/mobile/src",
  "apps/mobile/plugins",
  "apps/mobile/modules/areun-store/ios",
  "apps/mobile/modules/areun-store/android/src",
  "packages/mobile-contracts/src",
  "public/m",
]) {
  for (const file of readdirSync(dir, { recursive: true }).filter((f) =>
    /\.(?:[jt]sx?|kt|swift|xml|podspec)$/.test(f),
  )) {
    const bytes = readFileSync(join(dir, file));
    if (!file.endsWith(".test.ts")) checkReaderApp(bytes, file);
    if (forbidden.test(bytes.toString("utf8"))) throw Error("모바일 번들 경계 위반 " + file);
  }
}
for (const file of [
  "apps/mobile/app.config.ts",
  "apps/mobile/modules/areun-store/index.ts",
  "apps/mobile/modules/areun-store/android/build.gradle",
]) {
  checkReaderApp(readFileSync(file), file);
  if (forbidden.test(readFileSync(file, "utf8").replaceAll("m.areun.ai", ""))) throw Error("모바일 설정 경계 위반 " + file);
}

const release = execFileSync("pnpm", ["exec", "expo", "config", "--type", "public", "--json"], {
  cwd: "apps/mobile",
  env: {
    ...process.env, EXPO_PUBLIC_AREUN_PROFILE: "production", EXPO_PUBLIC_AREUN_BUILD: "1",
    EXPO_OFFLINE: "1", EXPO_NO_DOTENV: "1", EXPO_NO_TELEMETRY: "1",
  },
  encoding: "utf8",
});
checkAppLinks(JSON.parse(release));
