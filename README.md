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

## Herramientas de PDF

- `pdf/index.html` y `pdf/herramientas.js`: la página, firmar, escribir, comprimir, tapar datos, unir, separar, imágenes y texto.
- `pdf/conversores.js`: Word, Excel y HTML a PDF, y PDF a Word, Excel y PowerPoint.
- `pdf/lib/`: pdf-lib 1.17.1, fontkit 1.1.1 y JSZip 3.10.2 (MIT), PDF.js 4.10.38, docx-preview 0.4.1 y, en `pdf/lib/ocr/`, Tesseract.js 7.0.0 con los datos de español (Apache 2.0; lee el texto de las páginas que son imagen y se baja recién cuando hace falta),
  qrcode-generator 2.0.4 (MIT) y tipografías con licencia OFL. Todo se procesa en el navegador; ningún archivo
  se envía a un servidor.
- `pdf/celular/` y `pdf/firma-celular.js`: firmar con el dedo desde el celular. El trazo viaja cifrado por Firestore
  (colección `firmas`). Para que funcione hay que sumar esto a las reglas, dentro de `match /databases/{database}/documents`:

```
match /firmas/{id} {
  allow get, delete: if true;
  allow create: if id.matches('^[0-9a-f]{32}$')
    && request.resource.data.keys().hasOnly(['d'])
    && request.resource.data.d is string
    && request.resource.data.d.size() < 100000;
}
```

## Desarrollo local

No requiere instalación de paquetes. Podés servir el directorio desde una terminal:

```sh
python3 -m http.server 8765
```

Luego abrí `http://localhost:8765/`.

Los tests simples de JavaScript no tienen dependencias y se ejecutan con Node.js:

```sh
node tests/aguinaldo.test.js
node tests/pdf.test.js
```

## Publicación

El repositorio se publica con GitHub Pages desde la rama `main`, sin build. Al subir
los cambios a `main`, GitHub Pages sirve directamente los archivos y carpetas.
