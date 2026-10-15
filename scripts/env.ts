import { existsSync } from "node:fs";

// Next.js 밖(tsx 스크립트)에서 .env.local 을 읽는다.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
