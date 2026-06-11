# PixelPlace

Canvas colaborativo de pixel art em tempo real, estilo [r/place](https://en.wikipedia.org/wiki/R/place).
Os jogadores criam **salas** e pintam juntos num canvas compartilhado (512×512, paleta de 32 cores),
com cooldown de 0,5s, cursores e lista de quem está online ao vivo, template de referência
compartilhado, minimapa, histórico de autoria e timelapse da evolução do canvas.

> Projeto construído e **auto-verificado** de ponta a ponta pelo Claude (Claude Code):
> núcleo escrito com TDD, depois o próprio modelo abriu o app no browser via Playwright,
> testou clicando (vários usuários simultâneos), encontrou os próprios bugs e corrigiu em loop.

## Rodando

```bash
npm install
npm start          # http://localhost:3000
```

Abra `http://localhost:3000`: cai no **lobby**, onde você cria uma sala ou entra numa existente.
Cada sala tem seu próprio canvas, online e cursores. Compartilhe o link `?room=<id>` direto.

| Variável | Default | Descrição |
|----------|---------|-----------|
| `PORT` | `3000` | porta HTTP/WebSocket |
| `COOLDOWN_MS` | `500` | intervalo mínimo entre pinturas por usuário (por sala) |
| `CANVAS_W` / `CANVAS_H` | `512` | dimensões da sala padrão "principal" |
| `DATA_DIR` | `./data` | onde ficam o índice de salas e os dados de cada sala |

## Funcionalidades

- **Salas**: lobby lista/cria salas (nome + tamanho 64–1000 + cor de fundo); cada sala é um
  canvas independente. Dados em `data/rooms/<id>/`, índice em `data/rooms.json`.
- **Tempo real**: snapshot binário no connect + broadcast incremental via WebSocket, escopado à sala
- **Cursores ao vivo** dos outros jogadores (nome + cor) e **painel de quem está online**
- **Template compartilhado**: suba uma imagem; ela é reduzida e quantizada na paleta, e aparece
  como overlay semi-transparente (slider de opacidade) pra todos traçarem juntos
- **Cooldown por usuário** validado no servidor, por sala (cliente só exibe o timer)
- **Zoom** (scroll) e **pan** (arrastar) com pixels nítidos; **grade** fina ao ampliar
- **Minimapa** com retângulo da viewport — clique/arraste pra navegar
- **Precisão**: conta-gotas (tecla `i` ou Alt+clique) e atalhos de cor (`1`–`9`, `0`)
- **Animação ao pintar** (pop), **tooltip de autoria**, **timelapse** (1×/4×/16×)
- **Persistência**: log append-only JSONL + snapshot binário por sala (replay sobrevive a kill -9)
- **Reconexão automática** do cliente com overlay de status

## Arquitetura

```
server/
  server.js    Express (estáticos + /api/rooms + /api/config + /api/history + template) + WebSocket
  rooms.js     registro de salas: Map em memória + índice rooms.json + criação/validação
  room.js      estado de uma sala (canvas, cooldown, meta, clientes, template)
  canvas.js    estado Uint8Array, validação, encoding binário do snapshot
  cooldown.js  janela de cooldown por usuário (clock injetado, testável)
  store.js     persistência JSONL + snapshot + template, com replay
public/
  app.js          orquestração, roteamento lobby/sala e protocolo WS
  lobby.js        lista/cria salas (polling de online)
  canvas-view.js  render com zoom/pan/hover/grade/pop (offscreen + transform)
  cursors.js      cursores ao vivo dos outros jogadores
  players.js      painel de jogadores online
  template.js     upload+quantização do template e overlay
  minimap.js      minimapa com viewport e navegação
  ui.js           paleta (com atalhos), cooldown, online, tooltip, toast
  timelapse.js    player do histórico
```

Protocolo WS (`ws://host/?room=<id>`): o servidor envia o snapshot binário (uint16 w, uint16 h,
w×h bytes) + `hello` (JSON com config da sala); o cliente envia `join`/`setcolor`/`paint`/`who`/`cursor`
e recebe `pixel`/`online`/`players`/`cursor`/`cursor-leave`/`template`/`ack`/`cooldown`.
O template sobe por HTTP (`POST /api/rooms/:id/template`, corpo binário) pra não esbarrar no
`maxPayload` do WebSocket.

## Testes

```bash
npm test     # 37 testes unitários (node:test) — escritos antes da implementação (TDD)
npm run e2e  # 36 cenários end-to-end (Playwright): pintura, cooldown, sync multiusuário,
             # isolamento entre salas, presença, template, minimapa/atalhos, persistência,
             # timelapse, entrada hostil e regressão de frame WS malformado
```

O e2e sobe um servidor isolado (porta 3210, dados em diretório temporário),
abre vários contexts de browser e inclui matar/religar o servidor no meio.

## Design / specs

`docs/superpowers/specs/2026-06-10-pixelplace-v2-salas-design.md` documenta a evolução v2
(salas + presença + template + polimento) construída em 4 fases verificáveis.
