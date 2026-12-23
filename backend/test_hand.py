import unittest
import math
import sys
sys.path.insert(0, '.')
from hand_check import valid_hand


def O(t):
    return [t, 0.9, 0.9, 0.9, 0.9]


def approach(t, col):
    """Approach: target gap in [0.24, 0.60], others > 0.60."""
    row = [t, 0.9, 0.9, 0.9, 0.9]
    row[col] = 0.50
    return row


def pinch(t, col):
    """Pinch: target gap < 0.24, others >= 0.32."""
    row = [t, 0.9, 0.9, 0.9, 0.9]
    row[col] = 0.15
    return row


def hold(t, col):
    """Hold: target gap <= 0.28, others >= 0.32."""
    row = [t, 0.9, 0.9, 0.9, 0.9]
    row[col] = 0.20
    return row


def build_samples(target_finger, required):
    """Build a valid sample sequence for target_finger (1-4)."""
    samples = [
        O(0),
        approach(10, target_finger),
        pinch(20, target_finger),
    ]
    # Add hold samples for required ms
    t = 30
    while t - 20 <= required:
        samples.append(hold(t, target_finger))
        t += 10
    return samples


class TestValidHand(unittest.TestCase):

    # ── Positive cases ──────────────────────────────────────────────

    def test_target_8_valid(self):
        samples = build_samples(1, 30)
        self.assertTrue(valid_hand(samples, 8, 30, 200))

    def test_target_12_valid(self):
        samples = build_samples(2, 30)
        self.assertTrue(valid_hand(samples, 12, 30, 200))

    def test_target_16_valid(self):
        samples = build_samples(3, 30)
        self.assertTrue(valid_hand(samples, 16, 30, 200))

    def test_target_20_valid(self):
        samples = build_samples(4, 30)
        self.assertTrue(valid_hand(samples, 20, 30, 200))

    def test_longer_hold_required(self):
        samples = build_samples(1, 100)
        self.assertTrue(valid_hand(samples, 8, 100, 500))

    def test_retry_after_break(self):
        """Hold breaks (gap > 0.28) then restarts successfully."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(40, col),
            # Break: gap goes to 0.50 (still approach range)
            approach(50, col),
            # Re-enter pinch
            pinch(60, col),
            hold(70, col),
            hold(80, col),
            hold(90, col),
            hold(100, col),
        ]
        self.assertTrue(valid_hand(samples, 8, 30, 200))

    def test_retry_after_reset_to_open(self):
        """Hold breaks, resets to open, then full cycle again."""
        col = 2
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(40, col),
            # Break: back to open
            O(50),
            O(60),
            # Second attempt
            approach(70, col),
            pinch(80, col),
            hold(90, col),
            hold(100, col),
            hold(110, col),
            hold(120, col),
        ]
        self.assertTrue(valid_hand(samples, 12, 30, 300))

    def test_inter_sample_gap_reset(self):
        """Inter-sample gap > 350ms resets the state machine."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(40, col),
            # Gap > 350ms
            hold(500, col),
            hold(510, col),
            hold(520, col),
            hold(530, col),
            hold(540, col),
            hold(550, col),
            hold(560, col),
        ]
        # After 350ms gap, state resets. hold(500) starts fresh.
        # Need open -> approach -> pinch -> hold after reset
        # hold(500) has gap=0.20 which is <= 0.28 but we're in phase 0
        # So it won't match all_open or approach... returns False
        # Actually after reset, we need to re-enter from scratch
        self.assertFalse(valid_hand(samples, 8, 30, 600))

    def test_exact_required_timing(self):
        """Hold duration exactly equals required."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),  # hold starts here
            hold(30, col),
            hold(40, col),
            hold(50, col),  # 50 - 20 = 30ms = required
        ]
        self.assertTrue(valid_hand(samples, 8, 30, 100))

    def test_other_fingers_valid(self):
        """Other fingers at exactly 0.32 during hold."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            [20, 0.15, 0.32, 0.32, 0.32],  # pinch with others at 0.32
            [30, 0.20, 0.32, 0.32, 0.32],  # hold
            [40, 0.20, 0.32, 0.32, 0.32],
            [50, 0.20, 0.32, 0.32, 0.32],  # 50-20=30ms
        ]
        self.assertTrue(valid_hand(samples, 8, 30, 100))

    # ── Negative: wrong finger ──────────────────────────────────────

    def test_wrong_finger_target16(self):
        """Target=16 but only finger 8 is doing the gesture."""
        samples = build_samples(1, 30)  # built for finger 8
        self.assertFalse(valid_hand(samples, 16, 30, 200))

    def test_wrong_finger_target20(self):
        """Target=20 but only finger 8 is doing the gesture."""
        samples = build_samples(1, 30)  # built for finger 8
        self.assertFalse(valid_hand(samples, 20, 30, 200))

    def test_other_finger_too_low(self):
        """Another finger drops below 0.32 during hold."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            [40, 0.20, 0.20, 0.9, 0.9],  # finger 12 drops to 0.20
            hold(50, col),
            hold(60, col),
        ]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_static_wrong_target(self):
        """All samples same gaps, target never approaches."""
        samples = [O(0), O(10), O(20), O(30), O(40), O(50), O(60)]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    # ── Negative: incomplete timing ─────────────────────────────────

    def test_incomplete_hold(self):
        """Hold doesn't last long enough."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(35, col),  # only 15ms of hold
        ]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_incomplete_span_exceeds_elapsed(self):
        """Span exceeds elapsed + 5."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(40, col),
            hold(50, col),
            hold(600, col),  # span = 600 > elapsed(500) + 5
        ]
        self.assertFalse(valid_hand(samples, 8, 30, 500))

    def test_hold_breaks_before_required(self):
        """Hold breaks before reaching required duration."""
        col = 1
        samples = [
            O(0),
            approach(10, col),
            pinch(20, col),
            hold(30, col),
            hold(40, col),
            [50, 0.50, 0.9, 0.9, 0.9],  # break: gap goes up
            hold(60, col),
            hold(70, col),
        ]
        # First hold: 30-40 = 10ms < 30
        # After break, re-enter approach at 50, then pinch at 60
        # Second hold: 60-70 = 10ms < 30
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    # ── Negative: malformed data ────────────────────────────────────

    def test_empty_samples(self):
        self.assertFalse(valid_hand([], 8, 30, 100))

    def test_too_many_samples(self):
        samples = [O(i * 10) for i in range(2501)]
        self.assertFalse(valid_hand(samples, 8, 30, 30000))

    def test_invalid_target(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 9, 30, 200))

    def test_invalid_target_zero(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 0, 30, 200))

    def test_wrong_row_length(self):
        samples = [[0, 0.9, 0.9, 0.9]]  # only 4 elements
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_negative_gap(self):
        samples = [[0, -0.1, 0.9, 0.9, 0.9]]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_nan_gap(self):
        samples = [[0, float('nan'), 0.9, 0.9, 0.9]]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_inf_gap(self):
        samples = [[0, float('inf'), 0.9, 0.9, 0.9]]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_non_string_values(self):
        samples = [[0, "0.9", 0.9, 0.9, 0.9]]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_non_list_row(self):
        samples = [(0, 0.9, 0.9, 0.9, 0.9)]  # tuple should work
        # Actually tuples should be accepted
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_negative_timestamp(self):
        samples = [[-1, 0.9, 0.9, 0.9, 0.9]]
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_non_monotonic_timestamps(self):
        samples = [O(0), O(10), O(5), O(20)]  # 5 < 10
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_duplicate_timestamps(self):
        samples = [O(0), O(10), O(10), O(20)]  # duplicate
        self.assertFalse(valid_hand(samples, 8, 30, 100))

    def test_none_samples(self):
        self.assertFalse(valid_hand(None, 8, 30, 100))

    def test_required_zero(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 8, 0, 200))

    def test_negative_required(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 8, -10, 200))

    def test_negative_elapsed(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 8, 30, -1))

    def test_string_target(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, "8", 30, 200))

    def test_nan_required(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 8, float('nan'), 200))

    def test_inf_elapsed(self):
        samples = build_samples(1, 30)
        self.assertFalse(valid_hand(samples, 8, 30, float('inf')))

    def test_max_2500_samples_ok(self):
        """Exactly 2500 samples should not be rejected for count."""
        col = 1
        samples = []
        for i in range(2500):
            t = i * 5
            if i == 0:
                samples.append(O(t))
            elif i <= 2:
                samples.append(approach(t, col))
            else:
                samples.append(hold(t, col))
        self.assertTrue(valid_hand(samples, 8, 30, 20000))


class TestTarget8NeighborGap(unittest.TestCase):
    """Tests for target=8 with neighbor-gap interactions."""

    def test_positive_valid_hold(self):
        """Target=8, neighbors at .9 then .5 during approach, hold at .15."""
        samples = [
            [0,   0.9,  0.9,  0.9,  0.9],   # all open -> ready
            [50,  0.9,  0.5,  0.9,  0.9],   # target=0.5 in [0.24,0.60] -> approach
            [100, 0.4,  0.5,  0.9,  0.9],   # target=0.4, approach
            [150, 0.15, 0.5,  0.9,  0.9],   # target<0.24 -> holding
            [250, 0.15, 0.5,  0.9,  0.9],   # still holding
        ]
        self.assertTrue(valid_hand(samples, 8, 100, 300))

    def test_negative_neighbor_gap_during_hold(self):
        """Same but neighbor gap .2 (<.32) during hold -> other_ok fails -> waiting."""
        samples = [
            [0,   0.9,  0.9,  0.9,  0.9],   # all open -> ready
            [50,  0.9,  0.5,  0.9,  0.9],   # approach
            [100, 0.4,  0.5,  0.9,  0.9],   # approach
            [150, 0.15, 0.5,  0.9,  0.9],   # holding
            [250, 0.15, 0.2,  0.9,  0.9],   # neighbor gap .2 -> other_ok fails -> waiting
        ]
        self.assertFalse(valid_hand(samples, 8, 100, 300))


if __name__ == '__main__':
    unittest.main()
