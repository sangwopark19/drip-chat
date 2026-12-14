import "./env";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { IMAGE_GENDERS, IMAGE_STYLES, imageStylePreview, type ImageGender, type ImageStyleId } from "../src/lib/image-styles";
import { markAiImage } from "./art/mark";

/**
 * AI 이미지 화면의 스타일 견본(public/images/ai-style/{성별}/{스타일}.webp)을 프로 생성과 같은 모델로 만든다.
 *   pnpm art:styles                  없는 견본만 만든다
 *   pnpm art:styles --only male/pure 경로에 그 글자가 들어간 견본만 다시 만든다 (쉼표로 여러 개)
 *   pnpm art:styles --force          전부 다시 만든다
 * 모델은 프로 생성과 같은 GPT Image 2.5 Flare medium(장당 $0.04)이라 견본이 실제 결과와 같은 그림체를 보여 준다.
 * 저장하는 파일에는 'AI 생성' 메타데이터를 넣는다(scripts/art/mark.ts, 앱이 만드는 AI 이미지와 같은 표시).
 */

const MODEL = "gpt-image-2-5-flare";
const QUALITY = "medium";
const SIZE: [number, number] = [384, 512];
const CONCURRENCY = 4;

/** 스타일마다 그 분위기가 잘 드러나는 성인 인물·장면 (자체 작성) */
const SUBJECTS: Record<ImageGender, Record<ImageStyleId, string>> = {
  male: {
    pure: "a gentle handsome adult Korean man with tousled black hair in a black shirt, soft smile, upper body, pale blue sky with soft clouds",
    fresh: "a cheerful adult man with light brown hair in an open plaid shirt over a white tee and a backpack, waving and smiling on a sunny green campus",
    romance: "a cold aristocratic adult man with black hair in an ornate dark noble coat with fur trim, snowy gothic castle behind him",
    anime: "a flamboyant adult man with pink hair and green eyes in a high-collared iridescent jacket buttoned to the neck, prismatic light shards around him",
    cartoon: "a calm adult man with silver hair in a white shirt and black slacks, hands in pockets, bright simple room",
    oriental: "a mysterious adult swordsman with long red hair in a red and black hanbok robe and a black wide-brimmed gat hat, full moon night",
  },
  female: {
    pure: "a graceful adult woman with long platinum blonde hair in a modest long-sleeved high-neck white lace dress, soft glow, glittering night city lights behind her",
    fresh: "a joyful adult woman with long light blue hair in a white blouse, arms raised to the sky, sparkling summer sea behind her",
    romance: "an elegant adult noblewoman with long black hair in a high-collared long-sleeved black velvet gown and a silver tiara, candlelit gothic palace hall",
    anime: "a lively adult woman with long pink twin tails and violet eyes in a cute long-sleeved purple jacket with ribbons over a turtleneck, sparkles around her",
    cartoon: "a chic adult woman with a short black bob in a cream knit top and wide trousers, standing in a bright simple studio",
    oriental: "a fierce adult swordswoman with long black hair in dark flowing martial arts robes holding a sword, misty mountain cliffs",
  },
};

const NO_TEXT =
  "Every person is an adult, fully clothed with modest covered necklines. Single character, centered, knees-up or upper body. No text, no letters, no logo, no watermark.";
/** Venice 세이프 모드가 흐리게 가린 결과는 다시 그린다 (실측 2026-11-02: 드레스·무대 의상 4/12장이 가려짐) */
const ATTEMPTS = 3;

function args() {
  const argv = process.argv.slice(2);
  const only = argv.includes("--only") ? (argv[argv.indexOf("--only") + 1] ?? "").split(",").filter(Boolean) : [];
  return { force: argv.includes("--force"), only };
}

async function generate(prompt: string) {
  const key = process.env.VENICE_API_KEY;
  if (!key) throw new Error("VENICE_API_KEY가 없어요");
  const res = await fetch("https://api.venice.ai/api/v1/image/generate", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(180_000),
    body: JSON.stringify({
      model: MODEL,
      prompt,
      aspect_ratio: "3:4",
      quality: QUALITY,
      format: "webp",
      hide_watermark: true,
      safe_mode: true,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  if (res.headers.get("x-venice-is-content-violation") === "true") throw new Error("검열됨");
  if (res.headers.get("x-venice-is-blurred") === "true") throw new Error("블러됨");
  const body = (await res.json()) as { images?: string[] };
  if (!body.images?.[0]) throw new Error("빈 응답");
  return Buffer.from(body.images[0], "base64");
}

async function main() {
  const { force, only } = args();
  const jobs = IMAGE_GENDERS.flatMap((g) => IMAGE_STYLES.map((s) => ({ gender: g.value, style: s })))
    .map((j) => ({ ...j, file: path.resolve("public" + imageStylePreview(j.gender, j.style.id)) }))
    .filter((j) => (only.length ? only.some((o) => j.file.includes(o)) : force || !existsSync(j.file)));
  console.log(`견본 ${jobs.length}장을 만들어요`);
  let next = 0;
  const failed: string[] = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        const prompt = `${job.style.prompt}. ${SUBJECTS[job.gender][job.style.id]}. ${NO_TEXT}`;
        try {
          let raw: Buffer | null = null;
          for (let attempt = 1; !raw; attempt++) {
            raw = await generate(prompt).catch((err: unknown) => {
              if (attempt >= ATTEMPTS) throw err;
              console.warn(`… ${job.gender}/${job.style.id} 다시 그려요 (${err instanceof Error ? err.message : err})`);
              return null;
            });
          }
          const out = markAiImage(await sharp(raw).resize(SIZE[0], SIZE[1], { fit: "cover" }).webp({ quality: 82 }).toBuffer());
          await mkdir(path.dirname(job.file), { recursive: true });
          await writeFile(job.file, out);
          console.log(`✓ ${job.gender}/${job.style.id} (${Math.round(out.length / 1024)}KB)`);
        } catch (err) {
          failed.push(`${job.gender}/${job.style.id}`);
          console.error(`✗ ${job.gender}/${job.style.id}`, err instanceof Error ? err.message : err);
        }
      }
    }),
  );
  if (failed.length) {
    console.error(`실패 ${failed.length}장: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}

void main();
