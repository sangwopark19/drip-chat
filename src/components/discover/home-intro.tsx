"use client";

import { useState } from "react";
import { OnboardingDialog, ONBOARDING_KEY } from "@/components/legal/onboarding-dialog";
import { useLocalFlag } from "@/components/legal/local-flag";
import { PairingPreferenceDialog } from "./pairing-preference";

/** 첫 방문 안내 순서: 서비스 소개(온보딩) → 좋아하는 관계 장르(BL·HL·GL) 선택 */
export function HomeIntro({ askPairing }: { askPairing: boolean }) {
  const seen = useLocalFlag(ONBOARDING_KEY);
  const [done, setDone] = useState(false);
  const onboardingFinished = done || (seen !== null && seen !== "pending");
  return (
    <>
      <OnboardingDialog onDone={() => setDone(true)} />
      {askPairing && onboardingFinished && <PairingPreferenceDialog initialOpen />}
    </>
  );
}
