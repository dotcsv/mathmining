# MathMining (sitio estático)

Clasificación pública de quienes envían avances sobre problemas de Erdős, contada como una mina en
pixel art. Es una sola página (`site/index.html`) con los datos incrustados. Una acción de GitHub
relee [erdosproblemaday.com](https://erdosproblemaday.com) y la vuelve a publicar sola.

## Cómo funciona

- `site/index.html` es todo el sitio. No hay servidor ni base de datos.
- `.github/workflows/update.yml` se ejecuta cada 10 minutos: hace una petición ligera al listado de
  entregas recientes y, solo si hay entregas nuevas o veredictos cambiados, incrusta los datos,
  guarda `data/data.json` en el repositorio y publica en GitHub Pages. Una vez al día hace la
  pasada completa por todos los problemas.
- La página abierta se comprueba a sí misma cada 3 minutos y se recarga si hay datos nuevos.

## Puesta en marcha (una vez)

1. El repositorio debe ser **público**: GitHub Pages y los minutos de Actions solo son gratis así.
2. En *Settings → Pages → Build and deployment*, elige **GitHub Actions** como origen.
3. En *Actions*, abre «Actualizar y publicar» y pulsa *Run workflow* para la primera publicación.
4. Dominio propio: en *Settings → Pages → Custom domain* escribe el dominio y, en tu registrador,
   crea un registro `CNAME` de `www` a `<usuario>.github.io` (y, para el dominio sin `www`, los
   cuatro registros `A` que indica GitHub). Marca *Enforce HTTPS* cuando lo ofrezca.

## A mano

```
npm run update        # pasada ligera + incrustar
npm run update:full   # pasada completa + incrustar
```

Para cambiar el diseño se edita `site/index.html`; la acción solo sustituye las constantes
`PRIZE`, `RAW`, `TODAY` y `PMETA`.
