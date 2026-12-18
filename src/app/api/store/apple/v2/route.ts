import { receiveStoreNotice } from "@/lib/store/notices";
export function POST(request: Request) {
  return receiveStoreNotice(request, "apple");
}
