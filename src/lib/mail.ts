import "server-only";
import { APP_NAME } from "@/lib/config";

/*
 * 트랜잭션 메일 발송. RESEND_API_KEY가 있으면 Resend HTTP API로 보내고,
 * 로컬 개발에서만 발송 대신 링크를 기록한다.
 * https://resend.com/docs/api-reference/emails/send-email
 */

export const mailEnabled = () => Boolean(process.env.RESEND_API_KEY);

/**
 * body·footer의 줄바꿈은 그대로 줄을 나눈다. footer: 맨 아래 안내를 바꾼다(광고성 메일의 보낸 곳 등). 없으면 '본인이 요청하지 않았다면…'
 * unsubscribeUrl: 로그인하지 않고 수신을 끄는 주소. 본문 링크와 메일 앱의 수신 거부 버튼(RFC 8058)에 함께 넣는다. 이 주소가 있는 광고성 메일은
 * 제목과 버튼만 크게 보이도록 주소 붙여 넣기 안내를 뺀다.
 */
type Mail = {
  to: string; subject: string; heading: string; body?: string; actionLabel: string; actionUrl: string; footer?: string; unsubscribeUrl?: string;
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function render(mail: Mail) {
  const ad = !!mail.unsubscribeUrl;
  return `<!doctype html><html lang="ko"><body style="margin:0;background:#f4f4f6;font-family:-apple-system,'Pretendard',sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:18px;font-weight:700;color:#7c3aed">${APP_NAME}</td></tr>
<tr><td style="padding-top:20px;font-size:${ad ? 24 : 20}px;line-height:1.4;font-weight:700;color:#17171b">${escapeHtml(mail.heading)}</td></tr>
${mail.body ? `<tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#3f3f46">${escapeHtml(mail.body).replaceAll("\n", "<br>")}</td></tr>` : ""}
<tr><td style="padding-top:24px"><a href="${escapeHtml(mail.actionUrl)}" style="display:${ad ? "block;text-align:center;font-size:16px" : "inline-block"};background:#7c3aed;color:#fff;text-decoration:none;font-weight:600;padding:${ad ? 15 : 12}px 20px;border-radius:10px">${escapeHtml(mail.actionLabel)}</a></td></tr>
<tr><td style="padding-top:24px;font-size:12px;line-height:1.6;color:#71717a">${ad ? "" : `버튼이 동작하지 않으면 아래 주소를 브라우저에 붙여 넣으세요.<br>${escapeHtml(mail.actionUrl)}<br><br>`}${escapeHtml(mail.footer ?? "본인이 요청하지 않았다면 이 메일을 무시해 주세요.").replaceAll("\n", "<br>")}${mail.unsubscribeUrl ? `<br><a href="${escapeHtml(mail.unsubscribeUrl)}" style="color:#71717a">수신 거부</a>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}

export async function sendMail(mail: Mail) {
  if (!mailEnabled()) {
    if (process.env.NODE_ENV === "production") throw new Error("메일 발송 설정이 필요합니다");
    console.info(`[mail] (발송 비활성) to=${mail.to} subject="${mail.subject}" link=${mail.actionUrl}`);
    return;
  }
  if (mail.to.toLowerCase().endsWith("@privaterelay.appleid.com")) {
    const { appleRelayDisabled } = await import("@/lib/mobile/auth/apple-events");
    if (await appleRelayDisabled(mail.to)) throw Error("Apple 이메일 전달이 꺼져 있습니다");
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? `${APP_NAME} <onboarding@resend.dev>`,
      to: [mail.to],
      subject: mail.subject,
      html: render(mail),
      ...(mail.unsubscribeUrl && {
        headers: { "List-Unsubscribe": `<${mail.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    }),
  });
  if (!res.ok) {
    console.error(`[mail] 발송 실패 HTTP ${res.status}`);
    throw new Error("메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}
