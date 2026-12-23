import contextvars, math, sys, tempfile

import av, cv2, numpy as np

from fastapi import HTTPException

import mediapipe as mp


_last_reason = contextvars.ContextVar("last_reason", default=None)



def reject(code):

    _last_reason.set(code)

    print(code, file=sys.stderr)

    return False



def get_last_reason():

    return _last_reason.get()



async def read_video(request):

    ct = request.headers.get("content-type", "")

    if ct.split(";")[0].strip() not in ("video/mp4", "video/quicktime"):

        raise HTTPException(status_code=415, detail="unsupported type")

    tmp = tempfile.TemporaryFile()

    total = 0

    try:

        async for chunk in request.stream():

            total += len(chunk)

            if total > 32 * 1024 * 1024:

                raise HTTPException(status_code=413, detail="too large")

            tmp.write(chunk)

        tmp.seek(0)

        return tmp

    except BaseException:

        tmp.close(); raise



def extract_blink_states(results, blink_window):
    """Pure helper: extract blink open/close state sequence from detection results.

    Parameters
    ----------
    results : list of (rel_ms, dict|None) where dict has "blink" key as (left, right) pair or None
    blink_window : (start_ms, end_ms) the expected closure window

    Returns
    -------
    (states, ok) where states is list of (time, value) and ok is bool
    """
    bs, be = blink_window
    states = []
    
    # Single chronological state machine
    phase = 0  # 0=waiting, 1=open, 2=closed
    last_rel = None
    
    for rel, d in results:
        # Ignore outside [start-200, end+200]
        if rel < bs - 200 or rel > be + 200:
            continue
        
        if d is None:
            # Missing face resets phase
            phase = 0
            last_rel = None
            continue
        
        pair = d.get("blink")
        if pair is None:
            # Missing blink data resets phase
            phase = 0
            last_rel = None
            continue
        
        # Must be a pair
        if not isinstance(pair, (tuple, list)) or len(pair) != 2:
            phase = 0
            last_rel = None
            continue
        
        left, right = pair
        
        # Check both scores are finite
        if left is None or right is None or not math.isfinite(left) or not math.isfinite(right):
            phase = 0
            last_rel = None
            continue
        
        # Check gap > 200ms resets phase
        if last_rel is not None and rel - last_rel > 200:
            phase = 0
        
        states.append((rel, (left, right)))
        last_rel = rel
        
        # State machine logic
        max_score = max(left, right)
        min_score = min(left, right)
        
        if max_score < 0.25:
            if phase == 2:
                return states, True
            else:
                phase = 1
        elif min_score > 0.5 and phase == 1 and bs <= rel < be:
            phase = 2

    return states, False

def verify_video(file, reference, plan, marks, engine):

    _last_reason.set(None)

    try:

        ref = np.asarray(reference, dtype=np.float32)

        if ref.shape != (128,): return reject("INVALID_VIDEO")

        expected = ["smile", "blink", "tilt_left", "tilt_right"]

        if len(plan) != 4 or sorted(plan) != sorted(expected): return reject("INVALID_VIDEO")

        ms = [int(m) for m in marks]

        if len(ms) != 4: return reject("INVALID_VIDEO")

        windows = [(0, ms[0]), (ms[0], ms[1]), (ms[1], ms[2]), (ms[2], ms[3])]

        total_ms = ms[3]

        for w in windows:

            if w[0] >= w[1]: return reject("INVALID_VIDEO")


        container = av.open(file, format="mov", options={"enable_drefs": "0"})

        streams = list(container.streams)

        vs = [s for s in streams if s.type == "video"]

        aud = [s for s in streams if s.type == "audio"]

        meta = [s for s in streams if s.type not in ("video", "audio")]

        print(f"streams: {[s.type for s in streams]}", file=sys.stderr)

        if len(vs) != 1: container.close(); return reject("VIDEO_DECODE")

        if aud: container.close(); return reject("VIDEO_AUDIO")

        print(f"metadata/data streams: {len(meta)}", file=sys.stderr)


        vs = vs[0]

        codec = vs.codec_context.name

        w, h = vs.width, vs.height

        print(f"codec={codec} dimensions={w}x{h}", file=sys.stderr)

        if codec not in ("h264", "hevc"): container.close(); return reject("VIDEO_CODEC")

        if max(w, h) > 3840 or min(w, h) > 2160: container.close(); return reject("VIDEO_RESOLUTION")


        opts = mp.tasks.vision.FaceLandmarkerOptions(

            base_options=mp.tasks.BaseOptions(model_asset_path=str(engine.MODELS / "face_landmarker.task")),

            num_faces=2, output_face_blendshapes=True)

        with mp.tasks.vision.FaceLandmarker.create_from_options(opts) as lm:

            results = []; fc = 0; first_ts = None; last_ts = None

            gap_start = None; max_gap = 0

            matched = set(); last_match = -1000

            next_sample = 0

            blink_window = windows[plan.index("blink")]


            for frame in container.decode(vs):

                fc += 1

                if fc > 3600: container.close(); return reject("VIDEO_TIMING")

                ts = frame.time * 1000.0

                if first_ts is None: first_ts = ts

                rel = ts - first_ts

                if last_ts is not None:

                    if rel <= last_ts: container.close(); return reject("VIDEO_TIMING")

                    if rel - last_ts > 250:

                        container.close(); return reject("VIDEO_TIMING")

                last_ts = rel

                if rel > 60000: container.close(); return reject("VIDEO_TIMING")


                # Sample at 60fps within blink window ±200ms, 12fps elsewhere

                in_blink_high = (blink_window[0] - 200) <= rel <= (blink_window[1] + 200)

                interval = 1000.0 / 60.0 if in_blink_high else 1000.0 / 12.0

                if not in_blink_high and rel < next_sample:

                    continue

                next_sample = rel + interval


                rot = getattr(frame, "rotation", 0) or 0

                arr = frame.to_ndarray(format="rgb24")

                if rot: arr = np.ascontiguousarray(np.rot90(arr, k=rot // 90))

                sc = min(1.0, 640.0 / max(arr.shape[0], arr.shape[1]))

                if sc < 1.0: arr = cv2.resize(arr, (int(arr.shape[1]*sc), int(arr.shape[0]*sc)))

                img = mp.Image(image_format=mp.ImageFormat.SRGB, data=arr)

                res = lm.detect(img)

                if len(res.face_landmarks) > 1: container.close(); return reject("MULTIPLE_FACES")

                if not res.face_landmarks:

                    results.append((rel, None))

                    if gap_start is None: gap_start = rel

                    continue

                if gap_start is not None:

                    g = rel - gap_start

                    if g > max_gap: max_gap = g

                    gap_start = None

                fl = res.face_landmarks[0]

                idx = sum(rel >= m for m in ms)

                if idx < 4 and (rel - last_match >= 400 or idx not in matched):

                    with engine.lock:

                        try:

                            emb = engine.analyze(cv2.imencode(".jpg", cv2.cvtColor(arr, cv2.COLOR_RGB2BGR))[1].tobytes())[0]

                        except ValueError:

                            container.close(); return reject("FACE_UNCLEAR")

                    emb = np.asarray(emb, dtype=np.float32)

                    if emb.shape != ref.shape: container.close(); return reject("FACE_UNCLEAR")

                    dot = float(np.dot(ref, emb))

                    if math.isnan(dot) or math.isinf(dot): container.close(); return reject("PROFILE_MISMATCH")

                    if dot < .45: container.close(); return reject("PROFILE_MISMATCH")

                    last_match = rel

                    if idx < 4: matched.add(idx)


                bs = {b.category_name: b.score for b in res.face_blendshapes[0]}

                dx = (fl[263].x - fl[33].x) * arr.shape[1]

                dy = (fl[263].y - fl[33].y) * arr.shape[0]

                roll = math.degrees(math.atan2(dy, dx))

                results.append((rel, {"roll": roll,

                    "smile": min(bs.get("mouthSmileLeft",0), bs.get("mouthSmileRight",0)),

                    "blink": (bs.get("eyeBlinkLeft"), bs.get("eyeBlinkRight"))}))

            container.close()


        if not results: return reject("FACE_LOST")

        if gap_start is not None: max_gap = max(max_gap, results[-1][0] - gap_start)

        if max_gap > 250: return reject("FACE_LOST")

        if abs(max(r for r,_ in results) - total_ms) > 1200: return reject("VIDEO_TIMING")


        def held(dl, key, cond, need=450):

            rs = None

            for rel, d in dl:

                if d and cond(d[key]):

                    if rs is None: rs = rel

                    if rel - rs >= need: return True

                else: rs = None

            return False


        def inw(t, w): return w[0] <= t < w[1]

        ws, wb, wl, wr = [windows[plan.index(name)] for name in expected]

        sd = [(r,d) for r,d in results if d and inw(r,ws)]

        bd = [(r,d) for r,d in results if d and inw(r,wb)]

        td = [(r,d) for r,d in results if d and inw(r,wl)]

        trd = [(r,d) for r,d in results if d and inw(r,wr)]

        if not held(sd, "smile", lambda v: v > 0.3): return reject("SMILE_MISSED")


        _, blink_ok = extract_blink_states(results, wb)

        if not blink_ok: return reject("BLINK_MISSED")


        if not held(td, "roll", lambda v: v > 9.0): return reject("TILT_LEFT_MISSED")

        if not held(trd, "roll", lambda v: v < -9.0): return reject("TILT_RIGHT_MISSED")


        return len(matched) == 4

    except Exception as e:

        print(type(e).__name__, file=sys.stderr)

        return reject("VIDEO_DECODE")
