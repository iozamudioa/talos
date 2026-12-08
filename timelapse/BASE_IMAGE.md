# Imagen base del generador

FFmpeg, Mesa/VA-API y Python se instalan en timelapse/Dockerfile.base. La imagen de la aplicación solo copia core.py y server.py sobre esa base.

El pipeline calcula SHA-256 de Dockerfile.base y usa sus primeros 16 caracteres como tag en registry.ioza.dev/ci/talos-vaapi. Si el tag existe, lo descarga y reutiliza. Si no existe, construye y publica la base antes de construir la aplicación. El primer build todavía instala las dependencias; los siguientes cambios de Python/HTML/CSS no repiten esa instalación.

Si el registro no permite consultar el manifiesto o está temporalmente inaccesible, el pipeline intenta construir/publicar y falla si no puede hacerlo; nunca continúa usando una base desconocida. Los secretos de Nexus existentes necesitan permiso de publicación en ci/talos-vaapi, como las otras imágenes de CI.

Para actualizar las dependencias del sistema o renovar la imagen Python, incrementar el comentario Base revision de Dockerfile.base (o cambiar su contenido). Esto produce un tag nuevo y obliga a reconstruir una sola vez. No se actualizan paquetes automáticamente en cada despliegue.

El Dockerfile de la aplicación incluye como valor predeterminado la base actual:
registry.ioza.dev/ci/talos-vaapi:585d9759a8dfce73

Al cambiar Dockerfile.base, actualizar también ese valor predeterminado si se va a construir localmente. El CI siempre calcula y pasa el tag correcto automáticamente.

No cambia la configuración de la Radeon, los videos guardados ni el contrato de la API. No se midió todavía el tiempo real de construcción del servidor.
