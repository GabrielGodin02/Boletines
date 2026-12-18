// Diseño del boletín: tipo de letra, color y tamaño de hoja
export const FONTS = {
  sans: { label: 'Sans (Arial)', css: 'Arial,Helvetica,sans-serif', pdf: 'Helvetica' },
  serif: { label: 'Serif (Times)', css: '"Times New Roman",Times,serif', pdf: 'Times' },
  mono: { label: 'Máquina de escribir (Courier)', css: '"Courier New",Courier,monospace', pdf: 'Courier' },
};

// w y h en px CSS (96 dpi) y en puntos PDF (72 dpi)
export const PAGES = {
  letter: { label: 'Carta (21,6 × 27,9 cm)', css: 'letter', w: 816, h: 1056, pt: [612, 792] },
  legal: { label: 'Oficio (21,6 × 33 cm)', css: '8.5in 13in', w: 816, h: 1248, pt: [612, 936] },
  a4: { label: 'A4 (21 × 29,7 cm)', css: 'A4', w: 794, h: 1123, pt: [595.28, 841.89] },
};

export const DEFAULT_DESIGN = { font: '', page: '', color: '' }; // '' = automático (el de la plantilla)

const HEX = /^#[0-9a-f]{6}$/i;

export function getDesign(state) {
  const d = { ...DEFAULT_DESIGN, ...(state.design || {}) };
  // Diseños guardados antes de existir "Automático" traían sans/carta por defecto: se tratan como automático
  const legacy = !d.v;
  const fontSet = FONTS[d.font] && !(legacy && d.font === 'sans') ? d.font : '';
  const pageSet = PAGES[d.page] && !(legacy && d.page === 'letter') ? d.page : '';
  const font = fontSet || 'sans';
  const page = pageSet || 'letter';
  const color = HEX.test(d.color) ? d.color : HEX.test(state.school.color) ? state.school.color : '#0f766e';
  return { font, page, fontSet, pageSet, color, fontDef: FONTS[font], pageDef: PAGES[page] };
}

// Tipo de letra de un Word -> una de las tres familias que soporta el PDF
export function mapFont(name) {
  const n = String(name || '').toLowerCase();
  if (/courier|consolas|mono|typewriter/.test(n)) return 'mono';
  if (/times|georgia|garamond|cambria|palatino|book|century|serif/.test(n) && !/sans/.test(n)) return 'serif';
  return 'sans';
}
