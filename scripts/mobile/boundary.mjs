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
    if (forbidden.test(readFileSync(join(dir, file), "utf8"))) throw Error("모바일 번들 경계 위반 " + file);
  }
}
for (const file of [
  "apps/mobile/app.config.ts",
  "apps/mobile/modules/areun-store/index.ts",
  "apps/mobile/modules/areun-store/android/build.gradle",
]) {
  if (forbidden.test(readFileSync(file, "utf8").replaceAll("m.areun.ai", ""))) throw Error("모바일 설정 경계 위반 " + file);
}
