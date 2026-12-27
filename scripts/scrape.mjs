// Relee erdosproblemaday.com y escribe data/data.json. Sin dependencias (Node 22+).
// Uso: npm run scrape      (el servidor también lo ejecuta solo cada DATA_REFRESH_HOURS)
// Entre pasadas completas el servidor llama a quick(): una sola petición a /submissions cada minuto.
//
// El listado /submissions solo muestra las 200 entregas más recientes, así que se recorren las
// páginas de todos los problemas, que listan todas las entregas publicadas de cada uno. De cada
// entrega nueva se lee además su página para guardar qué repositorios de GitHub aportó el autor
// en "Links supplied": con eso se comprueban las reclamaciones de cuenta.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SITE = 'https://erdosproblemaday.com';
const ROOT = new URL('../', import.meta.url);
const OUT = new URL('data/data.json', ROOT);
const SEED = new URL('data/seed.json', ROOT);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(path) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(SITE + path, { headers: { 'user-agent': 'mathmining-ranking/0.1' } });
      if (r.ok) return await r.text();
      if (r.status === 404) return '';
    } catch {}
    await sleep(600 * (i + 1));
  }
  throw new Error('No se pudo leer ' + path);
}
const unesc = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// Una entrega en un listado: <div class="meta">… #708 · 2026-12-13 · Nombre · claimed: SOLVED</div> <h3><a href="/submission/id">…<span class="badge …">VERIFIED</span>
// La web sirve algún nombre con el carácter de sustitución U+FFFD (tildes rotas en origen).
const NAMEFIX = { 'V\uFFFDctor G\uFFFDmez': 'Víctor Gómez' };
const fixName = n => (NAMEFIX[n] || n).replace(/\uFFFD/g, '');
const RE_SUB = /<div class="meta">[^<]*?#(\d+) (?:·|&middot;) (\d{4}-\d\d-\d\d) (?:·|&middot;) (.*?) (?:·|&middot;) claimed: (\w+)<\/div>\s*<h3><a href="\/submission\/(\w+)">[\s\S]*?<span class="badge[^"]*">(\w+)<\/span>/g;
export function parseList(html) {
  return [...html.matchAll(RE_SUB)].map(m => ({ id: m[5], row: [m[5], m[1], m[2], fixName(unesc(m[3])).replace(/[|`\\]/g, ' ').trim(), m[4], m[6]].join('|') }));
}
// Dueños de los repositorios de GitHub del bloque "Links supplied" de una entrega.
export function parseSuppliedGithub(html) {
  const m = html.match(/<div class="links-list">\s*<div class="links-heading[^"]*">\s*Links supplied\s*<\/div>([\s\S]*?)<\/div>/i);
  if (!m) return [];
  const owners = new Set();
  for (const a of m[1].matchAll(/href="https?:\/\/(?:gist\.)?github\.com\/([A-Za-z0-9-]+)(?=[\/"?#])/g)) owners.add(a[1]);
  return [...owners];
}

// Título corto de un problema, del <title> de su página: «Erdős Problem #677: Least common multiples of blocks — Open».
// (Textos de erdosproblemaday.com, usados con permiso.)
export function parseTitle(html) {
  const m = html.match(/<title>[^<]*?#\d+:\s*([^<]*?)\s+—[^<]*<\/title>/);
  return m ? unesc(m[1]).trim() : '';
}

// Temas de un problema, de la ficha "Topics" de su página.
export function parseTopics(html) {
  const m = html.match(/<span class="k">Topics<\/span><span class="v">([\s\S]*?)<\/span><\/div>/);
  return m ? [...m[1].matchAll(/>([^<]+)<\/a>/g)].map(x => unesc(x[1]).trim()) : [];
}

// El tablero entero: estado de cada problema según la base de datos comunitaria, si tiene solución en Lean y su premio.
// Cada casilla: <a href="/problem/3" class="g-openlean lean ours prize" title="#3: open (Lean) · prize $5000">3</a>
// Estados (una letra por problema, en orden): o abierto, f abierto comprobable por cálculo, l abierto con solución en Lean,
// p demostrado, d refutado, s resuelto de otro modo, n independiente en parte, i independiente de ZFC.
const BOARD_CODE = { open: 'o', finite: 'f', openlean: 'l', proved: 'p', disproved: 'd', solved: 's', onesided: 'n', independent: 'i' };
export function parseBoard(html) {
  const cells = [...html.matchAll(/<a href="\/problem\/(\d+)" class="g-(\w+)([^"]*)" title="([^"]*)"/g)];
  if (!cells.length) return null;
  const n = Math.max(...cells.map(m => +m[1]));
  const st = Array(n).fill('o'), lean = Array(n).fill('0'), prize = {};
  for (const m of cells) {
    st[m[1] - 1] = BOARD_CODE[m[2]] || 'o';
    if (/\blean\b/.test(m[3])) lean[m[1] - 1] = '1';
    const pz = m[4].match(/prize (\D?)(\d+)/); if (pz) prize[m[1]] = pz[1] === '$' ? +pz[2] : pz[1] + pz[2]; // en dólares va el número; en otra moneda, el texto («£25»)
  }
  return { st: st.join(''), lean: lean.join(''), prize };
}

// Cuándo se cerró cada problema, según la base de datos comunitaria (github.com/teorth/erdosproblems):
// la fecha en que cambió por última vez su estado informal. Todo lo anterior a la creación de la base
// (31 ago 2025) lleva esa misma fecha. Devuelve { 'AAAA-MM-DD': [números de problema] }.
const DB_URL = 'https://raw.githubusercontent.com/teorth/erdosproblems/main/data/problems.yaml';
const DB_CLOSED = new Set(['proved', 'disproved', 'solved', 'not provable', 'not disprovable', 'independent']);
export function parseClosed(yaml) {
  const out = {};
  for (const b of yaml.split(/\n(?=- number:)/)) {
    const n = b.match(/number: "?(\d+)"?/), s = b.match(/informal_status:\s*\n\s*state: "([^"]*)"\s*\n\s*last_update: "(\d{4}-\d\d-\d\d)"/) || b.match(/\n\s*status:\s*\n\s*state: "([^"]*)"\s*\n\s*last_update: "(\d{4}-\d\d-\d\d)"/);
    if (n && s && DB_CLOSED.has(s[1].replace(/ \(Lean\)$/, ''))) (out[s[2]] ||= []).push(+n[1]);
  }
  return Object.keys(out).length ? Object.fromEntries(Object.entries(out).sort()) : null;
}
async function closedDates(prev) {
  try { const r = await fetch(DB_URL, { headers: { 'user-agent': 'mathmining-ranking/0.1' } }); if (r.ok) { const c = parseClosed(await r.text()); if (c) return c; } } catch {}
  return prev?.board?.closed || {};
}

export async function scrape({ log = () => {} } = {}) {
  let prev = null;
  for (const f of [OUT, SEED]) { try { prev = JSON.parse(await readFile(f, 'utf8')); break; } catch {} }
  const board = await get('/board');
  const nums = [...board.matchAll(/href="\/problem\/(\d+)"/g)].map(m => +m[1]);
  if (!nums.length) throw new Error('No se encontraron problemas en /board: ¿ha cambiado la web?');
  const nProblems = Math.max(...nums);
  const prizeAll = {};
  for (const m of board.matchAll(/title="#(\d+):[^"]*prize \$(\d+)"/g)) prizeAll[m[1]] = +m[2];

  // Estado de cada problema según el tablero: title="#708: open · prize $100"
  const status = {};
  for (const m of board.matchAll(/title="#(\d+): ([^"·]*)/g)) status[m[1]] = m[2].trim();
  const topicsOf = {}, titleOf = {};

  const seen = new Map();
  const add = html => { for (const s of parseList(html)) seen.set(s.id, s.row); };
  add(await get('/submissions'));
  for (let i = 1; i <= nProblems; i += 20) {
    const batch = Array.from({ length: Math.min(20, nProblems - i + 1) }, (_, k) => i + k);
    await Promise.all(batch.map(async n => { const html = await get('/problem/' + n); const before = seen.size; add(html); topicsOf[n] = parseTopics(html); const tt = parseTitle(html); if (tt) titleOf[n] = tt; }));
    log(`${Math.min(i + 19, nProblems)}/${nProblems} problemas · ${seen.size} entregas`);
  }
  if (!seen.size) throw new Error('No se encontraron entregas: ¿ha cambiado el HTML de la web?');
  // Una entrega conocida que no aparece en la pasada solo se retira si su página ya no existe (404).
  for (const row of prev?.rows || []) { const id = row.split('|')[0]; if (!seen.has(id) && await get('/submission/' + id)) { add(await get('/problem/' + row.split('|')[1])); if (!seen.has(id)) seen.set(id, row); } }
  // Nunca se pierde lo ya conocido si una pasada sale incompleta.
  if (prev && seen.size < prev.rows.length * 0.9) throw new Error(`Solo ${seen.size} entregas frente a ${prev.rows.length} anteriores: se descarta esta pasada.`);

  const gh = {};
  const ids = [...seen.keys()];
  const todo = ids.filter(id => !(prev?.gh && id in prev.gh));
  for (const id of ids) if (prev?.gh && id in prev.gh) gh[id] = prev.gh[id];
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async id => { gh[id] = parseSuppliedGithub(await get('/submission/' + id)); }));
    log(`${Math.min(i + 8, todo.length)}/${todo.length} entregas nuevas leídas`);
  }

  const rows = [...seen.values()];
  const used = new Set(rows.map(r => r.split('|')[1]));
  const prize = Object.fromEntries(Object.entries(prizeAll).filter(([k]) => used.has(k)));
  // Estado y temas de los problemas con entregas, para los carteles de la mina.
  const meta = {};
  for (const n of used) meta[n] = [status[n] || '', (topicsOf[n] || (prev?.meta?.[n]?.[1] || '').split(',').filter(Boolean)).join(',')];
  const data = {
    today: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }),
    updatedAt: new Date().toISOString(),
    prize, rows, gh, meta,
    board: { ...parseBoard(board), titles: { ...(prev?.board?.titles || {}), ...titleOf }, closed: await closedDates(prev), topics: Object.fromEntries(nums.filter((n, i) => nums.indexOf(n) === i).map(n => [n, (topicsOf[n] || []).join(',')]).filter(([, t]) => t)), at: new Date().toISOString() },
  };
  await mkdir(new URL('data/', ROOT), { recursive: true });
  const tmp = new URL('data/data.json.tmp', ROOT);
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, OUT);
  return { total: rows.length, nuevas: todo.length, premios: Object.keys(prize).length };
}

// Pasada ligera: una sola petición al listado de las 200 entregas más recientes. Añade las nuevas y
// corrige los veredictos que hayan cambiado; solo lee más páginas cuando aparece algo nuevo.
export async function quick() {
  let prev = null;
  try { prev = JSON.parse(await readFile(OUT, 'utf8')); } catch { return { changed: false, sinBase: true }; }
  const list = parseList(await get('/submissions'));
  if (!list.length) throw new Error('El listado /submissions llegó vacío: ¿ha cambiado el HTML de la web?');
  const byId = new Map(prev.rows.map(r => [r.split('|')[0], r]));
  const nuevas = [], cambiadas = [];
  for (const s of list) {
    const old = byId.get(s.id);
    if (!old) nuevas.push(s.id); else if (old !== s.row) cambiadas.push(s.id);
    byId.set(s.id, s.row);
  }
  // El tablero se relee como mucho cada 3 horas (cambia poco), o al momento si llega una entrega nueva.
  let board = prev.board, boardChanged = false;
  if (!board || nuevas.length || Date.now() - Date.parse(board.at || 0) > 3 * 3600e3) {
    const b = parseBoard(await get('/board'));
    if (b) { boardChanged = !board || b.st !== board.st || b.lean !== board.lean || JSON.stringify(b.prize) !== JSON.stringify(board.prize); board = { ...b, titles: board?.titles || {}, closed: board?.closed || {}, topics: board?.topics || {}, at: new Date().toISOString() }; }
  }
  if (!nuevas.length && !cambiadas.length) {
    if (board !== prev.board) { const tmp = new URL('data/data.json.tmp', ROOT); await writeFile(tmp, JSON.stringify({ ...prev, board, ...(boardChanged ? { updatedAt: new Date().toISOString() } : {}) })); await rename(tmp, OUT); }
    return { changed: boardChanged };
  }
  const gh = { ...(prev.gh || {}) }, meta = { ...(prev.meta || {}) }, prize = { ...(prev.prize || {}) };
  for (const id of nuevas) gh[id] = parseSuppliedGithub(await get('/submission/' + id));
  const probs = new Set(nuevas.map(id => byId.get(id).split('|')[1]).filter(n => !(n in meta)));
  if (probs.size) {
    const board = await get('/board');
    for (const n of probs) {
      const t = board.match(new RegExp(`title="#${n}: ([^"·]*)(?:[^"]*prize \\$(\\d+))?"`));
      meta[n] = [t ? t[1].trim() : '', parseTopics(await get('/problem/' + n)).join(',')];
      if (t && t[2]) prize[n] = +t[2];
    }
  }
  const data = { ...prev, today: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }), updatedAt: new Date().toISOString(), prize, rows: [...byId.values()], gh, meta, board };
  const tmp = new URL('data/data.json.tmp', ROOT);
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, OUT);
  return { changed: true, nuevas: nuevas.length, cambiadas: cambiadas.length, total: data.rows.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await scrape({ log: t => process.stdout.write('\r' + t.padEnd(60)) });
  console.log(`\n${r.total} entregas (${r.nuevas} nuevas), ${r.premios} problemas con premio. data/data.json actualizado.`);
}
