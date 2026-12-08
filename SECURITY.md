# Talos con Kingdom Bastion

## Qué se integra

Talos sigue el patrón de bank-front: Nginx y un acompañante curl (talos-emissary). El acompañante genera un identificador por arranque y registra la instancia cada 30 segundos mediante HTTP Basic. Solo envía identidad, destino, healthPath y versión; Bastion conserva la autoridad sobre dominio, rutas y permisos.

La definición propuesta en kingdom/tavern-definition.json cubre talos.ioza.dev/**, exige KNIGHT para los datos y publica únicamente archivos concretos de la interfaz: app.js, config.js, style.css, manifest.json, sw.js y los iconos. Estos archivos permiten arrancar la comprobación de sesión y abrir Audience. La página, /api/**, /live, /health y /api/session siguen protegidos. No usar comodines globales para publicar los archivos. KNIGHT representa una sesión de Kingdom; esta configuración no introduce permisos diferentes por cámara ni un rol exclusivo de Talos.

Nginx ofrece /health para comprobaciones internas y /api/session (204) para que el navegador verifique que su petición atravesó Bastion. /api/session no autentica por sí mismo. El frontend comprueba la sesión antes de usar registros persistidos, cada minuto mientras está visible y al volver a la pestaña. Ante 401/403 detiene videos, elimina imágenes y registros locales; 401 inicia Audience con returnTo. Un stream abierto no se revoca instantáneamente: la comprobación periódica lo detiene al detectar la pérdida de sesión.

## Activación requerida en el servidor

1. Añadir BASTION_PASSWORD al .env de /home/iozamudioa/docker/talos. Debe coincidir con KINGDOM_TAVERN_PASSWORD de Bastion, igual que Bank. No subir credenciales al repositorio.
2. Aprovisionar la definición ANTES de desplegar el acompañante. Desde la raíz del repositorio en el servidor Docker, ejecutar el siguiente comando; curl pedirá la contraseña del usuario registry-admin. Bastion necesita KINGDOM_REGISTRY_ADMIN_PASSWORD configurado.

```sh
docker run --rm -it --network infra-net \
  -v "$PWD/kingdom/tavern-definition.json:/definition.json:ro" \
  curlimages/curl:8.16.0 --fail --show-error --basic \
  --user registry-admin --header 'Content-Type: application/json' \
  --data-binary @/definition.json \
  http://bastion:8080/internal/kingdom/tavern-definitions
```

Si se usa el archivo copiado por CI en el directorio de despliegue, montar "$PWD/tavern-definition.json" en vez de "$PWD/kingdom/tavern-definition.json". El alta puede devolver un conflicto si el dominio/contexto ya pertenece a otra definición; revisar el catálogo antes de sustituirla.

3. Ejecutar/reintentar el pipeline de main. Publica la imagen y levanta talos y talos-emissary. Espera hasta 180 segundos por la salud de ambos; el acompañante solo está sano después de que Bastion acepte el registro. Si falta la contraseña, la validación de Compose falla antes de recrear servicios.
4. En Nginx Proxy Manager, apuntar talos.ioza.dev a http://bastion:8080, conservando el Host original y HTTPS exterior. No apuntarlo directamente a talos:80. Confirmar el puerto real del servicio Bastion con la configuración existente de Bank.
5. Bloquear desde LAN/Internet los accesos directos a Talos, CCTV API y go2rtc. Este repositorio no cambia reglas del router, NPM ni otros stacks. infra-net es una red compartida: sus contenedores de confianza aún pueden alcanzar Nginx directamente. Sin estas medidas de red, el acompañante por sí solo NO evita saltarse Bastion.

Usar https://talos.ioza.dev como entrada de la PWA. Aunque Bastion también crea el contexto /talos, esta PWA utiliza rutas absolutas para API, live y service worker y no está adaptada para funcionar bajo https://bastion.ioza.dev/talos/.

## Verificación funcional

- Sin sesión, la navegación a https://talos.ioza.dev/ debe llevar a Audience.
- Con sesión, /api/session devuelve 204 y cámaras/eventos siguen funcionando.
- Una petición no interactiva sin cookie a /api/session, /api/cameras/saloncito/latest, /api/cameras/saloncito/events y /live?src=saloncito debe devolver 401, sin imagen, JSON de eventos ni video. No marcar /api/** o /live como públicos.
- Probar cierre/vencimiento de sesión: no deben seguir visibles los datos guardados al detectarse 401/403.
- Verificar que direcciones/puertos directos de Talos, CCTV API y go2rtc no sean accesibles desde las redes no autorizadas.
- Consultar docker compose -f compose.yml -p talos ps y logs de talos-emissary; no compartir contraseñas ni cookies.
- No hay permisos individuales por cámara, identidad ligada a cada credencial de Tavern, ni revocación instantánea del stream. El catálogo actual de Kingdom documenta estas limitaciones.

## Fuentes verificadas

- Bank: compose.yaml y src/app/core/api/auth.interceptor.ts.
- Kingdom: docs/tavern-catalog.md, TavernDefinition, SessionKnightAuthenticator y RoyalGuardFilter.

La preparación en GitHub no demuestra que el catálogo, NPM o la red del servidor ya estén configurados.

## Ajuste de archivos públicos en un catálogo existente

Actualizar publicPaths con la lista exacta de kingdom/tavern-definition.json. El commit no modifica automáticamente MongoDB. La comprobación de sesión /api/session debe seguir protegida y devolver 401 sin cookie; app.js y config.js deben devolver 200 sin cookie. No se soluciona añadiendo CORS a Audience.

El RegisterTavernService actual valida la política contra los manifiestos persistidos. Si Talos ya está registrado, actualizar también publicPaths en TODOS los documentos con tavernId = talos de kingdom_taverns para que coincidan con la definición; de lo contrario el siguiente registro puede fallar con conflicto. Después del cambio consistente, el acompañante actualiza la copia en memoria en su siguiente registro.

## Entrada mínima antes de la sesión

index.html contiene solo un spinner, estado de acceso y el script público app.js. Este comprueba /api/session con cookies y sin caché. Solo 204 permite navegar al documento privado /app.html; 401 abre Audience y 403 muestra acceso denegado. No se solicitan antes el HTML de Talos, su CSS, manifiesto, iconos ni app-main.js. La interfaz privada carga su código desde app-main.js y restaura la URL raíz sin recargar.

Mantener /app.html y /app-main.js fuera de publicPaths. No hace falta modificar el catálogo existente: app.js ya era público. Nginx sigue enviando Cache-Control: no-store. Bastion sigue siendo responsable de impedir que las rutas privadas se sirvan sin sesión.
