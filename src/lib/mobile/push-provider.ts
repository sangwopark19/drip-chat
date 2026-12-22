import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, sign } from "node:crypto";
import { connect } from "node:http2";
import { z } from "zod";
import { fcmCredentials, onVercelProduction } from "./google-identity";

export type PushPlatform = "ios" | "android";
export type Delivery = { deliveryId: string; kind: "reply" | "ad"; optOutProof?: string };
const app = "ai.areun.mobile";
const alphabet = /^[\w:.-]{20,4096}$/;
export const validToken = (os: PushPlatform, raw: string) =>
  os === "ios" ? /^[a-fA-F0-9]{64,256}$/.test(raw) : alphabet.test(raw);
function key() {
  const value = process.env.MOBILE_PUSH_KEY;
  if (!value || !/^[a-f0-9]{64}$/.test(value)) throw Error("push_key");
  return Buffer.from(value, "hex");
}

export function sealToken(family: string, raw: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(app + ":" + family));
  const data = Buffer.concat([cipher.update(raw), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}
export function openToken(family: string, value: string) {
  const bytes = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(app + ":" + family));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString();
}

function apnsJwt(pem: string, claims: object, kid: string) {
  const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = encode({ alg: "ES256", typ: "JWT", kid }) + "." + encode(claims);
  return body + "." + sign("sha256", Buffer.from(body), {
    key: pem.replaceAll("\\n", "\n"), dsaEncoding: "ieee-p1363",
  }).toString("base64url");
}
const cache = new Map<PushPlatform, { until: number; token: string }>();
export function enabled(os: PushPlatform) {
  if (os === "android" && !onVercelProduction()) return false;
  return process.env.MOBILE_PUSH_ENABLED?.split(",").includes(os) === true;
}
export async function authorization(os: PushPlatform) {
  if (!enabled(os)) throw Error("push_disabled");
  const iat = Math.floor(Date.now() / 1000);
  const saved = cache.get(os);
  if (saved && saved.until > iat) return saved.token;
  if (os === "android") {
    const credentials = await fcmCredentials();
    cache.set(os, credentials);
    return credentials.token;
  }
  const id = z.string().regex(/^[A-Z0-9]{10}$/);
  const token = apnsJwt(z.string().parse(process.env.APNS_PRIVATE_KEY),
    { iss: id.parse(process.env.MOBILE_APPLE_TEAM_ID), iat }, id.parse(process.env.APNS_KEY_ID));
  cache.set(os, { token, until: iat + 1500 });
  return token;
}

export function notification(item: Delivery) {
  return item.kind === "reply" ? { title: "아른", body: "답변이 도착했어요." } :
    { title: "(광고) 아른", body: "새 소식이 있어요. 무료 수신거부는 마이의 이용 설정과 알림에서 할 수 있어요." };
}
type Outcome = "sent" | "invalid" | "failed";
export async function deliver(os: PushPlatform, auth: string, token: string, item: Delivery): Promise<Outcome> {
  if (!enabled(os) || !validToken(os, token)) throw Error("push_disabled");
  const alert = notification(item);
  if (os === "android") {
    const res = await fetch("https://fcm.googleapis.com/v1/projects/areun-mobile/messages:send", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
      body: JSON.stringify({ message: { token, notification: alert, data: { body: JSON.stringify(item) },
        android: { ttl: "0s", notification: { channel_id: "updates" } } } }),
    });
    if (res.ok) return "sent";
    return (await res.text()).includes('"UNREGISTERED"') ? "invalid" : "failed";
  }
  return new Promise((resolve, reject) => {
    const session = connect("https://api.push.apple.com");
    const timeout = setTimeout(() => session.destroy(Error("timeout")), 5000);
    session.once("error", reject);
    session.once("close", () => { clearTimeout(timeout); reject(Error("closed")); });
    const req = session.request({
      ":method": "POST", ":path": "/3/device/" + token, authorization: "bearer " + auth,
      "apns-topic": app, "apns-id": item.deliveryId, "apns-push-type": "alert", "apns-expiration": "0",
    });
    req.on("error", (err) => { session.destroy(); reject(err); });
    req.on("response", (headers) => {
      const status = headers[":status"];
      resolve(status === 200 ? "sent" : status === 410 ? "invalid" : "failed");
      req.resume();
      session.close();
    });
    req.end(JSON.stringify({ aps: { alert }, ...item }));
  });
}
