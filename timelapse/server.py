"""Private HTTP adapter; publish only through Talos and Bastion."""
import json
import os
import re
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from core import CCTV, ID, Store, gpu_probe, normalize, worker, daily_scheduler


def byte_range(header, size):
    if not header:
        return 0, size - 1, False
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header.strip())
    if not match or not (match[1] or match[2]):
        raise ValueError("Invalid Range")
    if not match[1]:
        count = int(match[2])
        if count <= 0:
            raise ValueError("Invalid Range")
        return max(0, size - count), size - 1, True
    start = int(match[1])
    end = min(int(match[2]) if match[2] else size - 1, size - 1)
    if start >= size or start > end:
        raise ValueError("Invalid Range")
    return start, end, True


def handler(store, cameras, device, public_origin):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            # Do not log cookies, tokens, request bodies or query strings.
            print("%s %s" % (self.command, self.path.split("?")[0]), flush=True)

        def reply(self, code, value):
            content = json.dumps(value, ensure_ascii=False).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def route(self):
            parsed = urllib.parse.urlsplit(self.path)
            return parsed.path.rstrip("/"), urllib.parse.parse_qs(parsed.query)

        def do_GET(self):
            try:
                self.get()
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception:
                self.reply(500, {"error": "No se pudo consultar el servicio."})

        def get(self):
            path, query = self.route()
            if path == "/health":
                return self.reply(200, {"status": "ok"})
            if path == "/api/timelapses/capabilities":
                return self.reply(200, {**gpu_probe(device), "cameras": sorted(cameras),
                                        "maxRangeDays": 7, "maxFrames": 10000})
            if path == "/api/timelapses":
                camera = query.get("camera", [None])[0]
                if camera and camera not in cameras:
                    return self.reply(400, {"error": "Cámara no configurada."})
                return self.reply(200, {"jobs": store.list(camera)})
            match = re.fullmatch(r"/api/timelapses/([a-f0-9]{32})(/video)?", path)
            if not match:
                return self.reply(404, {"error": "No encontrado."})
            job = store.get(match[1])
            if not job:
                return self.reply(404, {"error": "Video no encontrado."})
            if not match[2]:
                return self.reply(200, job)
            if job["state"] != "ready":
                return self.reply(409, {"error": "El video todavía no está listo."})
            file = store.root / job["id"] / "video.mp4"
            if not file.is_file():
                return self.reply(404, {"error": "El archivo ya no existe en el volumen."})
            size = file.stat().st_size
            try:
                start, end, partial = byte_range(self.headers.get("Range"), size)
            except ValueError:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            filename = "talos-" + job["camera"] + "-" + job["start"][:10] + "-" + job["id"][:8] + ".mp4"
            self.send_response(206 if partial else 200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Content-Disposition", ('attachment' if query.get("download") == ["1"] else 'inline') +
                             '; filename="' + filename + '"')
            if partial:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            with file.open("rb") as source:
                source.seek(start)
                remaining = end - start + 1
                while remaining:
                    chunk = source.read(min(65536, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)

        def do_POST(self):
            self.close_connection = True
            try:
                origin = self.headers.get("Origin")
                if origin and origin != public_origin:
                    return self.reply(403, {"error": "Origen no permitido."})
                path, _ = self.route()
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 4096:
                    self.close_connection = True
                    return self.reply(413, {"error": "Cuerpo de petición no válido."})
                if self.headers.get_content_type() != "application/json":
                    return self.reply(415, {"error": "Se requiere application/json."})
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError("Petición no válida.")
                if path == "/api/timelapses":
                    job_id, request, cutoff = normalize(body, cameras)
                    job, created = store.create(job_id, request, cutoff)
                    return self.reply(202 if created else 200, job)
                deletion = re.fullmatch(r"/api/timelapses/([a-f0-9]{32})/delete", path)
                if deletion:
                    try:
                        deleted = store.delete(deletion[1])
                    except RuntimeError as error:
                        return self.reply(409, {"error": str(error)})
                    return self.reply(200, {"deleted": True}) if deleted else self.reply(404, {"error": "Video no encontrado."})
                match = re.fullmatch(r"/api/timelapses/([a-f0-9]{32})/retry", path)
                if match:
                    job = store.retry(match[1])
                    return self.reply(202, job) if job else self.reply(404, {"error": "Video no encontrado."})
                return self.reply(404, {"error": "No encontrado."})
            except (ValueError, TypeError, json.JSONDecodeError):
                self.reply(400, {"error": "Cámara, rango o FPS no válidos. Incluye zona horaria y un rango de hasta 7 días."})
            except OverflowError as error:
                self.reply(429, {"error": str(error)})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception:
                self.reply(500, {"error": "No se pudo guardar el trabajo."})
    return Handler


def main():
    root = os.getenv("TIMELAPSE_DIR", "/data/timelapses")
    store = Store(root)
    # One service process per volume; do not let a second worker reset active jobs.
    import fcntl
    volume_lock = open(store.root / ".worker.lock", "a")
    fcntl.flock(volume_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    store.recover()
    cameras = {camera.strip() for camera in os.getenv("TIMELAPSE_CAMERAS", "saloncito,patio").split(",")}
    from core import CODE
    if not cameras or not all(CODE.fullmatch(camera) for camera in cameras):
        raise ValueError("TIMELAPSE_CAMERAS no válido.")
    device = os.getenv("VAAPI_DEVICE", "/dev/dri/renderD128")
    cctv = CCTV(os.environ["CCTV_UPSTREAM"])
    stopping = threading.Event()
    thread = threading.Thread(target=worker, args=(store, cctv, device, stopping), daemon=True)
    thread.start()
    if os.getenv('TIMELAPSE_DAILY_ENABLED', 'true').lower() == 'true':
        zone = os.getenv('TIMELAPSE_TIMEZONE', 'America/Mexico_City')
        from zoneinfo import ZoneInfo
        ZoneInfo(zone)  # Fail explicitly if the container lacks timezone data.
        threading.Thread(target=daily_scheduler, args=(store, cameras, zone, stopping), daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", 8090),
                                handler(store, cameras, device, os.getenv("PUBLIC_ORIGIN", "https://talos.ioza.dev")))
    server.daemon_threads = True
    try:
        server.serve_forever()
    finally:
        stopping.set()
        server.server_close()


if __name__ == "__main__":
    main()
