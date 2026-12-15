// Reduce imágenes antes de guardarlas (el celular guarda todo en el propio dispositivo)
export function resizeImage(file, { max = 500, type = 'image/webp', quality = 0.9, square = false, flatten = false, trim = false } = {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
      if (square) {
        const m = Math.min(sw, sh);
        sx = (sw - m) / 2; sy = (sh - m) / 2; sw = sh = m;
      }
      const k = Math.min(1, max / Math.max(sw, sh));
      const cw = Math.max(1, Math.round(sw * k));
      const ch = Math.max(1, Math.round(sh * k));
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      const ctx = c.getContext('2d');
      if (flatten) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch); }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
      URL.revokeObjectURL(url);
      if (trim) {
        // Recorta márgenes blancos o transparentes alrededor del logo
        const { data, width, height } = ctx.getImageData(0, 0, cw, ch);
        let x0 = width, y0 = height, x1 = -1, y1 = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const solid = data[i + 3] > 24 && !(data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245);
            if (solid) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
        }
        if (x1 > x0 && y1 > y0) {
          const pad = Math.round(Math.max(width, height) * 0.02);
          x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
          x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
          const t = document.createElement('canvas');
          t.width = x1 - x0 + 1; t.height = y1 - y0 + 1;
          t.getContext('2d').drawImage(c, x0, y0, t.width, t.height, 0, 0, t.width, t.height);
          return resolve(t.toDataURL(type, quality));
        }
      }
      resolve(c.toDataURL(type, quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen')); };
    img.src = url;
  });
}

export const readText = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('No se pudo leer el archivo'));
    r.readAsText(file);
  });

export function downloadFile(name, content, type = 'text/html;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const safeName = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_');
