// Incrusta data/data.json en una copia estática de la página (la que se publica sin servidor).
// Uso: node scripts/embed.mjs ruta/a/index.html [otra.html…]
// Sustituye las constantes PRIZE, RAW, TODAY, PMETA, NOORIG (soluciones valoradas como no originales, data/valoracion.json) y BOARD (el tablero de problemas, si la página lo lleva). Sale con código 3 si no cambió nada.
import { readFile, writeFile } from 'node:fs/promises';

const data = JSON.parse(await readFile(new URL('../data/data.json', import.meta.url), 'utf8'));
const val = await readFile(new URL('../data/valoracion.json', import.meta.url), 'utf8').then(JSON.parse, () => ({}));
const noorig = Object.fromEntries(Object.entries(val).filter(([, v]) => ['repetida', 'conocido', 'reenvio'].includes(v.o)).map(([id, v]) => [id, v.why || '']));
const js = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
let changed = false;
for (const file of process.argv.slice(2)) {
  let html = await readFile(file, 'utf8');
  const before = html;
  const sub = (re, text) => { if (!re.test(html)) throw new Error(`${file}: falta el marcador ${re}`); html = html.replace(re, () => text); };
  sub(/const PRIZE=\{[^}]*\};/, `const PRIZE=${js(data.prize)};`);
  sub(/const RAW=`[^`]*`;/, 'const RAW=`' + data.rows.join('\n') + '`;');
  sub(/const TODAY='[^']*';/, `const TODAY='${data.today}';`);
  sub(/const PMETA=\{.*\};/, `const PMETA=${js(data.meta)};`);
  if (/const NOORIG=\{[^\n]*\};/.test(html)) sub(/const NOORIG=\{[^\n]*\};/, `const NOORIG=${js(noorig)};`);
  if (data.board && /const BOARD=\{.*\};/.test(html)) sub(/const BOARD=\{.*\};/, `const BOARD=${js({ st: data.board.st, lean: data.board.lean, prize: data.board.prize, topics: data.board.topics, closed: data.board.closed || {}, titles: data.board.titles || {} })};`);
  if (html !== before) { await writeFile(file, html); changed = true; }
  console.log(`${file}: ${html !== before ? 'actualizada' : 'sin cambios'} (${data.rows.length} entregas, ${data.today})`);
}
process.exit(changed ? 0 : 3);
