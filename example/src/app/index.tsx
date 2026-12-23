import { configureVerification , HumanlyAttribution } from "../verification/ui";

import { MovementGuide, VerificationModal, type VerificationMode } from "../verification/ui";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View, ScrollView, TextInput, ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { File } from "expo-file-system";
import { fetch } from "expo/fetch";
import { useVerificationConfig } from "../verification/ui/testContext";

export default function HomeScreen() {
  const {
    configuration,
    baseUrl: DEV_ORIGIN,
    token,
    setToken,
    backendEnabled,
    setBackendEnabled,
  } = useVerificationConfig();
  const [mode, setMode] = useState<VerificationMode | null>(null);
  const [pairingCode, setPairingCode] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [enrollSuccess, setEnrollSuccess] = useState(false);
  const [handToken, setHandToken] = useState<string | null>(null);
  const [handPairingCode, setHandPairingCode] = useState("");
  const [handEnrolling, setHandEnrolling] = useState(false);
  const [handEnrollError, setHandEnrollError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();

  const handleEnroll = async () => {
    if (!backendEnabled || !pairingCode) return;
    setEnrolling(true);
    setEnrollError(null);
    setEnrollSuccess(false);

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });

      if (result.canceled) {
        setEnrolling(false);
        return;
      }

      const asset = result.assets[0];
      if (!asset) {
        setEnrollError("No image selected");
        setEnrolling(false);
        return;
      }

      const manipResult = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: 900 } }],
        { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG }
      );

      const file = new File(manipResult.uri);
      const response = await fetch(`${DEV_ORIGIN}/dev/enroll`, {
        method: "POST",
        redirect: "error",
        headers: {
          "X-Pairing-Code": pairingCode,
          "Content-Type": "image/jpeg",
        },
        body: file,
      }).finally(() => {
        if (file.exists && manipResult.uri !== asset.uri) {
          file.delete();
        }
      });

      if (!response.ok) {
        throw new Error(`Enrollment failed: ${response.status}`);
      }

      const data = await response.json();
      const extractedToken = data.token || data.accessToken || data.jwt;

      if (!extractedToken) {
        throw new Error("No token in response");
      }

      setToken(extractedToken);
      setEnrollSuccess(true);
      setEnrollError(null);
    } catch (err) {
      setEnrollError(err instanceof Error ? err.message : "Enrollment failed");
    } finally {
      setEnrolling(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (!token) return;
    try {
      await fetch(`${DEV_ORIGIN}/dev/profile`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${token}`,
        },
      });
      setToken(null);
      setEnrollSuccess(false);
      setPairingCode("");
    } catch {
      // Silently handle
    }
  };

  // Hand-specific enrollment: POST with X-Pairing-Code, no photo, just get token
  const handleHandPair = async () => {
    if (!backendEnabled || handPairingCode.length !== 8) return;
    setHandEnrolling(true);
    setHandEnrollError(null);

    try {
      const response = await fetch(`${DEV_ORIGIN}/dev/hand`, {
        method: "POST",
        redirect: "error",
        headers: {
          "X-Pairing-Code": handPairingCode,
        },
      });

      if (!response.ok) {
        throw new Error(`Hand pairing failed: ${response.status}`);
      }

      const data = await response.json();
      const extractedToken = data.token || data.accessToken || data.jwt;

      if (!extractedToken) {
        throw new Error("No token in response");
      }

      setHandToken(extractedToken);
      setHandEnrollError(null);
    } catch (err) {
      setHandEnrollError(err instanceof Error ? err.message : "Hand pairing failed");
    } finally {
      setHandEnrolling(false);
    }
  };

  const backendOptions = configuration.backend;

  const handBackend = handToken
  ? configureVerification({
      baseUrl: DEV_ORIGIN,
      mode: "backend", getToken: () => handToken,
      allowInsecureDevelopment: true,
    }).backend
  : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: "#09111F" }}>
<ScrollView

      style={styles.root}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Choose a check</Text>
      <Text style={styles.subtitle}>
        Local checks stay on your phone. Backend checks upload a silent video to your test server.
      </Text>

      {typeof __DEV__ !== "undefined" && __DEV__ && (
        <View style={styles.toggleContainer}>
          <Text style={styles.toggleLabel}>Source</Text>
          <View style={styles.toggleButtons}>
            <Pressable
              style={[styles.toggleButton, !backendEnabled && styles.toggleButtonActive]}
              onPress={() => setBackendEnabled(false)}
              disabled={enrolling || handEnrolling}
            >
              <Text style={[styles.toggleText, !backendEnabled && styles.toggleTextActive]}>
                Local (test only)
              </Text>
            </Pressable>
            <Pressable
              style={[styles.toggleButton, backendEnabled && styles.toggleButtonActive]}
              onPress={() => setBackendEnabled(true)}
              disabled={enrolling || handEnrolling}
            >
              <Text style={[styles.toggleText, backendEnabled && styles.toggleTextActive]}>
                Backend
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Face pairing section */}
      {backendEnabled && (
        <View style={styles.backendSection}>
          <Text style={styles.sectionTitle}>Face pairing</Text>
          <Text style={styles.sectionBody}>
            Enter the 8-digit pairing code. The reference photo and silent video will be
            sent over unencrypted trusted Wi-Fi to test Mac. Nothing uploads until you tap
            below.
          </Text>
          <TextInput
            style={styles.input}
            placeholder="12345678"
            placeholderTextColor="#6B7280"
            value={pairingCode}
            onChangeText={setPairingCode}
            keyboardType="numeric"
            maxLength={8}
            editable={!enrolling}
          />
          <Pressable
            style={[styles.enrollButton, (!pairingCode || pairingCode.length !== 8 || enrolling || token) && styles.enrollButtonDisabled]}
            onPress={handleEnroll}
            disabled={enrolling || !pairingCode || pairingCode.length !== 8 || !!token}
          >
            {enrolling ? (
              <ActivityIndicator color="#070A0E" />
            ) : (
              <Text style={styles.enrollButtonText}>
                {enrollSuccess ? "Enrolled" : "Choose profile photo"}
              </Text>
            )}
          </Pressable>
          {enrollError && <Text style={styles.errorText}>{enrollError}</Text>}
          {enrollSuccess && (
            <View style={styles.successContainer}>
              <Text style={styles.successText}>✓ Profile enrolled</Text>
              <Pressable
                style={styles.deleteButton}
                onPress={handleDeleteProfile}
                disabled={enrolling}
              >
                <Text style={styles.deleteButtonText}>Delete profile</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

      {/* Hand pairing section */}
      {backendEnabled && (
        <View style={styles.backendSection}>
          <Text style={styles.sectionTitle}>Hand pairing</Text>
          <Text style={styles.sectionBody}>
            Enter the 8-digit code. Hand checks send one silent video to your Mac over unencrypted Wi-Fi. Only use a trusted network.
          </Text>
          <TextInput
            style={styles.input}
            placeholder="12345678"
            placeholderTextColor="#6B7280"
            value={handPairingCode}
            onChangeText={setHandPairingCode}
            keyboardType="numeric"
            maxLength={8}
            editable={!handEnrolling && !handToken}
          />
          <Pressable
            style={[styles.enrollButton, (handPairingCode.length !== 8 || handEnrolling || handToken) && styles.enrollButtonDisabled]}
            onPress={handleHandPair}
            disabled={handEnrolling || handPairingCode.length !== 8 || !!handToken}
          >
            {handEnrolling ? (
              <ActivityIndicator color="#070A0E" />
            ) : (
              <Text style={styles.enrollButtonText}>
                {handToken ? "Hand paired" : "Pair hand"}
              </Text>
            )}
          </Pressable>
          {handEnrollError && <Text style={styles.errorText}>{handEnrollError}</Text>}
          {handToken && (
            <View style={styles.successContainer}>
              <Text style={styles.successText}>✓ Hand paired</Text>
            </View>
          )}
        </View>
      )}

      {(["face", "hand"] as const).map(kind => {
        const isFace = kind === "face";
        // Face requires token; hand requires handToken OR local mode
        const shouldDisable =
          enrolling ||
          handEnrolling ||
          (backendEnabled && isFace && !token) ||
          (backendEnabled && !isFace && !handToken);
        return (
          <Pressable
            key={kind}
            onPress={() => !shouldDisable && setMode(kind)}
            accessibilityRole="button"
            disabled={shouldDisable}
            style={({ pressed }) => [
              styles.card,
              { flexDirection: "row", alignItems: "center", gap: 14, opacity: pressed ? 0.76 : 1 },
              shouldDisable && styles.cardDisabled,
            ]}
          >
            <MovementGuide movement={isFace ? "tilt_right" : "pinch_index"} size={84} />
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.cardTitle}>
                {isFace ? "Profile photo match" : "Human verification"}
              </Text>
              <Text style={styles.cardBody}>
                {isFace
                  ? "Match your live face to your profile photo."
                  : "Pinch the highlighted finger to show you’re human."}
              </Text>
            </View>
            <Text style={{ color: "#79EED1", fontSize: 26 }}>›</Text>
          </Pressable>
        );
      })}

      {/* Modal rendering */}
      {mode && backendEnabled && mode === "face" && token ? (
        <VerificationModal
          visible
          mode={mode}
          backend={backendOptions!}
          onClose={() => {
            setMode(null);
            handleDeleteProfile();
          }}
        />
      ) : mode && backendEnabled && mode === "hand" && handToken ? (
        <VerificationModal
          visible
          mode={mode}
          backend={handBackend}
          onClose={() => {
            setMode(null);
            setHandToken(null);
          }}
        />
      ) : (
        mode && <VerificationModal visible mode={mode} onClose={() => setMode(null)} />
      )}
    </ScrollView>
<View style={{ paddingBottom: insets.bottom }}>
  <HumanlyAttribution />
</View>
</View>

  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#070A0E",
  },
  scrollContent: {
    paddingHorizontal: 20,
    gap: 16,
  },
  title: {
    color: "#F3F6FA",
    fontSize: 32,
    fontWeight: "700",
  },
  subtitle: {
    color: "#A8B1BC",
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 8,
  },
  toggleContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 8,
  },
  toggleLabel: {
    color: "#A8B1BC",
    fontSize: 15,
    fontWeight: "600",
  },
  toggleButtons: {
    flexDirection: "row",
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  toggleButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    minWidth: 80,
    alignItems: "center",
  },
  toggleButtonActive: {
    backgroundColor: "#7FFFD4",
  },
  toggleText: {
    color: "#A8B1BC",
    fontSize: 14,
    fontWeight: "600",
  },
  toggleTextActive: {
    color: "#070A0E",
  },
  backendSection: {
    backgroundColor: "rgba(127, 255, 212, 0.05)",
    borderColor: "rgba(127, 255, 212, 0.25)",
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    color: "#7FFFD4",
    fontSize: 18,
    fontWeight: "700",
  },
  sectionBody: {
    color: "#D5DCE3",
    fontSize: 14,
    lineHeight: 20,
  },
  input: {
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    borderColor: "rgba(127, 255, 212, 0.3)",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#F3F6FA",
    fontSize: 18,
    fontWeight: "600",
    letterSpacing: 2,
    textAlign: "center",
  },
  enrollButton: {
    backgroundColor: "#7FFFD4",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  enrollButtonDisabled: {
    opacity: 0.5,
  },
  enrollButtonText: {
    color: "#070A0E",
    fontSize: 16,
    fontWeight: "700",
  },
  errorText: {
    color: "#FF6B6B",
    fontSize: 14,
    lineHeight: 20,
  },
  successContainer: {
    gap: 10,
  },
  successText: {
    color: "#7FFFD4",
    fontSize: 15,
    fontWeight: "600",
  },
  deleteButton: {
    backgroundColor: "rgba(255, 107, 107, 0.15)",
    borderColor: "rgba(255, 107, 107, 0.4)",
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: "center",
  },
  deleteButtonText: {
    color: "#FF6B6B",
    fontSize: 14,
    fontWeight: "600",
  },
  card: {
    backgroundColor: "rgba(127, 255, 212, 0.08)",
    borderColor: "rgba(127, 255, 212, 0.35)",
    borderWidth: 1,
    borderRadius: 18,
    padding: 20,
    gap: 8,
  },
  cardDisabled: {
    opacity: 0.5,
  },
  cardTitle: {
    color: "#7FFFD4",
    fontSize: 20,
    fontWeight: "700",
  },
  cardBody: {
    color: "#D5DCE3",
    fontSize: 15,
    lineHeight: 21,
  },
});
