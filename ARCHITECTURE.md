# TALOS — Arquitectura técnica v1.0.0

Producto mínimo viable (MVP) · LGZV Infrastructure · Kingdom Ecosystem.

## Arquitectura de comunicación

~~~mermaid
flowchart TD
    U["Usuario / PWA"] -->|HTTPS| N["Nginx Proxy Manager"]
    U -->|VPN| W["WireGuard"]
    W --> N
    subgraph K["Kingdom"]
      B["Bastion"]
      A["Audience"]
      KC["Keycloak"]
      B <-->|Sesión| A
      A <-->|OIDC| KC
    end
    N --> B
    subgraph T["TALOS"]
      F["Frontend / Nginx"]
      E["Emissary"]
      P["Python Timelapse"]
      Q[("SQLite")]
      GPU["FFmpeg / AMD VA-API"]
      V[("MP4 persistentes")]
      F --> P
      P --> Q
      P --> GPU --> V
    end
    B --> F
    E -->|Registro cada 30 s| B
    subgraph C["Cámaras"]
      C1["Saloncito / USB"]
      C2["Patio / EZVIZ"]
      C3["London / Steren Tuya"]
      CN["Cámara N"]
    end
    subgraph S["Procesamiento de video"]
      G["go2rtc"]
      M["motionEye"]
      H["hook.sh"]
      G -->|RTSP 8554| M
      M -->|on_picture_save| H
    end
    C1 -->|V4L2| G
    C2 -->|Video stream| G
    C3 -->|Tuya stream| G
    CN --> G
    F -->|Negociación WebRTC| G
    U <-->|Medios WebRTC LAN/VPN| G
    subgraph R["CCTV API / Raven"]
      API["REST API"]
      DB[("MongoDB")]
      FS[("JPEG / volumen compartido")]
      EV["ImageCreatedEvent"]
      SP["Políticas / SpEL / Notificadores"]
      API --> DB
      API --> FS
      API --> EV --> SP
    end
    F -->|REST| API
    P -->|Eventos y JPEG| API
    M -->|JPEG| FS
    H -->|POST /api/images| API
    SP -->|Webhook HTTP| HA["Home Assistant"]
    HA --> TG["Telegram"]
    SP -.-> AL["Alexa / política de horario"]
~~~

## Video en directo

~~~mermaid
flowchart LR
    C["Cámaras 1..N"] --> G["go2rtc"]
    G -->|RTSP :8554| M["motionEye"]
    U["Navegador / PWA"] -->|HTTPS| B["NPM / Bastion"]
    B --> F["TALOS Nginx"]
    F -->|Señalización :1984| G
    G <-->|Medios :8555 TCP/UDP| U
    M --> I["Capturas JPEG"]
~~~

La negociación está protegida por Kingdom. Los medios WebRTC viajan directamente por LAN o VPN, no por el proxy HTTP. No es necesario publicar el puerto de medios en Internet. CCTV API no procesa el video continuo.

## Detección, persistencia y notificaciones

~~~mermaid
sequenceDiagram
    participant C as Cámara
    participant G as go2rtc
    participant M as motionEye
    participant H as hook.sh
    participant R as CCTV API
    participant D as MongoDB
    participant N as Notificadores
    participant HA as Home Assistant
    participant T as Telegram
    C->>G: Video continuo
    G->>M: RTSP
    M->>M: Detectar movimiento y guardar JPEG
    M->>H: cameraCode y absolutePath
    H->>R: POST /api/images
    R->>D: Registrar imagen
    R-->>H: Respuesta HTTP
    R->>N: ImageCreatedEvent
    N->>N: Evaluar políticas y template SpEL
    N->>HA: Webhook HTTP
    HA->>T: Imagen y mensaje
~~~

Cada cámara tiene sensibilidad, máscara, ruido y tiempo de inactividad independientes. El modo best guarda una captura representativa del evento. El historial no es una grabación continua. El flujo funciona sin que el usuario tenga abierto TALOS. Telegram recibe el nombre de la cámara y fecha local mediante SpEL.

## Seguridad y sesión

~~~mermaid
sequenceDiagram
    participant U as Usuario
    participant N as NPM
    participant B as Bastion
    participant A as Audience
    participant K as Keycloak
    participant F as TALOS
    U->>N: HTTPS
    N->>B: Solicitud
    alt Sin sesión válida
      B-->>U: Redirección a Audience
      U->>A: Autenticación
      A->>K: OIDC
      K-->>A: Identidad
      A-->>U: Regreso a TALOS
    end
    U->>N: Solicitud autenticada
    N->>B: Validar sesión
    B->>F: Acceso autorizado
    F-->>U: Frontend
    loop Validación periódica
      U->>B: GET /api/session vía NPM
      B-->>U: 204 / 401 / 403
    end
~~~

WireGuard aporta conectividad privada; Kingdom controla identidad y autorización. Emissary registra la instancia en Bastion cada 30 segundos. Los accesos directos a los servicios internos deben permanecer restringidos.

## Timelapses

~~~mermaid
flowchart LR
    F["TALOS PWA"] --> P["Python / cola de trabajos"]
    S["Programación diaria"] --> P
    P --> D[("SQLite")]
    P -->|Eventos y JPEG| R["CCTV API"]
    P --> A["FFmpeg / AMD VA-API"]
    A --> V[("MP4 persistentes")]
    V --> F
~~~

## Despliegue

~~~mermaid
flowchart TD
    subgraph HOST["SRVLGZV / Ubuntu 24.04"]
      subgraph DOCKER["Docker / infra-net y host networking"]
        N["NPM"]
        K["Kingdom"]
        W["WireGuard"]
        F["TALOS / Emissary"]
        P["Timelapse"]
        G["go2rtc"]
        M["motionEye"]
        R["CCTV API"]
        D["MongoDB"]
        H["Home Assistant"]
      end
      V[("Volúmenes persistentes")]
      GPU["AMD Radeon / VA-API"]
      P --> GPU
      P --> V
      M --> V
      R --> V
      D --> V
    end
    UPS["UPS"] --> HOST
~~~

## Matriz de comunicación

| Origen | Destino | Interfaz |
|---|---|---|
| Usuario | WireGuard | VPN UDP |
| Usuario | NPM | HTTPS 443 |
| NPM | Bastion | HTTP(S) |
| Audience | Keycloak | OIDC |
| Emissary | Bastion | Registro periódico |
| TALOS | CCTV API | REST JSON / JPEG |
| TALOS | go2rtc | Negociación HTTP 1984 |
| Navegador | go2rtc | WebRTC 8555 TCP/UDP |
| Saloncito | go2rtc | USB / V4L2 |
| Patio | go2rtc | Video stream |
| London | go2rtc | Tuya stream |
| go2rtc | motionEye | RTSP 8554 |
| motionEye | hook.sh | Bash |
| hook.sh | CCTV API | HTTP 9091 |
| CCTV API | MongoDB | MongoDB Wire Protocol |
| CCTV API | Almacenamiento | Filesystem |
| CCTV API | Home Assistant | HTTP 8123 |
| Home Assistant | Telegram | HTTPS |
| Timelapse | CCTV API | REST / JPEG |
| Timelapse | GPU | VA-API |

## Alcance funcional del MVP

- Acceso LAN/VPN y autenticación Kingdom.
- Visualización multicámara en vivo y capturas manuales.
- Detección de movimiento y configuración independiente por cámara.
- Registro e historial de eventos con filtros.
- Notificaciones dinámicas mediante SpEL y Telegram.
- Timelapses con aceleración GPU y programación diaria.
- Frontend PWA responsive y despliegue automatizado.

## Referencias operativas

[Seguridad](SECURITY.md) · [WebRTC](WEBRTC.md) · [Despliegue](DEPLOYMENT.md) · [Timelapses](TIMELAPSE.md)

El diagrama representa la arquitectura lógica del MVP. La topología exacta de redes Docker y el recorrido de medios del proveedor Tuya no han sido auditados en esta documentación. Los puertos indicados corresponden a la configuración conocida; no implican exposición pública. No se incluyen funcionalidades futuras.
