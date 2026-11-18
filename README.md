# Colmena v1

Panel en vivo para ver qué hace cada agente de Claude Code: estado, tarea, contexto usado, tiempo y costo estimado.

## Cómo funciona

```
Claude Code ──hook──> hook.js ──POST /event──> server.js ──SSE /stream──> public/index.html
                                                   │
                                                   └─ lee el transcript .jsonl para tokens y costo
```

- **hook.js**: Claude Code lo ejecuta en cada evento (prompt, uso de herramienta, subagente, permiso, fin). Reenvía el JSON al servidor. Si el servidor está apagado no hace nada y no bloquea a Claude.
- **server.js**: guarda el estado de cada agente y lo empuja al navegador en tiempo real. Sin dependencias.
- **precios.json**: tarifas por millón de tokens. Con suscripción el costo es un estimado equivalente a la API.

## Uso

```bash
npm start                 # arranca el panel en http://localhost:4000
npm run instalar          # agrega los hooks a ~/.claude/settings.json (con respaldo)
npm run quitar            # los quita
```

Abre una sesión **nueva** de Claude Code y aparecerá en el panel.

## Estados

| Color | Significa |
|---|---|
| Verde parpadeando | Trabajando |
| Azul | Terminó su turno, esperando instrucción |
| Ámbar | Necesita tu atención (permiso o respuesta) |
| Rojo | ¿Trabado? Más de 90 s sin eventos mientras trabajaba |
| Gris | Terminado o cerrado |

El contexto se pinta ámbar desde 150k tokens y rojo desde 400k.

## Oficina 2D (v2)

Abre http://localhost:4000/oficina. Para verla llena sin agentes reales: http://localhost:4000/oficina?demo=1

- Cada **sala** es un proyecto (carpeta) y cada **escritorio con su muñeco** es un agente. Los subagentes llevan gorrita amarilla y se sientan en la sala de su líder.
- El muñeco **teclea** y la pantalla corre código mientras trabaja. Encima aparece una burbuja: `…` pensando, `»` coordinando, `z` esperando, `!` necesita permiso (ámbar), `?` trabado (rojo).
- Cuando un agente termina, la silla queda vacía.
- Las líneas moradas punteadas van del líder a los subagentes que están trabajando.
- Rueda para hacer zoom, arrastrar para moverte, clic en un muñeco para ver su detalle.
- Todo se dibuja con Canvas 2D; no necesita imágenes ni librerías.

## Oficina 3D (v3)

Abre http://localhost:4000/oficina3d (demo: `?demo=1`). Es una vista separada de la 2D: cada una vive en su propio archivo y puedes usar la que quieras.

- Vista isométrica voxel con Three.js: salas con paredes, ventanas nocturnas, lámpara y sombras; escritorios con monitor cuya pantalla muestra el código que corre.
- Los muñecos teclean (brazos), se reclinan cuando esperan, giran la cabeza cuando piensan y tiemblan si están trabados.
- Cubitos de luz viajan por las líneas de delegación del líder a cada subagente activo.
- Arrastrar: girar · Clic derecho: mover · Rueda: zoom · Clic en un muñeco o su tarjeta: detalle.
- Necesita internet la primera vez: Three.js se descarga de unpkg.com.

## Estructura

```
server.js            servidor (eventos, SSE, páginas)
hook.js              hook que Claude Code ejecuta en cada evento
instalar-hooks.js    instala/quita los hooks
precios.json         tarifas para estimar costo
public/index.html    tabla
public/oficina.html  oficina 2D (Canvas, sin dependencias)
public/oficina3d.html oficina 3D (Three.js)
public/js/datos.js   fuente de datos (en vivo o demo) y utilidades compartidas
```
