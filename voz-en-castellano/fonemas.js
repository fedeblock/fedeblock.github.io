// Texto en español -> fonemas -> identificadores del modelo de voz.
// Versión en JavaScript, solo para español, de paradee/g2p.py (Paradee, Apache-2.0).
const edge = c => /[\p{P}\p{S}\p{Z}\u200b-\u200d\ufeff]/u.test(c), alnum = s => /[\p{L}\p{N}]/u.test(s);
const SOFT = { b: 'β', d: 'ð', 'ɡ': 'ɣ' };

function strip(w) {
  const c = [...w]; let i = 0, j = c.length;
  while (i < j && edge(c[i])) i++;
  while (j > i && edge(c[j - 1])) j--;
  return c.slice(i, j).join('');
}

export class Fonemas {
  /** datos: fonemas.json; modelo: async (chars, pad, filas, columnas) -> {data, dims} con la mejor salida por paso */
  constructor(datos, modelo) {
    this.d = datos; this.modelo = modelo;
    this.index = new Map(datos.vocab.in.map((c, i) => [c, i]));
    this.w = new Map(Object.entries(datos.w)); this.c = new Map(Object.entries(datos.c));
  }

  // Los números se componen por piezas: mil, cientos, 0 a 99
  piezas(n) {
    const t = this.d.numbers, out = [];
    if (n >= 1e6) { const q = Math.floor(n / 1e6); out.push(...(q === 1 ? [t['millón']] : [...this.piezas(q), t['millones']])); n %= 1e6; }
    if (n >= 1000) {
      const q = Math.floor(n / 1000);
      if (q > 1) {
        const p = this.piezas(q);
        if (q % 10 === 1 && q % 100 !== 11 && p.at(-1).endsWith('o')) p[p.length - 1] = p.at(-1).slice(0, -1);   // veintiún mil
        out.push(...p);
      }
      out.push(t.thousand); n %= 1000;
    }
    if (n >= 100) { const h = Math.floor(n / 100) * 100; n %= 100; out.push(h === 100 && n ? t['100+'] : t[h]); }
    if (n || !out.length) out.push(t[n]);
    return out;
  }
  // b, d y g se suavizan tras vocal y casi todas las consonantes
  suave(p, antes) {
    const c = [...p]; let i = 0;
    while (i < c.length && (c[i] === 'ˈ' || c[i] === 'ˌ')) i++;
    if (SOFT[c[i]] && !'#nmɲŋ'.includes(antes) && !(c[i] === 'd' && antes === 'l')) c[i] = SOFT[c[i]];
    return c.join('');
  }
  numero(n, antes = '#') {
    const out = [];
    for (const p of this.piezas(n)) out.push(this.suave(p, out.length ? [...out.at(-1)].at(-1) : antes));
    return out.join(' ');
  }

  async palabras(items) {
    const out = items.map(([w, a, b]) => this.c.get(`${w}\t${a}\t${b}`) || this.w.get(w));
    const todo = out.flatMap((p, i) => p == null ? [i] : []);
    if (!todo.length) return out;
    const ix = this.index, unk = ix.get('<unk>'), g = c => ix.get(c) ?? unk;
    const rows = todo.map(i => { const [w, a, b] = items[i]; return [ix.get('<es>'), g(a), ix.get('<s1>'), ...[...w.toLowerCase()].slice(0, 60).map(g), ix.get('<s2>'), g(b)]; });
    const T = Math.max(...rows.map(r => r.length)), chars = new BigInt64Array(rows.length * T), pad = new Uint8Array(rows.length * T).fill(1);
    rows.forEach((r, k) => r.forEach((v, j) => { chars[k * T + j] = BigInt(v); pad[k * T + j] = 0; }));
    const { data, dims } = await this.modelo(chars, pad, rows.length, T);
    rows.forEach((r, k) => {
      let s = '', prev = 0;                                              // CTC: une repetidos y quita vacíos
      for (let j = 0; j < Math.min(3 * r.length, dims[1]); j++) { const v = Number(data[k * dims[1] + j]); if (v !== prev && v) s += this.d.vocab.out[v]; prev = v; }
      out[todo[k]] = s;
    });
    return out;
  }

  async fonemas(texto) {
    texto = texto.replaceAll('«', '“').replaceAll('»', '”').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/(\d)\s?%/g, '$1 por ciento');
    const raws = texto.split(/\s+/).filter(Boolean);
    const words = raws.map(raw => { const core = strip(raw); if (!core || !alnum(core)) return [null, true, true]; const i = raw.indexOf(core); return [core, i > 0, i + core.length < raw.length]; });
    const ctx = words.map(([w, lead, trail], i) => {
      if (w === null) return null;
      const p = words[i - 1], n = words[i + 1];
      return [!p || lead || p[0] === null || p[2] ? '#' : [...p[0]].at(-1).toLowerCase(), !n || trail || n[0] === null || n[1] ? '#' : [...n[0]][0].toLowerCase()];
    });
    const jobs = [], plan = raws.map((raw, k) => {
      const core = words[k][0]; if (core === null) return [raw, null, ''];
      const i = raw.indexOf(core), parts = [];
      for (const p of core.match(/\d+|\D+/g)) {
        if (/^\d/.test(p)) parts.push(['n', p]);
        else { const q = p.replace(/^[-.,/:]+|[-.,/:]+$/g, ''); if (alnum(q)) parts.push(['w', q]); }
      }
      const ids = parts.map(([kind, p]) => {
        const first = p === parts[0][1], last = p === parts.at(-1)[1];
        if (kind === 'n') return p.length < 10 ? this.numero(+p, first ? ctx[k][0] : '#') : [...p].map(d => this.numero(+d)).join(' ');
        jobs.push([p, first ? ctx[k][0] : '#', last ? ctx[k][1] : '#']); return jobs.length - 1;
      });
      return [raw.slice(0, i), ids, raw.slice(i + core.length)];
    });
    const res = await this.palabras(jobs);
    return plan.map(([a, ids, b]) => ids ? a + ids.map(x => typeof x === 'string' ? x : res[x]).join(' ') + b : a).join(' ').replaceAll('-', '');
  }
  ids(ps) { return [0, ...[...ps].map(c => this.d.ids[c]).filter(v => v !== undefined), 0]; }
}

/** Trozos que caben en el modelo: frases completas y, si son muy largas, partes entre comas o palabras. */
export function trozos(texto, max = 260) {
  const out = [];
  for (const parrafo of texto.split(/\n+/)) for (const f of parrafo.match(/.+?(?:[.!?…]+["'”»)]*(?=\s|$)|$)/gu) || []) {
    let s = f.trim(); if (!alnum(s)) continue;
    while (s.length > max) {
      const h = s.slice(0, max), k = Math.max(h.lastIndexOf(', '), h.lastIndexOf('; '), h.lastIndexOf(': ')), e = k > 60 ? k + 1 : h.lastIndexOf(' ') > 0 ? h.lastIndexOf(' ') : max;
      out.push(s.slice(0, e).trim()); s = s.slice(e).trim();
    }
    if (s) out.push(s);
  }
  return out;
}
