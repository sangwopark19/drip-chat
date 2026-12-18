import { deepStrictEqual } from "node:assert";

// 탈퇴 화면의 잔액 소멸·미지급 수익 안내는 남긴다. 지갑 기능과 이동 경로는 두 OS에서 모두 금지한다.
const webOnly = [
  "/earnings", "/donations", "/confirmations", "/payouts", "/me/stars", "/star-shop", "/creator-club",
  "confirmRef", "legacyFanAward", "PayoutLogin", "플로린", "후원", "제작자 수익", "정산 신청", "정산 확인",
];

export function checkReaderApp(bytes, file) {
  // Hermes 문자열 테이블은 한글 문자열을 UTF-16으로도 저장한다.
  for (const marker of webOnly) {
    if (bytes.includes(marker) || bytes.includes(Buffer.from(marker, "utf16le")))
      throw Error("앱에 웹 전용 기능 포함 " + file + " " + marker);
  }
}

export function checkAppLinks(expo) {
  deepStrictEqual(expo.ios.associatedDomains, ["applinks:m.areun.ai"]);
  deepStrictEqual(expo.android.intentFilters, [{
    action: "VIEW", autoVerify: true, category: ["BROWSABLE", "DEFAULT"],
    data: [{ scheme: "https", host: "m.areun.ai", path: "/return" }],
  }]);
}

export function inspectBundle(bytes) {
  const code = bytes.toString("latin1");
  if (!code.includes("m.areun.ai") || /127\.0\.0\.1:3817|ai\.areun\.mobile\.(dev|beta)|\/purchases\/mock|\/auth\/simulate|BEGIN PRIVATE KEY|mobile\.rc\.invalid/.test(code))
    throw Error("bundle");
  checkReaderApp(bytes, "release");
}
