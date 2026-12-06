import atexit
import os
import signal
import sys
import threading
import time
from datetime import datetime, timezone, timedelta

# Makes RTSP (IP camera) streams more reliable. Must be set before cv2 is imported.
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp|stimeout;5000000")

import cv2
from ultralytics import YOLO
from supabase import create_client

# ==========================================
# SETTINGS (all read from environment variables, nothing to edit in this file)
# ==========================================
SUPABASE_URL = "https://uftbfpzedfnuruycunby.supabase.co"
# Secret (service_role) key. Never paste it into this file or upload it to GitHub.
SUPABASE_KEY = os.environ["SUPABASE_KEY"]

# WHICH CAMERA THIS IS. It is shown in Admin > Destinations > Cameras (for example apc-cafeteria, apc-2f).
# No default on purpose: a missing value stops the script instead of writing to the wrong camera.
CAMERA_ID = os.environ["CAMERA_ID"]

# What to read: 0 or 1 for a USB/laptop webcam, an IP camera address such as
# rtsp://user:password@192.168.1.50:554/stream1, or a video file path.
CAMERA_SOURCE = os.environ.get("CAMERA_SOURCE", "0")

# HOW TO COUNT
#   presence (default): a person seen for the first time = IN, gone for a few seconds = OUT.
#                       Good for hallways: IN means "passed through this camera".
#   line:               a person crossing a line is IN or OUT depending on the direction.
#                       Good for an entrance. Needs LINE_AXIS / LINE_POS / IN_DIRECTION below.
COUNT_MODE = os.environ.get("COUNT_MODE", "presence").lower()
LINE_AXIS = os.environ.get("LINE_AXIS", "y").lower()          # y = horizontal line (people walk up/down), x = vertical line
LINE_POS = float(os.environ.get("LINE_POS", "0.5"))           # 0.0 to 1.0, where the line sits in the picture
IN_DIRECTION = os.environ.get("IN_DIRECTION", "down").lower() # moving this way counts as IN: down/up (axis y) or right/left (axis x)
LINE_MARGIN = 15                                              # pixels each side of the line, avoids double counts from jitter

# If the program stops making progress for this many seconds (a frozen Wi-Fi stream can block it),
# it marks the camera OFFLINE and exits so run_camera.ps1 starts it again. 0 turns this off.
WATCHDOG_SECONDS = int(os.environ.get("WATCHDOG_SECONDS", "60"))

# DETECTION QUALITY. If people are missed, try these (each one makes the PC work harder):
#   MODEL       yolo11n.pt (fastest)  ->  yolo11s.pt (better)  ->  yolo11m.pt (best, needs a strong PC)
#   CONFIDENCE  0.30 default. Lower (0.20 to 0.25) finds more people but may count objects by mistake.
#   IMAGE_SIZE  640 default. 960 helps with small or far-away people.
MODEL_NAME = os.environ.get("MODEL", "yolo11n.pt")
CONFIDENCE = float(os.environ.get("CONFIDENCE", "0.30"))
IMAGE_SIZE = int(os.environ.get("IMAGE_SIZE", "640"))

# Live cameras are read in the background so the program always analyses the NEWEST picture.
# Without this, a slow PC falls behind the camera and the picture drifts 10 to 20 seconds into the past.
THREADED_READ = os.environ.get("THREADED_READ", "1") != "0"

SHOW_WINDOW = os.environ.get("SHOW_WINDOW", "1") != "0"       # set to 0 for a camera left running alone (stop with Ctrl+C)
PROCESS_EVERY = max(1, int(os.environ.get("PROCESS_EVERY", "1")))   # 2 = analyse every 2nd frame (lighter on a slow PC)

MANILA = timezone(timedelta(hours=8))
HEARTBEAT_SECONDS = 5     # send an update at least this often so the dashboard knows the camera is alive
OUT_GRACE_SECONDS = 3     # presence mode: a person must be gone this long before they count as OUT
RECONNECT_WAIT = (2, 5, 10, 20, 30)   # seconds to wait between attempts when the camera stream drops
# A webcam number or a network stream can drop and come back. A video FILE simply ends.
IS_LIVE_SOURCE = CAMERA_SOURCE.isdigit() or CAMERA_SOURCE.lower().startswith(("rtsp://", "rtsps://", "http://", "https://", "rtmp://"))

if COUNT_MODE not in ("presence", "line"):
    raise SystemExit("COUNT_MODE must be presence or line")
if COUNT_MODE == "line":
    ok_dirs = ("down", "up") if LINE_AXIS == "y" else ("right", "left")
    if LINE_AXIS not in ("x", "y") or IN_DIRECTION not in ok_dirs or not 0 < LINE_POS < 1:
        raise SystemExit("Line mode: LINE_AXIS x or y, LINE_POS between 0 and 1, IN_DIRECTION down/up (y) or right/left (x)")

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
model = YOLO(MODEL_NAME)


def today():
    return datetime.now(MANILA).date()


# ==========================================
# FIND THIS CAMERA IN THE DATABASE AND RESUME TODAY'S TOTAL AFTER A RESTART
# ==========================================
def load_feed():
    res = (supabase.table("camera_feeds").select("*").eq("id", CAMERA_ID).limit(1).execute())
    if not res.data:
        raise SystemExit(
            f"There is no camera with id '{CAMERA_ID}'. Run sql/07_multi_camera.sql, or add the camera in "
            "Admin > Destinations > Cameras and use the id shown there."
        )
    row = res.data[0]
    stamp = datetime.strptime(row["updated_at"][:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    if stamp.astimezone(MANILA).date() == today():
        return row["destination_id"], row["people_in"] or 0, row["people_out"] or 0
    return row["destination_id"], 0, 0


DESTINATION_ID, people_in, people_out = load_feed()   # FULL-DAY totals: feed history and reports, never reset mid-day
session_in = session_out = 0                          # this camera session only: what the dashboard shows, starts at 0
current_day = today()
print(f"Camera {CAMERA_ID} -> location {DESTINATION_ID} | mode: {COUNT_MODE} | model: {MODEL_NAME} | confidence: {CONFIDENCE} | image size: {IMAGE_SIZE}")
print(f"Starting from IN: {people_in} | OUT: {people_out}")

counted_ids = set()        # presence mode: track ids already counted as IN
last_seen = {}             # presence mode: track id -> last time that person was detected
line_side = {}             # line mode: track id -> which side of the line it was last clearly on (-1 or +1)
last_sent = (None, None, None)
last_attempt = 0
is_online_now = False


def reset_tracking():
    counted_ids.clear()
    last_seen.clear()
    line_side.clear()
    try:   # a new connection means the tracker must forget the old people
        for t in getattr(model.predictor, "trackers", []):
            t.reset()
    except Exception:
        pass


def send_to_supabase(in_view, online=True):
    global last_sent, last_attempt, is_online_now
    last_attempt = time.time()
    try:
        supabase.table("camera_feeds").update({
            "people_in": people_in,
            "people_out": people_out,
            "session_in": session_in,        # IN since this camera was switched on (reset when it goes offline)
            "session_out": session_out,
            "current_inside": in_view,       # people currently detected in the camera's view
            "is_online": online,             # True while the stream works, False when it stops
            "count_mode": COUNT_MODE,
            # no timestamp is sent: the database server stamps the time itself
        }).eq("id", CAMERA_ID).execute()
        last_sent = (people_in, people_out, in_view)
        is_online_now = online
        state = "ONLINE" if online else "OFFLINE"
        print(f"Supabase updated | {CAMERA_ID} | {state} | IN: {people_in} | OUT: {people_out} | IN VIEW: {in_view}")
    except Exception as e:
        print("Supabase update failed:", e)


def go_offline():
    """Runs when the script stops (Q, Ctrl+C, closed window or crash) so the dashboard shows OFFLINE at once.
    If the whole computer loses power or internet, the dashboard still turns OFFLINE by itself
    after about 30 seconds without a heartbeat."""
    global session_in, session_out
    print("Camera stopping, marking OFFLINE...")
    session_in = session_out = 0       # the full-day totals are sent unchanged, so the history keeps everything
    send_to_supabase(0, online=False)


atexit.register(go_offline)
signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))   # lets a "stop" from Task Scheduler / services run go_offline too


# ==========================================
# CAMERA CONNECTION (reconnects by itself, so it can be left running like a CCTV)
# ==========================================
class LatestFrame:
    """Reads the camera all the time in a background thread and keeps only the newest picture.
    The counting loop takes that newest picture each time it is ready, so old pictures are dropped
    instead of piling up, and what you see is what the camera sees now."""

    def __init__(self, cap):
        self.cap = cap
        self.lock = threading.Lock()
        self.frame = None
        self.seq = 0            # pictures received
        self.taken = 0          # last picture handed to the counting loop
        self.failed = False     # several reads in a row failed = stream lost
        self.stopping = False
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def _run(self):
        bad = 0
        while not self.stopping:
            ok, frame = self.cap.read()
            if ok:
                bad = 0
                with self.lock:
                    self.frame = frame
                    self.seq += 1
            else:
                bad += 1
                if bad >= 5:
                    self.failed = True
                    return
                time.sleep(0.2)

    def read(self):
        deadline = time.time() + 10          # no new picture for 10 seconds = lost
        while True:
            with self.lock:
                if self.seq != self.taken:
                    self.taken = self.seq
                    return True, self.frame
                if self.failed:
                    return False, None
            if time.time() > deadline:
                return False, None
            time.sleep(0.005)

    def set(self, *args):
        pass

    def release(self):
        self.stopping = True
        self.thread.join(timeout=3)
        if not self.thread.is_alive():       # never close a camera another thread is still waiting on
            try:
                self.cap.release()
            except Exception:
                pass


def open_camera():
    cap = cv2.VideoCapture(int(CAMERA_SOURCE) if CAMERA_SOURCE.isdigit() else CAMERA_SOURCE)
    try:
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    except Exception:
        pass
    if IS_LIVE_SOURCE and THREADED_READ:
        return LatestFrame(cap)
    return cap     # a video file: every frame is analysed, in order


last_progress = time.time()


def watchdog():
    while True:
        time.sleep(5)
        if time.time() - last_progress > WATCHDOG_SECONDS:
            print(f"No progress for {WATCHDOG_SECONDS} seconds. Marking OFFLINE and restarting the program.")
            try:
                go_offline()
            finally:
                os._exit(3)    # a non-zero exit code makes run_camera.ps1 start the program again


def reconnect():
    """Called when frames stop arriving. Marks the camera OFFLINE, then keeps trying until it works."""
    global camera, last_progress
    print("Camera stream lost. Marking OFFLINE and trying to reconnect...")
    try:
        camera.release()
    except Exception:
        pass
    reset_tracking()
    session_reset()
    send_to_supabase(0, online=False)
    attempt = 0
    while True:
        time.sleep(RECONNECT_WAIT[min(attempt, len(RECONNECT_WAIT) - 1)])
        last_progress = time.time()
        attempt += 1
        camera = open_camera()
        ok, frame = camera.read()
        if ok:
            print("Camera reconnected.")
            return frame
        print(f"Reconnect attempt {attempt} failed.")
        camera.release()


def session_reset():
    global session_in, session_out
    session_in = session_out = 0


# ==========================================
# COUNTING
# ==========================================
def count_presence(pid):
    """A person seen for the first time is IN, once only."""
    global people_in, session_in
    last_seen[pid] = time.time()
    if pid not in counted_ids:
        counted_ids.add(pid)
        people_in += 1
        session_in += 1
        print(f"PERSON IN | IN: {people_in}")


def check_presence_out():
    """Anyone detected before but out of view for a few seconds counts as OUT."""
    global people_out, session_out
    now = time.time()
    for pid in [p for p, t in last_seen.items() if now - t > OUT_GRACE_SECONDS]:
        del last_seen[pid]
        people_out += 1
        session_out += 1
        print(f"PERSON OUT | OUT: {people_out}")


def count_line(pid, cx, cy, width, height):
    """Crossing the line is IN or OUT depending on the direction of travel."""
    global people_in, people_out, session_in, session_out
    pos = cy if LINE_AXIS == "y" else cx
    line = (height if LINE_AXIS == "y" else width) * LINE_POS
    if pos < line - LINE_MARGIN:
        side = -1
    elif pos > line + LINE_MARGIN:
        side = 1
    else:
        return                                  # still close to the line: wait until clearly on one side
    prev = line_side.get(pid)
    line_side[pid] = side
    if prev is None or prev == side:
        return
    moved_positive = side > prev                # moved towards larger y (down) or larger x (right)
    entering = moved_positive if IN_DIRECTION in ("down", "right") else not moved_positive
    if entering:
        people_in += 1
        session_in += 1
        print(f"PERSON IN (crossed line) | IN: {people_in}")
    else:
        people_out += 1
        session_out += 1
        print(f"PERSON OUT (crossed line) | OUT: {people_out}")


# ==========================================
# CAMERA LOOP
# ==========================================
WINDOW_NAME = f"AI People Counter - {CAMERA_ID}"
window_seen = False      # becomes True once the video window has really appeared
frame_no = 0
in_view = 0

camera = open_camera()
last_progress = time.time()
if WATCHDOG_SECONDS > 0:
    threading.Thread(target=watchdog, daemon=True).start()

while True:
    last_progress = time.time()
    ok, frame = camera.read()
    if not ok:
        if not IS_LIVE_SOURCE:
            print("Video file finished")
            break
        frame = reconnect()
    frame_no += 1

    # New day in Manila time: start the daily total again
    if today() != current_day:
        current_day = today()
        people_in = people_out = 0
        session_in = session_out = 0
        reset_tracking()
        send_to_supabase(0)

    if frame_no % PROCESS_EVERY != 0:
        continue

    results = model.track(frame, classes=[0], conf=CONFIDENCE, imgsz=IMAGE_SIZE, persist=True, verbose=False)
    result = results[0]
    height, width = frame.shape[:2] if hasattr(frame, "shape") else (480, 640)

    in_view = 0

    if result.boxes is not None and result.boxes.id is not None:
        boxes = result.boxes.xyxy.cpu().numpy()
        ids = result.boxes.id.int().cpu().tolist()

        for box, pid in zip(boxes, ids):
            x1, y1, x2, y2 = map(int, box)
            cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
            in_view += 1

            if COUNT_MODE == "line":
                count_line(pid, cx, cy, width, height)
            else:
                count_presence(pid)

            if SHOW_WINDOW:
                cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 3)
                cv2.putText(frame, f"PERSON {pid}", (x1, y1 - 10),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
                cv2.circle(frame, (cx, cy), 5, (255, 0, 0), -1)

    if COUNT_MODE == "presence":
        check_presence_out()

    # Send when a number changed (at most once a second), and as a heartbeat every few seconds
    now = time.time()
    changed = (people_in, people_out, in_view) != last_sent or not is_online_now
    if (changed and now - last_attempt >= 1) or now - last_attempt >= HEARTBEAT_SECONDS:
        send_to_supabase(in_view)

    if SHOW_WINDOW:
        if COUNT_MODE == "line":
            if LINE_AXIS == "y":
                ly = int(height * LINE_POS)
                cv2.line(frame, (0, ly), (width, ly), (0, 255, 255), 2)
            else:
                lx = int(width * LINE_POS)
                cv2.line(frame, (lx, 0), (lx, height), (0, 255, 255), 2)
            cv2.putText(frame, f"IN: {people_in}  OUT: {people_out}", (20, 90),
                        cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 255, 255), 2)
        cv2.putText(frame, f"People in view: {in_view}", (20, 50),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 0), 3)
        cv2.imshow(WINDOW_NAME, frame)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break

        # Closing the video window with the X button also stops the program,
        # so the dashboard turns OFFLINE instead of the script secretly running on.
        try:
            visible = cv2.getWindowProperty(WINDOW_NAME, cv2.WND_PROP_VISIBLE)
        except cv2.error:
            visible = 0
        if visible >= 1:
            window_seen = True
        elif window_seen:
            print("Video window closed")
            break

camera.release()
cv2.destroyAllWindows()
