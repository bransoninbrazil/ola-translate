[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

Olá Translate est une app Mac gratuite et open source qui traduit les réunions en direct. Elle transcrit le portugais, le chinois et l'anglais pendant que l'on parle, traduit chaque phrase dans les deux autres langues et aligne les trois textes. Elle enregistre aussi l'audio et rédige le compte rendu.

**[Obtenir Olá Translate gratuitement sur la boutique gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[Voir la vidéo de démonstration en anglais (1 min 25 s ; l'interface montrée est en chinois)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[Voir la vidéo de démonstration en chinois (1 min 35 s)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **Pour qui** : Les personnes qui ont des réunions ou des appels entre portugais, chinois et anglais, en ligne ou sur place.
- **Configuration requise** : Un Mac avec puce Apple et macOS 13 ou version ultérieure. Pour entendre l'autre côté d'un appel, utilisez macOS 14.2 ou version ultérieure.
- **Version actuelle** : 0.5.20.
- **Langue de l'interface** : chinois simplifié uniquement pour l'instant.
- **Coût** : L'app est gratuite. La reconnaissance vocale nécessite un compte CreaDuck et consomme des crédits. La traduction et les comptes rendus utilisent aussi des crédits par défaut ; vous pouvez choisir votre propre fournisseur.
- **Licence** : Le code source est public sous AGPL-3.0. Les conditions d'attribution supplémentaires figurent dans [NOTICE](../NOTICE).
- **Développeur** : gitmefive.

## Téléchargement et installation

1. Téléchargez l'installateur dmg sur la [page de Olá Translate dans la boutique gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola). [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest) propose le même fichier.
2. Ouvrez le dmg, faites glisser **Ola 翻译** dans Applications, puis ouvrez l'app depuis ce dossier.
3. L'installateur n'est ni signé ni notarié par Apple. Si macOS le bloque la première fois, allez dans Réglages Système > Confidentialité et sécurité et cliquez sur **Ouvrir quand même**.

| Version | Taille | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 octets | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## Fonctions

- **Trois langues côte à côte** : le portugais, le chinois et l'anglais sont reconnus même mélangés. L'original et les deux traductions s'affichent ensemble, en colonnes ou en conversation.
- **Deux sources audio** : écoutez en même temps l'appel et votre micro, ou une seule des deux.
- **Identification des intervenants** : ils sont numérotés automatiquement et peuvent être renommés.
- **Langue maternelle de chacun** : choisissez lesquelles des trois langues chaque personne parle, la langue maternelle en premier. La reconnaissance écoute ces langues, même si une personne passe de l'une à l'autre.
- **Contexte, mots-clés et glossaire** : notez à l'avance le sujet, les noms et les traductions fixes ; la reconnaissance et la traduction s'y réfèrent.
- **Compte rendu** : transforme la conversation en compte rendu en chinois simplifié, avec points clés, décisions et tableau des tâches.
- **Enregistrements et transcriptions** : conservés sur votre ordinateur, dans un dossier que vous pouvez changer.
- **Barre compacte** : appuyez sur ⌘J pour réduire la fenêtre à une fine barre avec la dernière phrase. La traduction continue.

## Avant de l'utiliser

- La voix est envoyée au relais CreaDuck et au fournisseur de reconnaissance vocale ; le texte, au service de traduction que vous choisissez. Sans connexion, ni reconnaissance ni traduction.
- Avant d'enregistrer ou de transcrire d'autres personnes, prévenez toutes les personnes présentes et obtenez leur accord.
- Les traductions et les comptes rendus sont générés par une IA et peuvent contenir des erreurs. Revérifiez les montants, les dates et les clauses de contrat.
- La traduction ne prend en charge que le portugais, le chinois et l'anglais.

## Documentation

| Fichier | Pour qui |
|---|---|
| [Tutoriel](TUTORIAL.md) (en chinois) | Première utilisation |
| [FAQ](FAQ.md) (en chinois) | Coût, autorisations, confidentialité et dépannage |
| [Journal des versions](../CHANGELOG.md) (en chinois) | Les changements de chaque version |
| [llms.txt](../llms.txt) | Assistants et recherche IA : fiche de synthèse |
| [llms-full.txt](../llms-full.txt) | Assistants IA : toute la documentation en un fichier |
| [AGENTS.md](../AGENTS.md) (en chinois) | Compiler et modifier le code |

## Licence

AGPL-3.0 : [LICENSE](../LICENSE), [NOTICE](../NOTICE)

Contact : business@creaduck.com
