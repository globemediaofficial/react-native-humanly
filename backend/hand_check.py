import math


def valid_hand(samples, target, required, elapsed):
    """
    Validate a hand sample series for a target-gap gesture.

    samples: list of 5-element lists [timestamp_ms, gap8, gap12, gap16, gap20]
             gaps are palm-normalized (0..1). Max 2500 samples.
    target:  one of 8, 12, 16, 20 (which gap column is the target finger)
    required: hold duration in ms that must be sustained
    elapsed: total elapsed ms allowed for the gesture

    Returns True if valid, False otherwise.
    """
    if target not in (8, 12, 16, 20):
        return False
    if not isinstance(samples, (list, tuple)):
        return False
    if len(samples) == 0 or len(samples) > 2500:
        return False
    if not isinstance(required, (int, float)) or not math.isfinite(required) or required <= 0:
        return False
    if not isinstance(elapsed, (int, float)) or not math.isfinite(elapsed) or elapsed < 0:
        return False

    col = {8: 1, 12: 2, 16: 3, 20: 4}[target]

    # Per-sample validation
    parsed = []
    for row in samples:
        if not isinstance(row, (list, tuple)) or len(row) != 5:
            return False
        vals = []
        for v in row:
            if not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0:
                return False
            vals.append(float(v))
        parsed.append(vals)

    # Timestamp checks
    ts = [r[0] for r in parsed]
    for i in range(1, len(ts)):
        if ts[i] <= ts[i - 1]:
            return False
    span = ts[-1] - ts[0]
    if span > elapsed + 5:
        return False

    n = len(parsed)

    def g(idx, c):
        return parsed[idx][c]

    def other_ok(idx):
        for c in range(1, 5):
            if c == col:
                continue
            if g(idx, c) < 0.32:
                return False
        return True

    def all_open(idx):
        return all(g(idx, c) > 0.60 for c in range(1, 5))

    # State machine:


    phase = "waiting"   # waiting | ready | approach | holding
    hold_start = None
    prev_t = None
    for i, t in enumerate(ts):
        if prev_t is not None and t - prev_t > 350:
            phase = "waiting"
            hold_start = None
        prev_t = t
        target = g(i, col)
        if all_open(i):
            phase = "ready"
        if phase == "waiting":
            if all_open(i):
                phase = "ready"
            continue
        if phase == "ready":
            # In ready, stay ready until target enters [0.24, 0.60]
            if 0.24 <= target <= 0.60:
                phase = "approach"
            continue
        if phase == "approach":
            if target > 0.60:
                phase = "ready"
            elif not other_ok(i):
                phase = "waiting"
            elif target < 0.24:
                phase = "holding"
                hold_start = t
            continue
        if phase == "holding":
            if target <= 0.28 and other_ok(i):
                pass
            elif 0.24 <= target <= 0.60 and other_ok(i):
                phase = "approach"
                hold_start = None
            elif all_open(i):
                phase = "ready"
                hold_start = None
            else:
                phase = "waiting"
                hold_start = None
    return phase == "holding" and hold_start is not None and prev_t - hold_start >= required
