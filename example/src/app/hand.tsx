import { Redirect, router } from "expo-router";
import { VerificationScreen } from "../verification/ui";
import { useVerificationConfig } from "../verification/ui/testContext";

export default function HandScreen() {
  const { backendEnabled, token, configuration } = useVerificationConfig();

  if (backendEnabled && !token) return <Redirect href="/" />;

  return (
    <VerificationScreen
      mode="hand"
      backend={configuration.backend}
      onClose={() => router.back()}
    />
  );
}

