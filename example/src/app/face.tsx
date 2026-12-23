import { router } from "expo-router";
import { VerificationScreen } from "../verification/ui";
import { useVerificationConfig } from "../verification/ui/testContext";

export default function FaceScreen() {
  const { configuration } = useVerificationConfig();

  return (
    <VerificationScreen
      mode="face"
      backend={configuration.backend}
      onClose={() => router.back()}
    />
  );
}
