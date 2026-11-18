// Colmena v1 — panel en vivo de agentes de Claude Code.
// Sin dependencias: solo Node (http + fs). Ejecuta:  node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.COLMENA_PORT || 4000);
const TRABADO_SEG = 90; // sin eventos mientras trabaja => "¿trabado?"
const precios = JSON.parse(fs.readFileSync(path.join(__dirname, 'precios.json'), 'utf8'));
const NOMBRES = ['Yei', 'Gael', 'Vera', 'Guido', 'Luna', 'Teo', 'Mia', 'Nico', 'Sol', 'Bruno', 'Ana', 'Leo'];

const agentes = new Map();   // id -> agente
const clientes = new Set();  // conexiones SSE abiertas
const lectores = new Map();  // ruta transcript -> { offset, resto, mensajes: Map(id -> {modelo, usage}) }
let contadorNombres = 0;

// ---------- Lectura incremental de transcripts (.jsonl) ----------
function leerTranscript(ruta) {
  if (!ruta || !fs.existsSync(ruta)) return null;
  let l = lectores.get(ruta);
  if (!l) { l = { offset: 0, resto: '', mensajes: new Map(), ultimo: null }; lectores.set(ruta, l); }
  const tam = fs.statSync(ruta).size;
  if (tam < l.offset) { l.offset = 0; l.resto = ''; l.mensajes.clear(); } // archivo reiniciado
  if (tam > l.offset) {
    const fd = fs.openSync(ruta, 'r');
    const buf = Buffer.alloc(tam - l.offset);
    fs.readSync(fd, buf, 0, buf.length, l.offset);
    fs.closeSync(fd);
    l.offset = tam;
    const lineas = (l.resto + buf.toString('utf8')).split('\n');
    l.resto = lineas.pop(); // última línea puede estar incompleta
    for (const linea of lineas) {
      if (!linea.includes('"usage"')) continue;
      try {
        const m = JSON.parse(linea).message;
        if (m && m.usage && m.id) {
          l.mensajes.set(m.id, { modelo: m.model, usage: m.usage }); // ids repetidos => se queda el último
          l.ultimo = { modelo: m.model, usage: m.usage };
        }
      } catch { /* línea corrupta, se ignora */ }
    }
  }
  let costo = 0;
  for (const { modelo, usage: u } of l.mensajes.values()) {
    const p = precios.modelos[modelo] || precios.por_defecto;
    const cacheWrite5m = u.cache_creation?.ephemeral_5m_input_tokens ?? u.cache_creation_input_tokens ?? 0;
    const cacheWrite1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    costo += ((u.input_tokens || 0) * p.input
      + cacheWrite5m * p.input * 1.25
      + cacheWrite1h * p.input * 2
      + (u.cache_read_input_tokens || 0) * p.cache_read
      + (u.output_tokens || 0) * p.output) / 1e6;
  }
  const u = l.ultimo?.usage;
  const contexto = u ? (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0) : 0;
  return { costo, contexto, modelo: l.ultimo?.modelo };
}

// ---------- Estado de agentes ----------
function obtenerAgente(id, datos) {
  let a = agentes.get(id);
  if (!a) {
    a = {
      id, nombre: NOMBRES[contadorNombres++ % NOMBRES.length],
      padre: null, tipo: 'principal', sala: path.basename(datos.cwd || '') || 'sin-sala',
      tarea: '', ahora: 'Iniciando', estado: 'activo', modelo: '', contexto: 0, costo: 0,
      inicio: Date.now(), ultimoEvento: Date.now(), transcript: null, subagentes: 0,
    };
    agentes.set(id, a);
  }
  return a;
}

function resumirHerramienta(nombre, input = {}) {
  const det = input.description || input.command || input.file_path || input.pattern || input.url || input.query || '';
  return `${nombre}${det ? ': ' + String(det).slice(0, 70) : ''}`;
}

// Limpia el prompt: quita mensajes inyectados por el sistema y resume slash commands.
function limpiarPrompt(texto) {
  const s = String(texto || '');
  const compacta = (x) => x.replace(/\s+/g, ' ').trim().slice(0, 90);
  const cmd = s.match(/<command-name>\s*([\s\S]*?)\s*<\/command-name>/i);
  if (cmd) {
    const args = s.match(/<command-args>([\s\S]*?)<\/command-args>/i);
    return compacta(`${cmd[1]} ${args ? args[1] : ''}`);
  }
  const limpio = s
    .replace(/<([a-z][\w]*(?:-[\w]+)+)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, ' ') // bloques con guiones
    .replace(/<\/?[a-z][\w]*(?:-[\w]+)+(?:\s[^>]*)?>/gi, ' ');               // etiquetas sueltas
  return compacta(limpio);
}

function procesarEvento(e) {
  const evento = e.hook_event_name;
  const sesion = e.session_id || 'desconocida';
  const esSub = Boolean(e.agent_id);
  const id = esSub ? `${sesion}:${e.agent_id}` : sesion;
  const a = obtenerAgente(id, e);
  a.ultimoEvento = Date.now();
  if (e.cwd) a.sala = path.basename(e.cwd);
  if (esSub) {
    a.padre = sesion; a.tipo = e.agent_type || 'subagente';
    const p = agentes.get(sesion); if (p) a.sala = p.sala;
  }
  const t = e.agent_transcript_path || (!esSub && e.transcript_path);
  if (t) a.transcript = t;

  switch (evento) {
    case 'SessionStart': a.ahora = 'Listo'; a.estado = 'esperando'; break;
    case 'UserPromptSubmit': {
      const tarea = limpiarPrompt(e.prompt);
      if (tarea) a.tarea = tarea;
      a.ahora = 'Pensando'; a.estado = 'activo'; break;
    }
    case 'PreToolUse':
      a.estado = 'activo';
      if (e.tool_name === 'Agent' || e.tool_name === 'Task') {
        const i = e.tool_input || {};
        a.ahora = `Delegando a ${i.subagent_type || 'subagente'}: ${String(i.description || '').slice(0, 50)}`;
      } else a.ahora = resumirHerramienta(e.tool_name, e.tool_input);
      break;
    case 'PostToolUse': a.ahora = 'Pensando'; a.estado = 'activo'; break;
    case 'Notification': a.ahora = String(e.message || 'Necesita tu atención').slice(0, 90); a.estado = 'atencion'; break;
    case 'SubagentStart': {
      a.ahora = 'Arrancando'; a.estado = 'activo';
      const p = agentes.get(sesion); if (p) p.subagentes++;
      break;
    }
    case 'SubagentStop': a.ahora = 'Terminó'; a.estado = 'terminado'; break;
    case 'Stop': a.ahora = 'Terminó su turno'; a.estado = 'esperando'; break;
    case 'SessionEnd': a.ahora = 'Sesión cerrada'; a.estado = 'cerrado'; break;
    default: a.ahora = evento || 'Evento';
  }

  const datos = leerTranscript(a.transcript);
  if (datos) { a.costo = datos.costo; a.contexto = datos.contexto; if (datos.modelo) a.modelo = datos.modelo; }
  emitir();
}

// ---------- Envío en vivo (Server-Sent Events) ----------
function foto() {
  const ahora = Date.now();
  const lista = [...agentes.values()].map(a => ({
    ...a,
    trabado: a.estado === 'activo' && (ahora - a.ultimoEvento) / 1000 > TRABADO_SEG,
    segundos: Math.round((ahora - a.inicio) / 1000),
  }));
  // Delegaciones activas del líder
  for (const a of lista) {
    const hijos = lista.filter(h => h.padre === a.id && h.estado === 'activo').length;
    a.coordinando = hijos;
  }
  return { agentes: lista, total: lista.reduce((s, a) => s + a.costo, 0), ts: ahora };
}
function emitir() {
  const msg = `data: ${JSON.stringify(foto())}\n\n`;
  for (const c of clientes) c.write(msg);
}
setInterval(emitir, 5000); // refresca tiempos y detección de "trabado"

// Limpia sesiones cerradas hace más de 30 min
setInterval(() => {
  const lim = Date.now() - 30 * 60 * 1000;
  for (const [id, a] of agentes) if (['cerrado', 'terminado'].includes(a.estado) && a.ultimoEvento < lim) agentes.delete(id);
}, 60 * 1000);

// ---------- Servidor HTTP ----------
const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/event') {
    let cuerpo = '';
    req.on('data', c => { cuerpo += c; if (cuerpo.length > 5e6) req.destroy(); });
    req.on('end', () => {
      try { procesarEvento(JSON.parse(cuerpo)); res.writeHead(204).end(); }
      catch (err) { res.writeHead(400).end(String(err.message)); }
    });
    return;
  }
  if (req.url === '/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(foto())}\n\n`);
    clientes.add(res);
    req.on('close', () => clientes.delete(res));
    return;
  }
  if (req.url === '/api/agentes') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(foto())); return; }
  const paginas = { '/': 'index.html', '/index.html': 'index.html', '/oficina': 'oficina.html', '/oficina3d': 'oficina3d.html' };
  const ruta = req.url.split('?')[0];
  if (paginas[ruta]) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(__dirname, 'public', paginas[ruta])).pipe(res);
    return;
  }
  // Módulos JS compartidos (public/js/*.js), sin permitir salir de la carpeta
  if (/^\/js\/[\w-]+\.js$/.test(ruta)) {
    const archivo = path.join(__dirname, 'public', ruta);
    if (fs.existsSync(archivo)) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      fs.createReadStream(archivo).pipe(res);
      return;
    }
  }
  res.writeHead(404).end('No encontrado');
});

// Solo escucha en tu máquina (no expuesto a la red)
server.listen(PORT, '127.0.0.1', () => console.log(`Colmena lista en http://localhost:${PORT}`));
