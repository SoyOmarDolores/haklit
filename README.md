<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Branding/svg/logo-fondo-oscuro.svg">
    <img src="Branding/svg/logo-fondo-claro.svg" alt="Haklit" width="360">
  </picture>
</p>

<p align="center">Graba tu pantalla con webcam y micrófono.</p>

<p align="center"><a href="https://github.com/SoyOmarDolores/haklit/releases/latest"><strong>⬇ Descargar para Windows</strong></a></p>

# Haklit PC

App de escritorio hecha con Electron para grabar pantalla, con webcam superpuesta (círculo), micrófono opcional, pausar/reanudar, y una **barra de controles flotante** (estilo Camtasia) que aparece sobre cualquier programa mientras grabas. Funciona en Windows y Mac.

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

Se abrirá la ventana de Haklit PC. Selecciona la pantalla o ventana que quieres grabar, activa webcam/micrófono si quieres, y presiona **Grabar**.

Al empezar a grabar, la ventana principal se oculta automáticamente y aparece una **barra flotante** en la parte superior de la pantalla con:
- Cronómetro en vivo
- Botón de pausar/reanudar
- Botón de detener (rojo)

Puedes arrastrar la barra tomándola de cualquier parte que no sean los botones. Al presionar "Detener", la ventana principal vuelve a aparecer y se abre el diálogo para guardar el video en `.mp4` (o en `.webm`, sin convertir). El video se va escribiendo mientras grabas en la carpeta de datos de la app (`%APPDATA%\haklit-pc\grabaciones` en Windows, archivo `.parcial.webm`); si cancelas el diálogo, se queda ahí.

> Nota: la barra flotante está configurada para no aparecer dentro de tu propia grabación (usa protección de contenido a nivel de sistema). Esto requiere Windows 10 versión 2004 o superior; en versiones más antiguas de Windows es posible que la barra sí quede visible en el video.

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

- `main.js` — proceso principal de Electron: ventana principal, barra flotante, selección de fuentes, guardado de archivo
- `preload.js` — puente seguro de la ventana principal
- `preload-toolbar.js` — puente seguro de la barra flotante
- `index.html` / `renderer.js` — interfaz y lógica de grabación (captura de pantalla + composición de webcam en canvas + MediaRecorder)
- `toolbar.html` / `toolbar-renderer.js` — interfaz y lógica de la barra flotante

## Notas

- La app graba en `.webm` y al guardar lo convierte a `.mp4` (H.264 + AAC) con `ffmpeg`, incluido mediante el paquete `ffmpeg-static` (licencia GPL-3.0). La conversión tarda más cuanto más largo es el video.
- Puedes cambiar el ícono de la app reemplazando `assets/icon.png` (recomendado 512x512).

## Autor

Creado por **Omar Dolores** · [@SoyOmarDolores](https://github.com/SoyOmarDolores)

## Licencia

El código de Haklit se publica bajo licencia [MIT](LICENSE). El nombre, el logo y la marca Haklit (`Branding/` y `assets/`) y la foto de Omar Dolores (`assets/autor.webp`) no están cubiertos por esa licencia: todos los derechos reservados.

La app incluye FFmpeg, con licencia GPL v3. Consulta [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Atajos y opciones

- **Ctrl+Alt+R**: grabar o detener (en Mac, Cmd+Option+R). **Ctrl+Alt+P**: pausar o reanudar.
- En la pestaña **Pantalla**, al elegir una forma (horizontal, vertical o cuadrado) se marca en la miniatura lo que se grabará, y **Dibujar la zona con el mouse** permite ajustarla. En la pantalla se ve un recuadro verde sobre la zona (rojo al grabar) que no sale en el video.
- En la pestaña **Video** hay vista previa en vivo, cuenta regresiva y opciones de webcam (cámara, tamaño y esquina).
- Al terminar puedes **Guardar** o **Enviar por WhatsApp**: se crea un MP4 liviano (apunta a menos de 16 MB), se copia al portapapeles y se puede arrastrar al chat. Los temporales se borran pasado un día.
- Las pestañas del navegador no se pueden elegir por separado: arrastra la pestaña fuera para que sea una ventana.
