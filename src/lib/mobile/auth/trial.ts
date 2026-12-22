import "server-only";
import { db } from "@/db";
import { mobileEnvironment } from "@/db/schema";
import { localServerConfig, openMobile } from "../environment";

// 웹과 앱이 같은 격리 DB를 쓸 때만 로컬 명세로 시험한다.
export async function trialAvailable() {
  if (process.env.NODE_ENV === "production" || !process.env.MOBILE_CONFIG) return false;
  try {
    const config = localServerConfig(process.env, "127.0.0.1:3817");
    await openMobile(config, async () => (await db.select().from(mobileEnvironment))[0]);
    return true;
  } catch {
    return false;
  }
}
