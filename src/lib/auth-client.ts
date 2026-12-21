"use client";

import { createAuthClient } from "better-auth/react";
import { discardCheckoutReading } from "@/components/chat/checkout-reading";
import { roomReadings } from "@/components/chat/room-reading";

export const authClient = createAuthClient({
  fetchOptions: {
    onSuccess: ({ request }) => {
      if (String(request.url).split("?")[0].endsWith("/sign-out")) {
        roomReadings.clear();
        discardCheckoutReading();
        window.__dripAnalytics?.signedOut?.();
      }
    },
  },
});

export const { signIn, signUp, signOut, useSession } = authClient;
