import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { analyticsEvents, analyticsSessions } from "@/db/schema";
import { auth } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { isOfficeIp } from "./audience";
import { isUntrackedPath, MAX_BATCH, sanitizePath, sanitizeReferrer, sanitizeSearch } from "./shared";
import { parseUserAgent } from "./user-agent";

/*
 * 브라우저 수집기(lib/analytics/tracker.ts)가 보낸 묶음을 검사해 저장한다.
 * 방문 분석을 끈 브라우저의 방문(c=0)은 페이지 조회와 체류 시간만 받고 클릭·이벤트·로그인 연결은 버린다.
 * (c=1은 2026-12-11 전에는 쿠키 '모두 허용' 동의, 그 뒤로는 방문 분석을 끄지 않은 브라우저라는 뜻이다)
 */

/** 한 묶음의 최대 크기 (sendBeacon 한도 64KB 안) */
export const MAX_BODY_BYTES = 60_000;

const id = z.string().regex(/^[A-Za-z0-9_-]{8,40}$/);
const text = (max: number) => z.string().max(max * 4).transform((v) => v.slice(0, max));
const int = (min: number, max: number) => z.number().finite().transform((v) => Math.min(max, Math.max(min, Math.round(v))));
const ratio = z.number().finite().transform((v) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000)));

const pageview = z.object({ k: z.literal("pv"), i: id, p: text(300), q: text(300).default(""), t: text(200).default(""), ts: z.number(), vw: int(0, 10_000).optional() });
const leave = z.object({ k: z.literal("end"), i: id, d: int(0, 6 * 3600 * 1000), sd: int(0, 100) });
const click = z.object({
  k: z.literal("click"),
  i: id,
  p: text(300),
  q: text(300).default(""),
  ts: z.number(),
  /** 문서 기준 좌표, 화면 너비, 문서 높이 */
  x: int(0, 100_000),
  y: int(0, 1_000_000),
  vw: int(0, 10_000),
  dh: int(0, 1_000_000),
  /** 누른 요소의 CSS 경로와 그 안에서의 위치(0~1) */
  sel: text(800).default(""),
  ox: ratio.default(0),
  oy: ratio.default(0),
  tag: text(20).default(""),
  tx: text(80).default(""),
  hr: text(300).default(""),
});
const named = z.object({
  k: z.literal("ev"),
  i: id,
  p: text(300),
  ts: z.number(),
  n: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  pr: z.record(z.string().max(40), z.union([z.string().max(200), z.number().finite(), z.boolean()])).default({}),
});

const itemSchema = z.discriminatedUnion("k", [pageview, leave, click, named]);
type Item = z.output<typeof itemSchema>;

const batchSchema = z.object({
  s: id,
  v: id.optional(),
  c: z.union([z.literal(0), z.literal(1)]),
  m: z
    .object({
      l: text(300).default(""),
      r: text(1000).default(""),
      u: z.record(z.string(), z.string().max(400)).default({}),
      sw: int(0, 20_000).optional(),
      sh: int(0, 20_000).optional(),
      lang: text(20).default(""),
      tz: text(60).default(""),
    })
    .default({ l: "", r: "", u: {}, lang: "", tz: "" }),
  // 항목은 하나씩 검사해 잘못된 항목만 버린다(묶음 전체를 잃지 않게).
  e: z.array(z.unknown()).max(MAX_BATCH),
});

export type CollectBatch = z.input<typeof batchSchema>;

/** 브라우저 시각은 서버 시각 앞뒤 범위 안일 때만 믿는다 (늦게 보낸 묶음의 순서를 지키려고) */
function eventTime(ts: number, now: number) {
  return ts > now - 15 * 60_000 && ts < now + 60_000 ? new Date(ts) : new Date(now);
}

function header(req: Request, name: string) {
  const v = req.headers.get(name);
  if (!v) return "";
  try {
    return decodeURIComponent(v).slice(0, 80);
  } catch {
    return v.slice(0, 80);
  }
}

function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export type CollectResult = { status: number; stored: number };

export async function collect(req: Request, raw: string): Promise<CollectResult> {
  if (raw.length > MAX_BODY_BYTES) return { status: 413, stored: 0 };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { status: 400, stored: 0 };
  }
  const parsed = batchSchema.safeParse(json);
  if (!parsed.success) {
    if (process.env.NODE_ENV !== "production") console.warn("[analytics] 형식이 맞지 않는 묶음", JSON.stringify(parsed.error.issues.slice(0, 3)));
    return { status: 400, stored: 0 };
  }
  const batch = parsed.data;
  const valid: Item[] = [];
  for (const raw of batch.e) {
    const item = itemSchema.safeParse(raw);
    if (item.success) valid.push(item.data);
    else if (process.env.NODE_ENV !== "production") console.warn("[analytics] 형식이 맞지 않는 항목", JSON.stringify(item.error.issues.slice(0, 2)));
  }

  const agent = parseUserAgent(req.headers.get("user-agent"));
  const ip = clientIp(req);
  if (agent.bot || isOfficeIp(ip)) return { status: 204, stored: 0 };

  const consent = batch.c === 1 && !!batch.v;
  const items = valid.filter((e) => (e.k === "end" ? true : !isUntrackedPath(sanitizePath(e.p))) && (consent || e.k === "pv" || e.k === "end"));
  if (items.length === 0) return { status: 204, stored: 0 };

  if (!(await rateLimit(`collect:${ip}`, 600, 60))) return { status: 429, stored: 0 };

  // 동의한 방문자가 로그인해 있으면 회원과 잇는다. 탈퇴로 계정을 지우면 이은 세션도 함께 지워진다(FK cascade).
  const session = await auth.api.getSession({ headers: req.headers, query: { disableRefresh: true } }).catch(() => null);
  // 분석을 끈 관리자도 익명 조회에 섞이지 않도록 한다. 켜진 경우 로그인 전 기록까지 조회 시 제외한다.
  if (!consent && session?.user.role === "admin") return { status: 204, stored: 0 };
  const userId = consent ? session?.user.id ?? null : null;

  const ownHost = new URL(req.url).hostname;
  const ref = sanitizeReferrer(batch.m.r, ownHost);
  const utm = (key: string) => (batch.m.u[key] ?? "").slice(0, 200);
  const pageviews = items.filter((e) => e.k === "pv").length;
  const others = items.filter((e) => e.k === "click" || e.k === "ev").length;
  const landing = items.find((e) => e.k === "pv");
  const landingPath = batch.m.l || (landing?.k === "pv" ? landing.p : "/");

  const now = Date.now();
  const rows: (typeof analyticsEvents.$inferInsert)[] = [];
  for (const e of items) {
    if (e.k === "pv") {
      rows.push({ id: e.i, sessionId: batch.s, type: "pageview", path: sanitizePath(e.p), search: sanitizeSearch(e.q), title: e.t, props: e.vw ? { vw: e.vw } : {}, createdAt: eventTime(e.ts, now) });
    } else if (e.k === "click") {
      const { x, y, vw, dh, sel, ox, oy, tag, tx, hr } = e;
      rows.push({
        id: e.i,
        sessionId: batch.s,
        type: "click",
        path: sanitizePath(e.p),
        search: sanitizeSearch(e.q),
        props: { x, y, vw, dh, sel, ox, oy, tag, tx, hr },
        createdAt: eventTime(e.ts, now),
      });
    } else if (e.k === "ev") {
      rows.push({ id: e.i, sessionId: batch.s, type: "event", name: e.n, path: sanitizePath(e.p), props: e.pr, createdAt: eventTime(e.ts, now) });
    }
  }

  // 여러 번 온 체류 기록은 항목별 최대치를 반영한다. 항목 수에 따라 연결을 반복해서 빌리지 않는다.
  const leaves = items.filter(e => e.k === "end").map(e => sql`(${e.i}::text, ${e.d}::int, ${e.sd}::int)`);
  // 요청 제한과 회원 확인은 앞에서 끝낸다. 세션 집계와 상세 기록은 전부 함께 반영한다.
  return db.transaction(async (tx) => {
    const [own] = await tx
      .insert(analyticsSessions)
      .values({
        id: batch.s,
        visitorId: consent ? batch.v : null,
        userId,
        consent,
        landingPath: sanitizePath(landingPath),
        referrer: ref.referrer,
        referrerHost: ref.host,
        utmSource: utm("utm_source"),
        utmMedium: utm("utm_medium"),
        utmCampaign: utm("utm_campaign"),
        utmTerm: utm("utm_term"),
        utmContent: utm("utm_content"),
        device: agent.device,
        browser: agent.browser,
        os: agent.os,
        screenWidth: batch.m.sw ?? null,
        screenHeight: batch.m.sh ?? null,
        language: batch.m.lang,
        timezone: batch.m.tz,
        country: header(req, "x-vercel-ip-country"),
        region: header(req, "x-vercel-ip-country-region"),
        city: header(req, "x-vercel-ip-city"),
        pageviews,
        events: others,
      })
      .onConflictDoUpdate({
        target: analyticsSessions.id,
        set: {
          lastSeenAt: sql`now()`,
          pageviews: sql`${analyticsSessions.pageviews} + ${pageviews}`,
          events: sql`${analyticsSessions.events} + ${others}`,
          // 동의 전 임시 세션을 동의 뒤에 이어 쓰면 방문자 ID·동의를 채운다. 로그인하면 회원을 잇는다.
          visitorId: sql`coalesce(${analyticsSessions.visitorId}, excluded.visitor_id)`,
          consent: sql`${analyticsSessions.consent} or excluded.consent`,
          userId: sql`coalesce(excluded.user_id, ${analyticsSessions.userId})`,
        },
        // 공용 기기에서 두 번째 계정이 첫 계정의 가입 유입·대화방 행동을 가져갈 수 없다.
        setWhere: sql`(${analyticsSessions.visitorId} is null or ${analyticsSessions.visitorId} = excluded.visitor_id)
          and (${analyticsSessions.userId} is null or excluded.user_id is null or ${analyticsSessions.userId}=excluded.user_id)`,
      })
      .returning({ id: analyticsSessions.id });
    if (!own) return { status: 409, stored: 0 };

    if (rows.length) await tx.insert(analyticsEvents).values(rows).onConflictDoNothing();
    if (leaves.length) {
      await tx.execute(sql`
        update ${analyticsEvents} as e
        set duration_ms = greatest(coalesce(e.duration_ms, 0), v.duration),
            scroll_depth = greatest(coalesce(e.scroll_depth, 0), v.depth)
        from (
          select id, max(duration) as duration, max(depth) as depth
          from (values ${sql.join(leaves, sql`, `)}) as input(id, duration, depth)
          group by id
        ) v
        where e.id = v.id and e.session_id = ${batch.s} and e.type = 'pageview'
      `);
    }
    return { status: 204, stored: rows.length };
  });
}
