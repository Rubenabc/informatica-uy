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
