export function GET(request: Request) {
  // Google Play에서 사용자에게 전달하는 앱 서명 인증서만 사용한다.
  const fingerprints = process.env.MOBILE_PLAY_SIGNING_SHA256?.split(",");
  if (request.headers.get("host") !== "m.areun.ai" || !fingerprints?.length ||
      fingerprints.some((fp) => !/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fp)))
    return new Response(null, { status: 404 });
  return Response.json([{ relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: "ai.areun.mobile", sha256_cert_fingerprints: fingerprints } }]);
}
