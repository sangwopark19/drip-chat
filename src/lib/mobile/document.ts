/**
 * 전용 앱 문서와 배포 전 브라우저 검사가 같은 CSP, 스크립트와 테마를 사용한다.
 *
 * theme은 앱이 X-App-Theme으로 알려 준 벌이다. 이 머리글은 화면 테마를 고를 수 있는 앱(네이티브 틀 2세대)만 보낸다.
 * 그 앱에는 고른 벌의 클래스와 data-shell="2"를 준다. 떠 있는 하단 메뉴에 가리지 않게 목록 끝을 비우는 --app-nav도 이때만 생긴다.
 * 머리글이 없는 이전 빌드는 네이티브 틀이 밝고 상태 표시줄 글자가 어두워서, 지금처럼 클래스 없는 밝은 벌만 받는다.
 */
export function webViewDocument(build: string, theme?: string | null) {
  if (!/^[1-9]\d{0,8}$/.test(build)) return new Response(null, { status: 404 });
  const nonce = crypto.randomUUID();
  const shell = theme === "dark" || theme === "light" ? ` data-shell="2" class="${theme}"` : "";
  return new Response(
    `<!doctype html><html lang="ko" data-build="${build}"${shell}><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>아른</title><link rel="icon" href="/icons/app-192.png">
<link rel="stylesheet" nonce="${nonce}" href="/m/shared.css">
<style nonce="${nonce}">
:root { --font-hahmlet: "Hahmlet Variable"; --app-nav:0px }
[data-shell="2"] { --app-nav:86px }
main:not([data-surface]) { padding:0 20px 24px }
.boot {display:grid;place-items:center;min-height:70dvh}
.boot i {width:26px;height:26px;border-radius:50%;border:2.5px solid var(--border);border-top-color:var(--primary);animation:boot .8s linear infinite}
@keyframes boot {to {transform:rotate(1turn)}}
:where(main:not([data-surface]),dialog:not([data-ui])) :is(input,textarea,select) {font:inherit;width:100%;min-height:48px;border:1px solid var(--input);padding:10px 14px;border-radius:16px;background:transparent;color:inherit}
:where(main:not([data-surface]),dialog:not([data-ui])) button {font:inherit;font-size:14px;font-weight:600;min-height:44px;border:0;padding:8px 20px;border-radius:999px;background:var(--muted);color:var(--foreground);transition:opacity .15s}
:where(main:not([data-surface]),dialog:not([data-ui])) button:active {opacity:.7}
:where(main:not([data-surface]),dialog:not([data-ui])) button:disabled {opacity:.5}
:where(main:not([data-surface]),dialog:not([data-ui])) h1 {font-size:24px;line-height:1.25;letter-spacing:-.02em;margin:10px 0 20px;font-weight:700}
:where(main:not([data-surface]),dialog:not([data-ui])) h2 {font-size:17px;font-weight:700;letter-spacing:-.02em}
:where(main:not([data-surface]),dialog:not([data-ui])) h3 {font-size:15px;font-weight:700;margin:18px 0 6px}
:where(main:not([data-surface]),dialog:not([data-ui])) p {white-space:pre-wrap;margin:6px 0 14px;font-size:15px;line-height:1.6;overflow-wrap:anywhere}
:where(main:not([data-surface]),dialog:not([data-ui])) small {color:var(--muted-foreground)}
main:not([data-surface]) article {padding:20px;border-radius:20px;background:var(--accent);margin-top:18px}
main:not([data-surface]) article h2 {font-family:var(--font-serif);margin:0}
main:not([data-surface]) article button,dialog .primary {background:var(--primary);color:var(--primary-foreground)}
dialog {margin:auto;border:0;width:calc(100% - 36px);max-width:26rem;max-height:calc(var(--view-height,100dvh)*.86);inset-block:var(--view-top,0px) var(--view-bottom,0px);border-radius:16px;background:var(--popover);color:var(--popover-foreground);box-shadow:0 0 0 1px color-mix(in srgb,var(--foreground) 10%,transparent);padding:0 18px 18px;overscroll-behavior:contain}
dialog:focus {outline:none}
dialog :is(input,textarea) {scroll-margin-block:60px 18px}
dialog[open] {animation:appear .18s ease-out}
dialog::backdrop {background:rgb(20 14 18/.45)}
dialog:has(~ dialog[open])::backdrop {background:none}
dialog:has(~ dialog.sheet[open]) {visibility:hidden}
dialog.sheet {margin:auto 0 0;width:100%;max-width:none;border-radius:16px 16px 0 0}
dialog.sheet[open] {animation:rise .26s cubic-bezier(.2,.8,.2,1)}
dialog.tall {height:calc(var(--view-height,100dvh)*.86);padding:0}
main[data-surface] .sticky.top-0 {top:var(--view-top,0px)}
[data-surface=room] {--room-height:var(--view-height,100dvh)}
[data-surface=room] .sticky.bottom-0 {bottom:var(--view-bottom,0px)}
[data-typing] [data-surface=room] [role=region] {flex:none;margin-top:auto}
@keyframes appear {from {opacity:0;transform:scale(.97)}}
@keyframes rise {from {transform:translateY(40%)}}
@media (min-width:640px) {dialog.sheet {margin:auto auto 0;max-width:34rem}}
@media (prefers-reduced-motion:reduce) {dialog[open],dialog.sheet[open] {animation:none}}
dialog>header {position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;min-height:56px;margin-right:-12px;background:inherit}
dialog .close {position:relative;width:44px;min-height:44px;padding:0;background:none}
dialog .close::before,dialog .close::after {content:"";position:absolute;left:14px;top:21px;width:16px;height:1.75px;border-radius:1px;background:currentColor;transform:rotate(45deg)}
dialog .close::after {transform:rotate(-45deg)}
dialog .actions {display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;margin-top:16px}
dialog .danger {background:var(--destructive);color:var(--destructive-foreground)}
dialog blockquote {max-height:11rem;overflow-y:auto;margin:0 0 14px;padding:12px 14px;border-radius:16px;background:var(--muted);white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.6}
dialog blockquote b {display:block;margin-bottom:4px;font-size:12px;color:var(--muted-foreground)}
dialog .choice {display:flex;align-items:center;gap:12px;min-height:44px;font-size:15px;line-height:1.45}
dialog .choice span {display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2}
dialog .choice input {flex:none;width:18px;height:18px;min-height:0;padding:0;accent-color:var(--primary)}
dialog .hint {font-size:14px;line-height:1.55;margin:0 0 8px;color:var(--muted-foreground)}
dialog .rows {display:grid;overflow:hidden;border:1px solid var(--border);border-radius:16px}
dialog .rows button {display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:54px;padding:0 16px;border-radius:0;background:none;text-align:left;font-size:15px}
dialog .rows button+button {border-top:1px solid var(--border)}
dialog .rows button.ready {background:var(--accent);color:var(--primary)}
dialog .rows span {font-size:13px;font-weight:500;color:var(--muted-foreground)}
dialog .rows .ready span {font-weight:700;color:inherit}
dialog .rows button:only-child {justify-content:center}
dialog .preview {display:grid;justify-items:center;gap:10px}
dialog .preview:not(:empty) {margin-top:14px}
dialog .preview img {width:100%;border-radius:12px}
dialog .preview audio {width:100%}
dialog .preview>div {width:100%}
dialog .preview>div:not(.rows) {display:grid;gap:8px;font-size:14px}
dialog .board {display:flex;align-items:baseline;gap:6px;margin-top:4px;font-size:15px}
.stamps {list-style:none;display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin:8px 0 14px;padding:0}
.stamps li {display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:44px;border:1px solid var(--border);border-radius:12px;color:var(--muted-foreground);font-size:12px;line-height:1.35;font-variant-numeric:tabular-nums}
.stamps svg {width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.stamps b {font-weight:600;font-variant-numeric:normal;letter-spacing:-.06em;white-space:nowrap}
.stamps .bonus {border-style:dashed;border-color:color-mix(in srgb,var(--foreground) 40%,transparent);color:inherit}
.stamps .done {border-color:transparent;background:var(--foreground);color:var(--background)}
.stamps .today {box-shadow:0 0 0 1px var(--popover),0 0 0 3px var(--primary)}
#notice {color:var(--destructive);padding:0 20px}
#notice:has(+ main .stopped) {position:fixed;inset:auto 0 calc(50% + 12px);color:var(--foreground);font-size:15px;line-height:1.6;text-align:center}
.stopped {position:fixed;inset:calc(50% + 12px) 0 auto;display:flex;justify-content:center}
main:not([data-surface]) .stopped button {min-height:44px;padding:0 22px;border:1px solid var(--border);border-radius:999px;background:var(--card);color:var(--foreground);font-size:14px}
#notice:not(:empty):has(+ main:is([data-surface=room],[data-surface=explore])) {position:fixed;top:calc(var(--view-top,0px) + 4rem);left:16px;right:16px;z-index:20;max-width:24rem;margin-inline:auto;border:1px solid var(--border);border-radius:16px;padding:12px 16px;background:var(--popover);color:var(--popover-foreground);box-shadow:0 4px 12px rgb(0 0 0/.1);font-size:13px;font-weight:500;line-height:1.5}
</style>
<script defer src="/m/studio.js"></script><script defer src="/m/media.js"></script><script defer src="/m/attendance.js"></script>
<script nonce="${nonce}" defer src="/m/shared.js"></script><script defer src="/m/view.js"></script></head>
<body><div role="alert" id="notice"></div><main><div class="boot" role="status" aria-label="화면을 준비하고 있어요"><i></i></div></main></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'nonce-${nonce}'; connect-src 'self'; font-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; worker-src 'none'`,
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
