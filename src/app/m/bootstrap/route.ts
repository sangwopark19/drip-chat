import { serverConfig } from "@/lib/mobile/environment";

// 웹 레이아웃의 유입 분석, 전역 메뉴, 폰트와 서버 액션이 없는 WebView 전용 문서.
export async function GET(request: Request) {
  try {
    const config = await serverConfig(request.headers.get("host"));
    if (config.realm === "prod" && !/^[1-9]\d{0,8}$/.test(request.headers.get("x-app-build") ?? "")) throw Error("build");
  } catch {
    return new Response(null, { status: 404 });
  }
  const build = request.headers.get("x-app-build") ?? "1";
  if (!/^[1-9]\d{0,8}$/.test(build)) return new Response(null, { status: 404 });
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html><html lang="ko" data-build="${build}"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>아른</title><style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#fff;color:#272331;font:16px/1.65 -apple-system,system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}main{padding:0 20px 24px}button,input,textarea,select{font:inherit;min-height:48px;border:0;padding:10px 14px;border-radius:14px;background:#f6f2fb;color:#7044b3}input,textarea,select{width:100%;color:#272331}button{font-weight:650;cursor:pointer}button:disabled{opacity:.5}button+button{margin-left:6px}h1{font-size:26px;margin:10px 0 20px}h2{letter-spacing:-.04em}p{white-space:pre-wrap;margin:6px 0 14px}small{color:#71647a}article{padding:20px;border-radius:20px;background:linear-gradient(145deg,#f9f4fe,#f2edf9);margin-top:18px}article h2{font-family:serif;margin:0}article button,form button,.primary{background:#7044b3;color:white}form,header{display:flex;align-items:center;gap:8px;background:white;margin:0 -20px;padding:8px 14px;position:sticky;z-index:1}form{bottom:0;border-top:1px solid #f0ecf3}header{top:0}header strong{flex:1}form{flex-wrap:wrap;touch-action:manipulation}form textarea{resize:none;flex:1;min-width:0;height:56px}.perk{flex:1 0 100%;font-size:13px}.perk[hidden]{display:none}.perk div{display:flex;gap:6px;overflow-x:auto}.perk small{display:block;padding:2px 0 6px}.perk .earned{color:#7044b3;font-weight:650}.perk button{flex:none;margin:0;min-height:44px;font-size:13px;padding:0 14px;background:#f6f2fb;color:#615a6f}.perk button[aria-pressed=true]{background:#7044b3;color:white}.hint{font-size:14px;line-height:1.5;margin:0 0 8px;color:#615a6f}.sheet h2{margin:0 0 8px}.sheet>button{position:sticky;bottom:0;width:100%}.stamps{list-style:none;display:grid;grid-template-columns:repeat(7,1fr);gap:5px;margin:8px 0 14px;padding:0}.stamps li{aspect-ratio:7/6;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid #e6e0ee;border-radius:9px;color:#71647a;font-size:12px;line-height:1.25}.stamps b{font-size:10px;color:#7044b3}.stamps .bonus{border:1px dashed #b79bdc}.stamps .done{background:#efe6fb;border-color:#b79bdc;color:#7044b3;font-weight:700}section{min-height:calc(100dvh - 210px);padding-bottom:1rem}section div{margin:18px 0}section .user{background:#f6f2fb;border-radius:16px 16px 4px 16px;padding:12px 16px;margin-left:15%}section .user p{margin:0}section button{font-size:13px;padding:0;background:transparent;min-height:44px}dialog{border:0;max-width:92%;max-height:86%;border-radius:22px;color:#272331;padding:24px}dialog::backdrop{background:#201a3090}label{display:block;margin-bottom:12px}input[type=checkbox]{width:22px;min-height:20px;vertical-align:middle}#notice{color:#9c2548;padding:0 20px}#notice:empty{display:none}form #notice{flex:1 0 100%;padding:0;font-size:14px;line-height:1.5}
</style><script defer src="/m/studio.js"></script><script defer src="/m/media.js"></script><script defer src="/m/community.js"></script><script defer src="/m/attendance.js"></script><script defer src="/m/view.js"></script></head>
<body><div role="alert" id="notice"></div><main>화면을 준비하고 있어요.</main></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; worker-src 'none'`,
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
