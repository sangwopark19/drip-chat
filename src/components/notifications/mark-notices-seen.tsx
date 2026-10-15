"use client";

import { useEffect } from "react";
import { markNoticesSeen } from "@/lib/actions/notifications";

/** 공지를 본 뒤 '새 공지' 표시를 끈다. 새 공지가 있을 때만 렌더한다. */
export function MarkNoticesSeen() {
  useEffect(() => {
    void markNoticesSeen();
  }, []);
  return null;
}
