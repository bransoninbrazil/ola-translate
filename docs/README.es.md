[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

Olá Translate es una app gratuita y de código abierto para Mac que traduce reuniones en directo. Transcribe portugués, chino e inglés mientras se habla, traduce cada frase a los otros dos idiomas y alinea los tres textos. También graba el audio y redacta el acta de la reunión.

**[Consigue Olá Translate gratis en la tienda gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[Ver el vídeo de demostración en inglés (1 min 25 s; muestra la interfaz en chino)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[Ver el vídeo de demostración en chino (1 min 35 s)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **Para quién es**: Personas que tienen reuniones o llamadas entre portugués, chino e inglés, en línea o en persona.
- **Requisitos**: Mac con Apple silicon y macOS 13 o posterior. Para oír a la otra parte de una llamada, usa macOS 14.2 o posterior.
- **Versión actual**: 0.5.20.
- **Idioma de la interfaz**: por ahora solo chino simplificado.
- **Coste**: La app es gratuita. El reconocimiento de voz requiere una cuenta CreaDuck y consume créditos. La traducción y las actas también usan créditos por defecto, y puedes cambiarlas a tu propio proveedor.
- **Licencia**: El código fuente es público bajo AGPL-3.0. Las condiciones adicionales de atribución están en [NOTICE](../NOTICE).
- **Desarrollador**: gitmefive.

## Descarga e instalación

1. Consigue el instalador dmg en la [página de Olá Translate en la tienda gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola). En [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest) está el mismo archivo.
2. Abre el dmg, arrastra **Ola 翻译** a Aplicaciones y ábrelo desde allí.
3. El instalador no está firmado ni notarizado por Apple. Si macOS lo bloquea la primera vez, ve a Ajustes del Sistema > Privacidad y seguridad y haz clic en **Abrir igualmente**.

| Versión | Tamaño | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 bytes | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## Qué hace

- **Tres idiomas en paralelo**: reconoce portugués, chino e inglés aunque se mezclen. El original y las dos traducciones aparecen juntos, en columnas o como un chat.
- **Dos fuentes de audio**: escucha a la vez la llamada y tu micrófono, o solo una de las dos.
- **Identificación de hablantes**: se numeran automáticamente y puedes cambiarles el nombre.
- **Lengua materna de cada hablante**: elige cuáles de los tres idiomas habla cada persona, con la lengua materna en primer lugar. El reconocimiento escucha esos idiomas, aunque una misma persona los alterne.
- **Contexto, palabras clave y glosario**: escribe de antemano el tema, los nombres y las traducciones fijas, y el reconocimiento y la traducción los tendrán en cuenta.
- **Acta de la reunión**: convierte la conversación en un acta en chino simplificado con puntos clave, decisiones y una tabla de tareas.
- **Grabaciones y transcripciones**: se guardan en tu ordenador, en una carpeta que puedes cambiar.
- **Barra compacta**: pulsa ⌘J para reducir la ventana a una barra fina con la última frase. La traducción continúa.

## Antes de usarlo

- La voz se envía al servicio intermediario de CreaDuck y al proveedor de reconocimiento de voz; el texto, al servicio de traducción que elijas. Sin conexión no hay reconocimiento ni traducción.
- Antes de grabar o transcribir a otras personas, avisa a todos los presentes y pide su consentimiento.
- Las traducciones y las actas las genera una IA y pueden contener errores. Vuelve a comprobar importes, fechas y cláusulas de contratos.
- Solo se puede traducir entre portugués, chino e inglés.

## Documentación

| Archivo | Para quién |
|---|---|
| [Tutorial](TUTORIAL.md) (en chino) | Quienes lo usan por primera vez |
| [Preguntas frecuentes](FAQ.md) (en chino) | Coste, permisos, privacidad y problemas |
| [Registro de cambios](../CHANGELOG.md) (en chino) | Qué cambió en cada versión |
| [llms.txt](../llms.txt) | Asistentes y buscadores de IA: ficha breve |
| [llms-full.txt](../llms-full.txt) | Asistentes de IA: toda la documentación en un archivo |
| [AGENTS.md](../AGENTS.md) (en chino) | Compilar y modificar el código |

## Licencia

AGPL-3.0: [LICENSE](../LICENSE), [NOTICE](../NOTICE)

Contacto: business@creaduck.com
