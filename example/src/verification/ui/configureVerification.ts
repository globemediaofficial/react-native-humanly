import type { BackendOptions, ProcessVerification } from "../core/ChallengeProvider";

export type ConfigureVerificationOptions =
  | { mode: "local"; backend?: never; apiKey?: never; processVerification?: never }
  | { backend: "hosted"; apiKey: string; processVerification?: never; mode?: never }
  | { backend: "custom"; processVerification: ProcessVerification; apiKey?: never; mode?: never };

export type VerificationConfiguration =
  | { mode: "local"; backend: undefined }
  | { mode: "backend"; backend: BackendOptions };

export function configureVerification(options: ConfigureVerificationOptions): VerificationConfiguration {
  if (options.mode === "local" && options.backend === undefined) {
    return { mode: "local", backend: undefined };
  }
  if (options.backend === "custom") {
    if (typeof options.processVerification !== "function" || options.apiKey !== undefined) {
      throw Error("Custom verification requires processVerification and no hosted API key");
    }
    return { mode: "backend", backend: { processVerification: options.processVerification } };
  }
  if (options.backend !== "hosted" || options.processVerification !== undefined) {
    throw Error("Choose hosted or custom verification");
  }
  const key = options.apiKey;
  if (typeof key !== "string" || !/^pk_[a-zA-Z0-9_-]+$/.test(key)) {
    throw Error("A publishable pk_ app key is required");
  }
  return { mode: "backend", backend: {
    baseUrl: "https://humanly.addrite.uk",
    headers: () => ({ "X-Humanly-Key": key }),
  }};
}
