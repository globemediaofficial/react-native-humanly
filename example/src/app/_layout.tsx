import { Stack } from "expo-router";
import React, { useState } from "react";
import { fetch as expoFetch } from "expo/fetch";
import { configureVerification, sendVerificationRequest } from "../verification/ui";
import { VerificationContext } from "../verification/ui/testContext";

export default function RootLayout() {
  const [backendEnabled, setBackendEnabled] = useState(false);
  const origin = process.env.EXPO_PUBLIC_HUMANLY_URL;
  const configuration = backendEnabled && origin
    ? configureVerification({
        backend: "custom",
        processVerification(request) {
          if (!origin.startsWith("https://")) throw Error("Use an HTTPS example server");
          return sendVerificationRequest(origin, request, expoFetch as unknown as typeof fetch);
        },
      })
    : configureVerification({ mode: "local" });
  const contextValue = {
    configuration,
    customAvailable: !!origin?.startsWith("https://"),
    backendEnabled,
    setBackendEnabled,
  };

  return (
    <VerificationContext.Provider value={contextValue}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="hand" />
        <Stack.Screen name="face" />
      </Stack>
    </VerificationContext.Provider>
  );
}
