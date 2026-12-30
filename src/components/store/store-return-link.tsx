"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { forgetStoreReturn, readStoreReturn, storedReturn, type StoreReturn } from "./store-return";

const subscribe = () => () => {};

/** 충전하러 오기 전에 보던 AI 이미지·후원 화면이 있으면 그리로, 없으면 원래 주소로 간다. */
export function StoreReturnLink({ fallback, ...props }: { fallback: StoreReturn; className?: string }) {
  const raw = useSyncExternalStore(subscribe, storedReturn, () => null);
  const { href, label } = readStoreReturn(raw) ?? fallback;
  return <Link {...props} href={href} onClick={forgetStoreReturn}>{label}</Link>;
}
