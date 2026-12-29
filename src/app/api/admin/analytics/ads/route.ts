import { z } from "zod";
import { currentAdmin } from "@/lib/actions/admin-guard";
import { kstDay } from "@/lib/points";
import { adConversions } from "@/lib/queries/ad-conversions";
import { creativeCounts } from "@/lib/queries/creative-funnel";
import { shareReport } from "@/lib/queries/share-report";

const headers = { "Cache-Control": "private, no-store" };
const sections = z.enum(["campaigns", "creatives"]);
const detail = shareReport(async (section: z.infer<typeof sections>, from: string) => {
  const since = new Date(from + "T00:00:00+09:00");
  return section === "campaigns" ? adConversions(since) : creativeCounts(since);
});

export async function GET(request: Request) {
  if (!await currentAdmin()) return new Response(null, { status: 403, headers });
  const params = new URL(request.url).searchParams;
  const section = sections.safeParse(params.get("section"));
  const from = z.iso.date().safeParse(params.get("from"));
  if (!section.success || !from.success || from.data < "1970-01-01" || from.data > kstDay()) {
    return new Response(null, { status: 400, headers });
  }
  return Response.json(await detail(section.data, from.data), { headers });
}
