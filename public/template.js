// Template compartilhado: o jogador escolhe uma imagem, ajusta tamanho e posição,
// e o browser mapeia cada pixel pra cor mais próxima da paleta (fora da imagem
// fica 255 = transparente). Sobe por HTTP; o servidor guarda e avisa a sala via WS.
const $ = (id) => document.getElementById(id);

function paletteRGB(palette) {
  return palette.map((hex) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]);
}

// renderiza a imagem (tamanho t.size, centro t.x/t.y em fração do canvas) num
// array de índices; pixels fora da imagem ganham 255 (transparente)
function quantize(bmp, W, H, palette, t) {
  const iw = Math.max(1, Math.round(W * t.size));
  const ih = Math.max(1, Math.round((iw * bmp.height) / bmp.width));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, Math.round(t.x * W - iw / 2), Math.round(t.y * H - ih / 2), iw, ih);
  const px = ctx.getImageData(0, 0, W, H).data;
  const rgb = paletteRGB(palette);
  const out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) {
    if (px[i * 4 + 3] < 128) { out[i] = 255; continue; } // transparente
    const r = px[i * 4];
    const g = px[i * 4 + 1];
    const b = px[i * 4 + 2];
    let best = 0;
    let bd = Infinity;
    for (let p = 0; p < rgb.length; p++) {
      const dr = r - rgb[p][0];
      const dg = g - rgb[p][1];
      const db = b - rgb[p][2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bd) { bd = d; best = p; }
    }
    out[i] = best;
  }
  return out;
}

let src = null; // ImageBitmap em memória (de quem subiu) — permite reajustar
let transform = { size: 1, x: 0.5, y: 0.5 };
let timer = null;

export function initTemplate(config, view) {
  const { roomId, width, height, palette } = config;
  const fileInput = $('template-file');

  function post(body) {
    return fetch(`/api/rooms/${encodeURIComponent(roomId)}/template`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });
  }

  // re-quantiza com o transform atual, aplica local na hora e sobe (debounced)
  function reupload() {
    if (!src) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const data = quantize(src, width, height, palette, transform);
      view.setTemplate(data);
      post(data);
    }, 100);
  }

  $('btn-template').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    $('btn-template').disabled = true;
    try {
      src = await createImageBitmap(file);
      const fit = Math.min(width / src.width, height / src.height);
      transform = { size: Math.min(1, (src.width * fit) / width), x: 0.5, y: 0.5 };
      $('template-size').value = transform.size;
      $('template-x').value = transform.x;
      $('template-y').value = transform.y;
      $('template-adjust').hidden = false;
      reupload();
    } finally {
      $('btn-template').disabled = false;
      fileInput.value = '';
    }
  };

  $('template-opacity').oninput = (e) => view.setTemplateOpacity(Number(e.target.value));
  for (const [id, key] of [['template-size', 'size'], ['template-x', 'x'], ['template-y', 'y']]) {
    $(id).oninput = (e) => { transform[key] = Number(e.target.value); reupload(); };
  }
  $('template-clear').onclick = () => {
    src = null;
    $('template-adjust').hidden = true;
    fetch(`/api/rooms/${encodeURIComponent(roomId)}/template/clear`, { method: 'POST' });
  };
}

// busca o template atual da sala e aplica (ou limpa) o overlay
export async function refreshTemplate(config, view, hasTemplate) {
  const ctl = $('template-ctl');
  if (!hasTemplate) {
    view.setTemplate(null);
    ctl.hidden = true;
    $('template-adjust').hidden = true;
    src = null;
    return;
  }
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(config.roomId)}/template`);
    if (!res.ok) throw new Error('sem template');
    view.setTemplate(new Uint8Array(await res.arrayBuffer()));
    ctl.hidden = false;
  } catch {
    view.setTemplate(null);
    ctl.hidden = true;
  }
}
