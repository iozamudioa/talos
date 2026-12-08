import json
import tempfile
import unittest
from datetime import datetime, timezone, timedelta
from pathlib import Path
from unittest.mock import patch

from core import CCTV, Store, ffmpeg_command, normalize, schedule_previous_day
from server import byte_range

NOW = datetime(2026, 12, 8, 6, 0, tzinfo=timezone.utc)
BODY = {"camera": "saloncito", "start": "2026-12-07T00:00:00-06:00",
        "end": "2026-12-08T00:00:00-06:00", "fps": 12}


class FakeCCTV:
    def __init__(self, selected=None):
        self.calls = 0
        self.downloads = []
        self.selected = selected if selected is not None else [
            {"imageId": "a", "createdAt": "2026-12-07T08:00:00+00:00"},
            {"imageId": "b", "createdAt": "2026-12-07T09:00:00+00:00"}]

    def events(self, request, cutoff):
        self.calls += 1
        return self.selected

    def download(self, image_id, destination):
        self.downloads.append(image_id)
        destination.write_bytes(b"jpeg")


def fake_encode(frames, output, fps, device):
    assert len(list(frames.glob("*.jpg"))) == 2
    assert device == "/dev/dri/renderD128"
    output.write_bytes(b"fake-mp4")


def available(device):
    return {"available": True}


class JobsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = Store(self.temp.name)
        self.job_id, self.request, self.cutoff = normalize(BODY, {"saloncito"}, NOW)

    def tearDown(self):
        self.temp.cleanup()

    def create(self):
        return self.store.create(self.job_id, self.request, self.cutoff)

    def test_idempotency_and_persistence(self):
        self.assertTrue(self.create()[1])
        self.assertFalse(self.create()[1])
        self.assertIsNotNone(Store(self.temp.name).get(self.job_id))

    def test_timezone_equivalence(self):
        body = {**BODY, "start": "2026-12-07T06:00:00Z", "end": "2026-12-08T06:00:00Z"}
        self.assertEqual(normalize(body, {"saloncito"}, NOW)[0], self.job_id)

    def test_today_is_snapshot_not_forbidden(self):
        body = {**BODY, "end": "2026-12-09T00:00:00-06:00"}
        job_id, request, cutoff = normalize(body, {"saloncito"}, NOW)
        self.assertEqual(cutoff, NOW.isoformat())
        self.assertNotEqual(job_id, self.job_id)

    def test_validation(self):
        for extra in [{"camera": "../etc"}, {"fps": True}, {"fps": 31},
                      {"start": "2026-12-07T00:00:00"},
                      {"start": "2026-12-09T00:00:00Z"},
                      {"end": "2027-01-01T00:00:00Z"}]:
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                normalize({**BODY, **extra}, {"saloncito"}, NOW)

    def test_one_generation_and_atomic_publication(self):
        self.create()
        cctv = FakeCCTV()
        self.store.run_one(cctv, "/dev/dri/renderD128", fake_encode, available)
        job = self.store.get(self.job_id)
        self.assertEqual(job["state"], "ready")
        self.assertEqual(job["frames"], 2)
        self.assertEqual(cctv.downloads, ["a", "b"])
        self.assertFalse(self.create()[1])
        self.assertFalse(self.store.run_one(cctv, "/dev/dri/renderD128", fake_encode, available))
        self.assertEqual(cctv.calls, 1)
        self.assertFalse((self.store.root / self.job_id / "frames").exists())

    def test_gpu_unavailable_does_not_use_cpu(self):
        self.create()
        cctv = FakeCCTV()
        self.store.run_one(cctv, "/missing", fake_encode,
                           lambda _: {"available": False, "message": "GPU no disponible"})
        self.assertEqual(self.store.get(self.job_id)["state"], "failed")
        self.assertEqual(cctv.calls, 0)

    def test_failed_encode_never_exposes_partial_video(self):
        self.create()
        def fail(frames, output, fps, device):
            output.write_bytes(b"incomplete")
            raise RuntimeError("Encode failed")
        self.store.run_one(FakeCCTV(), "/dev/dri/renderD128", fail, available)
        self.assertEqual(self.store.get(self.job_id)["state"], "failed")
        self.assertFalse((self.store.root / self.job_id / "video.mp4").exists())
        self.assertFalse((self.store.root / self.job_id / "video.partial.mp4").exists())
        self.store.retry(self.job_id)
        second = FakeCCTV()
        self.store.run_one(second, "/dev/dri/renderD128", fake_encode, available)
        self.assertEqual(second.calls, 0, "retry must reuse persisted source snapshot")
        self.assertEqual(self.store.get(self.job_id)["state"], "ready")

    def test_restart_requeues_interrupted_job(self):
        self.create()
        self.store.claim()
        restarted = Store(self.temp.name)
        self.assertEqual(restarted.get(self.job_id)["state"], "running")
        restarted.recover()
        self.assertEqual(restarted.get(self.job_id)["state"], "queued")

    def test_no_events(self):
        self.create()
        self.store.run_one(FakeCCTV([]), "/dev/dri/renderD128", fake_encode, available)
        self.assertEqual(self.store.get(self.job_id)["state"], "failed")

    def test_bounded_queue(self):
        for fps in (1, 2, 3):
            key, req, cutoff = normalize({**BODY, "fps": fps}, {"saloncito"}, NOW)
            self.store.create(key, req, cutoff)
        with self.assertRaises(OverflowError):
            self.create()

    def test_gpu_encoder_command(self):
        cmd = ffmpeg_command(Path("/frames"), Path("/video.mp4"), 12, "/dev/dri/renderD128")
        self.assertIn("h264_vaapi", cmd)
        self.assertIn("/dev/dri/renderD128", cmd)
        self.assertNotIn("libx264", cmd)
        self.assertIn("hwupload", cmd[cmd.index("-vf") + 1])

    def test_delete_removes_files_and_record(self):
        self.create()
        folder = self.store.root / self.job_id
        folder.mkdir()
        (folder / "video.mp4").write_bytes(b"video")
        self.store.update(self.job_id, "ready", "Video disponible", 2)
        self.assertTrue(self.store.delete(self.job_id))
        self.assertIsNone(self.store.get(self.job_id))
        self.assertFalse(folder.exists())
        self.assertFalse(self.store.delete(self.job_id))
        self.assertTrue(self.create()[1], "deleted ranges can be generated again")

    def test_delete_does_not_interrupt_worker(self):
        self.create()
        self.store.claim()
        with self.assertRaises(RuntimeError):
            self.store.delete(self.job_id)
        self.assertEqual(self.store.get(self.job_id)["state"], "running")
        self.assertFalse(self.store.delete("../outside"))

    def test_delete_queued_job(self):
        self.create()
        self.assertTrue(self.store.delete(self.job_id))
        self.assertIsNone(self.store.claim())


    def test_daily_midnight_and_no_duplicates(self):
        zone = timezone(timedelta(hours=-6))
        with patch("core.ZoneInfo", return_value=zone):
            schedule_previous_day(self.store, {"saloncito"}, now=NOW-timedelta(seconds=1))
            first = self.store.list()[0]
            self.assertTrue(first["start"].startswith("2026-12-06T06:00:00"))
            schedule_previous_day(self.store, {"saloncito"}, now=NOW)
            schedule_previous_day(self.store, {"saloncito"}, now=NOW+timedelta(hours=1))
        jobs = self.store.list()
        self.assertEqual(len(jobs), 2)
        current = next(job for job in jobs if job["start"].startswith("2026-12-07"))
        self.assertEqual(current["fps"], 24)
        self.assertTrue(current["end"].startswith("2026-12-08T06:00:00"))

    def test_daily_reuses_manual_high_speed_and_survives_restart(self):
        key, request, cutoff = normalize({**BODY, "fps": 24}, {"saloncito"}, NOW)
        self.store.create(key, request, cutoff)
        with patch("core.ZoneInfo", return_value=timezone(timedelta(hours=-6))):
            schedule_previous_day(self.store, {"saloncito"}, now=NOW)
            schedule_previous_day(Store(self.temp.name), {"saloncito"}, now=NOW)
            self.assertEqual(len(self.store.list()), 1)
            self.store.delete(key)
            schedule_previous_day(self.store, {"saloncito"}, now=NOW)
            self.assertEqual(self.store.list(), [], "manual deletion must not regenerate on each tick")

    def test_daily_retries_when_queue_has_room(self):
        for fps in (1, 2, 3):
            key, req, cutoff = normalize({**BODY, "fps": fps}, {"saloncito"}, NOW)
            self.store.create(key, req, cutoff)
        with patch("core.ZoneInfo", return_value=timezone(timedelta(hours=-6))):
            schedule_previous_day(self.store, {"saloncito"}, now=NOW)
            self.assertEqual(len(self.store.list()), 3)
            self.store.delete(key)
            schedule_previous_day(self.store, {"saloncito"}, now=NOW)
            self.assertTrue(any(job["fps"] == 24 for job in self.store.list()))

    def test_byte_ranges(self):
        self.assertEqual(byte_range(None, 100), (0, 99, False))
        self.assertEqual(byte_range("bytes=10-19", 100), (10, 19, True))
        self.assertEqual(byte_range("bytes=90-", 100), (90, 99, True))
        self.assertEqual(byte_range("bytes=-10", 100), (90, 99, True))
        for value in ("bytes=100-", "bytes=20-10", "bytes=0-1,4-5", "bytes=-0"):
            with self.assertRaises(ValueError):
                byte_range(value, 100)


class CCTVTest(unittest.TestCase):
    def test_pagination_snapshot_sort_and_deduplication(self):
        client = CCTV("http://cctv-api:8080")
        pages = [
            {"content": [{"imageId": "later", "createdAt": "2026-12-08T07:00:00Z"},
                         {"imageId": "b", "createdAt": "2026-12-07T09:00:00Z"}], "hasNext": True},
            {"content": [{"imageId": "b", "createdAt": "2026-12-07T09:00:00Z"},
                         {"imageId": "a", "createdAt": "2026-12-07T08:00:00Z"},
                         {"imageId": "old", "createdAt": "2026-12-06T08:00:00Z"}], "hasNext": True}]
        with patch.object(client, "read", side_effect=[json.dumps(page).encode() for page in pages]) as read:
            _, request, cutoff = normalize(BODY, {"saloncito"}, NOW)
            result = client.events(request, cutoff)
            self.assertEqual([row["imageId"] for row in result], ["a", "b"])
            self.assertEqual(read.call_count, 2)

    def test_rejects_untrusted_image_ids(self):
        client = CCTV("http://cctv-api:8080")
        data = {"content": [{"imageId": "../secret", "createdAt": NOW.isoformat()}], "hasNext": False}
        with patch.object(client, "read", return_value=json.dumps(data).encode()), self.assertRaises(RuntimeError):
            _, request, cutoff = normalize(BODY, {"saloncito"}, NOW)
            client.events(request, cutoff)


class HTTPTest(unittest.TestCase):
    def test_private_adapter_jobs_origin_and_range_download(self):
        import http.client
        import threading
        from http.server import ThreadingHTTPServer
        from server import handler
        with tempfile.TemporaryDirectory() as folder:
            store = Store(folder)
            server = ThreadingHTTPServer(("127.0.0.1", 0),
                                         handler(store, {"saloncito"}, "/unused", "https://talos.ioza.dev"))
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            def request(method, path, body=None, headers=None):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
                try:
                    payload = json.dumps(body) if body is not None else None
                    all_headers = {"Content-Type": "application/json", **(headers or {})}
                    connection.request(method, path, payload, all_headers)
                    response = connection.getresponse()
                    return response.status, dict(response.getheaders()), response.read()
                finally:
                    connection.close()
            try:
                status, _, _ = request("POST", "/api/timelapses", BODY, {"Origin": "https://evil.example"})
                self.assertEqual(status, 403)
                status, _, body = request("POST", "/api/timelapses", BODY)
                self.assertEqual(status, 202)
                job_id = json.loads(body)["id"]
                status, _, _ = request("POST", "/api/timelapses", BODY)
                self.assertEqual(status, 200)
                self.assertEqual(request("GET", f"/api/timelapses/{job_id}/video")[0], 409)
                video = store.root / job_id / "video.mp4"
                video.parent.mkdir()
                video.write_bytes(b"0123456789")
                store.update(job_id, "ready", "Video disponible", 2)
                status, headers, body = request("GET", f"/api/timelapses/{job_id}/video",
                                                headers={"Range": "bytes=2-5"})
                self.assertEqual((status, body), (206, b"2345"))
                self.assertEqual(headers["Content-Range"], "bytes 2-5/10")
                status, headers, body = request("GET", f"/api/timelapses/{job_id}/video?download=1")
                self.assertEqual(status, 200)
                self.assertTrue(headers["Content-Disposition"].startswith("attachment"))
                self.assertEqual(request("GET", "/api/timelapses/../../etc/passwd")[0], 404)
                self.assertEqual(request("POST", f"/api/timelapses/{job_id}/delete", {}, {"Origin": "https://evil.example"})[0], 403)
                self.assertEqual(request("POST", f"/api/timelapses/{job_id}/delete", {})[0], 200)
                self.assertFalse(video.exists())
                self.assertEqual(request("GET", f"/api/timelapses/{job_id}")[0], 404)

            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=3)


if __name__ == "__main__":
    unittest.main()
