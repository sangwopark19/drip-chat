import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { fetchSpend, metaPositions } from "./spend-api";
import { googleScript } from "./google-script";
import { validSpend } from "./spend-store";
import { kstDay, shiftDay } from "@/lib/points";
import { GET } from "@/app/api/cron/ad-spend/route";

const config = { meta: "12345", youtube: "1231231234", tiktok: "9999999999999999999",
  tiktokAds: { "99999999999999991": "ugc_box_a", "99999999999999992": "ugc_box_b" } } as const;
const at = new Date("2026-12-21T15:00:00.000Z");
const day = "2026-12-22";
const info = { account_id: config.meta, currency: "KRW", timezone_name: "Asia/Seoul" };
const ad = { ad_id: "10101", ad_name: "chae_reel_a", campaign_name: "areun_ig_dec26", date_start: day, date_stop: day,
  account_currency: "KRW", spend: "10.44" };

test("메타는 지정 계정에서 커서로 끝까지 읽고 동일 소재 지출을 더한 뒤 반올림한다", async () => {
  let calls = 0;
  const rows = await fetchSpend("meta", config, "fake", at, async (url, req) => {
    calls++;
    assert.equal(url.hostname, "graph.facebook.com");
    assert.equal(new Headers(req.headers).get("authorization"), "Bearer fake");
    assert.ok(!url.href.includes("fake"));
    if (calls === 1) return Response.json(info);
    assert.equal(url.searchParams.get("time_increment"), "1");
    assert.equal(url.searchParams.get("level"), "ad");
    assert.deepEqual(JSON.parse(url.searchParams.get("time_range")!), { since: "2026-12-15", until: day });
    if (calls === 2) return Response.json({ data: [ad], paging: { next: "https://example.invalid", cursors: { after: "next" } } });
    assert.equal(url.searchParams.get("after"), "next");
    return Response.json({ data: [{ ...ad, ad_id: "20202" }, { ...ad, campaign_name: "other", spend: "99999" },
      { ...ad, ad_id: "30303", ad_name: "chae_reel_b", spend: "0" }] });
  });
  assert.equal(calls, 3);
  assert.deepEqual(rows, [{ creative: "chae_reel_a", day, amount: 21 }, { creative: "chae_reel_b", day, amount: 0 }]);
});

test("통화·시간대·권한·파싱 오류와 중복·불완전한 페이지는 하나도 반영하지 않는다", async () => {
  for (const result of [{ data: [ad, ad] }, { data: [{ ...ad, spend: "" }] }, { data: [{ ...ad, spend: "-2" }] },
    { data: [ad], paging: { next: "a" } }, { error: { code: 190, message: "private" } }]) {
    await assert.rejects(fetchSpend("meta", config, "fake", at, async url =>
      Response.json(url.pathname.endsWith("insights") ? result : info)), e => !(e as Error).message.includes("private"));
  }
  for (const i of [{ ...info, currency: "USD" }, { ...info, timezone_name: "America/New_York" }])
    await assert.rejects(fetchSpend("meta", config, "fake", at, async () => Response.json(i)));
});

test("틱톡은 큰 광고 ID를 문자열로 유지하며 날짜별 지출과 페이지 총 행 수를 확인한다", async () => {
  const call = (total: number, truncated = false) => fetchSpend("tiktok", config, "fake", at, async (url, req) => {
    assert.equal(new Headers(req.headers).get("Access-Token"), "fake");
    if (url.pathname.endsWith("/info/")) return Response.json({ code: 0, data: { list: [
      { advertiser_id: config.tiktok, currency: "KRW", timezone: "Asia/Seoul" },
    ] } });
    assert.equal(url.searchParams.get("advertiser_id"), config.tiktok);
    assert.equal(url.searchParams.get("data_level"), "AUCTION_AD");
    assert.deepEqual(JSON.parse(url.searchParams.get("filtering")!), ["campaign_status", "adgroup_status", "ad_status"].map(field_name => ({
      field_name, filter_type: "IN", filter_value: '["STATUS_ALL"]',
    })));
    const page = Number(url.searchParams.get("page"));
    return Response.json({ code: 0, data: { list: [{ dimensions: {
      stat_time_day: day + " 00:00:00", ad_id: "9999999999999999" + page }, metrics: { spend: String(10 * page) },
    }], page_info: { page, total_page: 2, total_number: total } } }, truncated ? { headers: { "x-tt-ads-throttle": "1" } } : {});
  });
  assert.deepEqual(await call(2), [{ day, creative: "ugc_box_a", amount: 10 }, { day, creative: "ugc_box_b", amount: 20 }]);
  await assert.rejects(call(3));
  await assert.rejects(call(2, true));
});

test("쇼츠 스크립트 미리보기는 외부 호출 없이 끝나고 실행 시 원화 일별 합만 전송한다", () => {
  const script = googleScript(config.youtube, "sample");
  let calls = 0;
  function execute(preview: boolean) {
    const rows = [1000001, 2800000].map((costMicros, id) => ({
      segments: { date: day }, adGroupAd: { ad: { id } }, metrics: { costMicros },
    }));
    runInNewContext(script + "\nmain()", {
      Utilities: { formatDate: kstDay }, Logger: { log() {} },
      AdsApp: {
        currentAccount: () => ({ getCustomerId: () => "123-123-1234", getCurrencyCode: () => "KRW", getTimeZone: () => "Asia/Seoul" }),
        getExecutionInfo: () => ({ isPreview: () => preview }),
        search: (q: string) => {
          assert.match(q, /chae_xmas26_shorts/);
          assert.match(q, /return_dialogue/);
          return { hasNext: () => !!rows.length, next: () => rows.shift() };
        },
      },
      UrlFetchApp: { fetch(url: string, req: {payload:string}) {
        calls++;
        assert.equal(url, "https://areun.ai/api/ads/google-spend");
        assert.deepEqual(JSON.parse(req.payload).rows, [{ day, creative: "return_dialogue", amount: 4 }]);
        return { getResponseCode: () => 200 };
      } },
    });
  }
  execute(true);
  assert.equal(calls, 0);
  execute(false);
  assert.equal(calls, 1);
});

test("수집 시각의 한국 날짜와 매체가 일치해야 하며 크론 인증을 확인한다", async () => {
  const row = { creative: "return_dialogue", day, amount: 0 };
  assert.deepEqual(validSpend("youtube", [row], at), [row]);
  assert.equal(validSpend("meta", [row], at), null);
  for (const offset of [-8, 1])
    assert.equal(validSpend("youtube", [{ ...row, day: shiftDay(day, offset) }], at, 8), null);
  process.env.CRON_SECRET = "test";
  delete process.env.AD_SPEND_META_TOKEN;
  delete process.env.AD_SPEND_TIKTOK_TOKEN;
  const req = (key: string) => new Request("https://example.invalid", { headers: { authorization: "Bearer " + key } });
  assert.equal((await GET(req("nope"))).status, 401);
  assert.deepEqual(await (await GET(req("test"))).json(), ["meta", "tiktok"].map(channel => ({ channel, status: "unconfigured" })));
});

test("메타 노출 위치별 지출에서 인스타그램 릴스만 분리하고 중복·누락은 거부한다", async () => {
  const reel = { ...ad, publisher_platform: "instagram", platform_position: "reels" };
  const run = (data: unknown[]) => metaPositions(config, "test", day, day, async url => {
    if (!url.pathname.endsWith("insights")) return Response.json(info);
    assert.equal(url.searchParams.get("breakdowns"), "publisher_platform,platform_position");
    return Response.json({ data });
  });
  const rows = await run([reel, { ...reel, ad_id: "22222", ad_name: "chae_reel_b" },
    { ...reel, platform_position: "feed", spend: "20" }, { ...reel, publisher_platform: "facebook", spend: "30" },
    { ...reel, campaign_name: "other", spend: "100" }]);
  assert.deepEqual(rows, [{ day, reels: 21, instagram: 41, total: 71 }]);
  assert.deepEqual(await run([{ ...reel, publisher_platform: "facebook" }]), []);
  await assert.rejects(run([reel, reel]));
  await assert.rejects(run([ad]));
});
