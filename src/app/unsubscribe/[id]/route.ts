import { APP_NAME } from "@/lib/config";
import { unsubscribeReturnMail } from "@/lib/return-mail";

/*
 * 광고성 메일의 수신 거부. 로그인하지 않아도 되고, 메일 앱의 수신 거부 버튼(RFC 8058)과 화면의 버튼이 같은 POST를 부른다.
 * 메일 앱이 링크를 미리 열어도 꺼지지 않도록 GET은 확인 화면만 보여 준다.
 * 주소에 회원별 값이 있으므로 방문 분석·광고 스크립트가 붙는 화면을 쓰지 않는다.
 */

function page(title: string, body: string, status = 200) {
  return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ${APP_NAME}</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;font-family:-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;color:#17171b;background:#f4f4f6}main{box-sizing:border-box;width:min(100%,26rem);padding:2rem 1.5rem;text-align:center;word-break:keep-all;line-height:1.6}h1{font-size:1.5rem;margin:0 0 .5rem}p{color:#52525b;margin:0 0 1.5rem}button,a{display:inline-flex;align-items:center;min-height:2.75rem;font:inherit;font-weight:600}button{min-height:3rem;padding:0 2.25rem;border:0;border-radius:.75rem;background:#17171b;color:#fff;cursor:pointer}a{color:#52525b}
@media(prefers-color-scheme:dark){body{background:#111113;color:#f4f4f5}p,a{color:#a1a1aa}button{background:#f4f4f5;color:#17171b}}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

export async function GET() {
  return page("소식을 그만 받을까요?", `<p>${APP_NAME} 이벤트·혜택 메일과 알림</p><form method="post"><button type="submit">그만 받기</button></form>`);
}

export async function POST(_req: Request, { params }: RouteContext<"/unsubscribe/[id]">) {
  const { id } = await params;
  return await unsubscribeReturnMail(id)
    ? page("이제 보내지 않아요", `<a href="/">${APP_NAME}으로 가기</a>`)
    : page("링크가 만료됐어요", `<a href="/settings/notifications">알림 설정에서 끄기</a>`, 404);
}
