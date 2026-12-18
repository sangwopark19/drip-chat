export function GET(request: Request) {
  const team = process.env.MOBILE_APPLE_TEAM_ID;
  if (request.headers.get("host") !== "m.areun.ai" || !team || !/^[A-Z0-9]{10}$/.test(team))
    return new Response(null, { status: 404 });
  return Response.json({ applinks: { details: [{ appIDs: [team + ".ai.areun.mobile"], components: [{ "/": "/return" }] }] } });
}
