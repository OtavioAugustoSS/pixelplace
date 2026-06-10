// Paleta clássica do r/place (16 cores)
export const PALETTE = [
  '#ffffff', '#e4e4e4', '#888888', '#222222',
  '#ffa7d1', '#e50000', '#e59500', '#a06a42',
  '#e5d900', '#94e044', '#02be01', '#00d3dd',
  '#0083c7', '#0000ea', '#cf6ee4', '#820080',
];

export function createCanvas(width = 256, height = 256) {
  return { width, height, data: new Uint8Array(width * height) };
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
