// Hook de Claude Code: recibe el evento por stdin y lo reenvía a Colmena.
// Nunca bloquea a Claude: si el servidor no está corriendo, sale en silencio.
const PORT = process.env.COLMENA_PORT || 4000;
let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => { entrada += c; });
process.stdin.on('end', async () => {
  try {
    await fetch(`http://127.0.0.1:${PORT}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: entrada,
      signal: AbortSignal.timeout(800),
    });
  } catch { /* servidor apagado: ignorar */ }
  process.exit(0);
});
