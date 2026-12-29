/** 전용 앱 문서와 배포 전 브라우저 검사가 같은 CSP, 스크립트와 테마를 사용한다. */
export function webViewDocument(build: string) {
  if (!/^[1-9]\d{0,8}$/.test(build)) return new Response(null, { status: 404 });
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html><html lang="ko" data-build="${build}"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>아른</title><link rel="icon" href="/icons/app-192.png">
<link rel="stylesheet" nonce="${nonce}" href="/m/shared.css">
<style nonce="${nonce}">
:root { --font-hahmlet: "Noto Serif KR"; }
main:not([data-surface]) { padding:0 20px 24px }
:where(main:not([data-surface]),dialog) :is(button,input,textarea,select) {font:inherit;min-height:48px;border:0;padding:10px 14px;border-radius:14px;background:var(--muted);color:var(--primary)}
:where(main:not([data-surface]),dialog) :is(input,textarea,select) {width:100%;color:var(--foreground)}
:where(main:not([data-surface]),dialog) button {font-weight:650}
:where(main:not([data-surface]),dialog) button:disabled {opacity:.5}
:where(main:not([data-surface]),dialog) button+button {margin-left:6px}
:where(main:not([data-surface]),dialog) h1 {font-size:26px;margin:10px 0 20px;font-weight:700}
:where(main:not([data-surface]),dialog) h2 {font-size:1.4rem;font-weight:700;letter-spacing:-.04em}
:where(main:not([data-surface]),dialog) p {white-space:pre-wrap;margin:6px 0 14px}
:where(main:not([data-surface]),dialog) small {color:var(--muted-foreground)}
main:not([data-surface]) article {padding:20px;border-radius:20px;background:var(--accent);margin-top:18px}
main:not([data-surface]) article h2 {font-family:serif;margin:0}
main:not([data-surface]) article button,dialog .primary {background:var(--primary);color:var(--primary-foreground)}
dialog {margin:auto;border:0;max-width:92%;max-height:86%;border-radius:22px;color:var(--foreground);padding:24px}
dialog.room-options {width:26rem;padding:20px}
dialog.room-options>button {display:block;width:100%;margin:8px 0 0;text-align:left}
dialog.room-options>button:last-child {background:var(--primary);color:white;text-align:center}
dialog.room-options>p {font-size:14px;color:var(--muted-foreground);line-height:1.65;overflow-wrap:anywhere}
dialog::backdrop {background:#201a3090}
dialog label {display:block;margin-bottom:12px}
dialog.sheet h2 {margin:0 0 8px}
dialog.sheet>button {position:sticky;bottom:0;width:100%;background:var(--primary);color:var(--primary-foreground)}
dialog .hint {font-size:14px;line-height:1.5;margin:0 0 8px;color:var(--muted-foreground)}
.stamps {list-style:none;display:grid;grid-template-columns:repeat(7,1fr);gap:5px;margin:8px 0 14px;padding:0}
.stamps li {aspect-ratio:7/6;display:flex;flex-direction:column;align-items:center;justify-content:center;border:1px solid var(--border);border-radius:9px;color:var(--muted-foreground);font-size:12px;line-height:1.25}
.stamps b {font-size:10px;color:var(--primary)}
.stamps .bonus {border:1px dashed var(--primary)}
.stamps .done {background:var(--accent);border-color:var(--primary);color:var(--primary);font-weight:700}
dialog input[type=checkbox] {width:22px;min-height:20px;vertical-align:middle}
#notice {color:var(--destructive);padding:0 20px}
#notice:not(:empty):has(+ main:is([data-surface=room],[data-surface=explore])) {position:fixed;top:3.65rem;left:0;right:0;z-index:20;background:var(--card);padding-block:8px}
</style>
<script defer src="/m/studio.js"></script><script defer src="/m/media.js"></script><script defer src="/m/community.js"></script><script defer src="/m/attendance.js"></script>
<script nonce="${nonce}" defer src="/m/shared.js"></script><script defer src="/m/view.js"></script></head>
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
