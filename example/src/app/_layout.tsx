import { Stack } from "expo-router";
import React, { useState } from "react";
import { configureVerification } from "../verification/ui";
import { VerificationContext } from "../verification/ui/testContext";

export default function RootLayout() {
  const [backendEnabled, setBackendEnabled] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const baseUrl = process.env.EXPO_PUBLIC_HUMANLY_URL ?? "https://example.invalid";

  const configuration = backendEnabled
    ? configureVerification({
        mode: "backend",
        baseUrl,
        getToken: () => {
          if (!token) throw new Error("No token available");
          return token;
        },
        headers: { "X-Client": "finger-verify-ios" },
        allowInsecureDevelopment: true,
      })
    : configureVerification({ mode: "local" });

  const contextValue = {
    configuration,
    baseUrl,
    token,
    setToken,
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
