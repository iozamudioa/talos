# Patio en TALOS/CCTV

Patio reutiliza el flujo de Saloncito: código CCTV `patio`, nombre `Patio` y stream go2rtc `patio`. La fuente existente es `rtsp://192.168.68.101:8554/patio`; TALOS negocia WebRTC por el proxy de go2rtc ya configurado, sin abrir RTSP en el navegador.

La configuración común habilita la tarjeta, selector, directo, capturas del directo, clips locales, historial de imágenes y timelapses para Patio. No se modifican go2rtc, motionEye, códecs, GPU, calidad ni Saloncito.

## Activación en el servidor

1. En `/home/iozamudioa/docker/talos/.env`, añadir `patio` a `TIMELAPSE_CAMERAS` conservando todas las cámaras existentes. Para la instalación de dos cámaras: `TIMELAPSE_CAMERAS=saloncito,patio`. El pipeline conserva este archivo; un valor explícito prevalece sobre los defaults del repositorio.
2. Comprobar si CCTV ya reconoce `patio` consultando `GET /api/cameras/patio/events?page=0&size=1` desde la red interna. Si la cámara no existe, registrarla una sola vez mediante `POST /api/cameras` con `{"code":"patio","name":"Patio"}`. No repetir el alta: la API rechaza códigos duplicados. No publicar endpoints de escritura en TALOS.
3. Revisar el mecanismo real con el que Saloncito registra sus JPEG en `POST /api/images` y aplicar ese mismo mecanismo exclusivamente a Patio, con `cameraCode: "patio"` y la ruta absoluta real visible dentro de CCTV API. Comprobar los montajes y la ruta antes de cambiar el callback de Patio. El repositorio CCTV no incluye la configuración de motionEye ni ese callback; agregar la cámara en motionEye por sí solo no demuestra que este paso esté configurado.
4. Desplegar TALOS mediante el pipeline existente y recrear `talos-timelapse` para que lea la lista actualizada.

## Verificación funcional pendiente en la instalación

- Con sesión válida, Patio aparece en el selector y reproduce `/api/live/webrtc?src=patio`.
- `GET /api/cameras/patio/latest` devuelve JPEG y los eventos de Patio muestran capturas nuevas registradas por el flujo de motionEye.
- Capturar y grabar un clip del directo funciona en el navegador utilizado. La compatibilidad del H.265 depende del navegador; este cambio no transcodifica.
- Crear un timelapse de Patio con imágenes reales y verificar reproducción/descarga. La programación diaria existente también incluye Patio cuando está en la lista permitida.
- Saloncito sigue disponible y sus rutas/configuración permanecen intactas.

El historial existente de TALOS corresponde a imágenes. No existe en estos repositorios una ruta de consulta/reproducción de archivos de películas de motionEye; este cambio conserva las grabaciones de motionEye y reutiliza los clips locales del directo, sin presentar las películas del servidor como integradas.
