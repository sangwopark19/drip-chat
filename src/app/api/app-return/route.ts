import { randomBytes } from "node:crypto";

// Safari는 같은 도메인 링크를 브라우저 안에서 연다. 웹 도메인의 독립 문서에서 앱 도메인으로 돌아간다.
// 프래그먼트는 서버·분석 스크립트에 전달하지 않고 고정된 경로에만 쓴다.
export function GET(request: Request) {
  if (request.headers.get("host") !== "areun.ai" || new URL(request.url).search)
    return new Response(null, { status: 404 });
  const nonce = randomBytes(24).toString("hex");
  return new Response(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>아른으로 돌아가기</title>
<style nonce="${nonce}">body{font:17px/1.6 system-ui;margin:14vh auto;padding:0 1.5rem;color:#272331;max-width:28rem}h1{font-size:1.5rem}a{color:white;background:#7044b3;padding:1rem;display:block;border-radius:1rem;text-align:center;text-decoration:none}a[hidden]{display:none}</style></head>
<body><h1>아른에서 인증을 마쳐 주세요</h1><p>1분 안에 인증을 시작한 기기에서 열어 주세요. 시간이 지나면 앱에서 다시 시도해 주세요.</p>
<a id="back" hidden>아른으로 돌아가기</a>
<script nonce="${nonce}">const value=location.hash;history.replaceState(null,"","/api/app-return");
if(/^#code=[A-Za-z0-9_-]{43}&state=[A-Za-z0-9_-]{16,128}$/.test(value)){
 const link=document.getElementById("back");link.href="https://m.areun.ai/return"+value;link.hidden=false;
}</script></body></html>`,
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "referrer-policy": "no-referrer",
        "cache-control": "private, no-store",
        "x-robots-tag": "noindex, nofollow",
        "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      },
    },
  );
}
