import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, readdir, mkdir, readFile, writeFile } from "node:fs/promises";
import { closeDb } from "@/db";
import { localServerConfig } from "@/lib/mobile/environment";
import { local, prepareLocal, seedOnce } from "./local";

async function run() {
  const isolated = {
    MOBILE_CONFIG: JSON.stringify(local),
    PGLITE_DIR: ".data/mobile-dev",
    STORAGE_LOCAL_DIR: ".data/mobile-uploads",
    BETTER_AUTH_URL: "http://localhost:3817",
  };
  const reserved = [...Object.keys(isolated), "BETTER_AUTH_SECRET", "MOBILE_CRON_SECRET"];
  if (reserved.some((key) => process.env[key])) throw Error("config");
  localServerConfig({ ...process.env, ...isolated }, local.host);
  const files = await readdir(".");
  if (files.some((name) => [".env", ".env.local", ".env.development", ".env.development.local"].includes(name)))
    throw Error("config");
  const key = ".data/mobile-local.key";
  for (const path of [".data", isolated.PGLITE_DIR, isolated.STORAGE_LOCAL_DIR, key]) {
    const info = await lstat(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    if (info && (path === key ? !info.isFile() || info.nlink !== 1 : !info.isDirectory())) throw Error("path");
  }
  await mkdir(".data", { recursive: true });
  try {
    await writeFile(key, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  Object.assign(process.env, {
    ...isolated,
    BETTER_AUTH_SECRET: await readFile(key, "utf8"),
    MOBILE_CRON_SECRET: randomBytes(32).toString("hex"),
    NEXT_TELEMETRY_DISABLED: "1",
  });
  try {
    await prepareLocal();
    await seedOnce();
  } finally {
    await closeDb();
  }
  const child = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", "3817"],
    { stdio: "inherit" },
  );
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => child.kill(signal));
  child.once("exit", (code) => {
    process.exitCode = code ?? 0;
  });
}
run().catch(() => {
  console.error("격리된 모바일 개발 환경을 열 수 없습니다.");
  process.exitCode = 1;
});
