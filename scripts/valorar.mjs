// Valoración de las entregas que puntúan: ¿es trabajo nuevo y propio, o repite algo que ya existía?
// Las reglas están en REGLAS-VALORACION.md. La decisión se toma leyendo la revisión de cada entrega.
//   node scripts/valorar.mjs                      lista las entregas VERIFIED o PARTIAL sin valorar, con su veredicto
//   node scripts/valorar.mjs soluciones           repaso: lista las soluciones ya valoradas que conservan la gema
//   node scripts/valorar.mjs set <id> <original|gris|repetida|conocido|reenvio> ["motivo breve en español"]
// repetida (soluciones) deja la entrega en escombro; conocido y reenvio (parciales), en carbón. embed.mjs y server.mjs lo aplican.
import { readFile, writeFile } from 'node:fs/promises';
const at = f => new URL('../data/' + f, import.meta.url);
const data = JSON.parse(await readFile(at('data.json'), 'utf8'));
const val = await readFile(at('valoracion.json'), 'utf8').then(JSON.parse, () => ({}));
const rows = data.rows.map(r => r.split('|')).filter(r => r[5] === 'VERIFIED' || r[5] === 'PARTIAL');
const VALUES = ['original', 'gris', 'repetida', 'conocido', 'reenvio'];
const [cmd, id, o, why = ''] = process.argv.slice(2);
if (cmd === 'set') {
  const r = rows.find(r => r[0] === id);
  if (!r) throw new Error('No hay una entrega que puntúe con id ' + id);
  if (!VALUES.includes(o)) throw new Error('Valor no válido: ' + o);
  const sol = r[4] === 'SOLVED' && r[5] === 'VERIFIED';
  if (o === 'repetida' && !sol) throw new Error('«repetida» es para soluciones; en un parcial usa conocido o reenvio');
  if ((o === 'conocido' || o === 'reenvio') && sol) throw new Error('En una solución usa repetida');
  val[id] = { p: +r[1], who: r[3], o, why, on: data.today, v: r[4] + '/' + r[5] };
  await writeFile(at('valoracion.json'), JSON.stringify(val, null, 1));
  console.log(`${id} (#${r[1]}, ${r[3]}): ${o}${why ? ' · ' + why : ''}`);
} else {
  // pistas: frases con las que la revisión suele avisar; no deciden, solo señalan dónde mirar
  const HINT = /(theorem|proof|mathematics) (is|are) [^ ]+'s|\breplay\b|not a first solution|not new|not the first|pointer to|points to|already|does not newly|classical|standard facts|replicat|known|superseded by|duplicate of|same (note|result|submission)|sent (again|twice)|three times/i;
  const text = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');
  // también vuelve a listar las ya valoradas cuyo veredicto cambió después (p. ej. PARTIAL provisional que sube a VERIFIED)
  const todo = cmd === 'soluciones' ? rows.filter(r => r[4] === 'SOLVED' && r[5] === 'VERIFIED' && val[r[0]] && val[r[0]].o !== 'repetida')
    : rows.filter(r => !val[r[0]] || (val[r[0]].v && val[r[0]].v !== r[4] + '/' + r[5]));
  for (const r of todo) {
    const sol = r[4] === 'SOLVED' && r[5] === 'VERIFIED';
    const t = text(await (await fetch('https://erdosproblemaday.com/submission/' + r[0])).text());
    const v = t.indexOf('Verdict:'), body = t.slice(v, v + 6000), k = body.indexOf('Reviewed'), c = body.indexOf('Context');
    const head = body.slice(0, sol ? 900 : k > 0 && k < 800 ? k : 450);
    const h = (sol ? body : head).match(HINT);
    console.log(`\n## ${r[0]} · #${r[1]} · ${r[3]} · ${r[2]} · ${sol ? 'SOLUCIÓN' : 'parcial ' + r[5]}${h ? ' · PISTA «' + h[0] + '»' : ''}\n${head}${sol ? '\nCONTEXTO: ' + (c > 0 ? body.slice(c, c + 700) : '-') : ''}`);
    await new Promise(r => setTimeout(r, 800));
  }
  console.log(`\n${todo.length} sin valorar de ${rows.length} entregas que puntúan.`);
}
