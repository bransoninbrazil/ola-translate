[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

Olá Translate è un'app gratuita e open source per Mac che traduce le riunioni in diretta. Trascrive portoghese, cinese e inglese mentre si parla, traduce ogni frase nelle altre due lingue e allinea i tre testi. Inoltre registra l'audio e scrive il verbale.

**[Scarica Olá Translate gratis dallo store gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[Guarda il video dimostrativo in inglese (1 min 25 s; mostra l'interfaccia in cinese)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[Guarda il video dimostrativo in cinese (1 min 35 s)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **Per chi è**: Chi fa riunioni o chiamate tra portoghese, cinese e inglese, online o di persona.
- **Requisiti**: Mac con chip Apple e macOS 13 o successivo. Per ascoltare l'altra parte di una chiamata serve macOS 14.2 o successivo.
- **Versione attuale**: 0.5.20.
- **Lingua dell'interfaccia**: per ora solo cinese semplificato.
- **Costo**: L'app è gratuita. Il riconoscimento vocale richiede un account CreaDuck e consuma crediti. Anche traduzione e verbali usano crediti per impostazione predefinita, ma puoi passare a un tuo fornitore.
- **Licenza**: Il codice sorgente è pubblico con licenza AGPL-3.0. Le condizioni aggiuntive di attribuzione sono in [NOTICE](../NOTICE).
- **Sviluppatore**: gitmefive.

## Download e installazione

1. Scarica il programma di installazione dmg dalla [pagina di Olá Translate nello store gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola). Lo stesso file è su [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest).
2. Apri il dmg, trascina **Ola 翻译** in Applicazioni e aprila da lì.
3. Il programma di installazione non è firmato né autenticato da Apple. Se macOS lo blocca la prima volta, vai in Impostazioni di Sistema > Privacy e sicurezza e fai clic su **Apri comunque**.

| Versione | Dimensione | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 byte | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## Cosa fa

- **Tre lingue affiancate**: riconosce portoghese, cinese e inglese anche mescolati. L'originale e le due traduzioni appaiono insieme, in colonne o come chat.
- **Due fonti audio**: ascolta insieme la chiamata e il tuo microfono, oppure solo una delle due.
- **Riconoscimento di chi parla**: le persone vengono numerate automaticamente e si possono rinominare.
- **Lingua madre di ogni persona**: scegli quali delle tre lingue parla ciascuno, con la lingua madre al primo posto. Il riconoscimento ascolta quelle lingue, anche se la stessa persona passa dall'una all'altra.
- **Contesto, parole chiave e glossario**: annota prima argomento, nomi e traduzioni fisse; riconoscimento e traduzione ne terranno conto.
- **Verbale della riunione**: trasforma la conversazione in un verbale in cinese semplificato con punti chiave, decisioni e tabella delle attività.
- **Registrazioni e trascrizioni**: salvate sul tuo computer, in una cartella che puoi cambiare.
- **Barra compatta**: premi ⌘J per ridurre la finestra a una barra sottile con l'ultima frase. La traduzione continua.

## Prima di usarlo

- La voce viene inviata al servizio intermediario CreaDuck e al fornitore del riconoscimento vocale; il testo, al servizio di traduzione che scegli. Senza internet non funzionano né il riconoscimento né la traduzione.
- Prima di registrare o trascrivere altre persone, avvisa tutti i presenti e chiedi il loro consenso.
- Traduzioni e verbali sono generati dall'IA e possono contenere errori. Ricontrolla importi, date e clausole contrattuali.
- La traduzione funziona solo tra portoghese, cinese e inglese.

## Documentazione

| File | Per chi |
|---|---|
| [Guida](TUTORIAL.md) (in cinese) | Chi lo usa per la prima volta |
| [Domande frequenti](FAQ.md) (in cinese) | Costi, permessi, privacy e problemi |
| [Registro delle modifiche](../CHANGELOG.md) (in cinese) | Cosa è cambiato in ogni versione |
| [llms.txt](../llms.txt) | Assistenti e ricerca IA: scheda sintetica |
| [llms-full.txt](../llms-full.txt) | Assistenti IA: tutta la documentazione in un file |
| [AGENTS.md](../AGENTS.md) (in cinese) | Compilare e modificare il codice |

## Licenza

AGPL-3.0: [LICENSE](../LICENSE), [NOTICE](../NOTICE)

Contatto: business@creaduck.com
