import "server-only";
import { createHash } from "node:crypto";
import { CREATIVES } from "./creatives";

export const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");

// Google Ads의 자체 실행 환경에 붙여 넣는 코드. Google API 토큰, 이메일, 클릭 정보는 전송하지 않는다.
export function googleScript(customer: string, key: string) {
  const campaign = CREATIVES.return_dialogue.campaign;
  return `function main() {
  const account = AdsApp.currentAccount();
  if (account.getCustomerId().replace(/-/g, '') !== '${customer}' ||
      account.getCurrencyCode() !== 'KRW' || account.getTimeZone() !== 'Asia/Seoul') {
    throw Error('아른 계정, 원화, 한국 시간대를 확인하세요.');
  }
  const now = Date.now();
  const day = offset => Utilities.formatDate(new Date(now - offset * 86400000), 'Asia/Seoul', 'yyyy-MM-dd');
  const query = "SELECT segments.date, ad_group_ad.ad.id, metrics.cost_micros FROM ad_group_ad " +
    "WHERE campaign.name = '${campaign}' AND ad_group_ad.ad.name = 'return_dialogue' " +
    "AND segments.date BETWEEN '" + day(7) + "' AND '" + day(0) + "'";
  const result = AdsApp.search(query);
  const totals = {}, seen = {};
  while (result.hasNext()) {
    const row = result.next();
    const date = row.segments.date;
    const id = date + '/' + row.adGroupAd.ad.id;
    const cost = Number(row.metrics.costMicros);
    if (seen[id] || !Number.isSafeInteger(cost) || cost < 0) throw Error('중복 또는 금액 오류');
    seen[id] = true;
    totals[date] = (totals[date] || 0) + cost;
  }
  const rows = Object.keys(totals).sort().map(date => ({
    day: date, creative: 'return_dialogue', amount: Math.round(totals[date] / 1000000)
  }));
  Logger.log('아른 쇼츠 일별 지출 ' + JSON.stringify(rows));
  if (AdsApp.getExecutionInfo().isPreview()) return;
  const response = UrlFetchApp.fetch('https://areun.ai/api/ads/google-spend', {
    method: 'post', contentType: 'application/json', followRedirects: false, muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ${key}' },
    payload: JSON.stringify({ at: now, rows })
  });
  if (response.getResponseCode() !== 200) throw Error('아른 전송 실패 ' + response.getResponseCode());
}`;
}
