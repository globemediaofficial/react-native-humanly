import React from "react";
import { StyleSheet, Text, View, type ViewProps } from "react-native";

export interface Point {
  x: number;
  y: number;
}

export interface PoseEvent {
  nativeEvent: { points: Point[]; ms: number; error?: string };
}

export type CameraStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "error"
  | "unsupported";

export interface HandCameraProps {
  active: boolean;
  onPose?: (e: PoseEvent) => void;
  onStatusChange?: (status: CameraStatus) => void;
  onError?: (message: string) => void;
  style?: ViewProps["style"];
}

export default function HandCamera({ style }: HandCameraProps) {
  return (
    <View style={[styles.container, style]}>
      <Text style={styles.message}>Hand verification needs the iOS or Android app.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  message: { color: "#fff", fontSize: 16, textAlign: "center" },
});
