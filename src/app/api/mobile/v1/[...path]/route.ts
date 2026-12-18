import { after } from "next/server";
import { mobileRequest } from "@/lib/mobile/http";
export const maxDuration = 300;
async function handle(request: Request) {
  return mobileRequest(request, (promise) => after(promise));
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
