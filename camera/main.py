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
DESTINATION_ID = "apc"

MANILA = timezone(timedelta(hours=8))
HEARTBEAT_SECONDS = 5    # send an update at least this often so the dashboard knows the camera is alive

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
model = YOLO("yolo11n.pt")
camera = cv2.VideoCapture(0)


def today():
    return datetime.now(MANILA).date()


# ==========================================
# RESUME TODAY'S TOTAL AFTER A RESTART
# ==========================================
def load_today_in():
    res = (supabase.table("camera_counts").select("*")
           .eq("destination_id", DESTINATION_ID).limit(1).execute())
    if not res.data:
        raise SystemExit("No camera_counts row with destination_id 'apc'. Create it in Supabase first.")
    row = res.data[0]
    stamp = datetime.strptime(row["updated_at"][:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    if stamp.astimezone(MANILA).date() == today():
        return row["people_in"] or 0
    return 0


people_in = load_today_in()      # total people counted IN today
current_day = today()
print(f"Starting from IN: {people_in}")

counted_ids = set()              # track ids already counted as IN (so nobody is counted twice)
last_sent = (None, None)
last_attempt = 0


def send_to_supabase(in_view):
    global last_sent, last_attempt
    last_attempt = time.time()
    try:
        supabase.table("camera_counts").update({
            "people_in": people_in,
            "people_out": 0,                 # OUT is no longer counted; it only shows when the frame is empty
            "current_inside": in_view,       # people currently detected in range
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }).eq("destination_id", DESTINATION_ID).execute()
        last_sent = (people_in, in_view)
        print(f"Supabase updated | IN: {people_in} | IN VIEW: {in_view}")
    except Exception as e:
        print("Supabase update failed:", e)


# ==========================================
# CAMERA LOOP
# ==========================================
in_view = 0

while True:
    ok, frame = camera.read()
    if not ok:
        print("Could not access camera")
        break

    # New day in Manila time: start the daily total again
    if today() != current_day:
        current_day = today()
        people_in = 0
        counted_ids.clear()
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

            # A person seen for the first time is counted as IN (once only)
            if pid not in counted_ids:
                counted_ids.add(pid)
                people_in += 1
                print(f"PERSON IN | IN: {people_in}")

            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 3)
            cv2.putText(frame, f"PERSON {pid}", (x1, y1 - 10),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
            cv2.circle(frame, (cx, cy), 5, (255, 0, 0), -1)

    # Status: IN when someone is detected, OUT when nobody is in range
    if in_view > 0:
        cv2.putText(frame, "STATUS: IN", (20, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 255, 0), 3)
    else:
        cv2.putText(frame, "STATUS: OUT", (20, 50), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 165, 255), 3)
    cv2.putText(frame, f"IN today: {people_in}", (20, 95), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 0), 3)
    cv2.putText(frame, f"In view: {in_view}", (20, 140), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 0), 3)

    # Send when a number changed (at most once a second), and as a heartbeat every few seconds
    now = time.time()
    changed = (people_in, in_view) != last_sent
    if (changed and now - last_attempt >= 1) or now - last_attempt >= HEARTBEAT_SECONDS:
        send_to_supabase(in_view)

    cv2.imshow("AI People Counter", frame)
    if cv2.waitKey(1) & 0xFF == ord("q"):
        break

camera.release()
cv2.destroyAllWindows()
