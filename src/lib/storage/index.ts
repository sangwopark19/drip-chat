import "server-only";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * 파일 저장소 추상화. STORAGE_DRIVER로 고른다.
 * - local(기본): 로컬 디스크 (.data/uploads), /files/... 로 서빙
 * - supabase: Supabase Storage REST API (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, 공개 버킷 SUPABASE_STORAGE_BUCKET)
 * - s3: S3 호환 저장소 (Cloudflare R2 / AWS S3 / Supabase S3 프로토콜)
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

class SupabaseStorage implements StorageDriver {
  private base = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  private bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "uploads";

  async put(key: string, body: Uint8Array, contentType: string) {
    assertSafeKey(key);
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const res = await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
        apikey: secret,
        "content-type": contentType,
        "cache-control": "31536000",
        "x-upsert": "true",
      },
      body: Buffer.from(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error(`[storage] supabase upload failed HTTP ${res.status}`, await res.text().catch(() => ""));
      throw new Error("파일을 저장하지 못했어요");
    }
    return { url: `${this.base}/storage/v1/object/public/${this.bucket}/${key}` };
  }
}

let driver: StorageDriver | undefined;

export function storage(): StorageDriver {
  driver ??=
    process.env.STORAGE_DRIVER === "s3"
      ? new S3Storage()
      : process.env.STORAGE_DRIVER === "supabase"
        ? new SupabaseStorage()
        : new LocalStorage();
  return driver;
}

/** 이 사용자가 업로드한 파일 경로인지 (프로필·게시글 이미지 검증용) */
export function isOwnUploadUrl(url: string, userId: string) {
  const prefixes = [`/files/u/${userId}/`];
  const s3Base = (process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "");
  if (s3Base) prefixes.push(`${s3Base}/u/${userId}/`);
  const supabase = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  if (supabase) prefixes.push(`${supabase}/storage/v1/object/public/${process.env.SUPABASE_STORAGE_BUCKET ?? "uploads"}/u/${userId}/`);
  return prefixes.some((p) => url.startsWith(p));
}

export async function readLocalFile(key: string) {
  assertSafeKey(key);
  const root = localRoot();
  const file = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!file.startsWith(root + path.sep)) throw new Error("잘못된 파일 경로입니다");
  return readFile(file);
}
