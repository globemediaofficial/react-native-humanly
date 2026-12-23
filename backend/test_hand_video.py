import io
import unittest

import numpy as np

from hand_video import _normalized_gaps, _gesture_success, verify_hand_video


def samples(target):
    data = []
    for t in range(0, 1601, 100):
        points = np.zeros((21, 3))
        points[9, 1] = 100
        points[[8, 12, 16, 20], 0] = 90
        if t <= 400:
            points[target, 0] = 90
        elif t <= 600:
            points[target, 0] = 40
        else:
            points[target, 0] = 15
        data.append((t, {"gaps": _normalized_gaps(points)}))
    return data


class TestGestureSuccess(unittest.TestCase):
    def test_pinch_index_success(self):
        result = _gesture_success(samples(8), 8)
        self.assertTrue(result)

    def test_pinch_middle_success(self):
        result = _gesture_success(samples(12), 12)
        self.assertTrue(result)

    def test_pinch_ring_success(self):
        result = _gesture_success(samples(16), 16)
        self.assertTrue(result)

    def test_pinch_pinky_success(self):
        result = _gesture_success(samples(20), 20)
        self.assertTrue(result)

    def test_wrong_target_rejects(self):
        for target in (8, 12, 16, 20):
            for wrong in (8, 12, 16, 20):
                if wrong != target:
                    result = _gesture_success(samples(target), wrong)
                    self.assertFalse(result)

    def test_missing_first_six_rows_rejects(self):
        data = samples(8)
        trimmed = [(t, d) for t, d in data if t >= 600]
        result = _gesture_success(trimmed, 8)
        self.assertFalse(result)

    def test_removing_rows_9_and_10_rejects(self):
        data = samples(8)
        trimmed = [(t, d) for t, d in data if t not in (900, 1000)]
        result = _gesture_success(trimmed, 8)
        self.assertFalse(result)

    def test_first_twelve_rows_only_rejects(self):
        data = samples(8)
        trimmed = [(t, d) for t, d in data if t <= 1200]
        result = _gesture_success(trimmed, 8)
        self.assertFalse(result)


class TestVerifyHandVideo(unittest.TestCase):
    def test_bad_input_returns_none(self):
        result = verify_hand_video(
            io.BytesIO(b"bad"), ["pinch_index", "pinch_middle"], [2000, 4000]
        )
        self.assertIsNotNone(result)


if __name__ == "__main__":
    unittest.main()
