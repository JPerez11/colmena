// Instala (o quita) los hooks de Colmena en ~/.claude/settings.json.
// Uso:  node instalar-hooks.js            -> instala
//       node instalar-hooks.js --quitar   -> desinstala
// Siempre guarda un respaldo antes de tocar el archivo.
const fs = require('fs');
const os = require('os');
const path = require('path');

const ajustes = path.join(os.homedir(), '.claude', 'settings.json');
const hookPath = path.join(__dirname, 'hook.js').replace(/\\/g, '/');
const comando = `node "${hookPath}"`;
const MARCA = 'colmena/hook.js';
const EVENTOS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification',
  'SubagentStart', 'SubagentStop', 'Stop', 'SessionEnd'];
const CON_MATCHER = new Set(['PreToolUse', 'PostToolUse']);

const quitar = process.argv.includes('--quitar');
const config = fs.existsSync(ajustes) ? JSON.parse(fs.readFileSync(ajustes, 'utf8')) : {};

const respaldo = `${ajustes}.respaldo-${Date.now()}`;
if (fs.existsSync(ajustes)) fs.copyFileSync(ajustes, respaldo);

config.hooks = config.hooks || {};
for (const ev of EVENTOS) {
  // Elimina instalaciones previas de Colmena (sin tocar tus otros hooks)
  const grupos = (config.hooks[ev] || [])
    .map(g => ({ ...g, hooks: (g.hooks || []).filter(h => !String(h.command || '').includes(MARCA)) }))
    .filter(g => g.hooks.length);
  if (!quitar) {
    const grupo = { hooks: [{ type: 'command', command: comando, timeout: 5 }] };
    if (CON_MATCHER.has(ev)) grupo.matcher = '*';
    grupos.push(grupo);
  }
  if (grupos.length) config.hooks[ev] = grupos; else delete config.hooks[ev];
}
if (!Object.keys(config.hooks).length) delete config.hooks;

fs.writeFileSync(ajustes, JSON.stringify(config, null, 2) + '\n');
console.log(quitar ? 'Hooks de Colmena quitados.' : `Hooks de Colmena instalados -> ${comando}`);
if (fs.existsSync(respaldo)) console.log(`Respaldo: ${respaldo}`);
console.log('Las sesiones nuevas de Claude Code ya enviarán eventos (las abiertas pueden necesitar reiniciarse).');
