# informatica.uy

Sitio estático de Ruben Leal con servicios de informática, armados de CV, clases,
ciberseguridad, herramientas y escritos publicados en [informatica.uy](https://informatica.uy/).

## Organización

- Las carpetas como `servicios/`, `armado-cv/`, `ciberseguridad/`, `aguinaldo/` y
  `recursos/` contienen las páginas principales del sitio.
- `index.html` es la portada raíz.
- `estilos.css` reúne los estilos compartidos. También hay CSS específico por tema
  dentro de `css/`.
- `buscador.js` y `buscador-datos.js` implementan el buscador propio del sitio.
- `img/`, `fonts/` y `favicon.svg` contienen recursos gráficos y tipográficos.
- El sitio usa HTML, CSS y JavaScript sin framework ni proceso de compilación.

## Juegos y campeonatos

- `juegos/index.html` tiene los juegos (sopas, crucigramas, sudokus, pistas crípticas y misterio).
- `juegos/generador.js` arma sopas y sudokus sorpresa a partir de una semilla (`#sopa-g…`, `#sudoku-g…`).
- `juegos/campeonato.js` maneja los campeonatos con Firebase (proyecto `informatica-uy-juegos`):
  jugadores con apodo y PIN (Authentication) y campeonatos y partidas en Firestore.
  Las reglas de seguridad de Firestore se pegan a mano en la consola de Firebase.

## Desarrollo local

No requiere instalación de paquetes. Podés servir el directorio desde una terminal:

```sh
python3 -m http.server 8765
```

Luego abrí `http://localhost:8765/`.

Los tests simples de JavaScript no tienen dependencias y se ejecutan con Node.js:

```sh
node tests/aguinaldo.test.js
```

## Publicación

El repositorio se publica con GitHub Pages desde la rama `main`, sin build. Al subir
los cambios a `main`, GitHub Pages sirve directamente los archivos y carpetas.
