# Despliegue automático con Woodpecker

El archivo `.woodpecker.yml` se ejecuta en pushes a `main` y ejecuciones manuales en ci.ioza.dev. Comprueba la sintaxis JavaScript, construye y publica `registry.ioza.dev/kingdom/talos:<commit SHA>` y despliega esa imagen exacta. Espera a que el servicio responda y comprueba la configuración de Nginx.

## Preparación del servidor

- Activar `iozamudioa/talos` en Woodpecker y habilitar los volúmenes de host para este repositorio de confianza, siguiendo la configuración de bank-front.
- Disponer de los secretos `nexus_username` y `nexus_password`, autorizados para pushes y ejecuciones manuales.
- Ejecutar el agente en el servidor Docker de destino, con acceso al socket Docker y a `/home/iozamudioa/docker/talos`. Si hay varios agentes, dirigir este repositorio al agente de ese servidor.
- Crear `/home/iozamudioa/docker/talos/.env` con los valores reales de `CCTV_UPSTREAM` y `GO2RTC_UPSTREAM` (ver `.env.example`). El pipeline exige que exista y no lo sobrescribe.
- Tener creada la red externa `infra-net`, los upstreams accesibles y Docker Compose con soporte para `up --wait`.

El pipeline copia `compose.deploy.yaml` a `/home/iozamudioa/docker/talos/compose.yml` y utiliza el proyecto Compose `talos`. No publica puertos; se conserva el acceso por la red interna. `compose.yaml` sigue disponible para construcción local.

Para operaciones manuales posteriores hay que definir `TALOS_IMAGE` con la imagen del commit deseado antes de ejecutar Compose. Para volver a una versión anterior, usar su SHA publicado y ejecutar `docker compose -f compose.yml -p talos up -d --wait`.

La comprobación de salud valida la página local y Nginx; no valida la autenticación, las cámaras ni la reproducción en vivo.
