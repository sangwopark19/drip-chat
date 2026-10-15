import { NextResponse, type NextRequest } from "next/server";

/** 예전 드립 충전 화면(/points)은 상점(/store)으로 옮겼다. 쿼리스트링은 그대로 넘긴다. */
export function GET(request: NextRequest) {
  const target = request.nextUrl.clone();
  target.pathname = "/store";
  target.searchParams.delete("_rsc");
  return NextResponse.redirect(target, 307);
}
