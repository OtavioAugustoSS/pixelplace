// Painel de jogadores online da sala: bolinha com a cor atual + nick.
const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function renderPlayers(list, palette, myUserId) {
  const el = $('players');
  if (!el) return;
  el.hidden = list.length === 0;
  el.innerHTML = list
    .map((p) => {
      const isMe = p.userId === myUserId;
      const color = palette[p.color] || '#ffffff';
      return `<div class="player${isMe ? ' me' : ''}">
        <span class="player-dot" style="background:${color}"></span>
        <span class="player-nick">${escapeHtml(p.nick)}${isMe ? ' (você)' : ''}</span>
      </div>`;
    })
    .join('');
}
