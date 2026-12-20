// Incrusta data/data.json en una copia estática de la página (la que se publica sin servidor).
// Uso: node scripts/embed.mjs ruta/a/index.html [otra.html…]
// Sustituye las constantes PRIZE, RAW, TODAY, PMETA y BOARD (el tablero de problemas, si la página lo lleva). Sale con código 3 si no cambió nada.
import { readFile, writeFile } from 'node:fs/promises';

const data = JSON.parse(await readFile(new URL('../data/data.json', import.meta.url), 'utf8'));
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
  if (data.board && /const BOARD=\{.*\};/.test(html)) sub(/const BOARD=\{.*\};/, `const BOARD=${js({ st: data.board.st, lean: data.board.lean, prize: data.board.prize, topics: data.board.topics, closed: data.board.closed || {}, titles: data.board.titles || {} })};`);
  if (html !== before) { await writeFile(file, html); changed = true; }
  console.log(`${file}: ${html !== before ? 'actualizada' : 'sin cambios'} (${data.rows.length} entregas, ${data.today})`);
}
process.exit(changed ? 0 : 3);
