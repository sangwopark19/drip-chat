import { deepStrictEqual } from "node:assert";

// 탈퇴 화면의 잔액 소멸·미지급 수익 안내는 남긴다. 지갑 기능과 이동 경로는 두 OS에서 모두 금지한다.
const webOnly = [
  "/earnings", "/donations", "/confirmations", "/payouts", "/me/stars", "/star-shop", "/creator-club",
  "confirmRef", "legacyFanAward", "PayoutLogin", "후원", "제작자 수익", "정산 신청", "정산 확인",
];

export function checkReaderApp(bytes, file) {
  // Hermes 문자열 테이블은 한글 문자열을 UTF-16으로도 저장한다.
  for (const marker of webOnly) {
    if (bytes.includes(marker) || bytes.includes(Buffer.from(marker, "utf16le")))
      throw Error("앱에 웹 전용 기능 포함 " + file + " " + marker);
  }
  // 탈퇴 안내 한 줄만 예외다. 다른 화면이나 교환·수익 문구는 계속 차단한다.
  for (const encoding of ["utf8", "utf16le"]) {
    const marker = Buffer.from("플로린", encoding);
    const index = bytes.indexOf(marker);
    if (index < 0) continue;
    const notice = Buffer.from("남은 플로린 ", encoding);
    const start = index - Buffer.byteLength("남은 ", encoding);
    if ((file !== "Account.tsx" && file !== "release") || start < 0 ||
        !bytes.subarray(start, start + notice.length).equals(notice) || bytes.indexOf(marker, index + marker.length) >= 0)
      throw Error("앱에 탈퇴 고지 외 플로린 표시 " + file);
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
