# Timelapses AMD de Talos

Servicio Python 3.12 sin dependencias pip: servidor HTTP privado, SQLite integrado, un trabajador y FFmpeg. La codificación usa exclusivamente h264_vaapi con Mesa radeonsi en la Radeon Vega. Descargar, decodificar JPEG, escalar y preparar los fotogramas todavía consume CPU; la GPU codifica el MP4. No existe fallback silencioso a libx264.

## Uso

En Actividad reciente, abrir Timelapse. La cámara, fecha y hora del filtro prellenan el formulario. Se puede elegir un rango de hasta siete días y 1–30 FPS por API (la pantalla ofrece 6, 12 y 24). El servicio pagina CCTV API, selecciona las capturas de [inicio, fin), las ordena cronológicamente y las convierte en un MP4 H.264 de 1280×720, preservando proporciones con bandas cuando sea necesario. No es grabación continua: cada captura ocupa un fotograma; no conserva la duración real entre eventos.

Permite generar hoy. Si el fin solicitado está en el futuro, la instantánea se corta en la hora de creación del trabajo, registrada como cutoff. El mismo conjunto cámara/inicio/fin/FPS normalizado devuelve el trabajo existente, incluso después de reiniciar. Si quieres una versión posterior del día, solicita un fin distinto (por ejemplo la hora actual). No se sobrescribe automáticamente el video previo.

No almacena cookies de Kingdom. Las rutas /api/timelapses y /api/timelapses/** pasan por Bastion y Nginx; NO agregarlas a publicPaths. La generación continúa si el usuario cierra el modal. Los videos solo se entregan al volver a pasar por la autenticación del gateway.

## Volumen

Por defecto:
- Host: /home/iozamudioa/docker/talos/data/timelapses
- Contenedor: /data/timelapses
- jobs.sqlite3 conserva cola y estado; cada ID tiene source.json y video.mp4.
- Los JPEG temporales y MP4 incompletos se eliminan al terminar/fallar. El MP4 final se publica mediante cambio de nombre atómico.
- Los trabajos interrumpidos se reencolan al arrancar; el manifiesto de capturas se reutiliza cuando ya existe.
- Máximo tres trabajos pendientes y uno ejecutándose; hasta 10.000 capturas por trabajo. No hay borrado automático de videos terminados. El operador administra su retención y respaldo.
- No ejecutar varias réplicas sobre el mismo volumen; el proceso mantiene un bloqueo exclusivo.

## Despliegue

Woodpecker construye y publica las imágenes de Talos y talos-timelapse con el mismo SHA y levanta el acompañante de GPU. El render node confirmado en srvlgzv es /dev/dri/renderD128 (AMD Picasso/Raven2 Vega). Compose monta únicamente ese dispositivo, sin privileged ni socket Docker en el servicio.

Variables opcionales de .env:
```dotenv
AMD_RENDER_DEVICE=/dev/dri/renderD128
TIMELAPSE_CAMERAS=saloncito,patio
TALOS_DATA_DIR=/home/iozamudioa/docker/talos/data
```

CCTV_UPSTREAM conserva el valor existente y debe ser accesible desde el nuevo contenedor en infra-net. La lista de cámaras es una allowlist del servidor y debe coincidir con las cámaras que se quieran usar en Talos. No se aceptan URLs de imágenes suministradas por el cliente.

El servicio HTTP no publica puertos del host. Como los otros servicios, infra-net sigue siendo una red de contenedores de confianza; no conectar clientes no autorizados a esa red. /health comprueba la disponibilidad del servicio, no la GPU. La pantalla y /api/timelapses/capabilities ejecutan una codificación de prueba para verificar el dispositivo y el encoder.

Verificar GPU desde el servidor:
```sh
docker exec talos-talos-timelapse-1 python -c 'import json; from core import gpu_probe; print(json.dumps(gpu_probe("/dev/dri/renderD128"), ensure_ascii=False))'
docker logs --tail=50 talos-talos-timelapse-1
```

Debe indicar available: true y encoder: h264_vaapi. Tener /dev/dri por sí solo no demuestra que el encoder funcione: la prueba en el hardware real sigue siendo necesaria. Si falla, consultar el mensaje (controlador/permisos/soporte de encoder); no se cambia a CPU automáticamente.

Al usar Compose manualmente se deben exportar TALOS_IMAGE y TALOS_TIMELAPSE_IMAGE con los SHA deseados, como ocurre en CI.

## API

- POST /api/timelapses con JSON {camera, start, end, fps}; fechas RFC3339 con offset explícito. Responde 202 para nuevo trabajo o 200 para uno ya existente.
- GET /api/timelapses?camera=saloncito lista hasta los 100 trabajos recientes.
- GET /api/timelapses/{id} muestra estado queued/running/ready/failed.
- POST /api/timelapses/{id}/retry con {} reintenta un fallo con su instantánea original.
- GET /api/timelapses/{id}/video reproduce, con soporte de Range.
- GET /api/timelapses/{id}/video?download=1 descarga el MP4.

La selección recorre páginas sin filtro de fecha, porque CCTV API interpreta la fecha según la zona de su JVM. Se comparan instantes UTC con el rango solicitado, sin suponer que la JVM usa la zona del navegador. La lectura se detiene al alcanzar eventos anteriores al inicio. Existe un límite de 2.000 páginas para consultas muy antiguas.

## Validación

```sh
cd timelapse
python -m unittest discover -s tests -v
```

Las pruebas verifican rangos, snapshots de hoy, idempotencia, persistencia, cola limitada, reanudación, fallo de GPU sin fallback, publicación atómica, orden y paginación de capturas, descarga parcial y validación de origen. La codificación real requiere el servidor AMD y no se simula como comprobada.

Referencias: https://ffmpeg.org/ffmpeg.html y https://ffmpeg.org/ffmpeg-codecs.html.
