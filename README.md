# PixelPlace

Canvas colaborativo de pixel art em tempo real, estilo [r/place](https://en.wikipedia.org/wiki/R/place).
Vários usuários pintam pixels num canvas 256×256 compartilhado, com paleta de 16 cores,
cooldown entre pinturas, histórico de autoria e timelapse da evolução do canvas.

> Projeto construído e **auto-verificado** de ponta a ponta pelo Claude Fable 5 (Claude Code):
> núcleo escrito com TDD, depois o próprio modelo abriu o app no browser via Playwright,
> testou clicando (3 usuários simultâneos), encontrou os próprios bugs e corrigiu em loop.

## Rodando

```bash
npm install
npm start          # http://localhost:3000
```

| Variável | Default | Descrição |
|----------|---------|-----------|
| `PORT` | `3000` | porta HTTP/WebSocket |
| `COOLDOWN_MS` | `3000` | intervalo mínimo entre pinturas por usuário |
| `CANVAS_W` / `CANVAS_H` | `256` | dimensões do canvas |
| `DATA_DIR` | `./data` | onde ficam log e snapshot |

## Funcionalidades

- **Tempo real**: snapshot binário no connect + broadcast incremental via WebSocket
- **Cooldown por usuário** validado no servidor (cliente só exibe o timer)
- **Zoom** (scroll) e **pan** (arrastar) com pixels nítidos; arrastar nunca pinta
- **Tooltip de autoria**: hover mostra quem pintou cada pixel e quando
- **Contador de usuários online** ao vivo
- **Timelapse** com player (slider + velocidades 1×/4×/16×)
- **Persistência**: log append-only JSONL (cada pixel) + snapshot binário periódico;
  o servidor reconstrói o estado por replay — sobrevive até a kill -9
- **Reconexão automática** do cliente com overlay de status

## Arquitetura

```
server/
  server.js    Express (estáticos + /api/config + /api/history) + WebSocket
  canvas.js    estado Uint8Array, validação, encoding binário do snapshot
  cooldown.js  janela de cooldown por usuário (clock injetado, testável)
  store.js     persistência JSONL + snapshot com replay
public/
  app.js          orquestração e protocolo WS
  canvas-view.js  render com zoom/pan/hover (offscreen canvas + transform)
  ui.js           paleta, cooldown, online, tooltip, toast
  timelapse.js    player do histórico
```

Protocolo WS: o servidor envia o snapshot binário (uint16 w, uint16 h, w×h bytes) seguido de
`hello` (JSON com config); o cliente envia `join`/`paint`/`who` e recebe `pixel`/`online`/`ack`/`cooldown`.

## Testes

```bash
npm test     # 22 testes unitários (node:test) — escritos antes da implementação (TDD)
npm run e2e  # 18 cenários end-to-end (Playwright): pintura, cooldown, sync com
             # 3 browsers, persistência pós-restart, timelapse, entrada hostil
```

O e2e sobe um servidor isolado (porta 3210, dados em diretório temporário),
abre 3 contexts de browser e inclui matar/religar o servidor no meio.
