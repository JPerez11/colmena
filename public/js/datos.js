// Módulo compartido de Colmena: fuente de datos (en vivo o demo) y utilidades.
// Lo usa la oficina 3D. Uso:  import { iniciarFuente, estadoVisual } from '/js/datos.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const pick = (arr, s) => arr[hash(s) % arr.length];
export const k = n => n ? (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n)) : '—';
export const dinero = n => n < 0.01 && n > 0 ? '<$0.01' : '$' + n.toFixed(2);
export const tiempo = s => { const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s % 60).padStart(2, '0')}`; };
export const modeloCorto = m => (m || '').replace('claude-', '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1');
export const recortar = (s, n) => (s = String(s || '')).length > n ? s.slice(0, n - 1) + '…' : s;

export const COLOR_ESTADO = {
  activo: '#4ade80', pensando: '#4ade80', coordinando: '#a78bfa', esperando: '#60a5fa',
  atencion: '#f59e0b', trabado: '#ef4444', terminado: '#6b7280', cerrado: '#6b7280',
};

export function estadoVisual(a) {
  if (a.trabado) return 'trabado';
  if (a.estado === 'activo' && a.coordinando > 0) return 'coordinando';
  if (a.estado === 'activo' && /^Pensando/.test(a.ahora)) return 'pensando';
  return a.estado;
}

// Ordena agentes por sala: líder seguido de sus subagentes.
export function agruparPorSala(agentes) {
  const porSala = new Map();
  const principales = agentes.filter(a => !a.padre || !agentes.some(p => p.id === a.padre));
  for (const p of principales) {
    if (!porSala.has(p.sala)) porSala.set(p.sala, []);
    porSala.get(p.sala).push(p, ...agentes.filter(h => h.padre === p.id));
  }
  return new Map([...porSala.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Inicia la fuente de datos. Con ?demo=1 en la URL genera agentes de mentira.
 * @param {(datos:{agentes:any[], total:number}) => void} alRecibir
 * @param {(estado:'ok'|'mal'|'demo') => void} alConectar
 */
export function iniciarFuente(alRecibir, alConectar = () => {}) {
  if (new URLSearchParams(location.search).has('demo')) return iniciarDemo(alRecibir, alConectar);
  const es = new EventSource('/stream');
  es.onopen = () => alConectar('ok');
  es.onmessage = ev => alRecibir(JSON.parse(ev.data));
  es.onerror = () => alConectar('mal');
}

function iniciarDemo(alRecibir, alConectar) {
  alConectar('demo');
  const base = Date.now();
  const mk = (id, nombre, sala, extra) => ({ id, nombre, sala, padre: null, tipo: 'principal', modelo: 'claude-opus-5-5', tarea: '', ahora: 'Pensando', estado: 'activo', contexto: 40000, costo: 0.2, segundos: 60, coordinando: 0, trabado: false, ...extra });
  const agentes = [
    mk('t1', 'Yei', 'tienda-cafe', { tarea: 'Login, pagos y reportes en paralelo', contexto: 153200, costo: 1.84 }),
    mk('t1:a', 'Gael', 'tienda-cafe', { padre: 't1', tipo: 'general-purpose', modelo: 'claude-sonnet-5-5', ahora: 'Edit: src/auth/login.ts', contexto: 47500 }),
    mk('t1:b', 'Vera', 'tienda-cafe', { padre: 't1', tipo: 'general-purpose', modelo: 'claude-sonnet-5-5', ahora: 'Bash: npm test pagos', contexto: 61200 }),
    mk('t1:c', 'Guido', 'tienda-cafe', { padre: 't1', tipo: 'Explore', modelo: 'claude-haiku-5-5', ahora: 'Grep: reportes', contexto: 18900 }),
    mk('b1', 'Luna', 'blog-recetas', { tarea: 'Arreglar el buscador', ahora: 'Bash necesita permiso', estado: 'atencion', contexto: 97900, costo: 0.61 }),
    mk('b2', 'Teo', 'blog-recetas', { tarea: 'Mejorar SEO', ahora: 'Terminó su turno', estado: 'esperando', contexto: 33100, costo: 0.12 }),
    mk('p1', 'Mia', 'panel-ventas', { tarea: 'Gráficas de ventas', ahora: 'Write: src/charts.tsx', contexto: 118900, costo: 0.95 }),
    mk('p2', 'Nico', 'panel-ventas', { tarea: 'Migrar base de datos', ahora: 'Bash: prisma migrate', trabado: true, contexto: 210400, costo: 1.2 }),
    mk('p1:a', 'Sol', 'panel-ventas', { padre: 'p1', tipo: 'Explore', estado: 'terminado', ahora: 'Terminó', contexto: 12000 }),
  ];
  const acciones = ['Pensando', 'Read: src/index.ts', 'Edit: src/app.tsx', 'Bash: npm run build', 'Grep: TODO', 'Pensando', 'Write: README.md'];
  const tick = () => {
    for (const a of agentes) {
      a.segundos = Math.round((Date.now() - base) / 1000) + 60 + (hash(a.id) % 300);
      if (a.estado === 'activo' && !a.trabado && Math.random() < 0.35) a.ahora = pick(acciones, a.id + Date.now());
      if (a.estado === 'activo') { a.contexto += Math.round(Math.random() * 900); a.costo += Math.random() * 0.01; }
    }
    agentes[0].coordinando = agentes.filter(h => h.padre === 't1' && h.estado === 'activo').length;
    agentes[0].ahora = `Coordinando ${agentes[0].coordinando} agentes`;
    alRecibir({ agentes: agentes.map(a => ({ ...a })), total: agentes.reduce((s, a) => s + a.costo, 0) });
  };
  tick(); setInterval(tick, 1500);
}
