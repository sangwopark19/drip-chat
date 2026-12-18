import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync, cpSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({ options: {
  sha: { type: "string" }, platform: { type: "string" }, build: { type: "string" },
  inspect: { type: "boolean" }, simulator: { type: "boolean" }, sign: { type: "boolean" },
} });
const { sha, platform, build } = opt;
const ios = platform === "ios";
if (process.platform !== "darwin" || !["ios", "android"].includes(platform) ||
    !/^[1-9]\d{0,8}$/.test(build) || !/^[0-9a-f]{40}$/.test(sha) ||
    [opt.inspect, opt.simulator, opt.sign].filter(Boolean).length !== 1 || (opt.simulator && !ios))
  throw Error("입력과 실행 모드를 확인하세요");
const root = process.cwd();
const env = Object.fromEntries(["HOME", "USER", "SHELL", "PATH", "TMPDIR", "JAVA_HOME", "ANDROID_HOME", "LANG",
  "DEVELOPER_DIR"].filter(k => process.env[k]).map(k => [k, process.env[k]]));
Object.assign(env, {
  NODE_ENV: "production", EXPO_PUBLIC_AREUN_PROFILE: "production", EXPO_PUBLIC_AREUN_BUILD: build,
  EXPO_NO_DOTENV: "1", EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1", CI: "1", COCOAPODS_DISABLE_STATS: "true",
  BUNDLE_PATH: join(root, "apps/mobile/vendor/bundle"), BUNDLE_FROZEN: "true",
});
const read = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, env, encoding: "utf8", maxBuffer: 16 << 20 }).trim();
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, env, stdio: "inherit" });
if (read("git", ["rev-parse", sha + "^{commit}"]) !== sha) throw Error("commit");
const appId = "ai.areun.mobile";
if (opt.sign) {
  if (read("git", ["ls-remote", "origin", "refs/heads/main"]).split(/\s/)[0] !== sha) throw Error("main");
  const runs = JSON.parse(read("gh", ["api", "repos/sangwopark19/drip-chat/commits/" + sha + "/check-runs?per_page=100"])).check_runs;
  for (const name of ["린트·타입·테스트·빌드", "마이그레이션 리허설 (Postgres 17)", "모바일 계약·검사"]) {
    if (runs.find(r => r.app.id === 15368 && r.name === name)?.conclusion !== "success") throw Error("CI " + name);
  }
}
const base = resolve(".data/direct");
mkdirSync(base, { recursive: true, mode: 0o700 });
const dest = mkdtempSync(join(base, platform + "-" + build + "-"));
const src = join(dest, "src"), app = join(src, "apps/mobile");
mkdirSync(src);
run("git", ["archive", "--format=tar", "--output=" + join(dest, "source.tar"), sha]);
run("tar", ["-xf", join(dest, "source.tar")], src);
const fingerprint = file => createHash("sha256").update(readFileSync(file)).digest("hex");
console.log({ dest, platform, sha, appId, build, lock: fingerprint(join(src, "pnpm-lock.yaml")), upload: false });
if (!ios && process.env.AREUN_GOOGLE_SERVICES) {
  const file = resolve(process.env.AREUN_GOOGLE_SERVICES);
  const g = JSON.parse(readFileSync(file, "utf8"));
  if (g.project_info.project_id !== "areun-mobile" || !g.client.some(c => c.client_info.android_client_info.package_name === appId))
    throw Error("FCM");
  env.AREUN_GOOGLE_SERVICES = file;
}
run("pnpm", ["install", "--frozen-lockfile", "--prod=false"], src);
const expo = JSON.parse(read("pnpm", ["exec", "expo", "config", "--json", "--type", "public"], app));
if (expo.name !== "아른" || expo.ios.bundleIdentifier !== appId || expo.android.package !== appId ||
    expo.ios.buildNumber !== build || String(expo.android.versionCode) !== build || expo.updates.enabled !== false) throw Error("expo");
run("pnpm", ["exec", "expo", "prebuild", "--no-install", "--platform", platform], app);
function inspectBundle(bytes) {
  const code = bytes.toString("latin1");
  if (!code.includes("m.areun.ai") || /127\.0\.0\.1:3817|ai\.areun\.mobile\.(dev|beta)|\/purchases\/mock|\/auth\/simulate|BEGIN PRIVATE KEY|mobile\.rc\.invalid/.test(code))
    throw Error("bundle");
}
const result = { platform, sha, build, version: expo.version, appId, signed: false, uploaded: false };
if (ios) {
  const plist = read("plutil", ["-convert", "xml1", "-o", "-", join(app, "ios/app/Info.plist")]);
  if (/NSBonjourServices|NSLocalNetworkUsageDescription|exp\+areun|NSAllows(?:LocalNetworking|ArbitraryLoads)<\/key>\s*<true/.test(plist)) throw Error("development networking");
  run("bundle", ["exec", "pod", "install", "--project-directory=ios"], app);
  const scheme = readdirSync(join(app, "ios")).find(x => x.endsWith(".xcodeproj")).split(".")[0];
  const args = ["-workspace", "ios/" + scheme + ".xcworkspace", "-scheme", scheme, "-configuration", "Release",
    "-derivedDataPath", join(dest, "Derived"), "-jobs", "6"];
  if (opt.sign) {
    const team = process.env.MOBILE_APPLE_TEAM_ID;
    if (!/^[A-Z0-9]{10}$/.test(team) || !read("security", ["find-identity", "-v", "-p", "codesigning"]).split("\n")
      .some(line => line.includes("Apple Distribution:") && line.includes("(" + team + ")"))) throw Error("Apple Distribution");
    const profile = process.env.AREUN_APP_STORE_PROFILE;
    const signing = {};
    if (profile) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(profile)) throw Error("profile UUID");
      const installed = join(env.HOME, "Library/Developer/Xcode/UserData/Provisioning Profiles", profile + ".mobileprovision");
      const decoded = join(dest, "profile.plist");
      run("security", ["cms", "-D", "-i", installed, "-o", decoded]);
      const field = key => read("plutil", ["-extract", key, "raw", decoded]);
      const signer = createHash("sha1").update(Buffer.from(field("DeveloperCertificates.0"), "base64")).digest("hex").toUpperCase();
      if (field("UUID") !== profile || field("TeamIdentifier.0") !== team ||
          field("Entitlements.application-identifier") !== team + "." + appId ||
          field("Entitlements.get-task-allow") !== "false" || field("Entitlements.aps-environment") !== "production" ||
          field("Entitlements.beta-reports-active") !== "true" || !(Date.parse(field("ExpirationDate")) > Date.now()) ||
          /<key>(ProvisionedDevices|ProvisionsAllDevices)<\/key>/.test(readFileSync(decoded, "utf8")) ||
          !read("security", ["find-identity", "-v", "-p", "codesigning"]).split("\n")
            .some(line => line.includes(signer) && line.includes("Apple Distribution:") && line.includes("(" + team + ")")))
        throw Error("App Store profile");
      // Expo가 만든 독립 사본의 단일 앱 타깃만 변경한다. Pods에는 앱 프로파일을 지정하지 않는다.
      run("bundle", ["exec", "ruby", "-rxcodeproj", "-e", `
        path, team, app, profile = ARGV
        project = Xcodeproj::Project.open(path)
        targets = project.targets.select { |t| t.product_type == "com.apple.product-type.application" }
        abort "application target" unless targets.size == 1
        settings = targets.first.build_configurations.find { |c| c.name == "Release" }.build_settings
        abort "bundle id" unless settings["PRODUCT_BUNDLE_IDENTIFIER"] == app
        settings.merge!("CODE_SIGN_STYLE" => "Manual", "DEVELOPMENT_TEAM" => team,
          "CODE_SIGN_IDENTITY[sdk=iphoneos*]" => "Apple Distribution", "PROVISIONING_PROFILE_SPECIFIER" => profile)
        project.save
      `, "ios/" + scheme + ".xcodeproj", team, appId, profile], app);
      Object.assign(signing, { signingStyle: "manual", signingCertificate: signer, provisioningProfiles: { [appId]: profile } });
      Object.assign(result, { profile, team, profileSha256: fingerprint(installed) });
    }
    const archive = join(dest, "areun.xcarchive");
    run("xcodebuild", [...args, "-destination", "generic/platform=iOS", "-archivePath", archive, "DEVELOPMENT_TEAM=" + team, "archive"], app);
    const plist = join(dest, "ExportOptions.plist");
    writeFileSync(plist, JSON.stringify({ method: "app-store-connect", teamID: team, manageAppVersionAndBuildNumber: false, destination: "export", ...signing }));
    run("plutil", ["-convert", "xml1", plist]);
    run("xcodebuild", ["-exportArchive", "-archivePath", archive, "-exportOptionsPlist", plist, "-exportPath", dest], app);
    const ipa = join(dest, readdirSync(dest).find(f => f.endsWith(".ipa")));
    run("unzip", ["-q", ipa, "-d", dest]);
    const payload = join(dest, "Payload");
    const binary = join(payload, readdirSync(payload).find(f => f.endsWith(".app")));
    run("codesign", ["--verify", "--strict", "--deep", binary]);
    if (profile && fingerprint(join(binary, "embedded.mobileprovision")) !== result.profileSha256)
      throw Error("embedded profile");
    if (read("plutil", ["-extract", "CFBundleIdentifier", "raw", join(binary, "Info.plist")]) !== appId ||
        read("plutil", ["-extract", "CFBundleVersion", "raw", join(binary, "Info.plist")]) !== build) throw Error("ipa");
    const entitlements = read("codesign", ["-d", "--entitlements", ":-", binary]);
    if (!entitlements.includes(team + "." + appId) || !entitlements.includes("applinks:m.areun.ai") ||
        !/aps-environment<\/key>\s*<string>production</.test(entitlements) || /get-task-allow<\/key>\s*<true/.test(entitlements)) throw Error("entitlements");
    inspectBundle(readFileSync(join(binary, "main.jsbundle")));
    Object.assign(result, { sha256: fingerprint(ipa), signed: true, file: ipa });
  } else {
    run("xcodebuild", [...args, "-sdk", "iphonesimulator", "ARCHS=arm64", "-destination", "generic/platform=iOS Simulator", "CODE_SIGN_IDENTITY=-", "DEVELOPMENT_TEAM=", "build"], app);
    const folder = join(dest, "Derived/Build/Products/Release-iphonesimulator");
    const binary = join(folder, readdirSync(folder).find(f => f.endsWith(".app")));
    inspectBundle(readFileSync(join(binary, "main.jsbundle")));
    result.simulator = binary;
  }
} else {
  const android = join(app, "android");
  run("./gradlew", ["--no-daemon", "--max-workers=4", ":app:bundleRelease", "-Pandroid.enableMinifyInReleaseBuilds=true",
    "-PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64"], android);
  const file = join(dest, "areun.aab");
  cpSync(join(android, "app/build/outputs/bundle/release/app-release.aab"), file);
  const entries = read("unzip", ["-Z1", file]).split("\n");
  if (entries.some(x => /^META-INF\/[^/]+\.(RSA|EC|DSA|SF)$/i.test(x) || /debug.keystore/.test(x))) throw Error("unexpected signer");
  inspectBundle(execFileSync("unzip", ["-p", file, "base/assets/index.android.bundle"], { maxBuffer: 24 << 20 }));
  const tool = process.env.BUNDLETOOL_JAR;
  if (tool && fingerprint(tool) !== "a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29") throw Error("bundletool 1.18.3");
  if (tool) {
    run("java", ["-jar", tool, "validate", "--bundle=" + file]);
    const manifest = read("java", ["-jar", tool, "dump", "manifest", "--bundle=" + file]);
    writeFileSync(join(dest, "manifest.xml"), manifest);
    if (!manifest.includes('package="' + appId + '"') || !manifest.includes('android:versionCode="' + build + '"') ||
        !manifest.includes("com.android.vending.BILLING") || /android:(?:debuggable|usesCleartextTraffic)="true"|SYSTEM_ALERT_WINDOW|RECORD_AUDIO|permission.AD_ID|exp\+areun|expo.modules.devlauncher/.test(manifest)) throw Error("manifest");
  }
  if (opt.sign) {
    const { AREUN_UPLOAD_KEYSTORE: store, AREUN_UPLOAD_ALIAS: alias, AREUN_UPLOAD_SHA256: expected, AREUN_STORE_PASS: pass } = process.env;
    if (!tool || !store || !alias || !pass || !/^[a-f0-9]{64}$/.test(expected)) throw Error("upload key");
    const cert = execFileSync("keytool", ["-exportcert", "-alias", alias, "-keystore", store, "-storepass:env", "AREUN_STORE_PASS"]);
    if (createHash("sha256").update(cert).digest("hex") !== expected) throw Error("unexpected certificate");
    execFileSync("jarsigner", ["-keystore", store, "-storepass:env", "AREUN_STORE_PASS", "-digestalg", "SHA-256", file, alias]);
    run("jarsigner", ["-verify", file]);
    const signed = execFileSync("keytool", ["-printcert", "-jarfile", file, "-rfc"], { encoding: "utf8" });
    const encoded = signed.split("-----BEGIN CERTIFICATE-----")[1]?.split("-----END CERTIFICATE-----")[0];
    if (!encoded || createHash("sha256").update(Buffer.from(encoded, "base64")).digest("hex") !== expected) throw Error("signer");
    run("java", ["-jar", tool, "validate", "--bundle=" + file]);
    Object.assign(result, { signed: true, certificate: expected });
  }
  const mapping = join(android, "app/build/outputs/mapping/release/mapping.txt");
  if (existsSync(mapping)) cpSync(mapping, join(dest, "mapping.txt"));
  Object.assign(result, { file, sha256: fingerprint(file), fcmConfigured: !!env.AREUN_GOOGLE_SERVICES, validated: !!tool });
}
writeFileSync(join(dest, "artifact.json"), JSON.stringify(result, null, 2));
console.log(result);
