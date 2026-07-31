<div align="center">

# 🎧 DJiDJi — Bot de Música para Discord

Português (este arquivo) · **[🇺🇸 Read in English](README.md)**

![Node](https://img.shields.io/badge/node-22%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)
![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

Um bot de música para Discord, auto-hospedado, escrito em TypeScript. Ele
entra em um canal de voz, toca áudio de vídeos do YouTube, playlists ou
buscas por texto, mantém uma fila totalmente independente por servidor, e
permite que usuários salvem playlists pessoais persistidas em um banco
SQLite local.

</div>

## Sumário

- [Funcionalidades](#funcionalidades)
- [Como funciona](#como-funciona)
- [Stack técnica e por quê](#stack-t%C3%A9cnica-e-por-qu%C3%AA)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Pré-requisitos](#pr%C3%A9-requisitos)
- [Criando a aplicação no Discord](#criando-a-aplica%C3%A7%C3%A3o-no-discord)
- [Configuração](#configura%C3%A7%C3%A3o)
- [Rodando localmente](#rodando-localmente)
- [Rodando com Docker](#rodando-com-docker)
- [Painel de controle](#painel-de-controle)
- [Restringindo comandos a um canal](#restringindo-comandos-a-um-canal)
- [Comandos disponíveis](#comandos-dispon%C3%ADveis)
- [Scripts de desenvolvimento](#scripts-de-desenvolvimento)
- [Estratégia de testes](#estrat%C3%A9gia-de-testes)
- [Notas de concorrência e estabilidade](#notas-de-concorr%C3%AAncia-e-estabilidade)
- [Limitações](#limita%C3%A7%C3%B5es)
- [Próximos passos possíveis](#pr%C3%B3ximos-passos-poss%C3%ADveis)
- [Licença](#licen%C3%A7a)

## Funcionalidades

- Só slash commands (nada de comandos com prefixo antigo).
- Estado de reprodução independente por servidor: canal de voz, canal de
  texto, faixa atual, fila, pausa, modo de loop e conexão de voz nunca
  vazam entre servidores.
- `/djplay` aceita um link de vídeo do YouTube, um link de playlist do
  YouTube, ou texto livre (que dispara uma busca no YouTube com um menu de
  seleção).
- Gerenciamento de fila: tocar em seguida, inserir em uma posição, pular,
  pular para, remover, mover, embaralhar, limpar, loop (desligado/faixa/
  fila), pausar/retomar, parar, desconectar.
- Playlists pessoais salvas em SQLite: criar, apagar, listar, mostrar,
  adicionar, remover, renomear, tocar, embaralhar, limpar — cada playlist
  tem um dono, e só o dono pode modificá-la ou apagá-la.
- Uma única mensagem de **painel de controle**, sempre atualizada, por
  servidor (veja [Painel de controle](#painel-de-controle)), em vez de
  encher o chat de mensagens.
- Volume padrão de reprodução sensato (veja `DEFAULT_VOLUME`), pra primeira
  música que alguém ouvir não vir um susto.
- Nenhum áudio é gravado em disco — o áudio do YouTube é transmitido em
  memória pelo `yt-dlp` e `ffmpeg` direto pra conexão de voz do Discord.
- Desconecta sozinho depois de um período configurável sozinho em um canal,
  e depois de um período configurável com a fila vazia.
- Logging estruturado, tratamento global de erros, e isolamento de erro por
  faixa — um vídeo que não toca é pulado com uma mensagem em vez de
  derrubar o bot.

## Como funciona

```mermaid
flowchart LR
    U["🧑 Usuário\n/djplay <link ou busca>"] --> H[Interaction handler]
    H --> R["Resolve a(s) faixa(s)\nyt-dlp"]
    R --> Q["GuildQueue\n(por servidor, em memória)"]
    Q --> P["GuildPlayer\n@discordjs/voice"]
    P --> F["ffmpeg transcode"]
    F --> VC["🔊 Canal de voz do Discord"]
    P --> D["🎛️ Painel de controle\n(apaga e reenvia)"]
    PL[("SQLite\nplaylists.db")] <-->|"/playlist ..."| H
```

Nada toca o disco pro áudio em si — é resolvido e transcodificado em
memória, faixa por faixa. A única coisa que persiste é o banco de
playlists.

## Stack técnica e por quê

| Área                         | Escolha                                                              | Por quê                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linguagem / runtime          | TypeScript no Node.js 22 (LTS atual)                                 | Segurança de tipos numa superfície de comandos razoavelmente grande; Node 22 é a linha LTS ativa.                                                 |
| API do Discord               | `discord.js` v14                                                     | A biblioteca padrão e ativamente mantida do Discord pra Node.                                                                                     |
| Voz                          | `@discordjs/voice`                                                   | Biblioteca oficial complementar pra entrar em canais e tocar recursos de áudio.                                                                   |
| Resolução do YouTube e áudio | `yt-dlp` (via o wrapper npm `youtube-dl-exec`) + `ffmpeg` do sistema | Veja "Por que yt-dlp" abaixo.                                                                                                                     |
| Banco de dados               | SQLite via `better-sqlite3`                                          | Zero serviços externos pra rodar um bot auto-hospedado; API síncrona deixa o código de playlist simples; fácil de fazer backup (é um arquivo só). |
| Validação                    | `zod`                                                                | Valida toda variável de ambiente na inicialização, com mensagens de erro claras.                                                                  |
| Logging                      | `pino` (+ `pino-pretty` em desenvolvimento)                          | Logging JSON estruturado e rápido em produção, saída legível durante o desenvolvimento.                                                           |
| Lint/format                  | ESLint (flat config, typescript-eslint) + Prettier                   | Combo padrão e ativamente mantido pra projetos TS.                                                                                                |
| Testes                       | Vitest                                                               | Suporte nativo rápido a ESM/TS, API compatível com Jest.                                                                                          |

### Por que yt-dlp em vez de uma lib pura em JS

Bibliotecas que reimplementam a lógica de player/cifra do YouTube em
JavaScript puro (`ytdl-core` e seus forks, `play-dl`, etc.) tendem a quebrar
toda vez que o YouTube lança uma atualização no player, e historicamente
várias delas passaram por longos períodos sem correções. `yt-dlp` é um fork
muito ativamente mantido do `youtube-dl` (lançamentos frequentes, grande
base de contribuidores) que geralmente é o projeto mais rápido a se adaptar
quando o YouTube muda alguma coisa. Em vez de depender dele como um pacote
de sistema que o bot precisa assumir que existe, usamos o wrapper npm
`youtube-dl-exec`, que também é ativamente mantido e — na versão fixada no
`package.json` — baixa o binário real do `yt-dlp` (não o `youtube-dl`
antigo) direto dos releases do GitHub do `yt-dlp` durante o `npm install`.
Isso mantém pequena a superfície de "uma lib pra resolver/buscar/transmitir
YouTube" enquanto acompanha correções do projeto original rapidamente.

O `ffmpeg` é usado só pra transcodificar o que o `yt-dlp` produz em PCM cru
pro `@discordjs/voice`; ele precisa estar instalado no host (veja
Pré-requisitos) em vez de vir embutido via download no postinstall, porque
downloads de binário em postinstall são uma das fontes mais comuns de
instalações quebradas atrás de proxy corporativo, em CI, ou em imagens
Docker mínimas.

### Risco de compatibilidade conhecido

O YouTube pode mudar coisas a qualquer momento de formas que quebram a
extração de áudio (o `yt-dlp` geralmente se atualiza em dias, às vezes
horas, mas não é instantâneo). Quando isso acontece, `/djplay` falha pros
vídeos afetados com uma mensagem de erro clara em vez de derrubar o bot;
manter o `yt-dlp` atualizado (`npx youtube-dl-exec update`, ou reinstalar a
dependência `youtube-dl-exec`) costuma resolver. Vídeos com restrição de
idade, bloqueados por região, privados, exclusivos pra membros, e lives
também podem falhar ao resolver — isso é esperado e o bot não tenta
contornar (veja [Limitações](#limita%C3%A7%C3%B5es) abaixo).

## Estrutura do projeto

<details>
<summary>Clique pra ver a estrutura completa de pastas</summary>

```
src/
  commands/
    music/            Um arquivo por slash command de música
    playlist/          O comando /playlist (subcomandos)
    command.ts         Interface Command compartilhada
  discord/
    client.ts               Construção do client discord.js (intents)
    command-loader.ts       Registro estático de todos os comandos
    interaction-handler.ts  Roteia slash commands / botões / menus de seleção
    button-handler.ts       Paginação da fila + botões de controle de reprodução
    select-handler.ts       Menu de seleção de resultados de busca
    voice-guard.ts          Checagens de permissão de canal de voz compartilhadas
    voice-state-handler.ts  Detecção de canal vazio, rastreio de movimentação manual
    components.ts           Botões/menus dos embeds + view de paginação da fila + painel de controle
    embeds.ts                Construtores de embed
    context.ts               Conecta os serviços que cada comando precisa
    enqueue-helper.ts        Lógica compartilhada de "adicionar faixa resolvida na fila"
    search-selection.ts      Registro de seleções pendentes de busca do /djplay
  music/
    queue-manager.ts   Fila pura por servidor, sem dependências (testada)
    guild-player.ts     Dono da conexão de voz + player de áudio + fila + painel de um servidor
    voice-connection.ts Entra em canais de voz, trata reconexão
    audio-source.ts     Orquestração dos processos yt-dlp/ffmpeg, metadados do YouTube
    search-service.ts   Camada fina de serviço sobre audio-source.ts
  playlists/
    playlist-service.ts     Regras de negócio de dono/limites/duplicidade (testada)
    playlist-repository.ts  Acesso a dados SQLite
  database/
    database.ts               Abre o banco, roda as migrations
    migrations/migrations.ts  Migrations SQL embutidas
  config/
    environment.ts   Valida todas as variáveis de ambiente na inicialização (zod)
  shared/
    errors/    Hierarquia de AppError (erro pro usuário vs. inesperado)
    logger/    logger pino
    utils/     helpers de formatação, sanitização, mutex, paginação, timeout
  index.ts     Ponto de entrada
scripts/
  register-commands.ts   Registra/atualiza os slash commands no Discord
tests/          Testes unitários Vitest
```

</details>

## Pré-requisitos

- **Node.js 22** (veja `.nvmrc`). Qualquer LTS atual do Node 20+ funciona;
  22 é o alvo deste projeto.
- **ffmpeg** instalado e disponível no `PATH` (ou aponte `FFMPEG_PATH` pra
  um binário).
  - Debian/Ubuntu: `sudo apt-get install ffmpeg`
  - macOS (Homebrew): `brew install ffmpeg`
  - Windows: instale em <https://ffmpeg.org/download.html> e adicione ao
    `PATH`.
- **Python 3** disponível no `PATH` — o `yt-dlp` (baixado automaticamente,
  veja abaixo) precisa dele em algumas plataformas.
- Uma aplicação Discord + token de bot (instruções abaixo).

Você **não** precisa instalar o `yt-dlp` você mesmo: a dependência npm
`youtube-dl-exec` baixa um binário `yt-dlp` compatível pra dentro de
`node_modules/` automaticamente durante o `npm install`. Se seu ambiente
bloquear esse download (instalação offline, proxy corporativo restritivo,
CI travado), defina `YOUTUBE_DL_SKIP_DOWNLOAD=1` antes de instalar e
instale o `yt-dlp` você mesmo, apontando `YTDLP_PATH` no `.env` pra ele.

> Se preferir pular tudo isso, vá direto pra
> [Rodando com Docker](#rodando-com-docker) — a imagem já vem com tudo
> (`ffmpeg`, Python, toolchain C++ pras dependências nativas).

## Criando a aplicação no Discord

1. Vá no
   [Discord Developer Portal](https://discord.com/developers/applications)
   e clique em **New Application**.
2. Em **Bot**, clique em **Reset Token** (ou **Add Bot** se for uma
   aplicação nova) e copie o token — esse é seu `DISCORD_TOKEN`. Mantenha
   secreto; quem tiver o token controla seu bot.
3. Ainda em **Bot**, você **não** precisa habilitar nenhuma intent
   privilegiada (Presence, Server Members, Message Content) — este bot só
   usa as intents não privilegiadas `GUILDS` e `GUILD_VOICE_STATES`.
4. Em **General Information**, copie o **Application ID** — esse é seu
   `DISCORD_CLIENT_ID`.
5. Em **OAuth2 → URL Generator**:
   - Scopes: `bot` e `applications.commands`.
   - Permissões do bot: `View Channels`, `Send Messages`, `Embed Links`,
     `Read Message History`, `Connect`, `Speak`, `Use Voice Activity`.
   - Copie a URL gerada, abra no navegador, e convide o bot pro seu
     servidor.

## Configuração

Copie `.env.example` pra `.env` e preencha pelo menos `DISCORD_TOKEN` e
`DISCORD_CLIENT_ID`:

```
cp .env.example .env
```

Toda variável é validada na inicialização (`src/config/environment.ts`); o
bot recusa iniciar e imprime um erro claro se algo obrigatório estiver
faltando ou com tipo errado. Veja `.env.example` pra lista completa com
descrições — cobre limites de playlist/fila, timeouts de auto-desconexão,
comportamento de busca, e logging. Duas que vale destacar:

- `MUSIC_CHANNEL_NAME` — se definido, todo slash command só funciona no
  canal de texto com esse nome exato (sem diferenciar maiúsculas/
  minúsculas) em cada servidor.
- `DEFAULT_VOLUME` — volume padrão de reprodução (`0` a `2`, `1` = volume
  de entrada sem amplificação). Padrão `0.5` pra primeira música que
  alguém ouvir não vir um susto; todo mundo ainda pode aumentar de novo
  pelo controle de volume por usuário do próprio cliente Discord.

Se você definir `DISCORD_DEV_GUILD_ID` com o ID de um servidor seu, os
slash commands registrados via `npm run register-commands` aparecem nesse
servidor instantaneamente. Deixe em branco pra registrar globalmente (o
Discord pode levar até uma hora pra propagar atualizações globais de
comando em todo lugar).

## Rodando localmente

```
npm install
cp .env.example .env   # depois preencha DISCORD_TOKEN e DISCORD_CLIENT_ID
npm run register-commands   # registra/atualiza os slash commands no Discord
npm run dev                 # roda o bot com live reload (tsx)
```

Pra rodar em estilo produção:

```
npm run build
npm run register-commands:prod
npm start
```

## Rodando com Docker

```
cp .env.example .env   # preencha DISCORD_TOKEN e DISCORD_CLIENT_ID
docker compose up -d --build
```

O banco SQLite fica persistido num volume `./data` no host, então as
playlists sobrevivem a restarts/rebuilds do container. O `restart:
unless-stopped` no `docker-compose.yml` faz ele voltar sozinho depois de um
crash ou reinício da máquina — nenhum terminal precisa ficar aberto. Os
slash commands ainda precisam ser registrados pelo menos uma vez — rode
`npm run register-commands` localmente contra a mesma aplicação Discord
antes de subir o container, ou rode dentro do container:

```
docker compose run --rm djidji node dist/scripts/register-commands.js
```

Acompanhe os logs a qualquer momento com `docker compose logs -f`.

## Painel de controle

Enquanto algo está tocando, o bot mantém uma única mensagem por servidor —
a anterior é apagada e uma nova é enviada a cada atualização, então ela
sempre fica como a **mensagem mais recente** do canal, em vez de ficar
enterrada embaixo de outras mensagens enquanto a música toca. Ela mostra a
faixa atual, uma prévia da fila seguinte, o modo de loop, e botões de
pausar/retomar, pular, parar, embaralhar, e alternar o modo de loop. As
respostas de comando continuam efêmeras (visíveis só pra quem rodou o
comando), então esse painel é a única visão compartilhada que todo mundo no
canal vê.

## Restringindo comandos a um canal

Defina `MUSIC_CHANNEL_NAME` no `.env` com um nome de canal (ex: `musicas`)
pra fazer todo slash command só funcionar no canal de texto com esse nome
exato (sem diferenciar maiúsculas/minúsculas) em cada servidor. Deixe em
branco pra permitir comandos de qualquer canal. Não precisa do ID do canal
— só o nome como aparece no Discord.

## Comandos disponíveis

<details>
<summary>Clique pra ver a lista completa de comandos</summary>

Reprodução: `/djplay`, `/play-next`, `/play-position`, `/skip`, `/skip-to`,
`/pause`, `/resume`, `/stop`, `/disconnect`, `/now-playing`, `/queue`,
`/remove`, `/clear`, `/shuffle`, `/move`, `/loop`.

Playlists (`/playlist <subcomando>`): `create`, `delete`, `list`, `show`,
`add`, `remove`, `rename`, `play`, `shuffle`, `clear`.

</details>

Regras de canal de voz aplicadas a todos os comandos de reprodução: você
precisa estar em um canal de voz pra usá-los, e se o bot já estiver tocando
em algum lugar, você precisa estar naquele mesmo canal pra controlá-lo —
ele nunca segue você automaticamente pra outro canal enquanto algo está
tocando.

## Scripts de desenvolvimento

| Script                           | Finalidade                                        |
| -------------------------------- | ------------------------------------------------- |
| `npm run dev`                    | Roda o bot com live reload (`tsx watch`)          |
| `npm run build`                  | Checa tipos e compila pra `dist/`                 |
| `npm start`                      | Roda o bot compilado (`dist/src/index.js`)        |
| `npm run register-commands`      | Registra/atualiza slash commands (dev, via `tsx`) |
| `npm run register-commands:prod` | O mesmo, contra o build compilado                 |
| `npm test`                       | Roda a suíte de testes Vitest uma vez             |
| `npm run test:watch`             | Roda os testes em modo watch                      |
| `npm run lint`                   | ESLint, zero warnings permitidos                  |
| `npm run lint:fix`               | ESLint com autofix                                |
| `npm run format`                 | Prettier, modo de escrita                         |
| `npm run format:check`           | Prettier, só checagem (usado em CI)               |

## Estratégia de testes

A fila (`src/music/queue-manager.ts`) e as regras de negócio de playlist
(`src/playlists/playlist-service.ts`) não têm nenhuma dependência do
discord.js ou de conexão de rede, então são cobertas por testes unitários
rápidos em `tests/` que não tocam Discord nem YouTube:

- Adicionar no fim / como próxima / numa posição específica, incluindo
  rejeição de posição inválida e confirmando que a faixa tocando no momento
  nunca é uma posição endereçável.
- Remover, mover e embaralhar (embaralhar é testado com um RNG
  determinístico injetado).
- Pular e pular-pra, incluindo os três modos de loop (`off`, `track`,
  `queue`) e como um pulo manual interage com cada um.
- Dono de playlist (não dá pra mexer na playlist de outra pessoa, mesmo
  nome permitido pra usuários diferentes, unicidade por usuário sem
  diferenciar maiúsculas/minúsculas).
- Limites de quantidade de playlists e faixas.
- A proteção contra requisição duplicada que rejeita o mesmo pedido de
  criar/adicionar repetido numa janela curta de tempo (simulado com
  `Promise.allSettled` em duas chamadas "simultâneas").
- Concorrência básica de fila/servidor via os helpers `Mutex`/`KeyedMutex`
  pelos quais todas as operações de reprodução de um servidor são
  serializadas.

## Notas de concorrência e estabilidade

- Toda operação que muda o estado do player de um servidor (pular, parar,
  faixa terminou, reconectar, etc.) passa por um mutex por servidor (o
  `Mutex` interno do `GuildPlayer`), então dois comandos quase simultâneos
  — dois pulos, um stop competindo com o fim de uma faixa, uma reconexão
  competindo com um novo `/djplay` — são aplicados um de cada vez em vez de
  corromper um ao outro.
- A atualização do painel de controle passa pelo próprio mutex dedicado,
  então um apaga-e-reenvia nunca compete consigo mesmo e deixa dois painéis
  pra trás.
- Uma faixa que falha (indisponível, privada, bloqueada por região, erro
  transitório de rede) é capturada, relatada no canal de texto do servidor,
  e o player passa automaticamente pra próxima faixa — nunca derruba o
  processo.
- `unhandledRejection` e `uncaughtException` são ambos logados globalmente
  como último recurso; na prática, falhas esperadas (entrada inválida do
  usuário, um vídeo que não toca, um soluço de voz) são capturadas bem mais
  perto da origem como um `AppError` e nunca chegam a esses handlers.
- Desconexões de voz são diferenciadas de renegociação transitória (ex: o
  bot sendo movido entre canais) antes de derrubar uma conexão, pra evitar
  gerar conexões duplicadas em instabilidades de rede passageiras.

## Limitações

- A fila atual **não** é persistida entre reinícios do bot — só as
  playlists salvas dos usuários são. Reiniciar o processo desconecta de
  todos os canais de voz.
- Só o YouTube é suportado como fonte de áudio.
- A extração de áudio depende inteiramente do `yt-dlp` acompanhar o
  YouTube; uma pequena fração de vídeos (protegidos por DRM, bloqueados por
  região, com restrição de idade sem autenticação, exclusivos pra membros,
  ou lives) não vai tocar, por design — este bot não tenta contornar
  nenhuma restrição de acesso ou DRM.
- Nada é cacheado ou salvo permanentemente em disco; toda reprodução
  transmite de novo do YouTube, o que significa que tocar a mesma faixa
  repetidamente custa banda/CPU toda vez.
- `/playlist show` mostra até as primeiras 30 faixas de uma playlist;
  playlists maiores são marcadas como truncadas em vez de paginadas.
- Não há cooldown/rate-limiting por comando além da proteção contra
  requisição duplicada de playlist; volume de comandos extremamente alto
  num único servidor ainda pode sobrecarregar o pipeline yt-dlp/ffmpeg.
- Reprodução de vídeo/compartilhamento de tela (tipo "Watch Together") é
  propositalmente fora de escopo: o gateway de bot da Discord não tem
  suporte oficial pra transmitir vídeo, só áudio. Use o Watch Together
  nativo da Discord pra isso.

## Próximos passos possíveis

- Persistir a fila ao vivo (ex: em SQLite) pra um restart poder retomar a
  reprodução.
- Votação pra pular (vote-to-skip) e/ou um cargo de DJ que restrinja quem
  pode pausar/pular/parar.
- `/history` (últimas faixas tocadas) e um botão de "favoritar" no painel
  de controle que salva a faixa atual numa playlist pessoal.
- Uma barra de progresso (tempo decorrido/total) da faixa atual no painel
  de controle.
- Filtros de áudio (bassboost, nightcore, velocidade) via flags extras do
  `ffmpeg`.
- Modo autoplay/"rádio": continuar tocando faixas relacionadas quando a
  fila acabar, em vez de desconectar.
- Adicionar mais fontes de áudio (SoundCloud, URLs de áudio direto) por
  trás da mesma abstração `TrackResolver`/`audio-source.ts`.
- Adicionar autocomplete de slash command pra nomes de playlist.
- Adicionar testes de integração automatizados contra um servidor de teste
  descartável do Discord usando um token de bot, se acesso via CI à API do
  Discord se tornar viável.

## Licença

[MIT](LICENSE) — faça o que quiser com ele, incluindo rodar no seu próprio
servidor. Sem garantias; veja a seção [Limitações](#limita%C3%A7%C3%B5es)
acima pra saber o que ele não faz.
