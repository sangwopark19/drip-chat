import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as lucide from "lucide-react";
import sharp from "sharp";
import { mkdir, readFile } from "node:fs/promises";

// 앱 화면의 아이콘을 웹과 같은 lucide 원본에서 만든다. 네이티브 의존성 없이 tintColor로 색을 입힌다.
// 새 아이콘은 이름을 더하고 `node scripts/mobile/icons.mjs`를 실행한 뒤 만들어진 PNG를 함께 커밋한다.
const out = "apps/mobile/assets/ui/";
const icons = {
  search: "Search", close: "X", right: "ChevronRight", down: "ChevronDown", left: "ChevronLeft", bell: "Bell",
  settings: "Settings2", coins: "Coins", clock: "CalendarClock", stamp: "CalendarCheck", user: "UserRound",
  mail: "Mail", eye: "Eye", eyeOff: "EyeOff", check: "Check", shield: "ShieldCheck", lock: "LockKeyhole",
  ban: "Ban", heart: "Heart", megaphone: "Megaphone", file: "FileText", logout: "LogOut", receipt: "ReceiptText",
  chat: "MessageCircle", info: "Info", restore: "RotateCcw", pen: "PenLine", trash: "Trash2", image: "Image",
  voice: "Volume2", devices: "MonitorSmartphone", link: "Link2",
  // 하단 메뉴(웹 nav-items.ts와 같은 그림: 홈·채팅(chat)·만들기·마이(user))와 줄 메뉴, 도장 보너스
  home: "House", plus: "Plus", more: "MoreVertical", gift: "Gift",
  // 알림함 제목 옆의 톱니(웹 알림 화면과 같은 그림). settings는 조절 막대다.
  gear: "Settings",
};
await mkdir(out, { recursive: true });
async function save(name, svg, size) {
  for (const [suffix, scale] of [["", 1], ["@2x", 2], ["@3x", 3]]) {
    await sharp(Buffer.from(svg), { density: 72 * scale * 4 }).resize(size * scale, size * scale).png({ compressionLevel: 9 }).toFile(out + name + suffix + ".png");
  }
}
for (const [name, key] of Object.entries(icons)) {
  if (!lucide[key]) throw Error("없는 아이콘 " + key);
  await save(name, renderToStaticMarkup(createElement(lucide[key], { size: 24, color: "#000", strokeWidth: 2 })), 24);
}
// 간편 로그인 로고는 웹 버튼의 도형을 그대로 읽는다.
const social = await readFile("src/components/auth/social-auth.tsx", "utf8");
const shapes = social.slice(social.indexOf("function ProviderIcon")).match(/<svg[\s\S]*?<\/svg>/g);
if (shapes?.length !== 3) throw Error("간편 로그인 로고를 찾지 못했습니다.");
for (const [i, name] of ["kakao", "apple", "google"].entries()) {
  const paths = shapes[i].match(/<path[^>]*\/>/g).join("").replaceAll("currentColor", "#000");
  await save(name, `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${paths}</svg>`, 20);
}
// 머리의 로고는 웹뷰 홈과 같은 도형·간격(20px 표식, 6px 틈, 16px 글자)으로 그려 탭을 옮겨도 자리가 튀지 않게 한다.
const brand = await readFile("src/components/brand/logo-paths.ts", "utf8");
const value = (name) => {
  const found = brand.match(new RegExp(`${name}\\s*=\\s*"([^"]+)"`))?.[1];
  if (!found) throw Error("로고 도형을 찾지 못했습니다: " + name);
  return found;
};
const [, a, arc] = brand.match(/a: "(#\w+)", arc: "(#\w+)"/);
const mark = `<path fill-rule="evenodd" fill="${a}" d="${value("MARK_A_PATH")}"/><path fill="${arc}" d="${value("MARK_ARC_PATH")}"/>`;
// 글자색은 웹의 본문 글색(--foreground)이다. 표식의 두 로즈색은 어느 벌에서나 같다. 앱에서 tintColor를 쓰면 표식까지 한 색이 된다.
for (const [file, ink] of [["wordmark", "#1f1221"], ["wordmark-dark", "#efe6ea"]]) {
  const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" width="112.4" height="20" viewBox="0 0 112.4 20">
<svg width="20" height="20" viewBox="${value("MARK_VIEWBOX")}">${mark}</svg>
<svg x="26" y="4" width="86.4" height="16" viewBox="${value("WORDMARK_VIEWBOX")}"><path fill-rule="evenodd" fill="${ink}" d="${value("WORDMARK_PATH")}"/></svg></svg>`;
  await sharp(Buffer.from(wordmark), { density: 72 * 8 }).resize(674, 120).png({ compressionLevel: 9 }).toFile(`apps/mobile/assets/${file}.png`);
}
// 시작 화면의 표식. 바탕이 투명해 어두운 시작 화면에 흰 네모가 생기지 않는다. 앱 아이콘(icon.png)과 같은 자리·크기다.
const splash = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<svg x="120" y="139" width="785" height="740" viewBox="${value("MARK_VIEWBOX")}">${mark}</svg></svg>`;
await sharp(Buffer.from(splash), { density: 72 }).resize(1024, 1024).png({ compressionLevel: 9 }).toFile("apps/mobile/assets/splash.png");
console.log("[icons]", Object.keys(icons).length + 6);
