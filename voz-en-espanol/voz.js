// Trabajo pesado fuera de la página: descarga las piezas, prepara el motor y convierte texto en audio.
import * as ort from './ort.mjs';
import { Fonemas, trozos } from './fonemas.js';
// [archivo, bytes]: todo va comprimido con gzip y se descomprime aquí
const PIEZAS = [['voz.onnx.gz', 4000495], ['fonemas.onnx.gz', 775145], ['fonemas.json.gz', 59256], ['normalizar.wasm.gz', 81548], ['motor.wasm.gz', 3077523]];
const total = PIEZAS.reduce((a, p) => a + p[1], 0);
let fon, voz, norm, turno = 0;

async function bajar(nombre, avance) {
  const r = await fetch(new URL('modelo/' + nombre, import.meta.url)); if (!r.ok) throw Error(`${nombre}: ${r.status}`);
  const rd = r.body.getReader(), partes = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; partes.push(value); n += value.length; avance(value.length); }
  const b = new Uint8Array(n); let k = 0; for (const p of partes) { b.set(p, k); k += p.length; }
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;                                  // algunos servidores ya lo entregan descomprimido
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export async function preparar(aviso) {
  let n = 0; const [v, fb, fj, nw, mw] = await Promise.all(PIEZAS.map(([p]) => bajar(p, d => aviso(Math.min(1, (n += d) / total)))));
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = mw.buffer; ort.env.logLevel = 'error';
  norm = (await WebAssembly.instantiate(nw)).instance.exports;
  const g = await ort.InferenceSession.create(fb); voz = await ort.InferenceSession.create(v);
  fon = new Fonemas(JSON.parse(new TextDecoder().decode(fj)), async (c, p, f, t) => {
    const r = await g.run({ chars: new ort.Tensor('int64', c, [f, t]), pad: new ort.Tensor('bool', p, [f, t]) }); return r[g.outputNames[0]];
  });
}
/** Números, fechas, monedas y siglas a palabras, con las reglas de Phonon. */
export function normalizar(s) {
  const b = new TextEncoder().encode(s), p = norm.alloc(b.length); new Uint8Array(norm.memory.buffer, p, b.length).set(b);
  const q = norm.normalize(p, b.length), n = new DataView(norm.memory.buffer).getUint32(q, true);
  return new TextDecoder().decode(new Uint8Array(norm.memory.buffer, q + 4, n));
}
export const fonetizar = texto => fon.fonemas(normalizar(texto));
export async function decir(fonemas, v, velocidad) {
  const ids = fon.ids(fonemas);
  const r = await voz.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), speed: new ort.Tensor('float32', Float32Array.of(velocidad), [1]), voice: new ort.Tensor('int64', BigInt64Array.of(BigInt(v)), [1]) });
  return { audio: r[voz.outputNames[0]].data, fonemas, ids };
}
/** Fonemas escritos a mano: una frase por línea, partidas por un espacio si son muy largas. */
const lineas = s => s.split(/\n+/).flatMap(l => l.match(/.{1,350}(?=\s|$)|.{1,350}/gu) || []).map(l => l.trim()).filter(l => /\p{L}/u.test(l));
if (typeof WorkerGlobalScope !== 'undefined') {
  preparar(f => postMessage({ t: 'carga', f })).then(() => postMessage({ t: 'lista', signos: Object.keys(fon.d.ids).join('') }), e => postMessage({ t: 'error', e: String(e) }));
  let cola = Promise.resolve();                                                   // de uno en uno: el motor no admite dos cálculos a la vez
  onmessage = ({ data }) => { turno = data.id; cola = cola.then(() => atender(data)); };
  const atender = async ({ modo, texto, voz: v, velocidad, id }) => {
    try {
      if (modo === 'convertir') { const F = []; for (const s of trozos(texto)) F.push(await fonetizar(s)); return postMessage({ t: 'fonemas', id, fonemas: F.join('\n') }); }
      const T = modo === 'fonemas' ? lineas(texto) : trozos(texto);
      for (let i = 0; i < T.length; i++) {
        await new Promise(r => setTimeout(r)); if (turno !== id) return;          // han pedido otra lectura
        const t0 = performance.now(), { audio } = await decir(modo === 'fonemas' ? T[i] : await fonetizar(T[i]), v, velocidad);
        postMessage({ t: 'audio', id, audio, ms: performance.now() - t0, i, n: T.length }, [audio.buffer]);
      }
      postMessage({ t: 'fin', id });
    } catch (e) { postMessage({ t: 'error', id, e: String(e) }); }
  };
}
