"use client";

import { useState } from "react";
import { OnboardingDialog, ONBOARDING_KEY } from "@/components/legal/onboarding-dialog";
import { useLocalFlag } from "@/components/legal/local-flag";
import { GenderPreferenceDialog } from "./gender-preference";

/** 첫 방문 안내 순서: 서비스 소개(온보딩) → 추천 성향 선택 */
export function HomeIntro({ askGender }: { askGender: boolean }) {
  const seen = useLocalFlag(ONBOARDING_KEY);
  const [done, setDone] = useState(false);
  const onboardingFinished = done || (seen !== null && seen !== "pending");
  return (
    <>
      <OnboardingDialog onDone={() => setDone(true)} />
      {askGender && onboardingFinished && <GenderPreferenceDialog initialOpen />}
    </>
  );
}
