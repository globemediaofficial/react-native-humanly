import { HumanlyAttribution, MovementGuide, VerificationModal, type VerificationMode } from "../verification/ui";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVerificationConfig } from "../verification/ui/testContext";

export default function HomeScreen() {
  const { configuration, customAvailable, backendEnabled, setBackendEnabled } = useVerificationConfig();
  const [mode, setMode] = useState<VerificationMode | null>(null);
  const insets = useSafeAreaInsets();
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
        {backendEnabled ? "The example receives a silent video and always rejects it. Use test data only." : "Local checks stay on your phone. Use this mode only for testing."}
      </Text>

      {customAvailable && (
        <View style={styles.toggleContainer}>
          <Text style={styles.toggleLabel}>Source</Text>
          <View style={styles.toggleButtons}>
            <Pressable
              style={[styles.toggleButton, !backendEnabled && styles.toggleButtonActive]}
              onPress={() => setBackendEnabled(false)}
            >
              <Text style={[styles.toggleText, !backendEnabled && styles.toggleTextActive]}>
                Local (test only)
              </Text>
            </Pressable>
            <Pressable
              style={[styles.toggleButton, backendEnabled && styles.toggleButtonActive]}
              onPress={() => setBackendEnabled(true)}
            >
              <Text style={[styles.toggleText, backendEnabled && styles.toggleTextActive]}>
                Custom example
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {(["face", "hand"] as const).map(kind => {
        const isFace = kind === "face";
        return (
          <Pressable
            key={kind}
            onPress={() => setMode(kind)}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.card,
              { flexDirection: "row", alignItems: "center", gap: 14, opacity: pressed ? 0.76 : 1 },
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

      {mode && <VerificationModal visible mode={mode} backend={configuration.backend} onClose={() => setMode(null)} />}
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
