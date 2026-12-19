// Incrusta data/data.json en una copia estática de la página (la que se publica sin servidor).
// Uso: node scripts/embed.mjs ruta/a/index.html [otra.html…]
// Sustituye las constantes PRIZE, RAW, TODAY y PMETA. Sale con código 3 si no cambió nada.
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
  if (html !== before) { await writeFile(file, html); changed = true; }
  console.log(`${file}: ${html !== before ? 'actualizada' : 'sin cambios'} (${data.rows.length} entregas, ${data.today})`);
}
process.exit(changed ? 0 : 3);
