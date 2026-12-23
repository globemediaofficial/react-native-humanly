import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { RefObject } from "react";
import type { Face } from "react-native-vision-camera-face-detector";

export interface FaceCameraObservation {
  readonly faces: readonly Face[];
  readonly previewWidth: number;
  readonly previewHeight: number;
  readonly frameTimestamp: number;
  readonly receivedAtMs: number;
}

export interface FaceCameraProps {
  photoOutputRef?: RefObject<import("react-native-vision-camera").CameraPhotoOutput | null>;
  facing?: "front" | "back";
  mirrorMode?: "on" | "off" | "auto";
  active?: boolean;
  onObservation?: (observation: FaceCameraObservation | null) => void;
  onFacesDetected?: (faces: Face[]) => void;
  onError?: (message: string) => void;
  cameraRef?: RefObject<unknown>;
  style?: StyleProp<ViewStyle>;
}

export default function FaceCamera({ style }: FaceCameraProps) {
  return (
    <View style={[styles.container, style]}>
      <Text style={styles.message}>Face verification needs the iOS or Android app.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#070A0E",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  message: { color: "#fff", fontSize: 16, textAlign: "center" },
});
