<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Branding/svg/logo-fondo-oscuro.svg">
    <img src="Branding/svg/logo-fondo-claro.svg" alt="Haklit" width="360">
  </picture>
</p>

<p align="center">Graba tu pantalla con webcam y micrófono.</p>

<p align="center"><a href="https://github.com/SoyOmarDolores/haklit/releases/latest"><strong>⬇ Descargar para Windows</strong></a></p>

# Haklit PC

App de escritorio gratuita, hecha con Electron, para grabar tu pantalla con webcam y micrófono. Probada en Windows; el código también contempla Mac.

## Funciones

**Qué puedes grabar**
- La pantalla completa o una ventana específica.
- **Solo una zona de la pantalla**: libre, horizontal (16:9), vertical (9:16, para TikTok, Reels y Estados) o cuadrada (1:1). Se marca en la miniatura y con un recuadro sobre la pantalla (verde; rojo al grabar) que no sale en el video.

**Imagen y sonido**
- Webcam en círculo, eligiendo cámara, tamaño y esquina.
- Micrófono y, en Windows al grabar la pantalla, audio del sistema.
- Vista previa en vivo antes de grabar.
- Calidad 1080p, 720p o 480p.

**Mientras grabas**
- Cuenta regresiva de 3 segundos (opcional).
- Barra flotante con cronómetro, pausar y detener.
- Atajos: **Ctrl+Alt+R** graba o detiene y **Ctrl+Alt+P** pausa o reanuda (en Mac, Cmd+Option).

**Al terminar**
- Guarda en `.mp4` (con barra de progreso) o en `.webm` (guardado rápido).
- **Enviar por WhatsApp**: crea un MP4 liviano (apunta a menos de 16 MB), lo copia al portapapeles para pegarlo con Ctrl+V y permite arrastrarlo al chat.

> Las pestañas del navegador no se pueden elegir por separado: arrastra la pestaña fuera para que sea una ventana.

## Instalar en Windows

1. Entra en [Releases](https://github.com/SoyOmarDolores/haklit/releases/latest) y descarga el instalador `.exe`.
2. Ejecútalo.

> **Aviso:** el instalador no tiene firma digital. Windows puede mostrar una advertencia de "editor desconocido" y, si tienes activado **Smart App Control**, bloquearlo. En ese caso puedes ejecutar Haklit desde el código fuente, como se explica abajo. No recomendamos desactivar protecciones de tu equipo solo para instalarlo.

## Requisitos para ejecutar desde el código

- Node.js 18 o superior instalado (https://nodejs.org)

## Instalación y ejecución (modo desarrollo)

Abre una terminal dentro de la carpeta del proyecto y ejecuta:

```bash
npm install
npm start
```

Se abrirá la ventana de Haklit PC.

## Actualizaciones

Desde la versión 1.2.0, cuando hay una versión nueva aparece el botón **Actualizar**, que la descarga e instala.

## Cómo se usa

1. En la pestaña **Pantalla**, elige la pantalla, una ventana o una zona.
2. En **Video** y **Audio**, ajusta la webcam, la calidad y el sonido.
3. Pulsa **● Grabar**. La ventana se oculta y aparece la barra flotante, que puedes arrastrar.
4. Pulsa detener y elige **Guardar** o **Enviar por WhatsApp**.

El video se escribe en disco mientras grabas, en la carpeta de datos de la app (`%APPDATA%\haklit-pc\grabaciones` en Windows, archivo `.parcial.webm`). Si cierras sin guardar, se queda ahí. Los videos preparados para WhatsApp son temporales y se borran al abrir la app si tienen más de un día.

> La barra flotante y el recuadro no salen en tu grabación (usan protección de contenido del sistema). Requiere Windows 10 versión 2004 o superior; en versiones anteriores podrían verse en el video.

## Generar un instalador (.exe / .dmg)

Si quieres un instalador para no depender de la terminal cada vez:

```bash
npm install
npm run dist
```

Esto genera el instalador en la carpeta `dist/` (usa `electron-builder`, detecta automáticamente tu sistema operativo).

## Permisos en Mac

macOS pedirá permiso de "Grabación de pantalla" y "Cámara" la primera vez. Si no aparece el diálogo, ve a **Preferencias del Sistema → Privacidad y Seguridad** y actívalos manualmente para la app, luego reinícala.

## Estructura del proyecto

- `main.js`: proceso principal (ventanas, fuentes de captura, guardado, conversión y envío)
- `index.html` / `renderer.js`: interfaz y lógica de grabación (canvas + MediaRecorder)
- `toolbar.html` / `toolbar-renderer.js`: barra flotante
- `region.html` / `region-renderer.js`: selección de la zona con el mouse
- `frame.html` / `frame-renderer.js`: recuadro sobre la zona que se graba
- `preload*.js`: puentes seguros de cada ventana

## Notas

- La app graba en `.webm` y al guardar lo convierte a `.mp4` (H.264 + AAC) con `ffmpeg`, incluido mediante el paquete `ffmpeg-static` (licencia GPL-3.0). La conversión tarda más cuanto más largo es el video.
- Puedes cambiar el ícono de la app reemplazando `assets/icon.png` (recomendado 512x512).

## Autor

Creado por **Omar Dolores** · [@SoyOmarDolores](https://github.com/SoyOmarDolores)

## Licencia

El código de Haklit se publica bajo licencia [MIT](LICENSE). El nombre, el logo y la marca Haklit (`Branding/` y `assets/`) y la foto de Omar Dolores (`assets/autor.webp`) no están cubiertos por esa licencia: todos los derechos reservados.

La app incluye FFmpeg, con licencia GPL v3. Consulta [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
