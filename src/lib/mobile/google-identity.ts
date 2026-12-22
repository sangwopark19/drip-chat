import "server-only";
import { getContext, getVercelOidcToken } from "@vercel/oidc";
import { decodeJwt } from "jose";
import { z } from "zod";

const team = "sangwopark19icons-1055s-projects";
const provider = "//iam.googleapis.com/projects/209986261157/locations/global/workloadIdentityPools/areun-fcm-prod/providers/vercel-prod";
const sender = "areun-fcm-sender@areun-mobile.iam.gserviceaccount.com";
const publisher = "areun-play-publisher@areun-mobile.iam.gserviceaccount.com";
const accessType = "urn:ietf:params:oauth:token-type:access_token";
const lifetime = 600;
const token = z.string().min(1).regex(/^\S+$/);

// 로컬 검사는 잘못된 배포의 외부 요청을 막는다. 서명과 클레임 검증은 Google STS가 수행한다.
const origin = z.object({
  iss: z.literal(`https://oidc.vercel.com/${team}`),
  aud: z.literal(`https://vercel.com/${team}`),
  sub: z.literal(`owner:${team}:project:drip-chat:environment:production`),
  owner_id: z.literal("team_00zP8uS9QBPJ8nqIWMLZNRG4"),
  project_id: z.literal("prj_JyfFtj6BV2IbNdhLDV6PcqV7iLuQ"),
  environment: z.literal("production"),
});

export function onVercelProduction() {
  return process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production";
}

export function fcmCredentials() {
  return googleCredentials("notifications");
}

export function playPublisherEnabled() {
  return onVercelProduction() && process.env.MOBILE_PLAY_PUBLISHER === publisher;
}

export async function playPublisherToken() {
  if (!playPublisherEnabled()) throw Error("store_disabled");
  try {
    return (await googleCredentials("purchases")).token;
  } catch {
    throw Error("store_provider");
  }
}

// 용도마다 계정과 범위를 고정한다. 호출자가 임의의 서비스 계정이나 권한을 넘길 수 없다.
async function googleCredentials(purpose: "notifications" | "purchases") {
  const email = purpose === "notifications" ? sender : publisher;
  const scope = "https://www.googleapis.com/auth/" + (purpose === "notifications" ? "firebase.messaging" : "androidpublisher");
  if (!onVercelProduction()) throw Error("push_disabled");
  try {
    // Vercel에서 토큰이 제공되지 않으면 로컬 CLI 인증을 시도하지 않는다.
    if (!getContext().headers?.["x-vercel-oidc-token"] && !process.env.VERCEL_OIDC_TOKEN) throw Error("push_auth");
    const subject = await getVercelOidcToken();
    origin.parse(decodeJwt(subject));
    const request = {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    } as const;
    const exchange = await fetch("https://sts.googleapis.com/v1/token", {
      ...request,
      body: new URLSearchParams({
        audience: provider,
        grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
        requested_token_type: accessType,
        scope: "https://www.googleapis.com/auth/cloud-platform",
        subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
        subject_token: subject,
      }),
    });
    if (!exchange.ok) throw Error("push_auth");
    const federated = z.object({ access_token: token, issued_token_type: z.literal(accessType) }).parse(await exchange.json());
    const grant = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${email}:generateAccessToken`, {
      ...request,
      headers: { Authorization: `Bearer ${federated.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: [scope], lifetime: lifetime + "s" }),
    });
    if (!grant.ok) throw Error("push_auth");
    const result = z.object({ accessToken: token, expireTime: z.iso.datetime({ offset: true }) }).parse(await grant.json());
    const now = Math.floor(Date.now() / 1000);
    const until = Math.min(now + lifetime, Date.parse(result.expireTime) / 1000) - 60;
    if (!Number.isFinite(until) || until <= now) throw Error("push_auth");
    return { token: result.accessToken, until };
  } catch {
    // 공급자 오류와 토큰 값은 호출자, 로그, 저장소에 남기지 않는다.
    throw Error("push_auth");
  }
}
