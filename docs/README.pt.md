[English](../README.md) | [简体中文](README.zh-Hans.md) | [繁體中文](README.zh-Hant.md) | [Español](README.es.md) | [Português](README.pt.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Italiano](README.it.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

# Olá Translate (Olá 翻译)

O Olá Translate é um app gratuito e de código aberto para Mac que traduz reuniões ao vivo. Ele transcreve português, chinês e inglês enquanto as pessoas falam, traduz cada frase para os outros dois idiomas e alinha os três textos. Também grava o áudio e escreve a ata da reunião.

**[Baixe Olá Translate de graça na loja gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola)**

[Assista ao vídeo de demonstração em inglês (1 min 25 s; mostra a interface em chinês)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-en.mp4)

[Assista ao vídeo de demonstração em chinês (1 min 35 s)](https://github.com/bransoninbrazil/ola-translate/releases/download/v0.5.20/Ola-demo-zh.mp4)

- **Para quem é**: Quem faz reuniões ou ligações entre português, chinês e inglês, online ou presencialmente.
- **Requisitos**: Mac com Apple silicon e macOS 13 ou posterior. Para ouvir o outro lado de uma ligação, use o macOS 14.2 ou posterior.
- **Versão atual**: 0.5.20.
- **Idioma da interface**: por enquanto, só chinês simplificado.
- **Custo**: O app é gratuito. O reconhecimento de fala exige uma conta CreaDuck e consome créditos. A tradução e as atas também usam créditos por padrão, e você pode trocar para o seu próprio provedor.
- **Licença**: O código-fonte é público sob a AGPL-3.0. Os termos adicionais de atribuição estão em [NOTICE](../NOTICE).
- **Desenvolvedor**: gitmefive.

## Download e instalação

1. Baixe o instalador dmg na [página de Olá Translate na loja gitmefive](https://store.creaduck.com/app/?id=com.creaduck.ola). O mesmo arquivo está em [GitHub Releases](https://github.com/bransoninbrazil/ola-translate/releases/latest).
2. Abra o dmg, arraste **Ola 翻译** para Aplicativos e abra a partir de lá.
3. O instalador não é assinado nem autenticado pela Apple. Se o macOS bloquear na primeira vez, vá em Ajustes do Sistema > Privacidade e Segurança e clique em **Abrir Mesmo Assim**.

| Versão | Tamanho | SHA-256 |
|---|---|---|
| 0.5.20 | 131,981,433 bytes | `4b96d931e51c7496850b4d1b78b448e77752bd2ab6d717a885fa5a01f4759e2d` |

## O que faz

- **Três idiomas lado a lado**: reconhece português, chinês e inglês mesmo misturados. O original e as duas traduções aparecem juntos, em colunas ou como conversa.
- **Duas fontes de áudio**: ouça ao mesmo tempo a ligação e o seu microfone, ou só uma delas.
- **Identificação de quem fala**: os participantes são numerados automaticamente e podem ser renomeados.
- **Língua materna de cada pessoa**: escolha quais dos três idiomas cada um fala, com a língua materna em primeiro lugar. O reconhecimento escuta esses idiomas, mesmo quando a mesma pessoa alterna entre eles.
- **Contexto, palavras-chave e glossário**: escreva antes o tema, os nomes e as traduções fixas, e o reconhecimento e a tradução vão usá-los como referência.
- **Ata da reunião**: transforma a conversa em uma ata em chinês simplificado, com pontos principais, decisões e uma tabela de tarefas.
- **Gravações e transcrições**: ficam salvas no seu computador, em uma pasta que você pode mudar.
- **Barra compacta**: pressione ⌘J para reduzir a janela a uma barra fina só com a última frase. A tradução continua.

## Antes de usar

- A fala é enviada ao serviço intermediário da CreaDuck e ao provedor de reconhecimento de fala; o texto, ao serviço de tradução que você escolher. Sem internet não há reconhecimento nem tradução.
- Antes de gravar ou transcrever outras pessoas, avise todos os presentes e peça o consentimento.
- As traduções e as atas são geradas por IA e podem conter erros. Confira de novo valores, datas e cláusulas de contrato.
- A tradução funciona apenas entre português, chinês e inglês.

## Documentação

| Arquivo | Para quem |
|---|---|
| [Tutorial](TUTORIAL.md) (em chinês) | Quem usa pela primeira vez |
| [Perguntas frequentes](FAQ.md) (em chinês) | Custo, permissões, privacidade e problemas |
| [Histórico de versões](../CHANGELOG.md) (em chinês) | O que mudou em cada versão |
| [llms.txt](../llms.txt) | Assistentes e buscas de IA: ficha resumida |
| [llms-full.txt](../llms-full.txt) | Assistentes de IA: toda a documentação em um arquivo |
| [AGENTS.md](../AGENTS.md) (em chinês) | Compilar e modificar o código |

## Licença

AGPL-3.0: [LICENSE](../LICENSE), [NOTICE](../NOTICE)

Contato: business@creaduck.com
