import "server-only";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { SITE_IMAGE_PREFIXES } from "@/lib/chat-markdown";

/**
 * 파일 저장소 추상화. STORAGE_DRIVER로 고른다.
 * - local(기본): 로컬 디스크 (.data/uploads), /files/... 로 서빙
 * - supabase: Supabase Storage REST API (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, 공개 버킷 SUPABASE_STORAGE_BUCKET)
 * - s3: S3 호환 저장소 (Cloudflare R2 / AWS S3 / Supabase S3 프로토콜)
 * 지우기는 바로 하지 않고 대기열에 쌓아 매일 정기 작업이 한다(lib/storage-cleanup.ts).
 */
export interface StorageDriver {
  put(key: string, body: Uint8Array, contentType: string): Promise<{ url: string }>;
  /** put이 돌려주는 공개 주소 */
  url(key: string): string;
  /** 폴더(…/로 끝나는 접두어) 바로 아래 파일 키. 업로드 폴더는 한 단계라 하위 폴더는 보지 않는다 */
  list(folder: string): Promise<string[]>;
  /** 폴더 바로 아래 하위 폴더(…/로 끝남). gen/ 아래 사용자 폴더처럼 한 단계 더 들어가 훑을 때 쓴다 */
  folders(folder: string): Promise<string[]>;
  /** 파일 내용과 저장된 content-type(로컬 저장소는 기록하지 않아 null). 없는 파일이면 null */
  get(key: string): Promise<StoredFile | null>;
  /** 파일을 지운다. 이미 없는 파일도 지운 것으로 본다 */
  remove(keys: string[]): Promise<void>;
}

export type StoredFile = { bytes: Uint8Array; contentType: string | null };

const KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/;

export function assertSafeKey(key: string) {
  if (!KEY_PATTERN.test(key) || key.includes("..")) throw new Error("잘못된 파일 경로입니다");
}

function assertFolder(folder: string) {
  assertSafeKey(folder);
  if (!folder.endsWith("/")) throw new Error("잘못된 폴더 경로입니다");
}

const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

export function localRoot() {
  // 업로드 디렉터리는 런타임 데이터이므로 빌드 파일 추적에서 제외한다.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.STORAGE_LOCAL_DIR ?? ".data/uploads");
}

function localPath(key: string) {
  assertSafeKey(key);
  const root = localRoot();
  const file = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!file.startsWith(root + path.sep)) throw new Error("잘못된 파일 경로입니다");
  return file;
}

class LocalStorage implements StorageDriver {
  async put(key: string, body: Uint8Array) {
    const file = localPath(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
    return { url: this.url(key) };
  }

  url(key: string) {
    return `/files/${key}`;
  }

  private async entries(folder: string) {
    assertFolder(folder);
    return readdir(localPath(folder), { withFileTypes: true }).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
  }

  async list(folder: string) {
    return (await this.entries(folder)).filter((e) => e.isFile()).map((e) => `${folder}${e.name}`);
  }

  async folders(folder: string) {
    return (await this.entries(folder)).filter((e) => e.isDirectory()).map((e) => `${folder}${e.name}/`);
  }

  async get(key: string) {
    const bytes = await readFile(localPath(key)).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    return bytes && { bytes: new Uint8Array(bytes), contentType: null };
  }

  async remove(keys: string[]) {
    for (const key of keys) await rm(localPath(key), { force: true });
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
    return { url: this.url(key) };
  }

  url(key: string) {
    return `${(process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "")}/${key}`;
  }

  /** 폴더 바로 아래 파일 키와 하위 폴더(공통 접두어) */
  private async scan(folder: string) {
    assertFolder(folder);
    const files: string[] = [];
    const folders: string[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({ Bucket: process.env.S3_BUCKET, Prefix: folder, Delimiter: "/", ContinuationToken: token }),
      );
      for (const o of page.Contents ?? []) if (o.Key) files.push(o.Key);
      for (const p of page.CommonPrefixes ?? []) if (p.Prefix) folders.push(p.Prefix);
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return { files, folders };
  }

  async list(folder: string) {
    return (await this.scan(folder)).files;
  }

  async folders(folder: string) {
    return (await this.scan(folder)).folders;
  }

  async get(key: string) {
    assertSafeKey(key);
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
      if (!res.Body) return null;
      return { bytes: await res.Body.transformToByteArray(), contentType: res.ContentType ?? null };
    } catch (err) {
      if (err instanceof Error && (err.name === "NoSuchKey" || err.name === "NotFound")) return null;
      throw err;
    }
  }

  async remove(keys: string[]) {
    keys.forEach(assertSafeKey);
    for (const batch of chunks(keys, 1000)) {
      const res = await this.client.send(
        new DeleteObjectsCommand({ Bucket: process.env.S3_BUCKET, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
      );
      if (res.Errors?.length) {
        console.error("[storage] s3 delete failed", res.Errors.slice(0, 5));
        throw new Error("파일을 지우지 못했어요");
      }
    }
  }
}

/** Supabase Storage 목록 API 한 번에 받는 개수 */
const SUPABASE_LIST_PAGE = 100;

class SupabaseStorage implements StorageDriver {
  private base = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  private bucket = process.env.SUPABASE_STORAGE_BUCKET ?? "uploads";

  private auth() {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    return { authorization: `Bearer ${secret}`, apikey: secret };
  }

  async put(key: string, body: Uint8Array, contentType: string) {
    assertSafeKey(key);
    const res = await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, {
      method: "POST",
      headers: {
        ...this.auth(),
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
    return { url: this.url(key) };
  }

  url(key: string) {
    return `${this.base}/storage/v1/object/public/${this.bucket}/${key}`;
  }

  /** 폴더 바로 아래 파일 키와 하위 폴더 */
  private async scan(folder: string) {
    assertFolder(folder);
    const files: string[] = [];
    const folders: string[] = [];
    for (let offset = 0; ; offset += SUPABASE_LIST_PAGE) {
      // 목록 API는 접두어를 폴더로 읽는다(끝의 / 없이). 하위 폴더는 id가 null인 항목으로 온다.
      const res = await fetch(`${this.base}/storage/v1/object/list/${this.bucket}`, {
        method: "POST",
        headers: { ...this.auth(), "content-type": "application/json" },
        body: JSON.stringify({ prefix: folder.slice(0, -1), limit: SUPABASE_LIST_PAGE, offset, sortBy: { column: "name", order: "asc" } }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        console.error(`[storage] supabase list failed HTTP ${res.status}`, await res.text().catch(() => ""));
        throw new Error("파일 목록을 읽지 못했어요");
      }
      const page = (await res.json()) as { name: string; id: string | null }[];
      for (const o of page) {
        if (o.id) files.push(`${folder}${o.name}`);
        else folders.push(`${folder}${o.name}/`);
      }
      if (page.length < SUPABASE_LIST_PAGE) return { files, folders };
    }
  }

  async list(folder: string) {
    return (await this.scan(folder)).files;
  }

  async folders(folder: string) {
    return (await this.scan(folder)).folders;
  }

  async get(key: string) {
    assertSafeKey(key);
    // 공개 주소(CDN)가 아니라 인증 주소로 받아, 버킷에 지금 들어 있는 파일을 읽는다.
    const res = await fetch(`${this.base}/storage/v1/object/${this.bucket}/${key}`, {
      headers: this.auth(),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      // 없는 파일은 서버 버전에 따라 404 또는 400(본문 not_found)으로 온다.
      if (res.status === 404 || (res.status === 400 && /not[_ ]found/i.test(detail))) return null;
      console.error(`[storage] supabase download failed HTTP ${res.status}`, detail);
      throw new Error("파일을 읽지 못했어요");
    }
    return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get("content-type") };
  }

  async remove(keys: string[]) {
    keys.forEach(assertSafeKey);
    for (const batch of chunks(keys, SUPABASE_LIST_PAGE)) {
      const res = await fetch(`${this.base}/storage/v1/object/${this.bucket}`, {
        method: "DELETE",
        headers: { ...this.auth(), "content-type": "application/json" },
        body: JSON.stringify({ prefixes: batch }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        console.error(`[storage] supabase delete failed HTTP ${res.status}`, await res.text().catch(() => ""));
        throw new Error("파일을 지우지 못했어요");
      }
    }
  }
}

/** 이름으로 저장소를 만든다. 앱은 storage()로 하나를 함께 쓰고, 테스트만 드라이버를 골라 만든다 */
export function createStorage(name = process.env.STORAGE_DRIVER): StorageDriver {
  return name === "s3" ? new S3Storage() : name === "supabase" ? new SupabaseStorage() : new LocalStorage();
}

let driver: StorageDriver | undefined;

export function storage(): StorageDriver {
  driver ??= createStorage();
  return driver;
}

/**
 * 답변 본문 ![](주소) 이미지로 보여 줄 수 있는 주소 접두어: 이 사이트 경로(/files/, /seed/)와 설정된 저장소의 공개 주소.
 * 외부 호스트는 추적·불법 호스팅 위험이 있어 넣지 않는다.
 */
export function publicImagePrefixes(): string[] {
  const prefixes: string[] = [...SITE_IMAGE_PREFIXES];
  const absolute = (url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") prefixes.push(parsed.href.endsWith("/") ? parsed.href : `${parsed.href}/`);
    } catch {
      // 설정이 없거나 잘못된 주소는 넣지 않는다.
    }
  };
  const s3Base = (process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "");
  if (s3Base) absolute(`${s3Base}/`);
  const supabase = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  if (supabase) absolute(`${supabase}/storage/v1/object/public/${process.env.SUPABASE_STORAGE_BUCKET ?? "uploads"}/`);
  return prefixes;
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
  return readFile(localPath(key));
}

/** 앱이 파일을 올리는 폴더: 업로드(u/<사용자>/), AI 이미지(gen/<사용자>/), 음성 듣기(tts/<대화방>/) */
export const STORAGE_FOLDERS = ["u/", "gen/", "tts/"] as const;

/** 설정된 저장소의 공개 주소면 파일 키를, 시드 이미지(/seed/)·외부 주소·앱이 올리지 않은 경로면 null을 돌려준다 */
export function storageKeyOf(url: string): string | null {
  const base = storage().url("");
  if (!url.startsWith(base)) return null;
  const key = url.slice(base.length);
  if (!KEY_PATTERN.test(key) || key.includes("..") || key.endsWith("/")) return null;
  return STORAGE_FOLDERS.some((f) => key.startsWith(f)) ? key : null;
}
