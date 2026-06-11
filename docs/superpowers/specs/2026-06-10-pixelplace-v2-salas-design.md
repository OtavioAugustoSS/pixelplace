# PixelPlace v2 — Salas, Presença e Polimento (Design)

**Data:** 2026-06-10
**Status:** aprovado pelo usuário (escopo selecionado via brainstorm)

## Contexto e objetivo

O PixelPlace é um clone do r/place (canvas colaborativo em tempo real, Node + `ws` + frontend vanilla) que o usuário vai hospedar no próprio PC, via túnel Cloudflare, pros amigos jogarem. Após o Passo 1 (cooldown 1,5s, 32 cores, canvas 512²), esta é a evolução de funcionalidades (Passo 2), com foco em **multiplayer/diversão** e **visual/UX**.

Princípio mantido: **zero dependência nova** (continua Express + `ws` + vanilla JS), construção em **fases verificáveis** (unit + e2e + auto-verificação no browser), disciplina **TDD**.

## Escopo

**Dentro:**
1. **Salas (rooms)** com lobby + criação por jogadores — a espinha dorsal.
2. **Cursores ao vivo** (por sala).
3. **Lista de quem está online** (nome + cor, por sala).
4. **Template/overlay compartilhado** (imagem de referência quantizada na paleta).
5. **Minimapa** (navegação no canvas grande).
6. **Animação ao pintar** (pop/brilho).
7. **Precisão & atalhos** (conta-gotas, teclas de cor, grade no zoom).

**Fora (YAGNI, adicionável depois):** chat ao vivo, pinch-zoom/toque mobile, moderação/anti-grief, contas/login.

## Arquitetura — espinha dorsal: salas

Hoje o servidor tem **um** estado global (canvas/cooldown/meta/history/store) e faz broadcast pra todos os `wss.clients`. A mudança central é encapsular esse estado numa **sala** e escopar tudo por sala.

### Abstração `Room` (`server/room.js`, novo)
Fábrica no estilo do resto do código (`createCanvas`/`createCooldown`/`createStore` retornam objetos de estado). `createRoom({ id, name, width, height, bg, dir })` retorna:
```
{ id, name, width, height, bg, dir,
  canvas, cooldown, meta:Map, history:[], store,
  clients:Set<ws>, template:Uint8Array|null,
  entryCount, snapshotCount }
```
Operações (funções em `room.js` recebendo o room): `loadRoom` (usa `loadState` do store), `broadcastToRoom(room, obj)`, `roomOnline(room)`, `playerList(room)`.

### Registro de salas (`server/rooms.js`, novo)
Gerencia o `Map` de salas + o índice em disco `data/rooms.json`.
- `loadRooms(dataDir)`: lê `rooms.json`; pra cada entrada cria+carrega a sala de `data/rooms/<id>/`. Se não existir, cria a sala padrão **"principal"** (512²).
- `createRoom(dataDir, { name, width, height, bg })`: gera `id` = slug(nome)+sufixo curto (evita colisão), `mkdir` da pasta, cria a `Room`, regrava `rooms.json`, retorna a sala.
- Validação: nome 1–24 chars; `width/height` ∈ [64, 1000]; `bg` = índice de cor válido (default 0 = branco).

### Persistência
Reaproveita `store.js` **inteiro** — só muda o diretório, que passa a ser `data/rooms/<id>/` (já é parametrizável via `createStore(dir, ...)`). Cada sala tem seu `pixels.jsonl` + `snapshot.bin`. Índice: `data/rooms.json` (lista de `{id,name,width,height,bg,createdAt}`).

### Protocolo WS
- Conexão: `ws://host/?room=<id>`. O servidor lê o `room` da URL do upgrade. Sala inválida → envia `{type:'error'}` e fecha. (O lobby não usa WS — usa polling HTTP.)
- Ao conectar: valida sala → `userId`/`nick`/`color` no ws → adiciona a `room.clients` → envia **snapshot** + `hello{userId,cooldownMs,palette,width,height,bg,roomId,roomName}` → se houver `template`, envia → rebroadcast `players` + `online`.
- Mensagens do cliente (escopadas à sala do ws):
  - `join{nick}` → atualiza nick → rebroadcast `players`.
  - `setcolor{color}` → atualiza `ws.color` → rebroadcast `players` (cor é clique do usuário, baixa frequência).
  - `paint{x,y,color}` → valida + cooldown (da sala) → `setPixel` → persiste → broadcast `pixel` + `ack`.
  - `who{x,y}` → responde com autor do meta.
  - `cursor{x,y}` → rebroadcast `cursor{userId,nick,color,x,y}` à sala (cliente faz throttle ~20/s; não persiste).
  - `template-set` (frame binário taggeado) / `template-clear` → grava/limpa `room.template` → rebroadcast.
- Ao fechar: remove de `room.clients` → broadcast `players` + `online` + `cursor-leave{userId}`.

### Frames binários (tag de tipo)
Para coexistir snapshot e template, todo frame binário ganha 1 byte de tipo no início: `0x01`=snapshot, `0x02`=template. (Introduzido na Fase 3; o decoder do front passa a checar o 1º byte.)

### Cooldown **por sala** (cada sala independente — mais leve pra pular entre salas).

### Roteamento no front
`app.js` lê `?room=` da URL. Sem room → renderiza o **lobby**. Com room → conecta àquela sala. Trocar de sala = navegar pra `?room=<id>` (reload limpo). Botão "voltar ao lobby" (link `/`).

### Migração
No 1º boot sem `rooms.json`, cria "principal" (512²). Os dados antigos (coração 256²) são descartados (começo limpo pro jogo com amigos).

## Especificação das funcionalidades

### Cursores ao vivo (Fase 2)
Cliente envia `cursor{x,y}` com throttle (~50ms) ao mover. Servidor relaia `cursor{userId,nick,color,x,y}` à sala. Front: `cursors.js` mantém um mapa userId→{x,y,nick,color} e desenha numa camada sobre o canvas (cursor + etiqueta com o nome). Remove em `cursor-leave`/desconexão. Posições em coordenadas de célula → reusa `cellToScreen`.

### Lista de online (Fase 2)
Servidor mantém roster da sala (nick+color por ws) e emite `players:[{userId,nick,color}]` em join/leave/nick/color. Front: `players.js` renderiza painel lateral (bolinha da cor + nome). Substitui/complementa o `online-count`.

### Template compartilhado (Fase 3)
Usuário escolhe imagem → browser redimensiona pro tamanho da sala (canvas offscreen) → mapeia cada pixel pra **cor mais próxima da paleta** (distância euclidiana em RGB) → vira `Uint8Array` de índices (formato do snapshot). Envia frame binário taggeado `template-set`. Servidor guarda `room.template` (e em `template.bin`) e rebroadcasta. Front: `template.js` desenha o template semi-transparente **por baixo** dos pixels, com slider de opacidade e botão limpar. (Quantização de 262k px × 32 cores ≈ rápida em JS.)

### Minimapa (Fase 4)
`minimap.js`: canvas pequeno (~160px) que desenha o offscreen reduzido + retângulo da viewport atual. Clicar recentra a view naquela posição. Atualiza quando o canvas ou a viewport mudam.

### Animação ao pintar (Fase 4)
Ao receber/aplicar um `pixel`, registra um "pop" (cell + t0). `canvas-view.js` ganha uma lista de pops ativos; o laço de render continua pedindo frames enquanto houver pop ativo, desenhando um realce que decai (~300ms). Sem pop ativo, volta ao render sob demanda (sem custo ocioso).

### Precisão & atalhos (Fase 4)
- **Conta-gotas:** tecla `i` ou `Alt`+clique → seleciona a cor da célula sob o cursor (`getCell` → índice).
- **Teclas de cor:** `1`–`9`,`0` e q/w/e... mapeadas pra índices da paleta (documentado na UI via `title`).
- **Grade:** quando `scale` > limite (~8), desenha linhas finas de 1px de célula no `render`.

## Estrutura de arquivos
- **Novos (server):** `server/room.js`, `server/rooms.js`.
- **Novos (front):** `public/lobby.js`, `public/cursors.js`, `public/players.js`, `public/template.js`, `public/minimap.js`.
- **Modificados:** `server/server.js` (orquestra salas), `public/app.js` (roteamento+integração), `public/canvas-view.js` (pops, grade, template, conta-gotas, hook minimapa), `public/ui.js` (atalhos, painel players), `public/index.html` + `public/style.css` (lobby, painel, minimapa, slider template).
- **Testes:** `test/room.test.js`, `test/rooms.test.js` (novos); estende `e2e/realtime.spec.js`.

## Plano de fases (cada uma: TDD → unit verde → e2e verde → auto-verificação no browser → relatório)

1. **Salas (backbone):** `Room`+registro+persistência por sala, lobby (UI+API), roteamento, broadcast escopado, cooldown por sala, migração p/ "principal". *Verificação:* criar sala via UI; 2 clientes em salas diferentes **não** se veem; na mesma sala se veem; estado de cada sala persiste no restart.
2. **Presença:** cursores ao vivo + lista de online.
3. **Template compartilhado** (+ tag de tipo nos frames binários).
4. **Polimento:** minimapa + animação ao pintar + precisão/atalhos.

## Estratégia de testes
- **Unit (node:test):** geração de id/slug, criar/carregar/persistir índice de salas, isolamento entre stores de salas distintas, validação de limites. Reusa testes de `canvas`/`cooldown`/`store`.
- **E2E (Playwright):** lobby lista/cria sala; isolamento entre salas; propagação dentro da sala; persistência por sala no restart; presença (cursor de um aparece no outro); template aplica nos dois; tudo com 0 erro no console.
- **Browser (Playwright MCP):** auto-verificação visual por fase, como no Passo 1.

## Decisões resolvidas
- Multi-canvas = **salas com lobby + criação** (não "canvas que cresce" nem abas fixas).
- Cooldown **por sala**.
- Template **compartilhado** e **quantizado na paleta** (reusa binário; sem upload de arquivo arbitrário).
- Lobby por **polling** (sem WS de lobby).
- Trocar de sala via **navegação** (`?room=<id>`), reload limpo.
- **Sem** chat e **sem** mobile nesta rodada.
