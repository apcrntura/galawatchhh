import atexit
import os
import time
from datetime import datetime, timezone, timedelta

import cv2
from ultralytics import YOLO
from supabase import create_client

# ==========================================
# SETTINGS
# ==========================================
SUPABASE_URL = "https://uftbfpzedfnuruycunby.supabase.co"
# Secret (service_role) key, read from an environment variable.
# Never paste it into this file or upload it to GitHub.
SUPABASE_KEY = os.environ["SUPABASE_KEY"]

# Which location this camera reports to. Set it in PowerShell before running, for example:
#   $env:DESTINATION_ID="apc"
#   $env:DESTINATION_ID="mall-of-asia-68p6"
# There is no default on purpose: a missing value stops the script instead of writing to the wrong place.
DESTINATION_ID = os.environ["DESTINATION_ID"]

# Which camera to read: 0 or 1 for a USB/laptop webcam, or a stream address / video file path.
CAMERA_SOURCE = os.environ.get("CAMERA_SOURCE", "0")

MANILA = timezone(timedelta(hours=8))
HEARTBEAT_SECONDS = 5    # send an update at least this often so the dashboard knows the camera is alive
OUT_GRACE_SECONDS = 3    # a person must be gone this long before they count as OUT (avoids flicker)

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
model = YOLO("yolo11n.pt")
camera = cv2.VideoCapture(int(CAMERA_SOURCE) if CAMERA_SOURCE.isdigit() else CAMERA_SOURCE)
print(f"Sending counts to destination: {DESTINATION_ID} | camera source: {CAMERA_SOURCE}")


def today():
    return datetime.now(MANILA).date()


# ==========================================
# RESUME TODAY'S TOTAL AFTER A RESTART
# ==========================================
def load_today_counts():
    res = (supabase.table("camera_counts").select("*")
           .eq("destination_id", DESTINATION_ID).limit(1).execute())
    if not res.data:
        raise SystemExit(f"No camera_counts row with destination_id '{DESTINATION_ID}'. Create it in Supabase first.")
    row = res.data[0]
    stamp = datetime.strptime(row["updated_at"][:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    if stamp.astimezone(MANILA).date() == today():
        return row["people_in"] or 0, row["people_out"] or 0
    return 0, 0


people_in, people_out = load_today_counts()   # FULL-DAY totals: these feed the history and reports, never reset mid-day
session_in = session_out = 0                  # this camera session only: what the dashboard shows, starts at 0
current_day = today()
print(f"Starting from IN: {people_in} | OUT: {people_out}")

counted_ids = set()              # track ids already counted as IN (so nobody is counted twice)
last_seen = {}                   # track id -> last time that person was detected
last_sent = (None, None, None)
last_attempt = 0


def send_to_supabase(in_view, online=True):
    global last_sent, last_attempt
    last_attempt = time.time()
    try:
        supabase.table("camera_counts").update({
            "people_in": people_in,
            "people_out": people_out,        # people who were detected and then left the camera's range
            "session_in": session_in,        # IN since this camera was switched on (reset when it goes offline)
            "session_out": session_out,
            "current_inside": in_view,       # people currently detected in range
            "is_online": online,             # True while this script runs, False when it stops
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("destination_id", DESTINATION_ID).execute()
        last_sent = (people_in, people_out, in_view)
        state = "ONLINE" if online else "OFFLINE"
        print(f"Supabase updated | {DESTINATION_ID} | {state} | IN: {people_in} | OUT: {people_out} | IN VIEW: {in_view}")
    except Exception as e:
        print("Supabase update failed:", e)


def go_offline():
    """Runs when the script stops (Q, Ctrl+C, camera error or crash) so the dashboard shows OFFLINE at once.
    If the whole computer loses power or internet, the dashboard still turns OFFLINE by itself
    after about 30 seconds without a heartbeat."""
    global session_in, session_out
    print("Camera stopping, marking OFFLINE...")
    # The full-day totals (people_in / people_out) are sent unchanged, so the history keeps everything that
    # was counted. Only the session counters shown on the dashboard go back to 0.
    session_in = session_out = 0
    send_to_supabase(0, online=False)


atexit.register(go_offline)


# ==========================================
# CAMERA LOOP
# ==========================================
in_view = 0
WINDOW_NAME = "AI People Counter"
window_seen = False      # becomes True once the video window has really appeared

while True:
    ok, frame = camera.read()
    if not ok:
        print("Could not access camera")
        break

    # New day in Manila time: start the daily total again
    if today() != current_day:
        current_day = today()
        people_in = people_out = 0
        session_in = session_out = 0
        counted_ids.clear()
        last_seen.clear()
        send_to_supabase(0)

    results = model.track(frame, classes=[0], conf=0.30, persist=True, verbose=False)
    result = results[0]

    in_view = 0

    if result.boxes is not None and result.boxes.id is not None:
        boxes = result.boxes.xyxy.cpu().numpy()
        ids = result.boxes.id.int().cpu().tolist()

        for box, pid in zip(boxes, ids):
            x1, y1, x2, y2 = map(int, box)
            cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
            in_view += 1
            last_seen[pid] = time.time()

            # A person seen for the first time is counted as IN (once only)
            if pid not in counted_ids:
                counted_ids.add(pid)
                people_in += 1
                session_in += 1
                print(f"PERSON IN | IN: {people_in}")

            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 3)
            cv2.putText(frame, f"PERSON {pid}", (x1, y1 - 10),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
            cv2.circle(frame, (cx, cy), 5, (255, 0, 0), -1)

    # Anyone who was detected but has been out of range for a few seconds counts as OUT
    now = time.time()
    for pid in [p for p, t in last_seen.items() if now - t > OUT_GRACE_SECONDS]:
        del last_seen[pid]
        people_out += 1
        session_out += 1
        print(f"PERSON OUT | OUT: {people_out}")

    # Only show how many people are currently inside the camera's range
    cv2.putText(frame, f"People inside: {in_view}", (20, 50),
                cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 0), 3)

    # Send when a number changed (at most once a second), and as a heartbeat every few seconds
    now = time.time()
    changed = (people_in, people_out, in_view) != last_sent
    if (changed and now - last_attempt >= 1) or now - last_attempt >= HEARTBEAT_SECONDS:
        send_to_supabase(in_view)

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
