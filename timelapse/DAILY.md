# Generación diaria

El servicio programa el día anterior a medianoche en America/Mexico_City para cada cámara de TIMELAPSE_CAMERAS, en Alta (24 fotos/s). El reloj se comprueba cada 15 segundos: el encolado puede ocurrir unos segundos después de las 00:00. Si el trabajador AMD está ocupado, espera su turno.

Al arrancar recupera el día anterior si se perdió la medianoche por reinicio. No recupera todos los días históricos de una caída prolongada. daily_runs en SQLite evita duplicados tras reiniciar o eliminar manualmente un video. Reutiliza un video manual del mismo rango a 24 FPS. Si la cola está llena, reintenta después. Los fallos de generación se reintentan desde Talos.

Variables: TIMELAPSE_DAILY_ENABLED=true y TIMELAPSE_TIMEZONE=America/Mexico_City. No necesita cron del host ni una automatización de Codex. La base incluye tzdata; esta versión de la base se construirá una vez.

Logs: docker logs -f --tail=100 talos-talos-timelapse-1. El encolado escribe Daily timelapse con día, cámara, FPS e identificador.
