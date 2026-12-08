"""Small persistent timelapse worker. Python standard library + FFmpeg VA-API."""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from contextlib import contextmanager
from pathlib import Path
from zoneinfo import ZoneInfo

UTC = timezone.utc
ID = re.compile(r"^[a-f0-9]{32}$")
CODE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")


def instant(value):
    if not isinstance(value, str):
        raise ValueError("Inicio y fin deben incluir fecha, hora y zona horaria.")
    value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if value.tzinfo is None:
        raise ValueError("La fecha debe incluir zona horaria.")
    return value.astimezone(UTC)


def normalize(body, cameras, now=None):
    now = now or datetime.now(UTC)
    camera = body.get("camera")
    if camera not in cameras:
        raise ValueError("Cámara no configurada.")
    start, end = instant(body.get("start")), instant(body.get("end"))
    fps = body.get("fps", 12)
    if type(fps) is not int or not 1 <= fps <= 30:
        raise ValueError("FPS debe estar entre 1 y 30.")
    if start >= end or end - start > timedelta(days=7):
        raise ValueError("El rango debe ser mayor a cero y de hasta 7 días.")
    if start >= now:
        raise ValueError("El inicio debe estar en el pasado.")
    request = {"camera": camera, "start": start.isoformat(), "end": end.isoformat(),
               "fps": fps, "formatVersion": 1}
    job_id = hashlib.sha256(json.dumps(request, sort_keys=True).encode()).hexdigest()[:32]
    return job_id, request, min(end, now).isoformat()


def ffmpeg_command(frames, output, fps, device):
    return ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-vaapi_device", device, "-framerate", str(fps),
            "-i", str(frames / "%08d.jpg"), "-an",
            "-vf", "scale=1280:720:force_original_aspect_ratio=decrease,"
                   "pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=nv12,hwupload",
            "-c:v", "h264_vaapi", "-qp", "23", "-movflags", "+faststart", str(output)]


def encode(frames, output, fps, device):
    # No software fallback: an unavailable AMD device must be visible to the user.
    result = subprocess.run(ffmpeg_command(frames, output, fps, device),
                            capture_output=True, timeout=1800, check=False)
    if result.returncode or not output.is_file() or not output.stat().st_size:
        raise RuntimeError("FFmpeg no pudo codificar con AMD/VA-API. Comprueba /dev/dri, "
                           "el controlador radeonsi y h264_vaapi. " +
                           result.stderr.decode(errors="replace")[-1200:])


def gpu_probe(device):
    try:
        if not Path(device).exists():
            return {"available": False, "encoder": "h264_vaapi", "device": device,
                    "message": "El dispositivo AMD no está montado en el contenedor."}
        result = subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
             "-vaapi_device", device, "-f", "lavfi", "-i", "color=s=128x128:d=0.2",
             "-vf", "format=nv12,hwupload", "-c:v", "h264_vaapi", "-f", "null", "-"],
            capture_output=True, timeout=20, check=False)
        return {"available": result.returncode == 0, "encoder": "h264_vaapi", "device": device,
                "message": "AMD/VA-API disponible." if result.returncode == 0 else
                "AMD/VA-API no pudo iniciar: " + result.stderr.decode(errors="replace")[-600:]}
    except (OSError, subprocess.TimeoutExpired) as error:
        return {"available": False, "encoder": "h264_vaapi", "device": device,
                "message": "No se pudo comprobar AMD/VA-API: " + str(error)}


class CCTV:
    def __init__(self, base, max_frames=10000):
        parsed = urllib.parse.urlsplit(base)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("CCTV_UPSTREAM no válido.")
        self.base = base.rstrip("/")
        self.max_frames = max_frames

    def read(self, path, limit, image=False):
        # URLs are assembled from validated IDs, never from API imageUrl/client input.
        req = urllib.request.Request(self.base + path, headers={"Accept": "image/jpeg" if image else "application/json"})
        with urllib.request.urlopen(req, timeout=30) as response:
            kind = response.headers.get_content_type()
            if image and kind != "image/jpeg":
                raise RuntimeError("CCTV API no devolvió un JPEG.")
            data = response.read(limit + 1)
            if len(data) > limit:
                raise RuntimeError("Respuesta de CCTV API demasiado grande.")
            return data

    def events(self, request, cutoff):
        start, end = instant(request["start"]), instant(cutoff)
        selected = {}
        # The current API sorts newest first. Unfiltered pages avoid depending on its JVM timezone.
        for page in range(2000):
            query = urllib.parse.urlencode({"page": page, "size": 100})
            data = json.loads(self.read("/api/cameras/" + request["camera"] + "/events?" + query, 2_000_000))
            if not isinstance(data.get("content"), list) or type(data.get("hasNext")) is not bool:
                raise RuntimeError("Contrato de paginación de CCTV API no válido.")
            times = []
            for event in data["content"]:
                stamp = instant(event.get("createdAt"))
                times.append(stamp)
                image_id = event.get("imageId", "")
                if not isinstance(image_id, str) or not CODE.fullmatch(image_id):
                    raise RuntimeError("Identificador de imagen no válido.")
                if start <= stamp < end:
                    selected[image_id] = {"imageId": image_id, "createdAt": stamp.isoformat()}
            if len(selected) > self.max_frames:
                raise RuntimeError("Demasiadas capturas. Elige un rango más corto.")
            if not data["hasNext"] or (times and min(times) < start):
                break
        else:
            raise RuntimeError("Demasiadas páginas. Reduce el rango o consulta un día más reciente.")
        return sorted(selected.values(), key=lambda e: (e["createdAt"], e["imageId"]))

    def download(self, image_id, destination):
        destination.write_bytes(self.read("/api/images/" + image_id, 12_000_000, image=True))


class Store:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = self.root / "jobs.sqlite3"
        self.lock = threading.RLock()
        with self.connect() as connection:
            connection.execute("CREATE TABLE IF NOT EXISTS daily_runs (day TEXT NOT NULL, camera TEXT NOT NULL, PRIMARY KEY(day,camera))")
            connection.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, "
                               "request TEXT NOT NULL, cutoff TEXT NOT NULL, state TEXT NOT NULL, "
                               "message TEXT NOT NULL, frames INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL)")


    def recover(self):
        with self.connect() as connection:
            connection.execute("UPDATE jobs SET state='queued',message='Reanudando generación' WHERE state='running'")

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.db, timeout=20)
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def public(self, row):
        if row is None:
            return None
        return {"id": row[0], **json.loads(row[1]), "cutoff": row[2], "state": row[3],
                "message": row[4], "frames": row[5], "createdAt": row[6],
                "videoUrl": "/api/timelapses/" + row[0] + "/video"}

    def get(self, job_id):
        if not ID.fullmatch(job_id):
            return None
        with self.connect() as connection:
            return self.public(connection.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone())

    def list(self, camera=None):
        with self.connect() as connection:
            rows = connection.execute("SELECT * FROM jobs ORDER BY created DESC LIMIT 100").fetchall()
        return [self.public(row) for row in rows if not camera or json.loads(row[1])["camera"] == camera]

    def create(self, job_id, request, cutoff):
        with self.lock, self.connect() as connection:
            existing = connection.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
            if existing:
                return self.public(existing), False
            count = connection.execute("SELECT count(*) FROM jobs WHERE state IN ('queued','running')").fetchone()[0]
            if count >= 3:
                raise OverflowError("Hay tres trabajos pendientes. Espera a que termine uno.")
            connection.execute("INSERT INTO jobs VALUES (?,?,?,?,?,?,?)",
                               (job_id, json.dumps(request), cutoff, "queued", "En espera", 0,
                                datetime.now(UTC).isoformat()))
        return self.get(job_id), True

    def update(self, job_id, state, message, frames=0):
        with self.connect() as connection:
            connection.execute("UPDATE jobs SET state=?,message=?,frames=? WHERE id=?",
                               (state, message, frames, job_id))

    def retry(self, job_id):
        with self.lock, self.connect() as connection:
            if connection.execute("SELECT count(*) FROM jobs WHERE state IN ('queued','running')").fetchone()[0] >= 3:
                raise OverflowError("La cola está llena.")
            connection.execute("UPDATE jobs SET state='queued',message='Reintento solicitado' WHERE id=? AND state='failed'", (job_id,))
        return self.get(job_id)

    def delete(self, job_id):
        if not ID.fullmatch(job_id):
            return False
        with self.lock, self.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute("SELECT state FROM jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                return False
            if row[0] == "running":
                raise RuntimeError("Espera a que termine la generación antes de eliminar.")
            folder = self.root / job_id
            if folder.is_symlink() or folder.resolve().parent != self.root.resolve():
                raise RuntimeError("Ruta del video no válida.")
            if folder.exists():
                shutil.rmtree(folder)
            connection.execute("DELETE FROM jobs WHERE id=?", (job_id,))
            return True

    def claim(self):
        with self.lock, self.connect() as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute("SELECT * FROM jobs WHERE state='queued' ORDER BY created LIMIT 1").fetchone()
            if row:
                connection.execute("UPDATE jobs SET state='running',message='Preparando capturas' WHERE id=?", (row[0],))
            return self.public(row)

    def run_one(self, cctv, device, encoder=encode, probe=gpu_probe):
        job = self.claim()
        if not job:
            return False
        job_id = job["id"]
        folder = self.root / job_id
        folder.mkdir(exist_ok=True)
        output = folder / "video.mp4"
        temporary = folder / "video.partial.mp4"
        frames = folder / "frames"
        try:
            if output.is_file() and output.stat().st_size:
                self.update(job_id, "ready", "Video disponible", job["frames"])
                return True
            hardware = probe(device)
            if not hardware["available"]:
                raise RuntimeError(hardware["message"])
            manifest = folder / "source.json"
            if manifest.exists():
                selected = json.loads(manifest.read_text())
            else:
                selected = cctv.events(job, job["cutoff"])
                manifest_tmp = folder / "source.partial.json"
                manifest_tmp.write_text(json.dumps(selected))
                os.replace(manifest_tmp, manifest)
            if not selected:
                raise RuntimeError("No hay capturas en el rango solicitado.")
            shutil.rmtree(frames, ignore_errors=True)
            frames.mkdir()
            for index, event in enumerate(selected):
                if shutil.disk_usage(self.root).free < 256_000_000:
                    raise RuntimeError("No hay espacio libre suficiente para completar el video.")
                cctv.download(event["imageId"], frames / f"{index:08d}.jpg")
                if index % 10 == 0:
                    self.update(job_id, "running", f"Descargando {index + 1} / {len(selected)} capturas", len(selected))
            self.update(job_id, "running", "Codificando con AMD/VA-API", len(selected))
            encoder(frames, temporary, job["fps"], device)
            os.replace(temporary, output)
            self.update(job_id, "ready", "Video disponible", len(selected))
        except Exception as error:
            self.update(job_id, "failed", str(error)[:1600])
        finally:
            temporary.unlink(missing_ok=True)
            shutil.rmtree(frames, ignore_errors=True)
        return True


def worker(store, cctv, device, stopping):
    while not stopping.is_set():
        try:
            if not store.run_one(cctv, device):
                stopping.wait(1)
        except Exception:
            # Keep the worker alive after a transient database/disk failure.
            stopping.wait(3)

def schedule_previous_day(store, cameras, zone_name="America/Mexico_City", now=None):
    now = now or datetime.now(UTC)
    zone = ZoneInfo(zone_name)
    end = datetime.combine(now.astimezone(zone).date(), datetime.min.time(), tzinfo=zone)
    start = end - timedelta(days=1)
    day = start.date().isoformat()
    for camera in sorted(cameras):
        with store.lock:
            with store.connect() as connection:
                done = connection.execute("SELECT 1 FROM daily_runs WHERE day=? AND camera=?", (day, camera)).fetchone()
            if done:
                continue
            job_id, request, cutoff = normalize({"camera": camera, "start": start.isoformat(),
                                                "end": end.isoformat(), "fps": 24}, cameras, now)
            try:
                job, created = store.create(job_id, request, cutoff)
            except OverflowError:
                continue  # Retry when the worker makes room; never mark a missed enqueue as done.
            with store.connect() as connection:
                connection.execute("INSERT OR IGNORE INTO daily_runs VALUES (?,?)", (day, camera))
            print(f"Daily timelapse {day} camera={camera} fps=24 job={job_id} created={created}", flush=True)


def daily_scheduler(store, cameras, zone_name, stopping):
    # First tick recovers yesterday after a restart; later ticks notice local midnight.
    while not stopping.is_set():
        try:
            schedule_previous_day(store, cameras, zone_name)
        except Exception as error:
            print(f"Daily timelapse scheduling failed: {error}", flush=True)
        stopping.wait(15)

