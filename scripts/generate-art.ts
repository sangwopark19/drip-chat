import "./env";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  BANNER_ART,
  CHARACTER_ART,
  CREATOR_ART,
  UI_ART,
  bannerImagePath,
  characterImagePath,
  creatorAvatarPath,
  uiImagePath,
  type BannerArt,
  type CharacterArt,
} from "./art/manifest";
import { markAiImage } from "./art/mark";

/**
 * 시드 이미지(public/seed/)와 앱 화면 이미지(public/images/)를 Venice로 만들어 저장한다.
 *   pnpm art:generate                 없는 이미지만 만든다
 *   pnpm art:generate --only kyle     경로에 kyle이 들어간 이미지만 다시 만든다 (쉼표로 여러 개)
 *   pnpm art:generate --force         전부 다시 만든다
 *   pnpm art:generate --dry           만들 목록만 보여 준다
 *
 * 모델: 기본은 GPT Image 2.5 Flare(gpt-image-2-5-flare, quality high)와 그 편집 모델(2026-10 사용자 지정, 장당 $0.07·편집 $0.08로
 * gpt-image-2의 $0.26·$0.34보다 싸다). 검열(위반·블러)되면 무검열 모델(grok)로 다시 만든다.
 * 성인 캐릭터의 선정적 연출(spicy)은 gpt-image-2가 막으므로 처음부터 무검열 모델을 쓴다.
 * 감정 변형과 표지는 기본 그림을 편집해 같은 인물로 유지한다.
 * 저장하는 파일에는 'AI 생성' 메타데이터를 넣는다(scripts/art/mark.ts, 앱이 만드는 AI 이미지와 같은 표시).
 */

const PUBLIC_DIR = path.resolve("public");
const LOG_FILE = path.resolve("scripts/art/generated.json");
const CONCURRENCY = 6;

/**
 * 2026-10 BL·HL 여성향 전환부터 한국 로맨스·BL 웹툰 표지 그림체로 만든다(레퍼런스: 여성향 캐릭터 채팅 사이트의 반실사 웹툰 표지).
 * 그 전에 만든 시드(카일 레이븐·한도윤·강도현 등)는 애니 가챠 그림체 그대로 두었다.
 */
const STYLE =
  "Polished Korean romance webtoon (manhwa) cover illustration in a refined semi-realistic style: strikingly handsome sharp-featured adults, elegant long proportions, clean confident line art, soft painterly cel shading with subtle watercolor texture, cinematic rim lighting, rich detailed background, high-end digital illustration, masterpiece quality.";
const NO_TEXT = "No text, no letters, no logo, no watermark, no signature.";
const NEGATIVE = "nude, nipples, genitals, explicit, lowres, bad anatomy, extra fingers, deformed hands, watermark, signature";

type Profile = {
  generate: { model: string; resolution?: string; quality?: string; aspects: string[] };
  edit: { model: string; resolution?: string; quality?: string; aspects: string[] };
};

const STANDARD: Profile = {
  generate: { model: "gpt-image-2-5-flare", resolution: "1K", quality: "high", aspects: ["1:1", "3:2", "16:9", "21:9", "9:16", "2:3", "3:4", "4:5"] },
  // 편집 API는 quality를 받지 않는다 (기본 high).
  edit: { model: "gpt-image-2-5-flare-edit", resolution: "1K", aspects: ["1:1", "3:2", "16:9", "21:9", "9:16", "2:3", "3:4", "4:5"] },
};
const UNCENSORED: Profile = {
  generate: { model: "grok-imagine-image-2-0", resolution: "1K", quality: "medium", aspects: ["1:1", "16:9", "9:16", "3:4", "3:2", "2:3"] },
  edit: { model: "grok-imagine-quality-edit", resolution: "1K", aspects: ["1:1", "16:9", "9:16", "3:4", "3:2", "2:3"] },
};

type Job = {
  /** public 기준 경로 (/seed/...) */
  id: string;
  prompt: string;
  aspect: string;
  spicy: boolean;
  /** 편집할 원본 job id. 없으면 새로 생성 */
  from?: string;
  /** 저장 크기 (안쪽 맞춤) */
  size: [number, number];
};

const PORTRAIT: [number, number] = [768, 1024];

function coverPrompt(art: CharacterArt) {
  const title = art.subtitle
    ? `a stylized Korean title logo in two lines: a small top line that reads exactly "${art.subtitle}" and a large main line that reads exactly "${art.title}"`
    : `a large stylized Korean title logo that reads exactly "${art.title}"`;
  return [
    `Typography: across the lower-middle part of the image (clear of the very bottom edge) add ${title}, designed as ${art.titleStyle}.`,
    `Near the top edge, slightly right of center, add a small eye-catching ${art.calloutStyle ?? "red handwritten brush"} sticker that reads exactly "${art.callout}".`,
    "Use only these Korean texts, spelled exactly, with no other text, letters, watermark or signature.",
  ].join(" ");
}

function buildJobs(): Job[] {
  const jobs: Job[] = [];
  for (const [slug, art] of Object.entries(CHARACTER_ART)) {
    const spicy = Boolean(art.spicy);
    const scene = `${art.style ?? STYLE} ${art.base} Vertical 3:4 composition with the face in the upper third.`;
    if (!art.emotions?.length) {
      jobs.push({ id: characterImagePath(slug, "cover"), prompt: `${scene} This is a vertical web novel cover thumbnail. ${coverPrompt(art)}`, aspect: "3:4", spicy, size: PORTRAIT });
      continue;
    }
    const base = characterImagePath(slug, "default");
    jobs.push({ id: base, prompt: `${scene} ${NO_TEXT}`, aspect: "3:4", spicy, size: PORTRAIT });
    jobs.push({
      id: characterImagePath(slug, "cover"),
      from: base,
      prompt: `Turn this exact illustration into a vertical Korean web novel cover thumbnail. Keep the character, face, outfit, pose, background, colors and art style exactly the same. ${coverPrompt(art)}`,
      aspect: "3:4",
      spicy,
      size: PORTRAIT,
    });
    for (const e of art.emotions) {
      jobs.push({
        id: characterImagePath(slug, e.file),
        from: base,
        prompt: `The same character with an identical face, hairstyle, outfit, body type, background and art style. Change only the expression and pose: ${e.prompt}. ${NO_TEXT}`,
        aspect: "3:4",
        spicy,
        size: PORTRAIT,
      });
    }
    for (const a of art.assets ?? []) {
      jobs.push(
        a.mode === "edit"
          ? {
              id: characterImagePath(slug, a.file),
              from: base,
              prompt: `The same character with an identical face and the same art style. ${a.prompt}. ${NO_TEXT}`,
              aspect: "3:4",
              spicy,
              size: PORTRAIT,
            }
          : { id: characterImagePath(slug, a.file), prompt: `${art.style ?? STYLE} ${a.prompt} ${NO_TEXT}`, aspect: "3:4", spicy, size: PORTRAIT },
      );
    }
  }
  const scenes: [string, BannerArt, [number, number]][] = [
    ...Object.entries(BANNER_ART).map(([key, b]): [string, BannerArt, [number, number]] => [bannerImagePath(key), b, b.aspect === "4:5" ? [800, 1000] : [1600, 686]]),
    ...Object.entries(UI_ART).map(([key, b]): [string, BannerArt, [number, number]] => [uiImagePath(key), b, b.aspect === "4:5" ? [600, 750] : [1024, 576]]),
  ];
  for (const [id, b, size] of scenes) {
    const layout =
      b.aspect === "21:9"
        ? "Wide 21:9 banner composition: main subject on the right third, the left half calm, darker and softly out of focus so text can be overlaid."
        : "";
    const text = b.text ? `${b.text} Use only these Korean texts, spelled exactly, with no other text, watermark or signature.` : NO_TEXT;
    jobs.push({
      id,
      from: b.from,
      prompt: b.from ? `${b.prompt} ${text}` : `${b.style ?? STYLE} ${b.prompt} ${layout} ${text}`,
      aspect: b.aspect,
      spicy: Boolean(b.spicy),
      size,
    });
  }
  for (const [key, prompt] of Object.entries(CREATOR_ART)) {
    jobs.push({ id: creatorAvatarPath(key), prompt: `${prompt} Square profile picture composition. ${NO_TEXT}`, aspect: "1:1", spicy: false, size: [512, 512] });
  }
  return jobs;
}

// ── Venice ─────────────────────────────────────────────────────────────

class ContentBlocked extends Error {}
class FatalError extends Error {}
/** 크레딧 부족·키 오류로 멈춘 뒤 대기열에 남아 있던 작업 */
class Skipped extends Error {}

const BASE_URL = (process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "");

function closestAspect(aspect: string, allowed: string[]) {
  if (allowed.includes(aspect)) return aspect;
  const ratio = (a: string) => {
    const [w, h] = a.split(":").map(Number);
    return w / h;
  };
  return allowed.reduce((best, a) => (Math.abs(ratio(a) - ratio(aspect)) < Math.abs(ratio(best) - ratio(aspect)) ? a : best));
}

async function callVenice(job: Job, profile: Profile, input?: Buffer): Promise<{ bytes: Buffer; model: string }> {
  const spec = input ? profile.edit : profile.generate;
  const common = {
    model: spec.model,
    prompt: job.prompt,
    aspect_ratio: closestAspect(job.aspect, spec.aspects),
    ...(spec.resolution ? { resolution: spec.resolution } : {}),
    ...(spec.quality ? { quality: spec.quality } : {}),
    safe_mode: !job.spicy,
  };
  const body = input
    ? { ...common, image: input.toString("base64"), output_format: "webp" }
    : { ...common, negative_prompt: NEGATIVE, format: "webp", hide_watermark: true };

  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${BASE_URL}/image/${input ? "edit" : "generate"}`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.VENICE_API_KEY}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(300_000),
      body: JSON.stringify(body),
    });
    if (res.ok) {
      if (res.headers.get("x-venice-is-content-violation") === "true" || res.headers.get("x-venice-is-blurred") === "true") {
        throw new ContentBlocked(`${spec.model} 검열됨`);
      }
      if (input) return { bytes: Buffer.from(await res.arrayBuffer()), model: spec.model };
      const json = (await res.json()) as { images?: string[] };
      if (!json.images?.[0]) throw new Error(`${spec.model} 이미지 없음`);
      return { bytes: Buffer.from(json.images[0], "base64"), model: spec.model };
    }
    const detail = (await res.text()).slice(0, 300);
    if (res.status === 402) throw new FatalError(`Venice 크레딧 부족 (HTTP 402): ${detail}`);
    if (res.status === 401) throw new FatalError("VENICE_API_KEY가 올바르지 않습니다 (HTTP 401)");
    if ([400, 403, 422].includes(res.status) && /content|policy|safety|moderat|violat|nsfw/i.test(detail)) {
      throw new ContentBlocked(`${spec.model} 거부 (HTTP ${res.status}) ${detail}`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, attempt * 8000));
      continue;
    }
    throw new Error(`${spec.model} HTTP ${res.status} ${detail}`);
  }
}

async function render(job: Job, input?: Buffer) {
  if (!job.spicy) {
    try {
      return await callVenice(job, STANDARD, input);
    } catch (err) {
      if (!(err instanceof ContentBlocked)) throw err;
      console.log(`  ↳ ${job.id}: ${err.message} → 무검열 모델로 다시 만듭니다`);
    }
  }
  return callVenice(job, UNCENSORED, input);
}

// ── 실행 ───────────────────────────────────────────────────────────────

function limiter(max: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>) => {
    if (active >= max) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}

async function main() {
  const args = process.argv.slice(2);
  const onlyIndex = args.indexOf("--only");
  const only = onlyIndex >= 0 ? (args[onlyIndex + 1] ?? "").split(",").filter(Boolean) : [];
  const force = args.includes("--force");
  const dry = args.includes("--dry");

  const jobs = buildJobs();
  const fileOf = (id: string) => path.join(PUBLIC_DIR, id);
  const selected = jobs.filter((j) => (only.length ? only.some((o) => j.id.includes(o)) : force || !existsSync(fileOf(j.id))));
  console.log(`[art] 전체 ${jobs.length}장 중 ${selected.length}장을 만듭니다`);
  for (const j of selected) console.log(`  - ${j.id}${j.from ? ` (편집: ${j.from})` : ""}${j.spicy ? " [무검열]" : ""}`);
  if (dry || !selected.length) return;
  if (!process.env.VENICE_API_KEY) throw new Error(".env.local 에 VENICE_API_KEY 를 설정하세요");

  const log: Record<string, { model: string; at: string }> = existsSync(LOG_FILE) ? JSON.parse(await readFile(LOG_FILE, "utf8")) : {};
  const run = limiter(CONCURRENCY);
  const done = new Map<string, Promise<void>>();
  const failures: string[] = [];
  let fatal: Error | null = null;

  const produce = (job: Job): Promise<void> => {
    const existing = done.get(job.id);
    if (existing) return existing;
    const task = (async () => {
      if (job.from) {
        const parent = jobs.find((j) => j.id === job.from)!;
        if (selected.includes(parent)) await produce(parent);
        if (!existsSync(fileOf(job.from))) throw new Error(`원본 이미지가 없습니다: ${job.from}`);
      }
      if (fatal) return;
      const input = job.from ? await sharp(await readFile(fileOf(job.from))).png().toBuffer() : undefined;
      const started = Date.now();
      // 크레딧 부족·키 오류가 나면 대기 중인 작업은 요청하지 않는다. 슬롯을 내주기 전에 기록해 바로 멈추게 한다.
      const { bytes, model } = await run(async () => {
        if (fatal) throw new Skipped();
        try {
          return await render(job, input);
        } catch (err) {
          if (err instanceof FatalError) fatal = err;
          throw err;
        }
      });
      const out = fileOf(job.id);
      await mkdir(path.dirname(out), { recursive: true });
      const webp = await sharp(bytes)
        .resize(job.size[0], job.size[1], { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();
      await writeFile(out, markAiImage(webp));
      log[job.id] = { model, at: new Date().toISOString() };
      console.log(`[art] ✓ ${job.id} · ${model} · ${((Date.now() - started) / 1000).toFixed(0)}초`);
    })().catch((err: Error) => {
      if (err instanceof Skipped) {
        failures.push(`${job.id}: 중단됨`);
        return;
      }
      if (err instanceof FatalError) fatal = err;
      failures.push(`${job.id}: ${err.message}`);
      console.error(`[art] ✗ ${job.id}: ${err.message}`);
    });
    done.set(job.id, task);
    return task;
  };

  await Promise.all(selected.map(produce));
  const sorted = Object.fromEntries(Object.entries(log).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(LOG_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  if (fatal) throw fatal;
  if (failures.length) {
    console.error(`[art] 실패 ${failures.length}장. 같은 명령을 다시 실행하면 없는 이미지만 다시 만듭니다.`);
    process.exitCode = 1;
  } else {
    console.log("[art] 완료");
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
