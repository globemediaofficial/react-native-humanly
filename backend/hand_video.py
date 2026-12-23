from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

import av
import cv2
import mediapipe as mp
import numpy as np


MODEL_PATH = Path(__file__).with_name("models") / "hand_landmarker.task"
TARGETS = {
    "pinch_index": 8,
    "pinch_middle": 12,
    "pinch_ring": 16,
    "pinch_little": 20,
}


def _fail(code: str) -> str:
    print(code, file=sys.stderr)
    return code


def _number(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _parse_plan(plan: Any) -> Optional[List[str]]:
    if not isinstance(plan, (list, tuple)) or len(plan) != 2:
        return None
    parsed = [str(item) for item in plan]
    if any(item not in TARGETS for item in parsed) or parsed[0] == parsed[1]:
        return None
    return parsed


def _parse_marks(marks: Any) -> Optional[List[float]]:
    if not isinstance(marks, (list, tuple)) or len(marks) != 2:
        return None
    parsed: List[float] = []
    previous = 0.0
    for value in marks:
        number = _number(value)
        if number is None or number < previous:
            return None
        parsed.append(number)
        previous = number
    return parsed


def _palm_scale(points_px: np.ndarray) -> float:
    scale = max(float(np.linalg.norm(points_px[9, :2] - points_px[0, :2])), 1e-6)
    return scale


def _normalized_gaps(points_px: np.ndarray) -> Dict[int, float]:
    scale = _palm_scale(points_px)
    return {
        tip: float(np.linalg.norm(points_px[4, :2] - points_px[tip, :2])) / scale
        for tip in (8, 12, 16, 20)
    }


def _all_open(gaps: Mapping[int, float]) -> bool:
    return all(gaps[target] > 0.60 for target in (8, 12, 16, 20))


def _others_open(gaps: Mapping[int, float], target: int) -> bool:
    return all(gaps[other] > 0.60 for other in (8, 12, 16, 20) if other != target)


def _others_ok(gaps: Mapping[int, float], target: int) -> bool:
    return all(gaps[other] >= 0.32 for other in (8, 12, 16, 20) if other != target)


def _extract_hand_sample(
    landmarks: Sequence[Any], width: int, height: int
) -> Optional[Dict[str, Any]]:
    if len(landmarks) < 21:
        return None
    points: List[Tuple[float, float, float]] = []
    for point in landmarks:
        x = _number(getattr(point, "x", None))
        y = _number(getattr(point, "y", None))
        z = _number(getattr(point, "z", None))
        if x is None or y is None or z is None:
            return None
        if x < 0.0 or x > 1.0 or y < 0.0 or y > 1.0:
            return None
        points.append((x * width, y * height, z))

    points_px = np.asarray(points, dtype=np.float32)
    gaps = _normalized_gaps(points_px)
    finger_indices = (4, 6, 8, 10, 12, 14, 16, 18, 20)
    finger_box = points_px[list(finger_indices)]
    x_min, x_max = float(finger_box[:, 0].min()), float(finger_box[:, 0].max())
    y_min, y_max = float(finger_box[:, 1].min()), float(finger_box[:, 1].max())
    bbox_span = max(x_max - x_min, y_max - y_min)
    if bbox_span <= 0.0:
        return None
    return {
        "gaps": gaps,
        "span_ratio": bbox_span / max(_palm_scale(points_px), 1e-6),
    }


def _gesture_success(
    samples: Iterable[Tuple[float, Dict[str, Any]]], target: int
) -> bool:
    """Validate the open/approach/hold sequence for one tracked hand."""
    phase = "waiting"
    hold_start: Optional[float] = None
    ready_start: Optional[float] = None
    previous_time: Optional[float] = None

    for relative_ms, item in samples:
        gaps = item["gaps"]
        target_gap = gaps[target]
        target_open = target_gap > 0.60

        if previous_time is not None and relative_ms - previous_time > 250.0:
            phase = "waiting"
            hold_start = None
            ready_start = None
        previous_time = relative_ms

        if phase == "waiting":
            if _all_open(gaps):
                if ready_start is None:
                    ready_start = relative_ms
                if relative_ms - ready_start >= 250.0:
                    phase = "ready"
            else:
                ready_start = None
            continue

        if phase == "ready":
            # Keep ready through neighbor curling; only target closing matters
            if target_gap <= 0.60:
                phase = "approach"
            continue

        if phase == "approach":
            if target_open or not _others_ok(gaps, target):
                phase = "waiting"
                ready_start = None
                continue
            if target_gap < 0.24:
                phase = "holding"
                hold_start = relative_ms
            continue

        # holding: the requested pinch must remain <=0.28, and
        # other tips stay >=0.32 via _others_ok.
        if target_gap <= 0.28 and _others_ok(gaps, target):
            if relative_ms - hold_start >= 800.0:
                return True
        elif target_gap <= 0.60 and _others_ok(gaps, target):
            phase = "approach"
            hold_start = None
        elif target_open and _others_ok(gaps, target):
            phase = "ready"
            ready_start = relative_ms
            hold_start = None
        else:
            phase = "waiting"
            ready_start = None
            hold_start = None
    return False


def verify_hand_video(file: Any, plan: Any, marks: Any) -> Optional[str]:
    """Verify a two-window hand video; return None or a failure code."""
    container = None
    hand_landmarker = None

    try:
        parsed_plan = _parse_plan(plan)
        parsed_marks = _parse_marks(marks)
        if parsed_plan is None or parsed_marks is None:
            return _fail("INVALID_VIDEO")

        total_ms = parsed_marks[-1]
        if total_ms <= 0.0 or total_ms > 25000.0:
            return _fail("VIDEO_TIMING")
        windows = [(0.0, parsed_marks[0]), (parsed_marks[0], parsed_marks[1])]
        if windows[0][0] >= windows[0][1] or windows[1][0] >= windows[1][1]:
            return _fail("VIDEO_TIMING")
        plan_windows = {name: windows[index] for index, name in enumerate(parsed_plan)}

        container = av.open(file, format="mov", options={"enable_drefs": "0"})
        streams = list(container.streams)
        video_streams = [stream for stream in streams if stream.type == "video"]
        audio_streams = [stream for stream in streams if stream.type == "audio"]
        if len(video_streams) != 1:
            return _fail("VIDEO_DECODE")
        if audio_streams:
            return _fail("VIDEO_AUDIO")

        video_stream = video_streams[0]
        codec = video_stream.codec_context.name
        width = int(video_stream.width or 0)
        height = int(video_stream.height or 0)
        if codec not in ("h264", "hevc"):
            return _fail("VIDEO_CODEC")
        if width <= 0 or height <= 0:
            return _fail("VIDEO_DECODE")
        if max(width, height) > 1920 or min(width, height) > 1080:
            return _fail("VIDEO_RESOLUTION")

        if not MODEL_PATH.is_file():
            return _fail("MODEL_MISSING")

        options = mp.tasks.vision.HandLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL_PATH)),
            running_mode=mp.tasks.vision.RunningMode.VIDEO,
            num_hands=2,
        )
        hand_landmarker = mp.tasks.vision.HandLandmarker.create_from_options(options)

        frame_count = 0
        first_ms: Optional[float] = None
        previous_ms: Optional[float] = None
        last_ms: Optional[float] = None
        next_sample_ms = 0.0
        sample_interval_ms = 55.0  # approximately 18 samples/second
        window_cursor = 0
        window_results: List[List[Tuple[float, Optional[Dict[str, Any]]]]] = [[], []]
        missing_since: Optional[float] = None
        max_missing_ms = 0.0
        multi_hand_seen = False

        for frame in container.decode(video_stream):
            frame_count += 1
            if frame_count > 1600:
                return _fail("VIDEO_TIMING")

            frame_ms = _number(frame.time)
            if frame_ms is None:
                return _fail("VIDEO_DECODE")
            frame_ms *= 1000.0
            if first_ms is None:
                first_ms = frame_ms
            relative_ms = frame_ms - first_ms
            if relative_ms < 0.0:
                return _fail("VIDEO_DECODE")
            if previous_ms is not None and relative_ms <= previous_ms:
                return _fail("VIDEO_TIMING")
            previous_ms = relative_ms
            last_ms = relative_ms

            if relative_ms < next_sample_ms:
                continue
            next_sample_ms = relative_ms + sample_interval_ms

            while window_cursor < 2 and relative_ms >= windows[window_cursor][1]:
                window_cursor += 1
            window_index = min(window_cursor, 1)

            arr = frame.to_ndarray(format="rgb24")
            rotation = getattr(frame, "rotation", 0) or 0
            try:
                rotation = int(rotation)
            except (TypeError, ValueError):
                return _fail("VIDEO_DECODE")
            if rotation % 90:
                return _fail("VIDEO_DECODE")
            k = (rotation // 90) % 4
            if k:
                arr = np.ascontiguousarray(np.rot90(arr, k=k))

            arr_height, arr_width = arr.shape[:2]
            if arr_height <= 0 or arr_width <= 0:
                return _fail("VIDEO_DECODE")
            scale = min(1.0, 640.0 / max(arr_height, arr_width))
            if scale < 1.0:
                arr = cv2.resize(
                    arr,
                    (
                        max(1, int(round(arr_width * scale))),
                        max(1, int(round(arr_height * scale))),
                    ),
                    interpolation=cv2.INTER_AREA,
                )
                arr_height, arr_width = arr.shape[:2]

            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=arr)
            timestamp_us = max(0, int(round(relative_ms)))
            result = hand_landmarker.detect_for_video(image, timestamp_us)
            hands = list(getattr(result, "hand_landmarks", []) or [])

            if len(hands) > 1:
                multi_hand_seen = True
                window_results[window_index].append((relative_ms, None))
                continue
            if not hands:
                if missing_since is None:
                    missing_since = relative_ms
                window_results[window_index].append((relative_ms, None))
                continue
            if missing_since is not None:
                max_missing_ms = max(max_missing_ms, relative_ms - missing_since)
                missing_since = None

            sample = _extract_hand_sample(hands[0], arr_width, arr_height)
            if sample is None:
                window_results[window_index].append((relative_ms, None))
                continue
            if not (0.72 <= sample["span_ratio"] <= 2.6):
                window_results[window_index].append((relative_ms, None))
                continue
            window_results[window_index].append((relative_ms, sample))

        container.close()
        container = None

        if first_ms is None or last_ms is None:
            return _fail("VIDEO_DECODE")
        if missing_since is not None:
            max_missing_ms = max(max_missing_ms, last_ms - missing_since)
        if multi_hand_seen:
            return _fail("MULTIPLE_HANDS")
        if abs(last_ms - total_ms) > 650.0 or last_ms > 25000.0:
            return _fail("VIDEO_TIMING")

        for challenge in parsed_plan:
            target = TARGETS[challenge]
            challenge_window = plan_windows[challenge]
            samples: List[Tuple[float, Dict[str, Any]]] = []
            saw_hand = False
            previous_sample_ms: Optional[float] = None
            max_window_gap = 0.0

            for relative_ms, sample in window_results[parsed_plan.index(challenge)]:
                if not (challenge_window[0] <= relative_ms < challenge_window[1]):
                    continue
                if sample is None:
                    if previous_sample_ms is not None:
                        max_window_gap = max(
                            max_window_gap, relative_ms - previous_sample_ms
                        )
                    continue
                if saw_hand:
                    max_window_gap = max(
                        max_window_gap, relative_ms - previous_sample_ms
                    )
                else:
                    saw_hand = True
                previous_sample_ms = relative_ms
                samples.append((relative_ms, sample))

            if not saw_hand or max_window_gap > 250.0:
                return _fail("HAND_GESTURE_MISSED")
            if not _gesture_success(samples, target):
                return _fail("HAND_GESTURE_MISSED")
        return None

    except Exception as exc:
        print(type(exc).__name__, file=sys.stderr)
        return _fail("VIDEO_DECODE")
    finally:
        if hand_landmarker is not None:
            try:
                hand_landmarker.close()
            except Exception:
                pass
        if container is not None:
            try:
                if container is not None:
                    container.close()
            except Exception:
                pass
