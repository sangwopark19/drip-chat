import "server-only";
import { z } from "zod";
import { kstDay, shiftDay } from "@/lib/points";
import { CREATIVES, type Creative } from "./creatives";
import { type Issue, type Spend } from "./spend";
import { saveReport, validSpend } from "./spend-store";

type Network = "meta" | "tiktok";
type Request = (url: URL, options: RequestInit) => Promise<Response>;
const id = z.string().regex(/^\d{5,25}$/);
const accountsSchema = z.object({
  youtube: z.string().regex(/^\d{10}$/), meta: id, tiktok: id,
  tiktokAds: z.record(id, z.enum(["ugc_box_a", "ugc_box_b"])),
});
export function accounts() {
  try {
    return accountsSchema.parse(JSON.parse(process.env.AD_SPEND_ACCOUNTS ?? ""));
  } catch { return null; }
}
type Accounts = z.infer<typeof accountsSchema>;

const money = z.union([z.string().regex(/^\d{1,11}(?:\.\d{1,6})?$/), z.number().min(0).max(99_999_999_999)]);
const metaPage = z.object({
  data: z.array(z.object({ date_start: z.iso.date(), date_stop: z.iso.date(), ad_id: id, ad_name: z.string(),
    campaign_name: z.string(), account_currency: z.literal("KRW"), spend: money,
    publisher_platform: z.string().optional(), platform_position: z.string().optional() })),
  paging: z.object({ next: z.string().optional(), cursors: z.object({ after: z.string().min(1) }).optional() }).optional(),
});
const ttPage = z.object({
  list: z.array(z.object({ dimensions: z.object({ ad_id: id, stat_time_day: z.string().regex(/^\d{4}-\d\d-\d\d(?: 00:00:00)?$/) }),
    metrics: z.object({ spend: money }),
  })),
  page_info: z.object({ page: z.int(), total_page: z.int().nonnegative(), total_number: z.int().nonnegative() }),
});

class Problem extends Error {
  constructor(readonly issue: Issue) { super(issue); }
}
type Item = Spend & { ad: string };
function totals(items: Item[], from: string, to: string) {
  const daily = new Map<string, Spend>(), seen = new Set<string>();
  for (const item of items) {
    if (item.day < from || item.day > to || seen.has(item.day + "/" + item.ad)) throw new Problem("format");
    seen.add(item.day + "/" + item.ad);
    const key = item.day + "/" + item.creative;
    const prev = daily.get(key);
    daily.set(key, { day: item.day, creative: item.creative, amount: (prev?.amount ?? 0) + item.amount });
  }
  // 모든 세트의 실제 지출을 합친 다음 한 번만 원 단위로 반올림한다.
  return Array.from(daily.values(), r => ({ ...r, amount: Math.round(r.amount) }));
}

function apiReader(network: Network, config: Accounts, token: string, request: Request) {
  const signal = AbortSignal.timeout(25_000);
  const meta = network === "meta";
  const base = meta ? "https://graph.facebook.com/v27.0/act_" + config.meta : "https://business-api.tiktok.com/open_api/v1.3";
  return async function get(path: string, params: Record<string, string>) {
    const url = new URL(base + path);
    url.search = new URLSearchParams(params).toString();
    const headers = new Headers();
    headers.set(meta ? "Authorization" : "Access-Token", meta ? "Bearer " + token : token);
    const res = await request(url, { signal, headers, redirect: "error", cache: "no-store" });
    if (!meta && res.headers.has("x-tt-ads-throttle")) throw new Problem("format");
    if (res.status === 401 || res.status === 403) throw new Problem("auth");
    if (!res.ok && res.status !== 400) throw new Problem("unavailable");
    const body = await res.json();
    if (meta ? [10, 190, 200].includes(body?.error?.code) : [40100, 40102, 40103, 40104, 40105].includes(body?.code))
      throw new Problem("auth");
    if (!res.ok || (meta ? body?.error : body?.code !== 0)) throw new Problem("unavailable");
    return meta ? body : body.data;
  };
}

async function metaRows(get: ReturnType<typeof apiReader>, config: Accounts, from: string, to: string, placements: boolean) {
  const items: (z.infer<typeof metaPage>["data"][number] & { ad_name: "chae_reel_a" | "chae_reel_b" })[] = [];
  z.object({ currency: z.literal("KRW"), timezone_name: z.literal("Asia/Seoul"),
    account_id: z.literal(config.meta) }).parse(await get("", { fields: "account_id,currency,timezone_name" }));
  let after = "";
  for (let page = 0; page < 30; page++) {
    const result = metaPage.parse(await get("/insights", {
      fields: "date_start,date_stop,ad_id,ad_name,campaign_name,account_currency,spend",
      time_range: JSON.stringify({ since: from, until: to }), time_increment: "1", level: "ad", limit: "500",
      ...(placements ? { breakdowns: "publisher_platform,platform_position" } : {}),
      ...(after ? { after } : {}),
    }));
    for (const row of result.data) {
      if (row.date_start !== row.date_stop) throw new Problem("format");
      if (row.ad_name !== "chae_reel_a" && row.ad_name !== "chae_reel_b") continue;
      if (row.campaign_name !== CREATIVES[row.ad_name].campaign) continue;
      if (placements && (!row.publisher_platform || !row.platform_position)) throw new Problem("format");
      items.push({ ...row, ad_name: row.ad_name });
    }
    if (!result.paging?.next) return items;
    // next에는 인증 정보가 포함될 수 있다. 서버 주소는 고정하고 다음 커서만 사용한다.
    const cursor = result.paging.cursors?.after;
    if (!cursor || cursor === after) throw new Problem("format");
    after = cursor;
  }
  throw new Problem("format");
}

/** 노출 위치별 비용은 매체 원본을 읽기만 한다. 소재별 원장에는 다시 합산하지 않는다. */
export async function metaPositions(config: Accounts, token: string, from: string, to: string, request: Request = fetch) {
  const rows = await metaRows(apiReader("meta", config, token, request), config, from, to, true);
  const seen = new Set<string>();
  const daily = new Map<string, { day: string; reels: number; instagram: number; total: number }>();
  let found = false;
  for (const row of rows) {
    const day = row.date_start;
    const key = JSON.stringify([day, row.ad_id, row.publisher_platform, row.platform_position]);
    if (seen.has(key) || day < from || day > to) throw new Problem("format");
    seen.add(key);
    const entry = daily.get(day) ?? { day, reels: 0, instagram: 0, total: 0 };
    const amount = Number(row.spend);
    entry.total += amount;
    if (row.publisher_platform === "instagram") {
      entry.instagram += amount;
      if (row.platform_position === "reels" || row.platform_position === "instagram_reels") {
        entry.reels += amount;
        found = true;
      }
    }
    daily.set(day, entry);
  }
  if (!found) return [];
  return [...daily.values()].sort((a, b) => b.day.localeCompare(a.day)).map(r => ({
    day: r.day, reels: Math.round(r.reels), instagram: Math.round(r.instagram), total: Math.round(r.total),
  }));
}

export async function fetchSpend(network: Network, config: Accounts, token: string, at: Date, request: Request = fetch) {
  const to = kstDay(at), from = shiftDay(to, -7), items: Item[] = [];
  const get = apiReader(network, config, token, request);
  if (network === "meta") {
    const rows = await metaRows(get, config, from, to, false);
    return totals(rows.map(row => ({
      ad: row.ad_id, day: row.date_start, creative: row.ad_name, amount: Number(row.spend),
    })), from, to);
  }
  const info = await get("/advertiser/info/", {
    advertiser_ids: JSON.stringify([config.tiktok]), fields: '["advertiser_id","currency","timezone"]',
  });
  z.object({ list: z.tuple([z.object({ advertiser_id: z.literal(config.tiktok), currency: z.literal("KRW"),
    timezone: z.literal("Asia/Seoul") })]) }).parse(info);
  let read = 0;
  for (let page = 1; page <= 30; page++) {
    const report = ttPage.parse(await get("/report/integrated/get/", {
      advertiser_id: config.tiktok, report_type: "BASIC", data_level: "AUCTION_AD",
      dimensions: '["ad_id","stat_time_day"]', metrics: '["spend"]', start_date: from, end_date: to,
      // 기본값 STATUS_NOT_DELETE로 조회하면 중지 후 삭제한 광고의 과거 비용이 집계에서 빠진다.
      filtering: JSON.stringify(["campaign_status", "adgroup_status", "ad_status"].map(field_name => ({
        field_name, filter_type: "IN", filter_value: '["STATUS_ALL"]',
      }))),
      page_size: "500", page: String(page),
    }));
    if (page !== report.page_info.page) throw new Problem("format");
    read += report.list.length;
    for (const row of report.list) {
      const ad = row.dimensions.ad_id;
      const creative: Creative | undefined = config.tiktokAds[ad];
      if (creative) items.push({ ad, day: row.dimensions.stat_time_day.slice(0, 10), creative, amount: Number(row.metrics.spend) });
    }
    if (page >= report.page_info.total_page) {
      if (read !== report.page_info.total_number) throw new Problem("format");
      return totals(items, from, to);
    }
  }
  throw new Problem("format");
}

export async function syncApi(network: Network, at = new Date(), request: Request = fetch): Promise<Issue | "unconfigured" | "ok"> {
  const token = network === "meta" ? process.env.AD_SPEND_META_TOKEN : process.env.AD_SPEND_TIKTOK_TOKEN;
  if (!token) return "unconfigured";
  const config = accounts();
  let issue: Issue | null = null, rows: Spend[] = [];
  try {
    if (!config) throw new Problem("config");
    rows = await fetchSpend(network, config, token, at, request);
    if (!rows.length) issue = "empty";
    else if (!validSpend(network, rows, at, 8)) issue = "format";
  } catch (e) {
    issue = e instanceof Problem ? e.issue : e instanceof z.ZodError ? "format" : "unavailable";
  }
  await saveReport(network, "api", issue ? { issue } : { rows }, at);
  return issue ?? "ok";
}
