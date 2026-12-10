# TALOS · Los ojos del reino 🛡️☕🥔

**v1.0.0 — Vigilancia, café y papitas. Ya tiene autenticación; podemos fingir que somos adultos responsables.**

Talos reúne las cámaras del homelab, sus capturas y esos videos que convierten un día entero de actividad en unos segundos de sospecha acelerada.

Nació con un «primero que jale». Ahora tiene Kingdom, WebRTC, historial, filtros, timelapses por GPU y despliegue automático. La bolsa de papitas no sobrevivió al proceso.

## La armadura

- La entrada carga únicamente un spinner y un JavaScript que valida la sesión.
- El HTML principal y su código se solicitan después de validar; sin sesión, abre Audience.
- Comparte la sesión de Kingdom con otras aplicaciones del reino, como Bank.
- Emissary registra la instancia en Bastion cada 30 segundos.
- El botón de grabación junto a la captura guarda clips del directo en tu dispositivo: blanco para iniciar, rojo mientras graba; al detenerlo descarga automáticamente y queda listo para otro clip. No sube el video al servidor. Usa MP4 o WebM según el navegador; al llegar a 128 MB detiene y descarga el clip. Mantén Talos abierto hasta detener la grabación y permite las descargas si el navegador las solicita.
- Al recibir TERM/INT, el emissary se despide de Bastion con una baja autenticada de su instancia. Tiene 45 segundos de cortesía para no irse dejando una silla fantasma; si muere de golpe, Bastion la retira por salud/caducidad.
- Los datos, imágenes, negociación WebRTC y timelapses siguen protegidos. Publicar el JavaScript no convierte tu cámara en una webcam comunitaria.

## Cámaras y eventos

- Última captura con play al centro y nombre sobre la imagen.
- WebRTC con go2rtc para LAN/VPN, sin STUN ni servicios externos.
- Minirreproductor flotante al desplazarse, incluso como captura con play.
- Cámara y actividad en dos columnas en escritorio; vista compacta en móvil.
- Cuadrícula de hasta 12 eventos por página, flechas en escritorio y deslizamiento en móvil.
- Filtros por cámara, día y hora, con flechas entre días y bloqueo de fechas futuras.
- Hoy como fecha inicial. Si el día está vacío y no hay una hora específica seleccionada, busca el día del evento más reciente.
- Total real de eventos, no «hay 12 porque mi página mide 12». Matemáticas de alto riesgo.
- Consultas de hoy sin caché de metadatos. Días anteriores reutilizados por cámara/día en localStorage, hasta siete consultas recientes.
- Reutilización de las imágenes entre miniatura y visor, sin volver a descargar lo mismo.

El filtro horario se calcula en Talos: CCTV API actualmente filtra por fecha, así que la primera consulta de una hora puede recorrer los metadatos del día. El historial representa capturas registradas, no una grabación continua.

### Visor de imágenes

Cámara, fecha, hora, contador, navegación con flechas/teclado/deslizamiento y carga de más tramos hasta alcanzar el final real. Compartir y guardar usan iconos Material de Google sobre la foto.

Se cierra con **×**, toque fuera, Escape o Atrás del móvil. Porque encontrar la salida no debería ser un escape room.

## Timelapses: la Ryzen también paga renta

- Cámara e inicio/fin, con rangos de hasta siete días.
- **Baja: 6**, **Media: 12** y **Alta: 24 fotos por segundo**.
- Python estándar, SQLite integrado y FFmpeg. Sin servidor de base de datos adicional.
- H.264 con AMD VA-API, Mesa radeonsi y el render node configurado.
- Un trabajo a la vez y hasta tres pendientes. No vamos a freír el servidor por tocar cinco veces.
- Persistencia, recuperación tras reiniciar y publicación atómica del MP4.
- El mismo rango/cámara/velocidad reutiliza el video existente.
- Permite generar hoy: guarda una instantánea hasta la hora de la solicitud. Para una versión posterior, cambia el fin del rango.
- Ver, descargar, compartir cuando el navegador lo permita y eliminar con confirmación dentro de la tarjeta.
- El detalle indica la velocidad con la que se creó.
- Tocar o hacer clic reproduce/pausa. Mantener presionado en móvil activa 2× temporalmente.
- A medianoche de **America/Mexico_City**, programa el día anterior en Alta para cada cámara configurada. Evita duplicados y recupera ayer al arrancar si se perdió la medianoche.

La GPU codifica. Descargar, decodificar JPEG y preparar los fotogramas todavía utiliza CPU. Tener AMD no significa que las papitas se rendericen con ray tracing. Si VA-API falla, se informa; no hay fallback silencioso a CPU.

## El guardián escondido

Tres toques rápidos sobre el icono del encabezado abren la historia de Talos, el guardián de bronce de Creta.

Tres recorridos. Tres toques. Cero premios en efectivo.

## Cómo se conecta todo

La arquitectura técnica del MVP, con los diagramas de comunicación, seguridad, video, eventos y despliegue, está documentada en [ARCHITECTURE.md](ARCHITECTURE.md).

~~~mermaid
flowchart LR
    U[Navegador / PWA] --> N[NPM · HTTPS]
    N --> B[Kingdom Bastion]
    B --> T[Talos · Nginx]
    T --> C[CCTV API · eventos y JPEG]
    T --> G[go2rtc · negociación WebRTC]
    U <-->|Medios WebRTC · LAN/VPN| G
    T --> P[Python · timelapses]
    P --> C
    P --> A[FFmpeg · AMD VA-API]
    A --> V[Volumen persistente]
    E[Talos Emissary] -->|Registro cada 30 s| B
~~~

Bastion autentica la negociación. El video WebRTC viaja directamente entre navegador y go2rtc, no por el proxy HTTP. Ambos deben poder alcanzar el puerto de medios, normalmente **8555 TCP/UDP**, por LAN/VPN. No hace falta abrirlo a Internet.

## Despliegue sin sacrificar otra madrugada

Requisitos:

- Docker y Compose con soporte de up --wait.
- Red externa infra-net y acceso a CCTV API y go2rtc.
- AMD compatible con VA-API; dispositivo predeterminado: /dev/dri/renderD128.
- HTTPS, catálogo de Bastion y NPM apuntando a Bastion, conservando el Host.
- Secretos de Nexus en Woodpecker y contraseña de registro de Tavern en el .env del despliegue.

Para configuración y construcción local:

~~~sh
cp .env.example .env
# Ajustar upstreams, contraseña de Tavern y cámaras. No subir el .env.
docker compose config --quiet
docker compose up -d --build --wait
~~~

Las cámaras se configuran en **web/config.js**. La allowlist del generador usa **TIMELAPSE_CAMERAS**. Añadir una cámara a una lista no la teletransporta a la otra.

Woodpecker, en ci.ioza.dev, ejecuta pruebas, valida Compose, publica ambas imágenes con el SHA y despliega en /home/iozamudioa/docker/talos.

La base **registry.ioza.dev/ci/talos-vaapi:<hash>** contiene Python, FFmpeg, Mesa y zonas horarias. Se reutiliza mientras no cambie timelapse/Dockerfile.base. Reinstalar medio sistema por cambiar un botón era una forma creativa de gastar café.

Para operar el Compose de producción manualmente, define **ambas imágenes**:

~~~sh
export TALOS_IMAGE=registry.ioza.dev/kingdom/talos:<SHA_DEL_COMMIT>
export TALOS_TIMELAPSE_IMAGE=registry.ioza.dev/kingdom/talos-timelapse:<SHA_DEL_COMMIT>
docker compose -f compose.yml -p talos ps
~~~

Sustituye los marcadores por el SHA completo desplegado. El tag Git **v1.0.0** identifica el código; el pipeline publica las imágenes por SHA.

## Dónde quedan los videos

~~~text
/home/iozamudioa/docker/talos/data/timelapses/
├── jobs.sqlite3
└── <id-del-trabajo>/
    ├── source.json
    └── video.mp4
~~~

TALOS_DATA_DIR cambia la ruta del volumen. Los JPEG temporales se eliminan al terminar o fallar. No hay retención automática de videos terminados: vigila el disco y respalda lo que quieras conservar. La bolsa de papitas tampoco tiene retención automática, pero eso ya lo resolviste.

## Comprobaciones antes de culpar al frontend

~~~sh
# Estado sin necesitar las variables de Compose
docker ps --filter label=com.docker.compose.project=talos \
  --format 'table {{.Names}}\t{{.Status}}'

# Registro en Bastion
docker logs --tail=30 talos-talos-emissary-1

# Actividad del generador y programación diaria
docker logs -f --tail=100 talos-talos-timelapse-1

# Prueba real de codificación en la GPU
docker exec talos-talos-timelapse-1 python -c \
  'from core import gpu_probe; print(gpu_probe("/dev/dri/renderD128"))'
~~~

La prueba de GPU debe indicar **available: True** y **h264_vaapi**. Un contenedor sano confirma que responde el servicio; no certifica por arte de magia que la GPU funciona.

## Documentación para cuando se acabe el café

| Tema | Documento |
| --- | --- |
| Arquitectura técnica y alcance del MVP | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Bastion, catálogo, sesión y archivos públicos | [SECURITY.md](SECURITY.md) |
| Despliegue y Woodpecker | [DEPLOYMENT.md](DEPLOYMENT.md) |
| WebRTC y LAN/VPN | [WEBRTC.md](WEBRTC.md) |
| API, persistencia y límites del generador | [TIMELAPSE.md](TIMELAPSE.md) |
| Programación diaria | [timelapse/DAILY.md](timelapse/DAILY.md) |
| Base y actualización de dependencias | [timelapse/BASE_IMAGE.md](timelapse/BASE_IMAGE.md) |

## Pruebas

~~~sh
node scripts/check-security.mjs
node scripts/check-bootstrap.mjs
node scripts/check-live.mjs
cd timelapse
python -m unittest discover -s tests -v
~~~

El CI ejecuta estas comprobaciones y valida Compose. Hay **21 pruebas Python** para rangos, cola, persistencia, borrado, descargas y programación diaria. Las pruebas WebRTC verifican negociación y limpieza con un peer simulado; la compatibilidad real depende de cámara, navegador y red.

## Lo que todavía no hacen las papitas

- Sin permisos individuales por cámara: el catálogo admite sesiones KNIGHT.
- Sin notificaciones push de Raven en esta versión.
- Sin retención automática ni recuperación de todos los días de una caída prolongada.
- Sin revocación instantánea de medios conectados: se verifica la sesión periódicamente y se cierra el reproductor al detectar su pérdida.
- Bastion tiene pendientes propios: revisar el paso de / por su filtro. El arranque mínimo de Talos no sustituye la seguridad del gateway. La renovación DNS y la retirada de instancias caídas se gestionan desde Kingdom.
- El registro debe resolver al destino correcto desde host y constructores. Si aparece el certificado del módem, no se arregla quitando TLS ni ofreciendo más papitas.
- Los accesos directos a Talos, CCTV API y la API de go2rtc deben seguir restringidos. infra-net es una red de contenedores de confianza.

**Talos v1.0.0. El reino vigila. La GPU trabaja. El café se acabó. Vámonos a mimir.**
