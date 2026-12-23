import { createContext, useContext } from "react";
import type { VerificationConfiguration } from "./configureVerification";

export interface VerificationContextValue {
  configuration: VerificationConfiguration;
  baseUrl: string;
  token: string | null;
  setToken: (token: string | null) => void;
  backendEnabled: boolean;
  setBackendEnabled: (value: boolean) => void;
}

export const VerificationContext = createContext<VerificationContextValue | null>(null);

export function useVerificationConfig(): VerificationContextValue {
  const context = useContext(VerificationContext);
  if (!context) {
    throw new Error("useVerificationConfig must be used within VerificationContext.Provider");
  }
  return context;
}