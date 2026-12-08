# WebRTC en la LAN/VPN de Talos

El reproductor usa RTCPeerConnection y el intercambio JSON SDP de go2rtc en POST /api/webrtc?src=saloncito. Talos expone únicamente la negociación bajo POST /api/live/webrtc, protegida por Bastion. La API completa y la interfaz de go2rtc no se publican. No modificar publicPaths para este cambio.

Ruta de negociación: navegador → Bastion → Nginx de Talos → GO2RTC_UPSTREAM/api/webrtc.
Ruta de medios: navegador ↔ go2rtc por WebRTC (DTLS/SRTP). El video no viaja por el proxy HTTP de Talos o Bastion. El reproductor mantiene el modo flotante. Detener, pausar, ocultar la pestaña o perder la sesión cierra el peer y sus pistas; la sesión se sigue verificando periódicamente.

Se usa iceServers: [] en el navegador, porque esta instalación funciona por LAN/VPN sin salida a Internet. No se requiere Google, Cloudflare, TURN ni exponer go2rtc públicamente.

## Verificación de go2rtc

La instalación indicada es http://192.168.68.101:1984/stream.html?src=saloncito. Abrir su modo WebRTC desde el mismo dispositivo conectado a la VPN:
http://192.168.68.101:1984/stream.html?src=saloncito&mode=webrtc

Ese enlace es solo diagnóstico interno. La entrada normal sigue siendo Talos autenticado.

En go2rtc.yaml, conservar los streams y los demás ajustes. Revisar/combinar este bloque, sin sustituir todo el archivo:

```yaml
webrtc:
  listen: ":8555"
  candidates:
    - 192.168.68.101:8555
  ice_servers: []
```

La dirección del candidato debe ser alcanzable desde el navegador a través de la VPN. Si go2rtc usa una red Docker bridge, publicar 8555/tcp y 8555/udp del contenedor SOLO hacia LAN/VPN, con reglas de firewall acordes. Si usa host networking, comprobar que escuche ese puerto. No abrirlo en el router hacia Internet ni publicar 1984.

Verificar en el servidor:
```sh
sudo ss -lntup | grep ':8555'
```

WebRTC necesita compatibilidad de codecs de la cámara y del navegador. H.264 es la opción habitual; no se añade transcodificación automáticamente. El frontend espera hasta 25 segundos, cierra recursos al fallar y muestra un mensaje. No vuelve silenciosamente al MP4 antiguo.

La versión instalada de go2rtc debe admitir intercambio JSON SDP en /api/webrtc. El código se basó en el endpoint documentado en AlexxIT/go2rtc/internal/webrtc/server.go. No se comprobó todavía contra las cámaras reales del servidor.

## Seguridad y sesión

El puerto de medios no sirve una página pública: cada conexión usa parámetros negociados después de la sesión de Kingdom. La API de negociación de go2rtc debe continuar restringida a contenedores de confianza/LAN administrativa. WebRTC no termina instantáneamente al perder una cookie; Talos detecta la pérdida de sesión mediante su comprobación periódica y cierra el peer. No hay autorización por cámara en esta versión, igual que antes.

El endpoint /live MP4 permanece para compatibilidad/diagnóstico, pero el botón de la cámara ya no lo utiliza.

Fuentes oficiales:
- https://github.com/AlexxIT/go2rtc/blob/master/internal/webrtc/server.go
- https://github.com/AlexxIT/go2rtc/blob/master/internal/webrtc/README.md
