// Genera las imágenes de vista previa (las que salen al pegar un enlace en redes) y las rutas estáticas
// de cada minero y de cada cuadrilla.
//
//   node scripts/cards.mjs site/index.html site [https://mathmining.xyz]
//
// Escribe en la carpeta de salida:
//   og.png                    tarjeta de la web (el poblado y los primeros de la mina)
//   m/<minero>/og.png         tarjeta de cada minero (su galería y sus cifras)
//   m/<minero>/index.html     página mínima con esa tarjeta que lleva a la ficha (#/m/<minero>)
//   <cuadrilla>/index.html    copia de la página para que la ruta de cada cuadrilla exista
//   que-es/index.html         entrada a la página «Qué es MathMining» (#/que-es)
//   yacimiento/[<filtro>/]    og.png e index.html de cada filtro del yacimiento (el enlace que da «Compartir»)
//
// Las imágenes son capturas de la propia página en modo tarjeta, así llevan el mismo arte que la web.
// Los datos y las reglas de puntuación también se leen de la página, para no tener dos copias que se desvíen.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---- datos y reglas, sacados de la página ----
export function readPage(html) {
  const grab = (re, what) => { const m = html.match(re); if (!m) throw new Error('No se encontró en la página: ' + what); return m[0]; };
  const code = [
    grab(/const PRIZE=\{.*?\};/, 'PRIZE'), (html.match(/const BOARD=\{.*\};/) || ['const BOARD={prize:{}};'])[0], (html.match(/const BAG=\[[^\]]*\]/) || ['const BAG=[1e9,0]'])[0] + ';', (html.match(/const NOTICE=\{.*?\};/) || ['const NOTICE={};'])[0], grab(/const RAW=`[^`]*`;/, 'RAW'), grab(/const TODAY='[^']*';/, 'TODAY'),
    grab(/const GEMS=\{[\s\S]*?\n\};/, 'GEMS'), grab(/const ORDER=\[.*?\];/, 'ORDER'), (html.match(/const RSCALE=[^\n]*\n/) || [''])[0], grab(/const val=.*?;/, 'val'),
    grab(/function gemOf\([\s\S]*?\n\}/, 'gemOf'), grab(/const ALIAS=\{.*?\};/, 'ALIAS'), grab(/const norm=.*\n/, 'norm'),
    grab(/const slugOf=.*\n/, 'slugOf'), grab(/const hash=.*\n/, 'hash'), grab(/const CREWS=\{.*\n/, 'CREWS'), (html.match(/const NOORIG=\{[^\n]*\};/) || ['const NOORIG={};'])[0],
  ].join('\n');
  // la puntuación nueva entra sola a la hora del aviso (NOTICE.at): `val` la mira en globalThis.__sc2, igual que en la página
  const { BOARD, BAG, NOTICE, RSCALE, PRIZE, RAW, TODAY, GEMS, ORDER, val, gemOf, norm, slugOf, hash, CREWS, NOORIG } =
    new Function(code + '\nreturn {BOARD,BAG,NOTICE,RSCALE:typeof RSCALE==="undefined"?null:RSCALE,PRIZE,RAW,TODAY,GEMS,ORDER,val,gemOf,norm,slugOf,hash,CREWS,NOORIG};')();
  const SUBS = RAW.trim().split('\n').map(l => { const [id, p, d, who, claim, ver] = l.split('|'); return { id, p: +p, d, who: norm(who), raw: who, g: (g => NOORIG[id] == null ? g : g === 'rub' ? 'car' : g === 'dia' || g === 'esm' ? 'tar' : g)(gemOf(claim, ver, +p)) }; });
  // quien publica primero la solución se la queda; lo que llega después es escombro
  const FIRST = {};
  for (const s of SUBS) if ((s.g === 'dia' || s.g === 'esm') && (!FIRST[s.p] || s.d < FIRST[s.p])) FIRST[s.p] = s.d;
  for (const s of SUBS) s.e = (s.g === 'dia' || s.g === 'rub' || s.g === 'esm') && FIRST[s.p] && s.d > FIRST[s.p] ? 'tar' : s.g;
  const SC2 = !!(NOTICE.live && NOTICE.at && RSCALE && Date.now() >= Date.parse(NOTICE.at));
  globalThis.__sc2 = SC2;
  // el saco: solo puntúan las gemas más valiosas de cada minero; los rubíes que no caben quedan fuera (como RUBX en la página)
  if (SC2) {
    const M = {}, F = RSCALE[1].flatMap(([v, n]) => Array(n).fill(v)), prize = p => PRIZE[p] || BOARD.prize[p] ? 1.5 : 1;
    for (const s of SUBS) { const q = M[s.who] ??= { sol: new Set(), r: [] }; if (s.e === 'dia' || s.e === 'esm') q.sol.add(s.p); else if (s.e === 'rub') q.r.push(s); }
    for (const q of Object.values(M)) {
      const k = {}, L = q.r.filter(s => !q.sol.has(s.p)).sort((a, b) => a.d.localeCompare(b.d));
      for (const s of L) s.v = (F[(k[s.p] = (k[s.p] || 0) + 1) - 1] || 0) * prize(s.p);
      L.sort((a, b) => b.v - a.v || a.d.localeCompare(b.d));
      for (const s of L.slice(Math.max(0, BAG[0] + BAG[1] * q.sol.size))) s.x = true;
    }
  }
  const m = new Map();
  for (const s of SUBS) {
    if (s.who === 'Anónimo') continue;
    let r = m.get(s.who); if (!r) m.set(s.who, r = { who: s.who, subs: 0, best: {}, nr: {}, seen: new Set(), rt: 0 });
    r.subs++; r.seen.add(s.p); if (s.e === 'rub') r.rt++;
    if (s.x) continue;
    if (s.e === 'rub') r.nr[s.p] = (r.nr[s.p] || 0) + 1;
    const b = r.best[s.p]; if (!b || ORDER.indexOf(s.e) < ORDER.indexOf(b)) r.best[s.p] = s.e;
  }
  const board = [...m.values()].map(r => {
    const cnt = {}; let pts = 0;
    for (const [p, g] of Object.entries(r.best)) { cnt[g] = (cnt[g] || 0) + (g === 'rub' ? r.nr[p] || 1 : 1); pts += val(g, p, r.nr[p]); }
    return { ...r, cnt, pts: Math.round(pts * 100) / 100, probs: r.seen.size };
  });
  const solved = r => (r.cnt.dia || 0) + (r.cnt.esm || 0);
  board.sort((a, b) => b.pts - a.pts || solved(b) - solved(a) || (SC2 ? b.rt - a.rt : 0) || a.subs - b.subs || a.who.localeCompare(b.who));
  board.forEach((r, i) => r.rank = i + 1);
  // mismos identificadores de URL que la página
  const slugs = {}, taken = {};
  for (const w of [...new Set(SUBS.map(s => s.who))].filter(w => w !== 'Anónimo').sort()) { let k = slugOf(w), i = 2; while (taken[k]) k = slugOf(w) + '-' + i++; taken[k] = w; slugs[w] = k; }
  // direcciones antiguas de fichas que se han unido: llevan a la ficha del minero
  const old = {}; for (const s of SUBS) if (s.raw !== s.who && slugs[s.who]) { const a = slugOf(s.raw), k = a === slugs[s.who] ? a + '-2' : a; if (!taken[k]) old[k] = s.who; }
  return { SC2, NOTICE, board, slugs, old, GEMS, ORDER, hash, CREWS, total: SUBS.length, today: TODAY, solvedAll: Object.keys(FIRST).length };
}

const fp = v => String(Math.round(v * 100) / 100).replace('.', ',');

const escH = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stub = (D, r, base) => {
  const slug = encodeURIComponent(D.slugs[r.who]), url = `${base}/m/${slug}/`, solved = (r.cnt.dia || 0) + (r.cnt.esm || 0);
  const desc = `Puesto #${r.rank} de ${D.board.length} en la mina · ${fp(r.pts)} puntos · ${solved} ${solved === 1 ? 'problema resuelto' : 'problemas resueltos'} · ${r.probs} excavados`;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escH(r.who)} · MathMining</title>
<meta name="description" content="${escH(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="profile"><meta property="og:site_name" content="MathMining"><meta property="og:url" content="${url}">
<meta property="og:title" content="${escH(r.who)} · MathMining"><meta property="og:description" content="${escH(desc)}">
<meta property="og:image" content="${url}og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${url}og.png">
<script>location.replace(${JSON.stringify(`/#/m/${slug}`)})</script>
</head><body style="background:#140f1b;color:#f4ecdf;font-family:sans-serif"><p><a style="color:#ffb547" href="/#/m/${slug}">Ver la ficha de ${escH(r.who)} en MathMining</a></p></body></html>
`;
};

const lodeStub = (slug, label, base) => {
  const path = 'yacimiento/' + (slug ? slug + '/' : ''), url = `${base}/${path}`, title = `El yacimiento${label ? ': ' + label.toLowerCase() : ''} · MathMining`;
  const desc = `Los problemas de Erdős, bloque a bloque${label ? '. Filtro: ' + label.toLowerCase() : ''}.`;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escH(title)}</title>
<meta name="description" content="${escH(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="MathMining"><meta property="og:url" content="${url}">
<meta property="og:title" content="${escH(title)}"><meta property="og:description" content="${escH(desc)}">
<meta property="og:image" content="${url}og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${url}og.png">
<script>location.replace(${JSON.stringify(`/#/${path}`)})</script>
</head><body style="background:#140f1b;color:#f4ecdf;font-family:sans-serif"><p><a style="color:#ffb547" href="/#/${path}">Ver el yacimiento en MathMining</a></p></body></html>
`;
};

// ---- las fotos: la propia página se dibuja en modo tarjeta (window.__card) y se le saca una captura ----
// Necesita un Chrome y playwright-core (`npm i --no-save playwright-core`). PLAYWRIGHT_MODULE y CHROME_PATH
// permiten indicar otra ruta; sin CHROME_PATH se usa el Chrome instalado en el sistema.
async function shots(page, out, D, base) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : { channel: 'chrome', args: ['--no-sandbox'] });
  try {
    // las fotos se sacan como alguien que ya aceptó el aviso: así no lo tapan y llevan la puntuación en vigor
    const seen = tab => tab.addInitScript(id => { try { localStorage.setItem('mm-aviso', id); } catch {} window.name = 'mm-aviso:' + id; }, D.NOTICE.id || '');
    const open = async (width, height, deviceScaleFactor) => {
      const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor });
      await seen(tab);
      await tab.goto(pathToFileURL(realpathSync(page)).href);
      await tab.waitForFunction(() => typeof window.__card === 'function');
      await tab.evaluate(() => document.fonts.ready);
      return async (slug, file) => {
        if (!await tab.evaluate(s => window.__card(s), slug)) throw new Error('La página no reconoce al minero ' + slug);
        await tab.waitForTimeout(150);
        await tab.screenshot({ path: file, type: 'png' });
      };
    };
    // La de la web va con más zoom: ventana pequeña a doble densidad (2020x1060), para que quepan justo los cinco primeros.
    await (await open(1010, 530, 2))(null, join(out, 'og.png'));
    const shoot = await open(1200, 630, 1);
    for (const r of D.board) await shoot(D.slugs[r.who], join(out, 'm', D.slugs[r.who], 'og.png'));
    // el yacimiento con cada filtro: la imagen la dibuja la propia página (la misma que enseña «Compartir»)
    const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await seen(tab);
    await tab.goto(pathToFileURL(realpathSync(page)).href);
    await tab.waitForFunction(() => typeof window.__lodeCanvas === 'function' && typeof window.__lodeSet === 'function');
    await tab.evaluate(() => document.fonts.ready);
    let n = 0;
    for (const slug of await tab.evaluate(() => window.__lodeStates)) {
      const [label, png] = await tab.evaluate(async s => { if (!window.__lodeSet(s)) throw new Error('Filtro desconocido: ' + s); return [window.__lodeLabel(), (await window.__lodeCanvas()).toDataURL('image/png')]; }, slug);
      const dir = join(out, 'yacimiento', slug); await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'og.png'), Buffer.from(png.split(',')[1], 'base64'));
      await writeFile(join(dir, 'index.html'), lodeStub(slug, label, base)); n++;
    }
    return n;
  } finally { await browser.close(); }
}

const direct = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (direct) {
  const [page, out, base = 'https://mathmining.xyz'] = process.argv.slice(2);
  if (!page || !out) { console.error('Uso: node scripts/cards.mjs <página.html> <carpeta de salida> [url base]'); process.exit(1); }
  const html = await readFile(page, 'utf8'), D = readPage(html);
  for (const r of D.board) { const dir = join(out, 'm', D.slugs[r.who]); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'index.html'), stub(D, r, base)); }
  for (const [k, w] of Object.entries(D.old)) { const r = D.board.find(x => x.who === w); if (!r) continue; const dir = join(out, 'm', k); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'index.html'), stub(D, r, base)); }
  await mkdir(join(out, 'que-es'), { recursive: true });
  await writeFile(join(out, 'que-es', 'index.html'), `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Qué es MathMining</title>
<meta name="description" content="Una clasificación de quienes resuelven problemas de Erdős con ayuda de IA, contada como una mina.">
<link rel="canonical" href="${base}/que-es/">
<meta property="og:type" content="website"><meta property="og:site_name" content="MathMining"><meta property="og:url" content="${base}/que-es/">
<meta property="og:title" content="Qué es MathMining"><meta property="og:description" content="Una clasificación de quienes resuelven problemas de Erdős con ayuda de IA, contada como una mina.">
<meta property="og:image" content="${base}/og.png"><meta property="og:image:width" content="2020"><meta property="og:image:height" content="1060">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${base}/og.png">
<script>location.replace("/#/que-es")</script>
</head><body style="background:#140f1b;color:#f4ecdf;font-family:sans-serif"><p><a style="color:#ffb547" href="/#/que-es">Qué es MathMining</a></p></body></html>
`);
  for (const k of Object.keys(D.CREWS)) { await mkdir(join(out, k), { recursive: true }); await writeFile(join(out, k, 'index.html'), html); }
  const lodes = await shots(page, out, D, base);
  console.log(`Tarjetas: 1 de la web, ${D.board.length} de mineros, ${lodes} del yacimiento; ${Object.keys(D.CREWS).length} cuadrillas`);
}
