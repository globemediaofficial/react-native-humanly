import React, { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  type ViewStyle,
  type LayoutChangeEvent,
} from "react-native";

// ── Types ────────────────────────────────────────────────────────────────────

export interface HandOverlayProps {
  /** Normalized landmark points in preview coordinates (0–1). */
  points: readonly { x: number; y: number }[];
  /** Target fingertip landmark index (8=index, 12=middle, 16=ring, 20=pinky). */
  targetFinger?: 8 | 12 | 16 | 20;
  /** Override container style. */
  style?: ViewStyle;
}

interface PixelPoint {
  x: number;
  y: number;
}

// ── Constants ────────────────────────────────────────────────────────────────

const THUMB_TIP = 4;

/**
 * Hand skeleton connections (21-landmark MediaPipe order).
 * Each pair [a, b] means landmark a connects to landmark b.
 */
const CONNECTIONS: readonly [number, number][] = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle
  [0, 9], [9, 10], [10, 11], [11, 12],
  // Ring
  [0, 13], [13, 14], [14, 15], [15, 16],
  // Pinky
  [0, 17], [17, 18], [18, 19], [19, 20],
  // Palm
  [5, 9], [9, 13], [13, 17],
];

const THUMB_CONNECTIONS = new Set(["0-1", "1-2", "2-3", "3-4"]);

/** Fingertip indices for each finger. */
const TIPS = [4, 8, 12, 16, 20] as const;

/** Colors — dark premium theme. */
const COLORS = {
  skeleton: "rgba(127, 255, 212, 0.35)",
  skeletonThumb: "rgba(127, 255, 212, 0.55)",
  point: "rgba(127, 255, 212, 0.7)",
  pointThumb: "rgba(255, 215, 0, 0.9)",
  pointTarget: "rgba(255, 100, 100, 0.95)",
  targetRing: "rgba(255, 100, 100, 0.4)",
  thumbRing: "rgba(255, 215, 0, 0.35)",
  noHand: "rgba(255, 255, 255, 0.3)",
} as const;

const POINT_RADIUS = 4;
const TARGET_RING_RADIUS = 14;
const THUMB_RING_RADIUS = 10;
const BONE_THICKNESS = 2;

const FINGER_NAMES: Record<number, string> = {
  8: "index finger",
  12: "middle finger",
  16: "ring finger",
  20: "pinky",
};

// ── Sub-render helpers ───────────────────────────────────────────────────────

function isValidPoint(p: { x: number; y: number } | undefined): p is PixelPoint {
  return p !== undefined && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function renderBone(a: PixelPoint, b: PixelPoint, key: string, color: string) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  return (
    <View
      key={key}
      style={[
        styles.bone,
        {
          left: (a.x + b.x) / 2 - length / 2,
          top: (a.y + b.y) / 2 - BONE_THICKNESS / 2,
          width: length,
          backgroundColor: color,
          transform: [{ rotate: `${angle}rad` }],
        },
      ]}
    />
  );
}

function renderRing(center: PixelPoint, radius: number, color: string, key: string) {
  return (
    <View
      key={key}
      style={[
        styles.ring,
        {
          left: center.x - radius,
          top: center.y - radius,
          width: radius * 2,
          height: radius * 2,
          borderRadius: radius,
          borderColor: color,
        },
      ]}
    />
  );
}

// ── Component ────────────────────────────────────────────────────────────────

/**
 * HandOverlay — draws the hand skeleton, landmarks, thumb ring, and target
 * fingertip ring from genuine landmark points supplied by the hand tracker.
 *
 * Pure presentational: no simulated or fabricated landmarks.
 */
export function HandOverlay({ points, targetFinger, style }: HandOverlayProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
  }, []);

  const ready = size.width > 0 && size.height > 0;
  const pixels: (PixelPoint | undefined)[] = points.map((p) =>
    isValidPoint(p) ? { x: p.x * size.width, y: p.y * size.height } : undefined,
  );
  const hasHand = pixels.some(isValidPoint);
  const thumb = pixels[THUMB_TIP];
  const target = targetFinger !== undefined ? pixels[targetFinger] : undefined;

  const accessibilityLabel = !hasHand
    ? "No hand detected"
    : targetFinger !== undefined
      ? `Hand detected. Pinch thumb and ${FINGER_NAMES[targetFinger]}`
      : "Hand detected";

  return (
    <View
      pointerEvents="none"
      onLayout={onLayout}
      style={[styles.container, style]}
      accessible
      accessibilityLabel={accessibilityLabel}
    >
      {ready && hasHand && (
        <>
          {CONNECTIONS.map(([from, to]) => {
            const a = pixels[from];
            const b = pixels[to];
            if (!isValidPoint(a) || !isValidPoint(b)) return null;
            const color = THUMB_CONNECTIONS.has(`${from}-${to}`)
              ? COLORS.skeletonThumb
              : COLORS.skeleton;
            return renderBone(a, b, `bone-${from}-${to}`, color);
          })}

          {isValidPoint(thumb) &&
            renderRing(thumb, THUMB_RING_RADIUS, COLORS.thumbRing, "thumb-ring")}
          {isValidPoint(target) &&
            renderRing(target, TARGET_RING_RADIUS, COLORS.targetRing, "target-ring")}

          {pixels.map((p, i) => {
            if (!isValidPoint(p)) return null;
            const isThumb = i === THUMB_TIP;
            const isTarget = targetFinger !== undefined && i === targetFinger;
            const isTip = (TIPS as readonly number[]).includes(i);
            const radius = isTip ? POINT_RADIUS + 1 : POINT_RADIUS;
            const color = isTarget
              ? COLORS.pointTarget
              : isThumb
                ? COLORS.pointThumb
                : COLORS.point;
            return (
              <View
                key={`pt-${i}`}
                style={[
                  styles.point,
                  {
                    left: p.x - radius,
                    top: p.y - radius,
                    width: radius * 2,
                    height: radius * 2,
                    borderRadius: radius,
                    backgroundColor: color,
                  },
                ]}
              />
            );
          })}
        </>
      )}

      {!hasHand && (
        <Text style={styles.noHand}>Show your hand</Text>
      )}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  bone: {
    position: "absolute",
    height: BONE_THICKNESS,
    borderRadius: BONE_THICKNESS / 2,
  },
  point: {
    position: "absolute",
  },
  ring: {
    position: "absolute",
    borderWidth: 2,
  },
  noHand: {
    position: "absolute",
    alignSelf: "center",
    bottom: 20,
    fontSize: 14,
    fontWeight: "500",
    color: COLORS.noHand,
  },
});

export default HandOverlay;
