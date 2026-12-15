// Escalas de valoración y niveles de desempeño (Superior / Alto / Básico / Bajo)

export const SCALE_PRESETS = {
  co5: { label: 'Colombia · 1.0 a 5.0', min: 1, max: 5, superior: 4.6, alto: 4, basico: 3, step: 0.1, dec: 1 },
  n10: { label: '0 a 10', min: 0, max: 10, superior: 9, alto: 8, basico: 6, step: 0.1, dec: 1 },
  n100: { label: '0 a 100', min: 0, max: 100, superior: 90, alto: 80, basico: 60, step: 1, dec: 0 },
};

export const makeScale = (preset) => ({ preset, ...SCALE_PRESETS[preset] });

export const roundTo = (sc, v) => Number(Number(v).toFixed(sc.dec));

export const fmt = (sc, v) => (typeof v === 'number' && !isNaN(v) ? v.toFixed(sc.dec) : '—');

export function levelOf(sc, v) {
  if (typeof v !== 'number' || isNaN(v)) return '';
  const r = roundTo(sc, v);
  if (r >= sc.superior) return 'Superior';
  if (r >= sc.alto) return 'Alto';
  if (r >= sc.basico) return 'Básico';
  return 'Bajo';
}

export const levelClass = (l) => ({ Superior: 'sup', Alto: 'alt', 'Básico': 'bas', Bajo: 'baj' }[l] || '');

// Devuelve undefined si está vacío o no es número. Ajusta al rango de la escala.
export function parseGrade(sc, str) {
  if (str == null) return undefined;
  const t = String(str).trim().replace(',', '.');
  if (t === '') return undefined;
  const n = Number(t);
  if (isNaN(n)) return undefined;
  return roundTo(sc, Math.min(sc.max, Math.max(sc.min, n)));
}

export const inRange = (sc, str) => {
  const t = String(str).trim().replace(',', '.');
  if (t === '') return true;
  const n = Number(t);
  return !isNaN(n) && n >= sc.min && n <= sc.max;
};

// [[nivel, desde, hasta], ...]
export function ranges(sc) {
  const f = (v) => Number(v).toFixed(sc.dec);
  return [
    ['Superior', f(sc.superior), f(sc.max)],
    ['Alto', f(sc.alto), f(sc.superior - sc.step)],
    ['Básico', f(sc.basico), f(sc.alto - sc.step)],
    ['Bajo', f(sc.min), f(sc.basico - sc.step)],
  ];
}
