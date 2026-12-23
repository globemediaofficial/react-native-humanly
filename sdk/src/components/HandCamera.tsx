import { requireNativeView } from "expo";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from "react-native";

// ── Native bridge types (mirrors modules/hand — iOS HandView.swift, Android HandView.kt) ──

export interface Point {
  x: number;
  y: number;
}

export interface PoseEvent {
  nativeEvent: { points: Point[]; ms: number; error?: string };
}

interface FingerHandProps extends ViewProps {
  onPose?: (e: PoseEvent) => void;
}

// Single native view registered for BOTH platforms
// (modules/hand/expo-module.config.json lists "apple" and "android").
const FingerHand = requireNativeView<FingerHandProps & React.RefAttributes<import("../ui/handVideo").HandRecorder>>("FingerHand");

// ── Public types ──

export type CameraStatus =
  | "idle"
  | "requesting"
  | "active"
  | "denied"
  | "error"
  | "unsupported";

export interface HandCameraProps {
  recorderRef?: React.RefObject<import("../ui/handVideo").HandRecorder | null>;
  /** Whether the camera should be mounted and streaming. */
  active: boolean;
  /** Called on every native pose event (real frames only). */
  onPose?: (e: PoseEvent) => void;
  /** Called when camera status changes. */
  onStatusChange?: (status: CameraStatus) => void;
  /** Called when a native error string is received. */
  onError?: (message: string) => void;
  /** Override container style. */
  style?: ViewProps["style"];
}

// ── Component ──

export default function HandCamera({
  recorderRef,
  active,
  onPose,
  onStatusChange,
  onError,
  style,
}: HandCameraProps) {
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const statusRef = useRef(status);

  // Keep ref in sync so callbacks can read latest without stale closure
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Notify parent on status change
  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  // ── Permission flow ──
  // iOS: native HandView handles AVCaptureDevice.requestAccess internally.
  // Android: request camera permission via PermissionsAndroid before mounting.
  const requestPermission = useCallback(async () => {
    const isAndroid = Platform.OS === "android";
    if (isAndroid) {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.CAMERA,
          {
            title: "Camera Permission",
            message:
              "Camera access is needed for hand verification.",
            buttonPositive: "Allow",
            buttonNegative: "Deny",
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          setStatus("denied");
          return;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(msg);
        setStatus("error");
        return;
      }
    }
    setStatus("requesting");
    // Mount the native view — on iOS it requests permission on didMoveToWindow.
    // If denied, the native side emits { error: "camera permission denied" }.
    setStatus("active");
  }, []);

  // ── Auto-start when active becomes true ──
  useEffect(() => {
    if (active && statusRef.current === "idle") {
      requestPermission();
    }
    if (!active && statusRef.current === "active") {
      setStatus("idle");
    }
  }, [active, requestPermission]);

  // ── AppState listener: pause/resume when app goes background/foreground ──
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "background" && statusRef.current === "active") {
        setStatus("idle");
      }
      if (nextState === "active" && active && statusRef.current === "idle") {
        requestPermission();
      }
    });
    return () => sub.remove();
  }, [active, requestPermission]);

  // ── Pose handler: forward real frames, surface errors ──
  const handlePose = useCallback(
    (e: PoseEvent) => {
      const { points, ms, error } = e.nativeEvent;

      if (error) {
        setErrorMsg(error);
        setStatus("error");
        onError?.(error);
        return;
      }

      // Clear previous error on successful frame
      if (errorMsg) {
        setErrorMsg(null);
        setStatus("active");
      }

      onPose?.({ nativeEvent: { points, ms } });
    },
    [onPose, onError, errorMsg],
  );

  // ── Retry: remount native view by resetting status ──
  const retry = useCallback(() => {
    setErrorMsg(null);
    setStatus("idle");
    // Re-trigger permission flow on next tick
    requestAnimationFrame(() => {
      if (active) requestPermission();
    });
  }, [active, requestPermission]);

  // ── Denied permission ──
  if (status === "denied") {
    return (
      <View style={[styles.container, style]}>
        <View style={styles.centerOverlay}>
          <Text style={styles.errorText}>
            Camera permission denied. Enable it in settings.
          </Text>
          <Pressable onPress={retry} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ── Camera not active — show placeholder ──
  if (!active) {
    return (
      <View style={[styles.container, style]}>
        <View style={styles.centerOverlay}>
          <Text style={styles.placeholderText}>Camera inactive</Text>
        </View>
      </View>
    );
  }

  // ── Requesting permission ──
  if (status === "requesting") {
    return (
      <View style={[styles.container, style]}>
        <View style={styles.centerOverlay}>
          <ActivityIndicator size="large" color="#7FFFD4" />
          <Text style={styles.placeholderText}>Requesting camera…</Text>
        </View>
      </View>
    );
  }

  // ── Error state with retry ──
  if (status === "error" && errorMsg) {
    return (
      <View style={[styles.container, style]}>
        <View style={styles.centerOverlay}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Pressable onPress={retry} style={styles.retryButton}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ── Active: mount native FingerHand view ──
  return (
    <View style={[styles.container, style]}>
      <FingerHand
              ref={recorderRef} style={StyleSheet.absoluteFill} onPose={handlePose} />
    </View>
  );
}

// ── Styles ──

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
    overflow: "hidden",
  },
  centerOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  placeholderText: {
    color: "#999",
    fontSize: 16,
    textAlign: "center",
  },
  unsupportedText: {
    color: "#fff",
    fontSize: 18,
    textAlign: "center",
  },
  errorText: {
    color: "#f66",
    fontSize: 14,
    textAlign: "center",
    paddingHorizontal: 24,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    backgroundColor: "#7FFFD4",
    borderRadius: 20,
  },
  retryText: {
    color: "#000",
    fontSize: 14,
    fontWeight: "600",
  },
});