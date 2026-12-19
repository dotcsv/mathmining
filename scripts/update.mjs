// Lo ejecuta la acción de GitHub: relee erdosproblemaday.com y vuelve a incrustar los datos en site/index.html.
// `node scripts/update.mjs`        pasada ligera (una petición al listado de entregas recientes)
// `node scripts/update.mjs full`   pasada completa por todos los problemas
import { scrape, quick } from './scrape.mjs';
const full = process.argv[2] === 'full';
let r = full ? await scrape({ log: () => {} }) : await quick();
if (r.sinBase) r = await scrape({ log: () => {} });
console.log(JSON.stringify(r));
