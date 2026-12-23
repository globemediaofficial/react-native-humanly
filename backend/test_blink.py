import unittest
from video_check import extract_blink_states


def blink_at(t, left=.1, right=.1):
    return (t, {"blink": (left, right)})


def no_face(t):
    return (t, None)


class TestExtractBlinkStates(unittest.TestCase):
    def test_quick_blink(self):
        results = [blink_at(0), blink_at(50, .8, .8), blink_at(100)]
        self.assertTrue(extract_blink_states(results, (0, 200))[1])

    def test_reopen_after_end_plus_150(self):
        results = [blink_at(0), blink_at(175, .8, .8), blink_at(350)]
        self.assertTrue(extract_blink_states(results, (0, 200))[1])

    def test_wink_not_blink(self):
        results = [blink_at(0), blink_at(50, .8, .1), blink_at(100)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_no_initial_open(self):
        results = [blink_at(0, .8, .8), blink_at(50, .8, .8), blink_at(100)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_no_reopen(self):
        results = [blink_at(0), blink_at(50, .8, .8), blink_at(100, .8, .8)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_static_open(self):
        results = [blink_at(t) for t in range(0, 300, 50)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_missing_face(self):
        results = [no_face(t) for t in range(0, 300, 50)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_gap_250ms_too_long(self):
        results = [blink_at(0), blink_at(50, .8, .8), blink_at(300)]
        self.assertFalse(extract_blink_states(results, (0, 200))[1])

    def test_wrong_window_no_blink_inside(self):
        results = [blink_at(0), blink_at(50, .8, .8), blink_at(100)]
        self.assertFalse(extract_blink_states(results, (200, 400))[1])


if __name__ == "__main__":
    unittest.main()
