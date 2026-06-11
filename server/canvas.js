// Paleta do PixelPlace (32 cores). As 16 primeiras são a paleta clássica do
// r/place e NÃO podem ser reordenadas: os pixels gravados no disco referenciam
// o índice da cor, então mexer na ordem remaparia arte já pintada.
export const PALETTE = [
  // clássicas (índices 0–15)
  '#ffffff', '#e4e4e4', '#888888', '#222222',
  '#ffa7d1', '#e50000', '#e59500', '#a06a42',
  '#e5d900', '#94e044', '#02be01', '#00d3dd',
  '#0083c7', '#0000ea', '#cf6ee4', '#820080',
  // adicionais (índices 16–31): preto, vinho, carmim, vermelhão, âmbar, creme,
  // teal, esmeralda, verde-limão, marinho, ciano-claro, índigo, periwinkle,
  // rosa-choque, salmão e ocre
  '#000000', '#6d001a', '#be0039', '#ff4500',
  '#ffa800', '#fff8b8', '#00756f', '#00cc78',
  '#7eed56', '#2450a4', '#51e9f4', '#493ac1',
  '#6a5cff', '#de107f', '#ff99aa', '#9c6926',
];

export function createCanvas(width = 512, height = 512, fill = 0) {
  const data = new Uint8Array(width * height);
  if (fill) data.fill(fill); // cor de fundo da sala (0 = branco, o padrão)
  return { width, height, data };
}

export function inBounds(canvas, x, y) {
  return (
    Number.isInteger(x) && Number.isInteger(y) &&
    x >= 0 && y >= 0 && x < canvas.width && y < canvas.height
  );
}

export function isValidColor(color) {
  return Number.isInteger(color) && color >= 0 && color < PALETTE.length;
}

export function getPixel(canvas, x, y) {
  return canvas.data[y * canvas.width + x];
}

export function setPixel(canvas, x, y, color) {
  if (!inBounds(canvas, x, y) || !isValidColor(color)) return false;
  canvas.data[y * canvas.width + x] = color;
  return true;
}

// Snapshot binário: uint16 LE width, uint16 LE height, depois width*height bytes
export function encodeSnapshot(canvas) {
  const buf = new Uint8Array(4 + canvas.data.length);
  const view = new DataView(buf.buffer);
  view.setUint16(0, canvas.width, true);
  view.setUint16(2, canvas.height, true);
  buf.set(canvas.data, 4);
  return buf;
}

export function decodeSnapshot(buf) {
  if (buf.length < 4) throw new Error('snapshot menor que o header');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  if (buf.length !== 4 + width * height) {
    throw new Error(`snapshot inválido: esperados ${4 + width * height} bytes, recebidos ${buf.length}`);
  }
  return { width, height, data: buf.slice(4) };
}
