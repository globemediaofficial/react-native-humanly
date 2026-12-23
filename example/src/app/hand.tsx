import { router } from "expo-router";
import { VerificationScreen } from "../verification/ui";
import { useVerificationConfig } from "../verification/ui/testContext";

export default function HandScreen() {
  const { configuration } = useVerificationConfig();

  return (
    <VerificationScreen
      mode="hand"
      backend={configuration.backend}
      onClose={() => router.back()}
    />
  );
}

