# TALOS · The Guardian of the Kingdom

v0.2.0 — PWA privada de vigilancia. Frontend HTML/CSS/JS sin dependencias de compilación. CCTV API sigue siendo el backend; Nginx solo sirve la UI y actúa como proxy de lectura.

## Contratos revisados
[cctv-api main](https://github.com/iozamudioa/cctv-api/blob/main/src/main/java/mx/london18/cctv/adapters/in/rest/controller/CameraController.java): GET `/api/cameras/{code}/events?page=0&size=12&date=YYYY-MM-DD` (fecha opcional), respuesta paginada `content`, `hasNext`; eventos `imageId`, `createdAt`, `imageUrl`. GET `/api/cameras/{code}/latest` y `/api/images/{imageId}` devuelven JPEG. Talos usa rutas relativas, no `imageUrl` absoluto. No hay GET de listado de cámaras en ese controller; se configuran en `web/config.js`. Las capturas deben estar registradas en CCTV API.

## Despliegue
```sh
cp .env.example .env
# editar upstreams y web/config.js antes de construir
 docker compose config
 docker compose up -d --build
 docker compose logs -f talos
```
La red externa infra-net debe existir y CCTV API debe ser alcanzable desde ella. Verificar el puerto real de CCTV API (8080 es un supuesto). go2rtc usa el host LAN:1984, no se publica otro puerto. En Bastion registrar el host talos.ioza.dev con destino http://talos:80 y aplicar autorización a TODAS las rutas, incluyendo /live, /api y estáticos. No configurar NPM para acceder directamente a Talos ni publicar el puerto. HTTPS requerido para instalación PWA. Configurar `audienceLoginUrl` y `returnParameter` con el contrato real de Audience; Audience confirmado: https://bastion.ioza.dev/audience con returnTo. Bastion debe devolver 401 a las peticiones API sin sesión (no HTML de login). El frontend no es una barrera de seguridad. Verificar desde una sesión anónima que /api/cameras/saloncito/latest y /live?src=saloncito no devuelvan datos. Revisar también que el acceso directo a go2rtc y CCTV API esté restringido. El proxy /live debe quedar protegido; restringir los streams disponibles en go2rtc a los autorizados para los usuarios de Talos. No usar esta versión para permisos distintos por cámara.

## Uso
La tarjeta usa la última captura almacenada, no abre el stream hasta pulsar Ver en vivo. Se detiene al ocultar la página o pulsar Detener. El reproductor usa MP4 de go2rtc, requiere compatibilidad de códec/navegador. Timeline paginado por cámara, ordenado por fecha entre los eventos cargados, filtro por fecha y cámara. Actualización manual. No se almacenan imágenes en caché del service worker. Para añadir cámaras, agregar objetos code/name/stream en config.js y reconstruir.

## Pendientes
- Validar Docker, streaming MP4, red y sesión real en el homelab. Solo comprobación sintáctica JS local.
- Raven push: pendiente de verificar contrato de suscripción y rama VAPID. No hay notificaciones push funcionales en esta versión.
- Confirmar upstreams y activar catálogo/NPM/red siguiendo SECURITY.md. No se modifica CCTV API.
- El timeline representa capturas registradas, no eventos agrupados de movimiento.
- No hay revocación inmediata de streams ya abiertos al caducar sesión; cerrar el stream o limitar su duración en el gateway según política.

## Integración Kingdom

Ver [SECURITY.md](SECURITY.md) para el registro periódico basado en Bank, definición KNIGHT sin rutas públicas y pasos de activación en Bastion/NPM. Se necesita BASTION_PASSWORD en el .env del servidor y aprovisionar el catálogo antes de desplegar. La PWA verifica sesión antes de usar datos persistidos.
