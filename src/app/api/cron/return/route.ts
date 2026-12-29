import { sendReturnMails } from "@/lib/return-mail";

export const maxDuration = 300;

/** 매일 20:00 KST(11:00 UTC) 실행 (vercel.json crons). 운영 설정의 재방문 메일 실험을 켰을 때만 보낸다 (lib/return-mail.ts). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return Response.json({ ok: true, mails: await sendReturnMails() });
}
