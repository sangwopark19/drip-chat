import "server-only";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * 파일 저장소 추상화. 로컬 개발은 디스크, 운영은 S3 호환 저장소
 * (Supabase Storage / Cloudflare R2 / AWS S3)를 STORAGE_DRIVER로 고른다.
 */
export interface StorageDriver {
  put(key: string, body: Uint8Array, contentType: string): Promise<{ url: string }>;
}

const KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/;

export function assertSafeKey(key: string) {
  if (!KEY_PATTERN.test(key) || key.includes("..")) throw new Error("잘못된 파일 경로입니다");
}

export function localRoot() {
  // 업로드 디렉터리는 런타임 데이터이므로 빌드 파일 추적에서 제외한다.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.STORAGE_LOCAL_DIR ?? ".data/uploads");
}

class LocalStorage implements StorageDriver {
  async put(key: string, body: Uint8Array) {
    assertSafeKey(key);
    const root = localRoot();
    const file = path.resolve(/*turbopackIgnore: true*/ root, key);
    if (!file.startsWith(root + path.sep)) throw new Error("잘못된 파일 경로입니다");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
    return { url: `/files/${key}` };
  }
}

class S3Storage implements StorageDriver {
  private client = new S3Client({
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || "auto",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    },
  });

  async put(key: string, body: Uint8Array, contentType: string) {
    assertSafeKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    const base = (process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "");
    return { url: `${base}/${key}` };
  }
}

let driver: StorageDriver | undefined;

export function storage(): StorageDriver {
  driver ??= process.env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage();
  return driver;
}

export async function readLocalFile(key: string) {
  assertSafeKey(key);
  const root = localRoot();
  const file = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!file.startsWith(root + path.sep)) throw new Error("잘못된 파일 경로입니다");
  return readFile(file);
}
