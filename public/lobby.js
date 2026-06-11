// Lobby: lista as salas (com polling de online ao vivo) e cria salas novas.
// Mostrado quando a URL não tem ?room=. Selecionar/criar uma sala navega para
// ?room=<id> (reload limpo), e aí o app.js entra no modo jogo.
import { setupDaltonSelect } from './dalton.js';

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function initLobby() {
  $('lobby').hidden = false;
  setupDaltonSelect($('dalton-mode-lobby'), $('lobby'));

  let palette = [];
  let bg = 0;
  try {
    palette = (await (await fetch('/api/config')).json()).palette ?? [];
  } catch { /* sem paleta: segue com fundo branco */ }

  // swatches de cor de fundo da nova sala
  const bgEl = $('room-bg');
  bgEl.innerHTML = '';
  palette.forEach((hex, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bg-swatch' + (i === bg ? ' selected' : '');
    b.style.background = hex;
    b.title = hex;
    b.addEventListener('click', () => {
      bgEl.querySelector('.bg-swatch.selected')?.classList.remove('selected');
      b.classList.add('selected');
      bg = i;
    });
    bgEl.appendChild(b);
  });

  // criação de sala
  const form = $('create-room');
  const errEl = $('create-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    const name = $('room-name').value.trim();
    const size = Number($('room-size').value);
    const btn = $('create-btn');
    btn.disabled = true;
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, width: size, height: size, bg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'falha ao criar a sala');
      location.search = '?room=' + encodeURIComponent(data.id);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      btn.disabled = false;
    }
  });

  // lista de salas + polling a cada 4s
  const refresh = async () => {
    let rooms;
    try {
      rooms = await (await fetch('/api/rooms')).json();
    } catch {
      return; // mantém a lista anterior se a rede falhar
    }
    renderRooms($('room-list'), rooms, palette);
  };

  // renomear / excluir sala (delegação — sobrevive aos re-renders da lista)
  $('room-list').addEventListener('click', async (e) => {
    const del = e.target.closest('.room-del');
    const ren = e.target.closest('.room-rename');
    if (del) {
      if (confirm(`Excluir a sala "${del.dataset.name}"? Os pixels dela serão apagados.`)) {
        await fetch(`/api/rooms/${encodeURIComponent(del.dataset.id)}`, { method: 'DELETE' });
        refresh();
      }
    } else if (ren) {
      const novo = prompt('Novo nome da sala:', ren.dataset.name);
      if (novo && novo.trim() && novo.trim() !== ren.dataset.name) {
        const res = await fetch(`/api/rooms/${encodeURIComponent(ren.dataset.id)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: novo.trim() }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          alert(d.error || 'falha ao renomear');
        }
        refresh();
      }
    }
  });

  await refresh();
  setInterval(refresh, 4000);
}

function renderRooms(listEl, rooms, palette) {
  if (!rooms.length) {
    listEl.innerHTML = '<p class="empty">nenhuma sala ainda — crie a primeira!</p>';
    return;
  }
  listEl.innerHTML = rooms
    .map((r) => {
      const bgHex = palette[r.bg] || '#ffffff';
      const nm = escapeHtml(r.name);
      const id = escapeHtml(r.id);
      return `<div class="room-card">
        <a class="room-open" href="?room=${encodeURIComponent(r.id)}">
          <span class="room-thumb" style="background:${bgHex}"></span>
          <span class="room-info">
            <span class="room-name">${nm}</span>
            <span class="room-dims">${r.width}×${r.height} · ${r.pixels} px</span>
          </span>
        </a>
        <span class="room-online"><span class="dot"></span>${r.online}</span>
        <span class="room-actions">
          <button class="room-rename" data-id="${id}" data-name="${nm}" title="renomear">✎</button>
          <button class="room-del" data-id="${id}" data-name="${nm}" title="excluir">🗑</button>
        </span>
      </div>`;
    })
    .join('');
}
