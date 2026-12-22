"use client";

import { useSyncExternalStore } from "react";
import { installWay, isWebApp, subscribeInstall } from "@/lib/web-app";

const noSubscribe = () => () => {};

/** 홈 화면 아이콘으로 연 화면인지. 서버와 첫 렌더에서는 false */
export const useWebApp = () => useSyncExternalStore(noSubscribe, isWebApp, () => false);

/** 지금 쓸 수 있는 설치 방법. 서버와 첫 렌더에서는 null */
export const useInstallWay = () => useSyncExternalStore(subscribeInstall, installWay, () => null);
