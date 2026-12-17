/* Herramientas de PDF de informatica.uy
   Todo se procesa en el navegador: los archivos no se envían a ningún servidor.
   Librerías (en /pdf/lib/, se cargan recién cuando hacen falta):
   - pdf-lib (MIT): crear, unir y reordenar.
   - PDF.js de Mozilla (Apache 2.0): mostrar páginas y leer texto.
   Word, Excel y PowerPoint se resuelven en conversores.js. */
(function () {
  'use strict';

  /* ---------- Funciones sin pantalla (se prueban en tests/pdf.test.js) ---------- */

  var TABLA = null;
  function crc32(b) {
    if (!TABLA) {
      TABLA = new Uint32Array(256);
      for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLA[n] = c >>> 0; }
    }
    var r = 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) r = TABLA[(r ^ b[i]) & 255] ^ (r >>> 8);
    return (r ^ 0xFFFFFFFF) >>> 0;
  }

  /* ZIP sin compresión: los PDF y las imágenes ya vienen comprimidos */
  function zip(archivos, fecha) {
    var d = fecha || new Date(), enc = new TextEncoder(), partes = [], indice = [], pos = 0, tamIndice = 0;
    var hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    archivos.forEach(function (a) {
      var nom = enc.encode(a.nombre), crc = crc32(a.datos), t = a.datos.length;
      var l = new DataView(new ArrayBuffer(30));
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true);
      l.setUint16(10, hora, true); l.setUint16(12, dia, true); l.setUint32(14, crc, true);
      l.setUint32(18, t, true); l.setUint32(22, t, true); l.setUint16(26, nom.length, true);
      partes.push(new Uint8Array(l.buffer), nom, a.datos);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(12, hora, true); c.setUint16(14, dia, true); c.setUint32(16, crc, true);
      c.setUint32(20, t, true); c.setUint32(24, t, true); c.setUint16(28, nom.length, true); c.setUint32(42, pos, true);
      indice.push(new Uint8Array(c.buffer), nom);
      pos += 30 + nom.length + t; tamIndice += 46 + nom.length;
    });
    var f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, archivos.length, true); f.setUint16(10, archivos.length, true);
    f.setUint32(12, tamIndice, true); f.setUint32(16, pos, true);
    return partes.concat(indice, [new Uint8Array(f.buffer)]);
  }

  function limpiarNombre(s, porDefecto) {
    s = String(s || '').replace(/\.(pdf|zip|txt|jpe?g|png|docx|xlsx|pptx|csv)$/i, '').replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    return s || porDefecto;
  }

  function tamano(n) {
    return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
  }

  /* Las letras estándar de PDF cubren el español, pero no los emojis ni otros alfabetos */
  function depurar(texto, fuente) {
    var sirven = new Set(fuente.getCharacterSet()), quitados = 0;
    var t = texto.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\u2010\u2011\u2212]/g, '-').replace(/[\u200b-\u200d\ufe0f\ufeff]/g, '');
    var r = Array.from(t).filter(function (c) {
      if (c === '\n' || sirven.has(c.codePointAt(0))) return true;
      quitados++; return false;
    }).join('');
    return { texto: r, quitados: quitados };
  }

  function cortar(texto, fuente, tam, ancho) {
    var lineas = [], actual = '';
    texto.split(' ').forEach(function (p) {
      var prueba = actual ? actual + ' ' + p : p;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) { actual = prueba; return; }
      if (actual) lineas.push(actual);
      actual = '';
      // Una palabra más ancha que el renglón (un enlace largo) se parte
      Array.from(p).forEach(function (c) {
        if (actual && fuente.widthOfTextAtSize(actual + c, tam) > ancho) { lineas.push(actual); actual = ''; }
        actual += c;
      });
    });
    lineas.push(actual);
    return lineas;
  }

  async function textoAPdf(L, o) {
    var doc = await L.PDFDocument.create(), serif = o.letra === 'serif';
    var f = await doc.embedFont(serif ? L.StandardFonts.TimesRoman : L.StandardFonts.Helvetica);
    var n = await doc.embedFont(serif ? L.StandardFonts.TimesRomanBold : L.StandardFonts.HelveticaBold);
    var W = 595.28, H = 841.89, M = 64, tam = o.tam || 12, pag, y;
    var tit = depurar(o.titulo || '', n), cue = depurar(o.texto || '', f);
    function hoja() { pag = doc.addPage([W, H]); y = H - M; }
    function escribir(t, fu, s, x, color, despues) {
      var alto = s * 1.42;
      cortar(t, fu, s, W - M - x).forEach(function (l) {
        if (y - alto < M) hoja();
        y -= alto;
        pag.drawText(l, { x: x, y: y + alto - s, size: s, font: fu, color: color });
      });
      y -= despues;
    }
    var negro = L.rgb(.1, .13, .17), azul = L.rgb(.078, .188, .29);
    hoja();
    if (tit.texto.trim()) escribir(tit.texto.replace(/\n/g, ' ').trim(), n, tam * 1.75, M, azul, tam * .8);
    cue.texto.split('\n').forEach(function (r) {
      var m;
      if (!r.trim()) { y -= tam * .7; return; }
      if ((m = /^#{1,3}\s+(.+)/.exec(r))) {
        if (y - tam * 5 < M) hoja(); // que un subtítulo no quede solo al pie
        y -= tam * .5; escribir(m[1], n, tam * 1.25, M, azul, tam * .25); return;
      }
      if ((m = /^\s*[-*•]\s+(.+)/.exec(r))) {
        if (y - tam * 1.42 < M) hoja();
        pag.drawText('•', { x: M + 4, y: y - tam, size: tam, font: f, color: negro });
        escribir(m[1], f, tam, M + 18, negro, tam * .2); return;
      }
      escribir(r.replace(/\s+$/, ''), f, tam, M, negro, tam * .35);
    });
    if (o.numerar) {
      var ps = doc.getPages();
      ps.forEach(function (p, i) {
        var t = (i + 1) + ' de ' + ps.length;
        p.drawText(t, { x: (W - f.widthOfTextAtSize(t, 9)) / 2, y: 32, size: 9, font: f, color: L.rgb(.35, .4, .45) });
      });
    }
    doc.setTitle(tit.texto.trim() || o.nombre || 'Documento');
    sello(doc);
    return { datos: await doc.save(), quitados: tit.quitados + cue.quitados, paginas: doc.getPageCount() };
  }

  function sello(doc) { doc.setProducer('informatica.uy/pdf'); doc.setCreator('informatica.uy/pdf'); doc.setLanguage('es-UY'); }

  async function abrir(L, datos) {
    var doc = await L.PDFDocument.load(datos, { updateMetadata: false });
    // Al copiar páginas los formularios se pierden: se fija antes lo que ya está escrito
    try { var fo = doc.getForm(); if (fo.getFields().length) fo.flatten(); } catch (e) { /* sigue sin fijar */ }
    return doc;
  }

  async function unir(L, listas, titulo) {
    var sal = await L.PDFDocument.create();
    for (var i = 0; i < listas.length; i++) {
      var doc;
      try { doc = await abrir(L, listas[i].datos); } catch (e) { e.archivo = listas[i].nombre; throw e; }
      (await sal.copyPages(doc, doc.getPageIndices())).forEach(function (p) { sal.addPage(p); });
    }
    sal.setTitle(titulo); sello(sal);
    return { datos: await sal.save(), paginas: sal.getPageCount() };
  }

  /* orden: [{i: índice de página original, giro: 0|90|180|270}] */
  async function armarPaginas(L, doc, orden, titulo) {
    var sal = await L.PDFDocument.create();
    var ps = await sal.copyPages(doc, orden.map(function (o) { return o.i; }));
    ps.forEach(function (p, k) {
      if (orden[k].giro) p.setRotation(L.degrees((p.getRotation().angle + orden[k].giro) % 360));
      sal.addPage(p);
    });
    sal.setTitle(titulo); sello(sal);
    return sal.save();
  }

  /* ---- Marca chica al pie, con el logo y enlace al sitio ---- */
  async function marcar(L, datos, logo) {
    var doc = await L.PDFDocument.load(datos, { updateMetadata: false }), N = L.PDFName.of, ya = N('InformaticaUY'), im = await doc.embedPng(logo), f = await doc.embedFont(L.StandardFonts.HelveticaBold);
    doc.getPages().forEach(function (p) {
      if (p.node.get(ya)) return; p.node.set(ya, L.PDFBool.True); // al volver a pasar el PDF no se repite
      var b = p.getCropBox(), g = ((p.getRotation().angle % 360) + 360) % 360, gira = g === 90 || g === 270, W = gira ? b.height : b.width, H = gira ? b.width : b.height;
      var k = Math.max(.5, Math.min(2.5, Math.min(W, H) / 595)), lado = 12 * k, t = 7.5 * k, tx = 'informatica.uy', an = f.widthOfTextAtSize(tx, t), x = W - 14 * k - an - lado - 3 * k, y = 10 * k;
      // (u, v) es la posición tal como se ve la página, desde la esquina de abajo a la izquierda
      function pt(u, v) { return g === 90 ? [b.x + b.width - v, b.y + u] : g === 180 ? [b.x + b.width - u, b.y + b.height - v] : g === 270 ? [b.x + v, b.y + b.height - u] : [b.x + u, b.y + v]; }
      var a = pt(x, y), c = pt(x + lado + 3 * k, y + 3.4 * k), e = pt(x + lado + an + 3 * k, y + lado);
      p.drawImage(im, { x: a[0], y: a[1], width: lado, height: lado, opacity: .75, rotate: L.degrees(g) });
      p.drawText(tx, { x: c[0], y: c[1], size: t, font: f, color: L.rgb(.12, .37, .66), opacity: .75, rotate: L.degrees(g) });
      p.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [Math.min(a[0], e[0]), Math.min(a[1], e[1]), Math.max(a[0], e[0]), Math.max(a[1], e[1])], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: L.PDFString.of('https://informatica.uy/pdf/') } })));
    });
    return doc.save();
  }

  /* ---- Comprimir: se achican solo las imágenes, el texto queda igual ---- */

  /* Deshace los predictores PNG de un flujo Flate */
  function sinPredictor(d, cols, comp, pred) {
    if (!pred || pred === 1) return d; if (pred < 10) return null;
    var fila = cols * comp, n = Math.floor(d.length / (fila + 1)), r = new Uint8Array(n * fila);
    for (var y = 0; y < n; y++) {
      var t = d[y * (fila + 1)], o = y * fila, e = y * (fila + 1) + 1;
      for (var x = 0; x < fila; x++) {
        var a = x >= comp ? r[o + x - comp] : 0, b = y ? r[o + x - fila] : 0, c = x >= comp && y ? r[o + x - fila - comp] : 0, v = d[e + x], q;
        if (t === 1) v += a; else if (t === 2) v += b; else if (t === 3) v += (a + b) >> 1;
        else if (t === 4) { q = a + b - c; var pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        r[o + x] = v & 255;
      }
    }
    return r;
  }
  /* El giro guardado en la foto (EXIF) no vale dentro de un PDF: se saca para que el navegador no lo aplique */
  function sinExif(b) {
    var p = 2, ps = [b.slice(0, 2)];
    while (p + 4 < b.length && b[p] === 0xFF && b[p + 1] !== 0xDA) { var l = (b[p + 2] << 8 | b[p + 3]) + 2; if (b[p + 1] !== 0xE1) ps.push(b.slice(p, p + l)); p += l; }
    ps.push(b.slice(p)); var r = new Uint8Array(ps.reduce(function (a, x) { return a + x.length; }, 0)), o = 0;
    ps.forEach(function (x) { r.set(x, o); o += x.length; }); return r;
  }
  /* achicar({jpg} o {pix, w, h, comp}) → {jpg, w, h} o null. Devuelve cuántas imágenes cambió */
  async function comprimir(L, doc, achicar, paso) {
    var N = L.PDFName.of, cx = doc.context, objs = cx.enumerateIndirectObjects(), mascaras = new Set(), ims = [], n = 0;
    function ver(d, k) { return d.lookup(N(k)); }
    objs.forEach(function (o) { if (o[1] instanceof L.PDFRawStream) ['SMask', 'Mask'].forEach(function (k) { var m = o[1].dict.get(N(k)); if (m instanceof L.PDFRef) mascaras.add(m.toString()); }); });
    objs.forEach(function (o) { if (o[1] instanceof L.PDFRawStream && ver(o[1].dict, 'Subtype') === N('Image') && !mascaras.has(o[0].toString())) ims.push(o); });
    for (var i = 0; i < ims.length; i++) {
      if (paso) paso(i + 1, ims.length);
      var d = ims[i][1].dict, cs = ver(d, 'ColorSpace'), comp = 0, fs = ver(d, 'Filter');
      if (ver(d, 'ImageMask') || ver(d, 'Decode') || ver(d, 'SMaskInData') || ver(d, 'Mask') instanceof L.PDFArray) continue;
      var sm = ver(d, 'SMask'); if (sm && sm.dict && sm.dict.get(N('Matte'))) continue;
      if (cs === N('DeviceRGB')) comp = 3; else if (cs === N('DeviceGray')) comp = 1;
      else if (cs instanceof L.PDFArray) { var t = cs.lookup(0); if (t === N('ICCBased')) { var ic = cs.lookup(1), cn = ic && ic.dict && ic.dict.lookup(N('N')); comp = cn ? cn.asNumber() : 0; } else if (t === N('CalRGB')) comp = 3; else if (t === N('CalGray')) comp = 1; }
      if (comp !== 1 && comp !== 3) continue;
      fs = fs instanceof L.PDFArray ? fs.asArray() : fs ? [fs] : [];
      var b = ims[i][1].contents, r = null;
      try {
        var ult = fs[fs.length - 1], antes = fs.slice(0, -1), simple = antes.every(function (x) { return x === N('ASCII85Decode') || x === N('ASCIIHexDecode') || x === N('FlateDecode'); });
        if (simple && ult === N('DCTDecode')) {
          if (antes.length) b = L.decodePDFRawStream(L.PDFRawStream.of(cx.obj({ Filter: antes }), b)).decode();
          r = await achicar({ jpg: sinExif(b) });
        } else if (simple && ult === N('FlateDecode')) {
          var bpc = ver(d, 'BitsPerComponent'), w = ver(d, 'Width').asNumber(), h = ver(d, 'Height').asNumber(), dp = ver(d, 'DecodeParms'); if (!bpc || bpc.asNumber() !== 8 || w * h < 10000) continue;
          if (dp instanceof L.PDFArray) dp = dp.lookup(dp.size() - 1); var pr = dp && dp.lookup && dp.lookup(N('Predictor'));
          var px = sinPredictor(L.decodePDFRawStream(ims[i][1]).decode(), w, comp, pr ? pr.asNumber() : 1); if (!px || px.length < w * h * comp) continue;
          r = await achicar({ pix: px, w: w, h: h, comp: comp });
        }
      } catch (e) { if (e && e.aviso) throw e; r = null; } // una imagen rara queda como estaba
      if (!r || r.jpg.length > ims[i][1].contents.length * .92) continue;
      var nd = cx.obj({ Type: 'XObject', Subtype: 'Image', Width: r.w, Height: r.h, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode', Length: r.jpg.length });
      ['SMask', 'Mask', 'Interpolate', 'OC'].forEach(function (k) { var v = d.get(N(k)); if (v) nd.set(N(k), v); });
      cx.assign(ims[i][0], L.PDFRawStream.of(nd, r.jpg)); n++;
    }
    return n;
  }

  var api = { marcar: marcar, comprimir: comprimir, sinPredictor: sinPredictor, sinExif: sinExif, crc32: crc32, zip: zip, limpiarNombre: limpiarNombre, tamano: tamano, cortar: cortar, textoAPdf: textoAPdf, unir: unir, abrir: abrir, armarPaginas: armarPaginas };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  /* ---------- Carga de librerías ---------- */

  var pJs, guiones = {};
  function cargar(src, global) {
    return guiones[src] || (guiones[src] = new Promise(function (ok, mal) {
      var s = document.createElement('script'); s.src = src;
      s.onload = function () { ok(window[global]); };
      s.onerror = function () { delete guiones[src]; s.remove(); mal(new Error('carga')); };
      document.head.appendChild(s);
    }));
  }
  function pdfLib() { return cargar('/pdf/lib/pdf-lib.min.js', 'PDFLib'); }
  function conv() { return cargar('/pdf/conversores.js', 'ConversoresPdf'); }
  function pdfJs() {
    return pJs || (pJs = import('/pdf/lib/pdf.min.mjs').then(function (m) {
      m.GlobalWorkerOptions.workerSrc = '/pdf/lib/pdf.worker.min.mjs'; return m;
    }, function () { pJs = null; throw new Error('carga'); }));
  }
  async function verPdf(datos) {
    var m = await pdfJs();
    return m.getDocument({ data: datos.slice(), standardFontDataUrl: '/pdf/lib/fuentes/', isEvalSupported: false }).promise;
  }
  async function leer(f) { return new Uint8Array(await f.arrayBuffer()); }

  /* ---------- Pantalla ---------- */

  var $ = function (id) { return document.getElementById(id); };
  function el(t, at, hijos) {
    var e = document.createElement(t);
    Object.keys(at || {}).forEach(function (k) {
      if (k === 'text') e.textContent = at[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), at[k]);
      else if (at[k] !== false && at[k] != null) e.setAttribute(k, at[k] === true ? '' : at[k]);
    });
    (hijos || []).forEach(function (h) { if (h) e.append(h); });
    return e;
  }
  function estado(t, mal) { var e = $('estado'); e.textContent = t || ''; e.className = 'estado' + (mal ? ' mal' : ''); }

  function explicar(e) {
    var n = e && e.archivo ? '«' + e.archivo + '»' : 'Ese archivo', m = String(e && (e.name + ' ' + e.message));
    if (/encrypt|password/i.test(m)) return n + ' está protegido con contraseña. Guardá primero una copia sin protección y probá de nuevo.';
    if (/carga|import|fetch/i.test(m)) return 'No se pudo cargar la herramienta. Revisá tu conexión y probá de nuevo.';
    if (e && e.aviso) return e.aviso;
    return n + ' no se pudo leer. Puede estar dañado o no ser del tipo que hace falta.';
  }

  var url = null, turno = 0;
  function limpiarSalida() { if (url) URL.revokeObjectURL(url); url = null; $('salida').replaceChildren(); $('salida').hidden = true; }
  var logo = null;
  async function conMarca(d) {
    if (!$('marca').checked) return d;
    if (!logo) {
      var im = new Image(), c = el('canvas', { width: 192, height: 192 }); im.src = '/favicon.svg'; await im.decode();
      c.getContext('2d').drawImage(im, 0, 0, 192, 192); logo = await aJpg(c, 'image/png');
    }
    return marcar(await pdfLib(), d, logo);
  }
  async function entregar(partes, nombre, tipo, detalle, aviso, nota) {
    var tu = turno; if (tipo === 'application/pdf') { partes = [await conMarca(partes[0])]; if (tu !== turno) return; }
    limpiarSalida();
    var b = new Blob(partes, { type: tipo }), arch = null;
    url = URL.createObjectURL(b);
    var fila = el('div', { class: 'row' }, [el('a', { class: 'btn solid', href: url, download: nombre, text: 'Bajar archivo' })]);
    try { arch = new File([b], nombre, { type: tipo }); } catch (e) { /* navegador viejo */ }
    if (arch && navigator.canShare && navigator.canShare({ files: [arch] }))
      fila.append(el('button', { type: 'button', class: 'btn', text: 'Compartir', onclick: function () { navigator.share({ files: [arch] }).catch(function () { }); } }));
    $('salida').append(el('p', { class: 'sal-t', text: 'Listo: ' + nombre }), el('p', { class: 'sal-d', text: detalle + ' · ' + tamano(b.size) }));
    if (nota) $('salida').append(el('p', { class: 'sal-d', text: nota }));
    if (aviso) $('salida').append(el('p', { class: 'sal-a', text: aviso }));
    var quien = document.querySelector('.herr a[aria-current] b'), wa = 'https://wa.me/59899337346?text=' + encodeURIComponent('Hola Ruben, usé «' + (quien ? quien.textContent : 'Herramientas de PDF') + '» en informatica.uy y necesito que me ayudes con un documento.');
    $('salida').append(fila, el('p', { class: 'sal-y' }, ['¿No te quedó como lo necesitás? ', el('a', { href: wa, target: '_blank', rel: 'noopener noreferrer', text: 'Lo hago yo: consultame por WhatsApp' })])); $('salida').hidden = false; estado('');
    $('salida').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* Corre una tarea con el botón bloqueado; si la persona cambia de herramienta, se descarta */
  async function tarea(boton, fn) {
    var t = turno; limpiarSalida(); if (boton) boton.disabled = true;
    try { await fn(function () { return t === turno; }); }
    catch (e) { if (t === turno) { console.error(e); estado(explicar(e), true); } }
    finally { if (boton) boton.disabled = false; }
  }

  function zona(texto, acepta, varios, alElegir) {
    var inp = el('input', { type: 'file', accept: acepta, multiple: varios });
    inp.addEventListener('change', function () { var fs = Array.from(inp.files); inp.value = ''; if (fs.length) alElegir(fs); });
    var z = el('label', { class: 'zona' }, [inp, el('b', { text: texto }), el('span', { text: varios ? 'Tocá para elegir uno o varios, o arrastralos acá' : 'Tocá para elegirlo, o arrastralo acá' })]);
    z.addEventListener('dragover', function (e) { e.preventDefault(); z.classList.add('sobre'); });
    z.addEventListener('dragleave', function () { z.classList.remove('sobre'); });
    z.addEventListener('drop', function (e) {
      e.preventDefault(); z.classList.remove('sobre');
      var fs = Array.from(e.dataTransfer.files); if (!varios) fs = fs.slice(0, 1); if (fs.length) alElegir(fs);
    });
    return z;
  }
  function campo(rot, control) { return el('label', { class: 'campo' }, [el('span', { text: rot }), control]); }
  function elegir(ops) { return el('select', {}, ops.map(function (o) { return el('option', { value: o[0], text: o[1] }); })); }
  function nombre(v) { return el('input', { type: 'text', value: v, maxlength: 100, autocomplete: 'off' }); }
  function esPdf(f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; }
  function sinExt(f) { return limpiarNombre(f.name.replace(/\.[^.]+$/, ''), 'documento'); }

  /* Lista con subir, bajar y quitar */
  function listaOrden(items, alCambiar) {
    var ol = el('ol', { class: 'lista' });
    function pintar(foco) {
      ol.replaceChildren.apply(ol, items.map(function (it, i) {
        function mover(d) { return function () { var x = items.splice(i, 1)[0]; items.splice(i + d, 0, x); pintar([i + d, d]); alCambiar(); }; }
        return el('li', {}, [
          it.mini ? el('img', { src: it.mini, alt: '' }) : null,
          el('span', { class: 'l-n', text: it.nombre }),
          el('span', { class: 'l-b' }, [
            el('button', { type: 'button', text: '↑', 'aria-label': 'Subir ' + it.nombre, disabled: i === 0, onclick: mover(-1) }),
            el('button', { type: 'button', text: '↓', 'aria-label': 'Bajar ' + it.nombre, disabled: i === items.length - 1, onclick: mover(1) }),
            el('button', { type: 'button', text: '✕', 'aria-label': 'Quitar ' + it.nombre, onclick: function () { if (it.mini) URL.revokeObjectURL(it.mini); items.splice(i, 1); pintar(); alCambiar(); } })
          ])
        ]);
      }));
      if (foco) { var bs = ol.children[foco[0]].querySelectorAll('button'), b = bs[foco[1] < 0 ? 0 : 1]; (b.disabled ? bs[foco[1] < 0 ? 1 : 0] : b).focus(); }
    }
    ol.pintar = pintar; return ol;
  }

  async function aJpg(canvas, tipo, cal) {
    var b = await new Promise(function (ok) { canvas.toBlob(ok, tipo, cal); });
    canvas.width = canvas.height = 0; // libera memoria en celulares
    if (!b) throw { aviso: 'El dispositivo se quedó sin memoria. Probá con menos páginas o con menor calidad.' };
    return new Uint8Array(await b.arrayBuffer());
  }
  async function dibujar(pag, escala) {
    var v = pag.getViewport({ scale: escala });
    var tope = Math.min(1, Math.sqrt(16e6 / (v.width * v.height))); // límite de lienzo en iPhone
    if (tope < 1) v = pag.getViewport({ scale: escala * tope });
    var c = el('canvas'); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
    await pag.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff' }).promise;
    return c;
  }

  var H = {};

  H.imagenes = function (p) {
    var items = [], resto = el('div', { hidden: true });
    var lista = listaOrden(items, cambio);
    var hoja = elegir([['a4', 'A4 con margen'], ['a4s', 'A4 sin margen'], ['img', 'Del tamaño de cada imagen']]);
    var cal = elegir([['2400', 'Buena (para imprimir)'], ['1400', 'Liviana (para mandar por correo)']]);
    var nom = nombre('imagenes'), b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF' });
    function cambio() { limpiarSalida(); resto.hidden = !items.length; }
    p.append(zona('Elegí tus fotos o imágenes', 'image/*', true, function (fs) {
      var malos = fs.filter(function (f) { return !/^image\//.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(f.name); });
      fs.filter(function (f) { return malos.indexOf(f) < 0; }).forEach(function (f) { items.push({ f: f, nombre: f.name, mini: URL.createObjectURL(f) }); });
      lista.pintar(); cambio(); estado(malos.length ? 'Se omitieron archivos que no son imágenes: ' + malos.map(function (f) { return f.name; }).join(', ') : '', !!malos.length);
    }), resto);
    resto.append(lista, el('div', { class: 'campos' }, [campo('Hoja', hoja), campo('Calidad', cal), campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        var L = await pdfLib(), doc = await L.PDFDocument.create(), lado = +cal.value;
        for (var i = 0; i < items.length; i++) {
          estado('Agregando imagen ' + (i + 1) + ' de ' + items.length + '…');
          var im = new Image(); im.src = items[i].mini;
          try { await im.decode(); } catch (e) { throw { aviso: 'Tu navegador no puede abrir «' + items[i].nombre + '». Si es una foto HEIC de iPhone, pasala primero a JPG.' }; }
          var k = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight)), c = el('canvas');
          c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
          var w = c.width, h = c.height, x = c.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
          var j = await doc.embedJpg(await aJpg(c, 'image/jpeg', lado > 2000 ? .9 : .75));
          if (!vale()) return;
          if (hoja.value === 'img') { var q = Math.min(1, 1000 / Math.max(w, h)); doc.addPage([w * q, h * q]).drawImage(j, { x: 0, y: 0, width: w * q, height: h * q }); }
          else {
            var W = w > h ? 841.89 : 595.28, A = w > h ? 595.28 : 841.89, m = hoja.value === 'a4' ? 36 : 0;
            var r = Math.min((W - 2 * m) / w, (A - 2 * m) / h);
            doc.addPage([W, A]).drawImage(j, { x: (W - w * r) / 2, y: (A - h * r) / 2, width: w * r, height: h * r });
          }
        }
        var n = limpiarNombre(nom.value, 'imagenes'); doc.setTitle(n); sello(doc);
        var d = await doc.save(); if (!vale()) return;
        await entregar([d], n + '.pdf', 'application/pdf', items.length === 1 ? '1 página' : items.length + ' páginas');
      });
    };
    return function () { items.forEach(function (i) { URL.revokeObjectURL(i.mini); }); };
  };

  H.unir = function (p) {
    var items = [], resto = el('div', { hidden: true });
    var b = el('button', { type: 'button', class: 'btn solid', text: 'Unir en un solo PDF' }), nom = nombre('documento unido');
    function cambio() { limpiarSalida(); resto.hidden = !items.length; b.disabled = items.length < 2; }
    var lista = listaOrden(items, cambio);
    p.append(zona('Elegí los PDF que querés unir', 'application/pdf,.pdf', true, function (fs) {
      var ok = fs.filter(esPdf); ok.forEach(function (f) { items.push({ f: f, nombre: f.name }); });
      lista.pintar(); cambio();
      estado(ok.length < fs.length ? 'Se omitieron archivos que no son PDF.' : items.length === 1 ? 'Agregá al menos un PDF más para unirlos.' : '', ok.length < fs.length);
    }), resto);
    resto.append(lista, el('div', { class: 'campos' }, [campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        estado('Uniendo ' + items.length + ' archivos…');
        var L = await pdfLib(), ds = [];
        for (var i = 0; i < items.length; i++) ds.push({ nombre: items[i].nombre, datos: await leer(items[i].f) });
        var n = limpiarNombre(nom.value, 'documento unido'), r = await unir(L, ds, n); if (!vale()) return;
        await entregar([r.datos], n + '.pdf', 'application/pdf', r.paginas + ' páginas');
      });
    };
  };

  H.paginas = function (p) {
    var doc = null, vista = null, pags = [], base = '', resto = el('div', { hidden: true }), grilla = el('ol', { class: 'grilla' });
    var cuenta = el('p', { class: 'cuenta', 'aria-live': 'polite' }), nom = nombre('');
    var b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF con las elegidas' });
    var b2 = el('button', { type: 'button', class: 'btn', text: 'Separar: un PDF por página' });
    function elegidas() { return pags.filter(function (x) { return x.si; }); }
    function contar() { var n = elegidas().length; cuenta.textContent = n + ' de ' + pags.length + ' páginas elegidas'; b.disabled = b2.disabled = !n; limpiarSalida(); }
    function pintar(foco) {
      grilla.replaceChildren.apply(grilla, pags.map(function (x, i) {
        var n = 'página ' + (x.i + 1);
        function mover(d) { return function () { var q = pags.splice(i, 1)[0]; pags.splice(i + d, 0, q); pintar([i + d, d < 0 ? 0 : 2]); contar(); }; }
        var chk = el('input', { type: 'checkbox', 'aria-label': 'Incluir ' + n }); chk.checked = x.si;
        var li = el('li', { class: x.si ? '' : 'no' }, [
          el('label', { class: 'hojita' }, [chk, x.img, el('span', { text: String(x.i + 1) })]),
          el('span', { class: 'l-b' }, [
            el('button', { type: 'button', text: '←', 'aria-label': 'Mover antes la ' + n, disabled: i === 0, onclick: mover(-1) }),
            el('button', { type: 'button', text: '⟳', 'aria-label': 'Girar la ' + n, onclick: function () { x.giro = (x.giro + 90) % 360; x.img.style.transform = 'rotate(' + x.giro + 'deg)'; limpiarSalida(); } }),
            el('button', { type: 'button', text: '→', 'aria-label': 'Mover después la ' + n, disabled: i === pags.length - 1, onclick: mover(1) })])]);
        chk.onchange = function () { x.si = chk.checked; li.className = x.si ? '' : 'no'; contar(); };
        return li;
      }));
      if (foco) { var bs = grilla.children[foco[0]].querySelectorAll('button'); (bs[foco[1]].disabled ? bs[1] : bs[foco[1]]).focus(); }
    }
    function todas(v) { return function () { pags.forEach(function (x) { x.si = v; }); pintar(); contar(); }; }
    var carga = 0;
    p.append(zona('Elegí un PDF', 'application/pdf,.pdf', false, function (fs) {
      tarea(null, async function (vale) {
        var c = ++carga, f = fs[0]; resto.hidden = true; estado('Abriendo…');
        try {
          var d = await leer(f), L = await pdfLib(); var dd = await abrir(L, d);
          var v = await verPdf(d); if (!vale() || c !== carga) return;
          if (vista) vista.destroy();
          doc = dd; vista = v;
        } catch (e) { if (e && !e.aviso) { try { e.archivo = f.name; } catch (_) { /* */ } } throw e; }
        base = sinExt(f); nom.value = base + ' - páginas';
        pags = []; for (var i = 0; i < doc.getPageCount(); i++) pags.push({ i: i, si: true, giro: 0, img: el('img', { alt: '' }) });
        pintar(); contar(); resto.hidden = false;
        for (i = 0; i < pags.length; i++) {
          if (!vale() || c !== carga) return;
          estado('Mostrando página ' + (i + 1) + ' de ' + pags.length + '…');
          var x = pags.find(function (q) { return q.i === i; }), pg = await v.getPage(i + 1), vp = pg.getViewport({ scale: 1 });
          var cv = await dibujar(pg, 220 / Math.max(vp.width, vp.height)); x.img.src = cv.toDataURL('image/jpeg', .8); cv.width = cv.height = 0; pg.cleanup();
        }
        estado('');
      });
    }), resto);
    resto.append(el('div', { class: 'row chico' }, [el('button', { type: 'button', class: 'btn', text: 'Elegir todas', onclick: todas(true) }), el('button', { type: 'button', class: 'btn', text: 'No elegir ninguna', onclick: todas(false) })]),
      cuenta, grilla, el('div', { class: 'campos' }, [campo('Nombre del archivo', nom)]), el('div', { class: 'row' }, [b, b2]));
    b.onclick = function () {
      tarea(b, async function (vale) {
        estado('Armando el PDF…'); var e = elegidas(), n = limpiarNombre(nom.value, 'páginas');
        var d = await armarPaginas(await pdfLib(), doc, e, n); if (!vale()) return;
        await entregar([d], n + '.pdf', 'application/pdf', e.length === 1 ? '1 página' : e.length + ' páginas');
      });
    };
    b2.onclick = function () {
      tarea(b2, async function (vale) {
        var e = elegidas(), L = await pdfLib(), as = [], n = limpiarNombre(nom.value, 'páginas'), usados = {};
        for (var i = 0; i < e.length; i++) {
          estado('Separando ' + (i + 1) + ' de ' + e.length + '…');
          var t = base + ' - página ' + String(e[i].i + 1).padStart(String(pags.length).length, '0');
          as.push({ nombre: t + '.pdf', datos: await conMarca(await armarPaginas(L, doc, [e[i]], t)) }); if (!vale()) return;
        }
        if (as.length === 1) await entregar([as[0].datos], as[0].nombre, 'application/pdf', '1 página');
        else await entregar(zip(as), n + '.zip', 'application/zip', as.length + ' PDF dentro de un ZIP');
      });
    };
    return function () { carga++; if (vista) vista.destroy(); };
  };

  function unPdf(p, alAbrir) {
    var act = null, carga = 0;
    p.append(zona('Elegí un PDF', 'application/pdf,.pdf', false, function (fs) {
      tarea(null, async function (vale) {
        var c = ++carga; estado('Abriendo…');
        var v; try { v = await verPdf(await leer(fs[0])); } catch (e) { try { e.archivo = fs[0].name; } catch (_) { /* */ } throw e; }
        if (!vale() || c !== carga) { v.destroy(); return; }
        if (act) act.destroy(); act = v; estado(''); await alAbrir(v, fs[0], function () { return vale() && c === carga; });
      });
    }));
    return function () { carga++; if (act) act.destroy(); };
  }

  H.aimagenes = function (p) {
    var v = null, resto = el('div', { hidden: true }), info = el('p', { class: 'cuenta' });
    var tipo = elegir([['image/jpeg', 'JPG (más liviano)'], ['image/png', 'PNG (más nítido)']]), cal = elegir([['2', 'Buena (para pantalla)'], ['3.2', 'Alta (para imprimir)']]);
    var nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Convertir a imágenes' });
    var fin = unPdf(p, function (d, f) { v = d; nom.value = sinExt(f); info.textContent = f.name + ': ' + d.numPages + (d.numPages === 1 ? ' página' : ' páginas'); resto.hidden = false; });
    p.append(resto);
    resto.append(info, el('div', { class: 'campos' }, [campo('Formato', tipo), campo('Calidad', cal), campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        var d = v, as = [], n = limpiarNombre(nom.value, 'páginas'), ext = tipo.value === 'image/png' ? '.png' : '.jpg', t = tipo.value;
        for (var i = 1; i <= d.numPages; i++) {
          estado('Convirtiendo página ' + i + ' de ' + d.numPages + '…');
          var pg = await d.getPage(i), c = await dibujar(pg, +cal.value);
          as.push({ nombre: n + (d.numPages > 1 ? ' - ' + String(i).padStart(String(d.numPages).length, '0') : '') + ext, datos: await aJpg(c, t, .9) });
          pg.cleanup(); if (!vale() || d !== v) return;
        }
        if (as.length === 1) await entregar([as[0].datos], as[0].nombre, t, '1 imagen');
        else await entregar(zip(as), n + '.zip', 'application/zip', as.length + ' imágenes dentro de un ZIP');
      });
    };
    return fin;
  };

  H.atexto = function (p) {
    var resto = el('div', { hidden: true }), ta = el('textarea', { rows: 14, spellcheck: 'false' }), base = '';
    var cop = el('button', { type: 'button', class: 'btn solid', text: 'Copiar texto' }), baj = el('button', { type: 'button', class: 'btn', text: 'Guardar como TXT' });
    var fin = unPdf(p, async function (d, f, vale) {
      var sal = [], leidas = 0, falla = false; base = sinExt(f); resto.hidden = true;
      for (var i = 1; i <= d.numPages; i++) {
        estado('Leyendo página ' + i + ' de ' + d.numPages + '…');
        var pg = await d.getPage(i), tc = await pg.getTextContent(); if (!vale()) return;
        var s = tc.items.map(function (x) { return (x.str || '') + (x.hasEOL ? '\n' : ''); }).join('').replace(/[ \t]+\n/g, '\n').trim();
        if (!s) { try { var C = await conv(), l = await leerImagen(pg, C, i, true); if (l) { leidas++; s = l.ls.map(function (q) { return q.seg.map(function (z) { return z.s; }).join('   '); }).join('\n'); } } catch (e) { console.error(e); falla = true; } }
        sal.push(s); pg.cleanup(); if (!vale()) { soltarLector(); return; }
      }
      soltarLector(); var t = sal.filter(Boolean).join('\n\n');
      if (!t) throw { aviso: falla ? 'Las páginas son imágenes y no se pudo cargar el lector de texto. Probá de nuevo con buena conexión o con el navegador actualizado.' : 'No se encontró texto en este PDF.' };
      ta.value = t; resto.hidden = false;
      var vacias = sal.filter(function (s) { return !s; }).length;
      estado([leidas ? (leidas === 1 ? '1 página era una imagen.' : leidas + ' páginas eran imágenes.') + ' Revisá nombres, fechas y números.' : '', vacias ? (vacias === 1 ? 'En 1 página no se encontró texto.' : 'En ' + vacias + ' páginas no se encontró texto.') : ''].filter(Boolean).join(' '));
    });
    p.append(resto); resto.append(campo('Texto del PDF (podés corregirlo acá)', ta), el('div', { class: 'row' }, [cop, baj]));
    cop.onclick = function () {
      function ok() { cop.textContent = 'Copiado'; setTimeout(function () { cop.textContent = 'Copiar texto'; }, 1800); }
      (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(ok, function () { ta.select(); if (document.execCommand('copy')) ok(); });
    };
    baj.onclick = function () { entregar(['\ufeff' + ta.value.replace(/\n/g, '\r\n')], base + '.txt', 'text/plain', 'Archivo de texto'); };
    return fin;
  };

  H.texto = function (p) {
    var ti = el('input', { type: 'text', maxlength: 200, autocomplete: 'off' }), ta = el('textarea', { rows: 12 });
    var letra = elegir([['sans', 'Sin remates (tipo Arial)'], ['serif', 'Con remates (tipo Times)']]), tam = elegir([['11', 'Chica (11)'], ['12', 'Normal (12)'], ['14', 'Grande (14)'], ['18', 'Muy grande (18)']]); tam.value = '12';
    var num = el('input', { type: 'checkbox' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF' }); num.checked = true;
    nom.placeholder = 'El título, si lo dejás vacío';
    p.append(campo('Título (opcional)', ti), campo('Texto', ta),
      el('p', { class: 'cuenta', text: 'Empezá un renglón con «# » para un subtítulo o con «- » para una lista.' }),
      el('div', { class: 'campos' }, [campo('Letra', letra), campo('Tamaño', tam), campo('Nombre del archivo', nom)]),
      el('label', { class: 'tilde' }, [num, 'Numerar las páginas']), b);
    b.onclick = function () {
      if (!ta.value.trim() && !ti.value.trim()) { estado('Escribí o pegá un texto primero.', true); ta.focus(); return; }
      tarea(b, async function (vale) {
        estado('Creando el PDF…'); var n = limpiarNombre(nom.value || ti.value, 'documento');
        var r = await textoAPdf(await pdfLib(), { titulo: ti.value, texto: ta.value, letra: letra.value, tam: +tam.value, numerar: num.checked, nombre: n }); if (!vale()) return;
        await entregar([r.datos], n + '.pdf', 'application/pdf', r.paginas === 1 ? '1 página' : r.paginas + ' páginas',
          r.quitados ? 'Se quitaron ' + (r.quitados === 1 ? '1 símbolo' : r.quitados + ' símbolos') + ' que esta letra no puede mostrar, como emojis.' : '');
      });
    };
  };

  /* Word y Excel a PDF comparten pantalla */
  function aPdf(p, texto, acepta, vale0, malo, opciones, hacer) {
    var f = null, info = el('p', { class: 'cuenta' }), resto = el('div', { hidden: true }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Convertir a PDF' });
    p.append(zona(texto, acepta, false, function (fs) {
      limpiarSalida(); if (!vale0.test(fs[0].name)) { resto.hidden = true; f = null; estado(malo, true); return; }
      f = fs[0]; info.textContent = f.name; nom.value = sinExt(f); resto.hidden = false; estado('');
    }), resto);
    resto.append(info, el('div', { class: 'campos' }, opciones.concat([campo('Nombre del archivo', nom)])), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        estado('Abriendo el documento…'); var ff = f, n = limpiarNombre(nom.value, 'documento'), r;
        try { r = await hacer(await conv(), await pdfLib(), await leer(ff), ff, n, function (i, t) { if (vale()) estado('Armando página ' + i + ' de ' + t + '…'); }); }
        catch (e) { if (e && !e.aviso) { try { e.archivo = ff.name; } catch (_) { /* */ } } throw e; }
        if (!vale()) return; var av = [];
        if (r.omitidos) av.push('Hay ' + (r.omitidos === 1 ? '1 elemento' : r.omitidos + ' elementos') + ' que no se pudieron pasar (emojis, dibujos o fórmulas). Revisá el PDF antes de enviarlo.');
        if (r.sinValor) av.push('Hay fórmulas sin resultado guardado, que salen vacías. Abrí la planilla en Excel, guardala y convertila de nuevo.');
        await entregar([r.datos], n + '.pdf', 'application/pdf', r.paginas === 1 ? '1 página' : r.paginas + ' páginas', av.join(' '));
      });
    };
  }
  H.word = function (p) {
    aPdf(p, 'Elegí un documento de Word', '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', /\.docx$/i, 'Tiene que ser un Word .docx. Si es .doc u .odt, abrilo y guardalo como .docx.', [],
      function (C, L, d, f, n, paso) { return C.wordAPdf(L, d, n, paso); });
  };
  H.excel = function (p) {
    var ori = elegir([['auto', 'Automática'], ['v', 'Vertical'], ['h', 'Horizontal']]);
    aPdf(p, 'Elegí una planilla', '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv', /\.(xlsx|csv)$/i, 'Tiene que ser un Excel .xlsx o un .csv. Si es .xls u .ods, abrilo y guardalo como .xlsx.', [campo('Orientación de la hoja', ori)],
      function (C, L, d, f, n, paso) { return C.excelAPdf(L, d, /\.csv$/i.test(f.name), n, ori.value, paso); });
  };

  H.html = function (p) {
    var ta = el('textarea', { rows: 8, spellcheck: 'false', autocapitalize: 'off', placeholder: '<h1>Título</h1>' }), ori = elegir([['v', 'Vertical'], ['h', 'Horizontal']]), nom = nombre('pagina'), b = el('button', { type: 'button', class: 'btn solid', text: 'Convertir a PDF' });
    p.append(zona('Elegí un archivo HTML', '.html,.htm,text/html', false, async function (fs) {
      limpiarSalida(); if (!/\.html?$/i.test(fs[0].name)) { estado('Tiene que ser un archivo .html.', true); return; }
      var d = await leer(fs[0]), t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(d); } catch (e) { t = new TextDecoder('windows-1252').decode(d); }
      ta.value = t; nom.value = sinExt(fs[0]); estado('Se abrió «' + fs[0].name + '».');
    }), el('div', { class: 'separa' }, [campo('O pegá el código acá', ta)]), el('div', { class: 'campos' }, [campo('Orientación de la hoja', ori), campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      if (!ta.value.trim()) { estado('Elegí un archivo o pegá el código primero.', true); return; }
      tarea(b, async function (vale) {
        estado('Abriendo la página…'); var n = limpiarNombre(nom.value, 'pagina');
        var r = await (await conv()).htmlAPdf(await pdfLib(), ta.value, n, ori.value, function (i, t) { if (vale()) estado('Armando página ' + i + ' de ' + t + '…'); }); if (!vale()) return;
        await entregar([r.datos], n + '.pdf', 'application/pdf', r.paginas === 1 ? '1 página' : r.paginas + ' páginas',
          r.omitidos ? 'Hay ' + (r.omitidos === 1 ? '1 elemento' : r.omitidos + ' elementos') + ' que no se pudieron pasar (imágenes de otros sitios, íconos o emojis).' : '');
      });
    };
  };

  /* Leer el texto de una página que es imagen. Todo pasa en el dispositivo: el lector (Tesseract) se baja recién cuando hace falta */
  var lect = null;
  function lector() {
    if (lect) return lect; var b = '/pdf/lib/ocr/'; estado('Preparando el lector de texto (la primera vez baja unos 6 MB)…');
    var arch = ['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'spa.traineddata.gz'].map(function (x) { return fetch(b + x).then(function (r) { if (!r.ok) throw new Error('carga'); return r.arrayBuffer(); }); }); // primero se baja todo: si falta algo, el lector se queda esperando sin avisar
    return lect = Promise.all(arch).then(function () { return cargar(b + 'tesseract.min.js', 'Tesseract'); }).then(function (T) { return new Promise(function (ok, mal) { setTimeout(function () { mal(new Error('lector')); }, 60000); T.createWorker('spa', 1, { workerPath: location.origin + b + 'worker.min.js', corePath: location.origin + b + 'tesseract-core-simd-lstm.wasm.js', langPath: location.origin + b.slice(0, -1), workerBlobURL: false, gzip: true, errorHandler: function (e) { console.error(e); mal(e); } }).then(ok, mal); }); });
  }
  function soltarLector() { var l = lect; lect = null; if (l) l.then(function (w) { w.terminate(); }).catch(function () { }); }
  async function conTexto(pg) { var tc = await pg.getTextContent(); return tc.items.some(function (x) { return x.str && x.str.trim(); }); }
  /* Devuelve la página con su texto y la imagen sin él; null si no hay texto que leer */
  async function leerImagen(pg, C, n, todo) {
    var w = await lector(), v = pg.getViewport({ scale: 1 }); estado('Leyendo el texto de la página ' + n + ' (es una imagen)…');
    var c = await dibujar(pg, Math.min(5, 2600 / Math.max(v.width, v.height))), z = C.paraLeer(c), r = await w.recognize(z, {}, { blocks: true, text: false }), ls = []; z.width = z.height = 0;
    (r.data.blocks || []).forEach(function (b) { b.paragraphs.forEach(function (p) { p.lines.forEach(function (l) { ls.push(l); }); }); });
    try { return await C.reconocer(c, v.width, v.height, ls, aJpg, todo); } finally { c.width = c.height = 0; }
  }

  /* PDF a Word, Excel y PowerPoint */
  function desdePdf(p, rotulo, opciones, hacer, mirar) {
    var v = null, resto = el('div', { hidden: true }), info = el('p', { class: 'cuenta' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: rotulo });
    var fin = unPdf(p, function (d, f) { v = d; nom.value = sinExt(f); info.textContent = f.name + ': ' + d.numPages + (d.numPages === 1 ? ' página' : ' páginas'); resto.hidden = false; if (mirar) return mirar(d); });
    p.append(resto); resto.append(info, el('div', { class: 'campos' }, opciones.concat([campo('Nombre del archivo', nom)])), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        var d = v, C = await conv(), U = (await pdfJs()).Util, pags = [], n = limpiarNombre(nom.value, 'documento');
        async function recorrer(fn) {
          for (var i = 1; i <= d.numPages; i++) {
            estado('Leyendo página ' + i + ' de ' + d.numPages + '…'); var pg = await d.getPage(i); pags.push(await fn(pg)); pg.cleanup();
            if (!vale() || d !== v) return false;
          }
          return true;
        }
        try { await hacer(C, U, d, pags, n, recorrer); } finally { soltarLector(); }
      });
    };
    return fin;
  }
  async function foto(pg, escala) { var c = await dibujar(pg, escala); return aJpg(c, 'image/jpeg', .88); }
  var OF = 'application/vnd.openxmlformats-officedocument.';

  /* La página con y sin texto: de la diferencia salen los colores, y de la segunda, los logos */
  async function dibujarPara(pg, sinTexto, esc) {
    var P = CanvasRenderingContext2D.prototype, a = P.fillText, b = P.strokeText;
    if (sinTexto) P.fillText = P.strokeText = function () { };
    try { return await dibujar(pg, esc || 3); } finally { P.fillText = a; P.strokeText = b; }
  }
  H.aword = function (p) {
    var modo = elegir([['auto', 'Automático (recomendado)'], ['lugar', 'Cada bloque fijo en su lugar'], ['corrido', 'Texto seguido, para reescribir']]);
    var ima = elegir([['leer', 'Leer el texto para editarlo'], ['foto', 'Dejarlas como imagen']]), cIma = campo('Páginas que son una imagen', ima); cIma.hidden = true;
    return desdePdf(p, 'Convertir a Word', [campo('Cómo armarlo', modo), cIma], async function (C, U, d, pags, n, recorrer) {
      var J = await pdfJs(), leidas = 0, falla = false;
      if (!await recorrer(async function (pg) {
        var r = await C.analizar(pg, J, dibujarPara, aJpg), hay = r.its.length || r.ts.length; if (hay && !(r.grande && r.its.length < 8 && !r.ts.length)) return r; // pocas palabras sobre una foto de página entera: también es un escaneo
        if (ima.value === 'leer') { try { var l = await leerImagen(pg, C, pg.pageNumber); if (l) { leidas++; return l; } } catch (e) { console.error(e); falla = true; } }
        if (hay) return r; var v = pg.getViewport({ scale: 1 }); return { w: v.width, h: v.height, img: await foto(pg, 2.5) };
      })) return;
      estado('Armando el Word…'); var im = pags.filter(function (x) { return x.img; }).length, re = C.reemplazos(pags), ra = Object.keys(re), av = [], no = '';
      if (leidas) av.push((leidas === 1 ? '1 página era una imagen: su texto ya se puede editar.' : leidas + ' páginas eran imágenes: su texto ya se puede editar.') + ' Revisá nombres, fechas y números.');
      if (im) av.push((im === 1 ? '1 página quedó como imagen' : im + ' páginas quedaron como imagen') + (falla ? ': no se pudo cargar el lector de texto. Probá de nuevo con buena conexión o con el navegador actualizado.' : ima.value === 'leer' ? ': no se encontró texto para leer.' : '.'));
      if (ra.length) no = 'Word no trae ' + (ra.length === 1 ? 'la letra ' : 'estas letras: ') + ra.slice(0, 3).map(function (x) { return x + (ra.length === 1 ? ': quedó en ' : ' → ') + re[x].f; }).join(', ') + (ra.length > 3 ? '…' : '') + (ra.length === 1 ? ', la más parecida, ajustada para ocupar el mismo lugar.' : '. Son las más parecidas, ajustadas para ocupar el mismo lugar.');
      await entregar(zip(C.docxDesde(pags, n, modo.value)), n + '.docx', OF + 'wordprocessingml.document', pags.length === 1 ? '1 página' : pags.length + ' páginas', av.join(' '), no);
    }, async function (d) { cIma.hidden = true; for (var i = 1; i <= Math.min(d.numPages, 40); i++) if (!await conTexto(await d.getPage(i))) { cIma.hidden = false; return; } });
  };
  H.aexcel = function (p) {
    var modo = elegir([['una', 'Todo junto en una hoja'], ['varias', 'Una hoja por página']]);
    return desdePdf(p, 'Convertir a Excel', [campo('Cómo ordenarlo', modo)], async function (C, U, d, pags, n, recorrer) {
      var leidas = 0, falla = false;
      if (!await recorrer(async function (pg) { var r = await C.renglones(pg, U, .38); if (r.ls.length) return r; try { var l = await leerImagen(pg, C, pg.pageNumber, true); if (l) { leidas++; r.ls = C.armarRenglones(l.its, .38); } } catch (e) { console.error(e); falla = true; } return r; })) return;
      var con = pags.filter(function (x) { return x.ls.length; });
      if (!con.length) throw { aviso: falla ? 'Las páginas son imágenes y no se pudo cargar el lector de texto. Probá de nuevo con buena conexión o con el navegador actualizado.' : 'No se encontró texto en este PDF, así que no hay datos para pasar a Excel.' };
      var hojas = modo.value === 'una' ? [{ nombre: 'Datos', filas: C.filasJuntas(con.map(function (x) { return x.ls; })) }]
        : pags.map(function (x, i) { return { nombre: 'Página ' + (i + 1), filas: x.ls.length ? C.filasDe(x.ls) : [] }; });
      await entregar(zip(C.xlsxDesde(hojas, n)), n + '.xlsx', OF + 'spreadsheetml.sheet', hojas.length === 1 ? '1 hoja' : hojas.length + ' hojas',
        'Revisá que cada dato haya quedado en su columna antes de usar la planilla.' + (leidas ? ' ' + (leidas === 1 ? '1 página era una imagen' : leidas + ' páginas eran imágenes') + ': controlá también los números.' : '') + (con.length < pags.length ? ' Hay páginas sin texto que no se pudieron leer.' : ''));
    });
  };
  H.apresentacion = function (p) {
    return desdePdf(p, 'Convertir a PowerPoint', [], async function (C, U, d, pags, n, recorrer) {
      if (!await recorrer(async function (pg) {
        var vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
        return { w: vp.width, h: vp.height, img: await foto(pg, Math.min(4, 1920 / Math.max(vp.width, vp.height))), texto: tc.items.map(function (x) { return x.str || ''; }).join(' ').replace(/\s+/g, ' ').trim() };
      })) return;
      await entregar(zip(C.pptxDesde(pags, n)), n + '.pptx', OF + 'presentationml.presentation', pags.length === 1 ? '1 diapositiva' : pags.length + ' diapositivas');
    });
  };

  H.comprimir = function (p) {
    var f = null, resto = el('div', { hidden: true }), info = el('p', { class: 'cuenta' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Comprimir' });
    var niv = elegir([['1800', 'Recomendada (buena calidad)'], ['1100', 'Máxima (se nota en las fotos)']]);
    p.append(zona('Elegí un PDF', 'application/pdf,.pdf', false, function (fs) {
      limpiarSalida(); if (!esPdf(fs[0])) { estado('Tiene que ser un PDF.', true); return; }
      f = fs[0]; info.textContent = f.name + ': ' + tamano(f.size); nom.value = sinExt(f) + ' - comprimido'; resto.hidden = false; estado('');
    }), resto);
    resto.append(info, el('div', { class: 'campos' }, [campo('Compresión', niv), campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        var ff = f, lado = +niv.value, cal = lado > 1500 ? .72 : .5, L = await pdfLib(), d = await leer(ff), doc; estado('Abriendo…');
        try { doc = await L.PDFDocument.load(d, { updateMetadata: false }); } catch (e) { e.archivo = ff.name; throw e; }
        var n = await comprimir(L, doc, async function (o) {
          var im, w, h, c = el('canvas'), g;
          if (o.jpg) { im = await createImageBitmap(new Blob([o.jpg], { type: 'image/jpeg' })); w = im.width; h = im.height; }
          else {
            w = o.w; h = o.h; var q = new ImageData(w, h), z = q.data; for (var i = 0, j = 0; i < z.length; i += 4, j += o.comp) { z[i] = o.pix[j]; z[i + 1] = o.pix[o.comp === 3 ? j + 1 : j]; z[i + 2] = o.pix[o.comp === 3 ? j + 2 : j]; z[i + 3] = 255; }
            im = await createImageBitmap(q);
          }
          var k = Math.min(1, lado / Math.max(w, h)); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height); if (im.close) im.close(); w = c.width; h = c.height;
          return { w: w, h: h, jpg: await aJpg(c, 'image/jpeg', cal) };
        }, function (i, t) { if (vale()) estado('Achicando imagen ' + i + ' de ' + t + '…'); });
        if (!vale()) return; var s = await doc.save(), nn = limpiarNombre(nom.value, 'comprimido'); if (!vale()) return;
        if (s.length > d.length * .97) { estado('Este PDF ya está liviano (' + tamano(d.length) + '): no se puede achicar más sin arruinarlo.' + (lado > 1500 && n ? ' Probá con la compresión máxima.' : '')); return; }
        await entregar([s], nn + '.pdf', 'application/pdf', 'Antes pesaba ' + tamano(d.length) + ', ahora ' + Math.min(99, Math.round((1 - s.length / d.length) * 100)) + ' % menos');
      });
    };
  };

  /* Escribir sobre un PDF, por ejemplo para completar un formulario */
  H.escribir = function (p) {
    var v = null, datos = null, notas = {}, n = 1, vp = null, sel = null, textos = [], papel = null, resto = el('div', { hidden: true }), mesa = el('div', { class: 'mesa escribe' }), fondo = el('img', { alt: 'Página del documento', draggable: 'false' });
    var LET = { a: 'Arial', c: 'Calibri', s: 'Times', m: 'Courier' }, propio = { fam: 'a', t: 11, b: false, i: false, c: '#111111' };
    var cual = el('select'), modo = elegir([['igual', 'Igual al texto del PDF'], ['propio', 'Personalizado']]), fam = elegir([['a', 'Arial'], ['c', 'Calibri'], ['s', 'Times'], ['m', 'Courier']]);
    var tam = el('input', { type: 'number', min: 5, max: 96, step: .5, value: 11, inputmode: 'decimal' }), color = el('input', { type: 'color', value: '#111111' }), neg = el('input', { type: 'checkbox' }), cur = el('input', { type: 'checkbox' });
    var cuenta = el('p', { class: 'cuenta', role: 'status' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF' }), dice = el('p', { class: 'cuenta' });
    var barra = el('div', { class: 'campos juntos', hidden: true }, [campo('Letra', fam), campo('Tamaño', tam), campo('Color', color), el('div', { class: 'estilos' }, [el('label', { class: 'tilde' }, [neg, el('b', { text: 'Negrita' })]), el('label', { class: 'tilde' }, [cur, el('i', { text: 'Cursiva' })])])]);
    mesa.append(fondo);
    function lista() { return notas[n] || (notas[n] = []); }
    function llenas() { var r = []; Object.keys(notas).forEach(function (k) { notas[k].forEach(function (o) { if (o.s.trim()) r.push(+k); }); }); return r; }
    function contar() { var q = llenas(), u = q.filter(function (x, i) { return q.indexOf(x) === i; }); cuenta.textContent = q.length ? (q.length === 1 ? '1 texto en la página ' : q.length + ' textos en ' + (u.length === 1 ? 'la página ' : 'las páginas ')) + u.join(', ') : 'Tocá la página en el lugar donde querés escribir.'; b.disabled = !q.length; limpiarSalida(); }
    /* El texto del PDF más cercano al punto (en puntos de la página) da el formato */
    function cercano(x, y) {
      var m = null, d = Infinity; textos.forEach(function (t) { var dx = x < t.x ? t.x - x : x > t.x + t.w ? x - t.x - t.w : 0, dy = Math.abs(y - (t.y - t.t * .35)), q = dy * 2.5 + dx; if (q < d) { d = q; m = t; } });
      if (!m) return Object.assign({}, propio); var r = { fam: m.fam, t: Math.round(m.t * 2) / 2, b: m.b, i: m.i, c: m.c.toLowerCase() };
      if (papel) { // si ese color no se lee sobre este fondo (blanco sobre blanco), va en negro o en blanco
        var i = (Math.max(0, Math.min(papel.height - 1, Math.round(y / vp.height * papel.height))) * papel.width + Math.max(0, Math.min(papel.width - 1, Math.round(x / vp.width * papel.width)))) * 4, f = papel.data[i] * .3 + papel.data[i + 1] * .59 + papel.data[i + 2] * .11, k = parseInt(r.c.substr(1, 2), 16) * .3 + parseInt(r.c.substr(3, 2), 16) * .59 + parseInt(r.c.substr(5, 2), 16) * .11;
        if (Math.abs(f - k) < 60) r.c = f > 128 ? '#111111' : '#ffffff';
      }
      return r;
    }
    function poner(o) {
      o.x = Math.max(0, Math.min(.97, o.x)); o.y = Math.max(0, Math.min(.985, o.y)); var f = o.f;
      o.e.style.cssText = 'left:' + o.x * 100 + '%;top:' + o.y * 100 + '%;color:' + f.c + ';font:' + (f.i ? 'italic ' : '') + (f.b ? '700 ' : '400 ') + f.t / vp.width * 100 + 'cqw/1.2 UY-' + f.fam + ',Arial,sans-serif';
      conv().then(function (C) { return C.usarLetra(f.fam); }).catch(function () { });
    }
    function reflejar() {
      var f = sel ? sel.f : modo.value === 'propio' ? propio : null; barra.hidden = modo.value !== 'propio';
      if (modo.value === 'propio') { fam.value = f.fam; tam.value = f.t; color.value = f.c; neg.checked = f.b; cur.checked = f.i; dice.textContent = ''; }
      else dice.textContent = sel ? 'Formato tomado del texto más cercano: ' + LET[f.fam] + ' ' + String(f.t).replace('.', ',') + (f.b ? ', negrita' : '') + (f.i ? ', cursiva' : '') + '.' : textos.length ? 'Copia la letra, el tamaño y el color del texto que esté más cerca de donde escribas.' : 'Esta página no tiene texto para copiar el formato: se usa Arial 11.';
    }
    function elegirNota(o) { sel = o; mesa.querySelectorAll('.nota').forEach(function (e) { e.classList.toggle('sel', !!o && e === o.e); }); if (o) modo.value = o.igual ? 'igual' : 'propio'; reflejar(); }
    function sacar(o) { var l = lista(), i = l.indexOf(o); if (i < 0) return; l.splice(i, 1); if (sel === o) { sel = null; reflejar(); } o.e.remove(); contar(); }
    function mostrar(o) {
      var tx = el('div', { class: 'escrito', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Texto', spellcheck: 'false' }), m = el('span', { class: 'mango', role: 'button', tabindex: 0, 'aria-label': 'Mover el texto. Usá las flechas del teclado', text: '✥' }), x = el('button', { type: 'button', class: 'quitar', text: '✕', 'aria-label': 'Quitar texto', onclick: function () { sacar(o); } }), de = null;
      tx.textContent = o.s; o.e = el('div', { class: 'nota' }, [m, tx, x]); mesa.append(o.e); poner(o);
      tx.addEventListener('focus', function () { elegirNota(o); });
      tx.addEventListener('input', function () { o.s = tx.innerText.replace(/\n$/, ''); contar(); });
      tx.addEventListener('paste', function (e) { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
      tx.addEventListener('blur', function () { if (!o.s.trim()) setTimeout(function () { if (!o.s.trim() && !o.e.contains(document.activeElement) && sel !== o) sacar(o); }, 200); });
      m.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); m.setPointerCapture(e.pointerId); elegirNota(o); var r = fondo.getBoundingClientRect(); de = { x: e.clientX - o.x * r.width, y: e.clientY - o.y * r.height }; });
      m.addEventListener('pointermove', function (e) { if (!de) return; var r = fondo.getBoundingClientRect(); o.x = (e.clientX - de.x) / r.width; o.y = (e.clientY - de.y) / r.height; poner(o); });
      ['pointerup', 'pointercancel'].forEach(function (t) { m.addEventListener(t, function () { de = null; limpiarSalida(); }); });
      m.addEventListener('keydown', function (e) { var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); o.x += d[0] * .005; o.y += d[1] * .004; poner(o); limpiarSalida(); });
      return tx;
    }
    function nueva(x, y, s) {
      lista().filter(function (o) { return !o.s.trim(); }).forEach(sacar); var ig = modo.value === 'igual', f = ig ? cercano(x * vp.width, y * vp.height) : Object.assign({}, propio);
      var o = { x: x, y: y - f.t * .6 / vp.height, s: s || '', f: f, igual: ig }; lista().push(o); var tx = mostrar(o); elegirNota(o); tx.focus({ preventScroll: true }); contar(); return o;
    }
    fondo.addEventListener('click', function (e) { var r = fondo.getBoundingClientRect(); nueva((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); });
    modo.onchange = function () {
      if (sel) { sel.igual = modo.value === 'igual'; if (sel.igual) sel.f = cercano(sel.x * vp.width, sel.y * vp.height + sel.f.t * .6); else propio = Object.assign({}, sel.f); poner(sel); limpiarSalida(); }
      reflejar();
    };
    function cambio() {
      var t = parseFloat(String(tam.value).replace(',', '.')); if (!(t >= 5 && t <= 96)) t = propio.t; propio = { fam: fam.value, t: t, b: neg.checked, i: cur.checked, c: color.value };
      if (sel) { sel.f = Object.assign({}, propio); poner(sel); } limpiarSalida();
    }
    [fam, tam, color, neg, cur].forEach(function (x) { x.addEventListener('input', cambio); });
    async function ver() {
      var d = v; n = +cual.value; sel = null; var m = n; mesa.querySelectorAll('.nota').forEach(function (e) { e.remove(); });
      var pg = await d.getPage(m), q = pg.getViewport({ scale: 1 }), c = await dibujar(pg, Math.min(3, 1400 / q.width)); if (d !== v || m !== n) return;
      vp = q; textos = []; fondo.src = c.toDataURL('image/jpeg', .88); var ch = el('canvas'); ch.width = 300; ch.height = Math.round(300 * q.height / q.width); var g = ch.getContext('2d'); g.drawImage(c, 0, 0, ch.width, ch.height); papel = g.getImageData(0, 0, ch.width, ch.height); c.width = c.height = 0;
      notas[n] = lista().filter(function (o) { return o.s.trim(); }); lista().forEach(mostrar); contar(); reflejar();
      try { var tt = await (await conv()).textosConFormato(pg, await pdfJs(), function (x, s) { return dibujarPara(x, s, 2); }); if (d === v && m === n) { textos = tt; lista().forEach(function (o) { if (o.igual && o === sel) { o.f = cercano(o.x * vp.width, o.y * vp.height + o.f.t * .6); poner(o); } }); reflejar(); } } catch (e) { console.error(e); }
    }
    cual.onchange = ver;
    var fin = unPdf(p, async function (d, f) {
      v = d; notas = {}; n = 1; datos = await leer(f); nom.value = sinExt(f) + ' - completado';
      cual.replaceChildren.apply(cual, Array.from({ length: d.numPages }, function (_, i) { return el('option', { value: i + 1, text: String(i + 1) + ' de ' + d.numPages }); })); resto.hidden = false; await ver();
    });
    function medio() { var r = fondo.getBoundingClientRect(); return r.height ? Math.max(.03, Math.min(.92, (innerHeight / 2 - r.top) / r.height)) : .4; }
    p.append(resto);
    resto.append(el('div', { class: 'campos' }, [campo('Página', cual), campo('Formato del texto', modo)]), barra, dice,
      el('div', { class: 'row chico' }, [el('button', { type: 'button', class: 'btn', text: 'Agregar una X', onclick: function () { nueva(.45, medio(), 'X'); } }), el('button', { type: 'button', class: 'btn', text: 'Agregar la fecha de hoy', onclick: function () { var h = new Date(); nueva(.4, medio(), String(h.getDate()).padStart(2, '0') + '/' + String(h.getMonth() + 1).padStart(2, '0') + '/' + h.getFullYear()); } })]),
      cuenta, mesa, el('div', { class: 'campos' }, [campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        estado('Escribiendo…'); var d = v, C = await conv(), L = await pdfLib(), doc = await abrir(L, datos), ca = {}, quit = 0, nn = limpiarNombre(nom.value, 'completado'), ks = Object.keys(notas);
        for (var i = 0; i < ks.length; i++) {
          var l = notas[ks[i]].filter(function (o) { return o.s.trim(); }); if (!l.length) continue;
          var q = (await d.getPage(+ks[i])).getViewport({ scale: 1 }), pg = doc.getPage(+ks[i] - 1);
          for (var z = 0; z < l.length; z++) {
            var o = l[z], f = o.f, F = await C.incrustar(doc, ca, C.FAM[f.fam][(f.b ? 1 : 0) + (f.i ? 2 : 0)]), cc = [1, 3, 5].map(function (j) { return parseInt(f.c.substr(j, 2), 16) / 255; });
            o.s.normalize('NFC').replace(/\u00a0/g, ' ').split('\n').forEach(function (t, j) {
              t = Array.from(t).filter(function (x) { var ok = F.si.has(x.codePointAt(0)); if (!ok && !/[\u200b-\u200d\ufe0f]/.test(x)) quit++; return ok; }).join(''); if (!t.trim()) return;
              var a = q.convertToPdfPoint(o.x * q.width, o.y * q.height + f.t * (1.2 * j + F.base)); pg.drawText(t, { x: a[0], y: a[1], size: f.t, font: F.f, color: L.rgb.apply(null, cc), rotate: L.degrees(q.rotation) });
            });
          }
        }
        var s = await doc.save(); if (!vale()) return;
        await entregar([s], nn + '.pdf', 'application/pdf', d.numPages === 1 ? '1 página' : d.numPages + ' páginas', quit ? 'Se quitaron ' + (quit === 1 ? '1 símbolo' : quit + ' símbolos') + ' que esta letra no puede mostrar, como emojis.' : '');
      });
    };
    return fin;
  };

  /* Tapar datos: cada página se vuelve a armar como imagen con los recuadros ya pintados.
     Así no queda nada debajo: ni texto, ni capas, ni datos ocultos del archivo original. */
  H.tapar = function (p) {
    var v = null, cajas = {}, n = 1, act = null, resto = el('div', { hidden: true }), mesa = el('div', { class: 'mesa tapa' }), fondo = el('img', { alt: 'Página del documento', draggable: 'false' });
    var cual = el('select'), cuenta = el('p', { class: 'cuenta', role: 'status' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF con los datos tapados' });
    mesa.append(fondo);
    function lista() { return cajas[n] || (cajas[n] = []); }
    function total() { return Object.keys(cajas).reduce(function (a, k) { return a + cajas[k].length; }, 0); }
    function contar() { var t = total(), q = Object.keys(cajas).filter(function (k) { return cajas[k].length; }); cuenta.textContent = t ? (t === 1 ? '1 recuadro en la página ' : t + ' recuadros en ' + (q.length === 1 ? 'la página ' : 'las páginas ')) + q.join(', ') : 'Todavía no tapaste nada.'; b.disabled = !t; limpiarSalida(); }
    function lugar(e) { var r = fondo.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; }
    function poner(c) { c.w = Math.max(.015, Math.min(1, c.w)); c.h = Math.max(.008, Math.min(1, c.h)); c.x = Math.max(0, Math.min(1 - c.w, c.x)); c.y = Math.max(0, Math.min(1 - c.h, c.y)); c.e.style.cssText = 'left:' + c.x * 100 + '%;top:' + c.y * 100 + '%;width:' + c.w * 100 + '%;height:' + c.h * 100 + '%'; }
    function sacar(c) { var l = lista(); l.splice(l.indexOf(c), 1); c.e.remove(); contar(); }
    function dibujarCaja(c) {
      var es = el('span', { class: 'esquina' }), x = el('button', { type: 'button', class: 'quitar', text: '✕', 'aria-label': 'Quitar recuadro', onclick: function () { sacar(c); } }), de = null;
      c.e = el('div', { class: 'negro', tabindex: 0, role: 'group', 'aria-label': 'Recuadro. Movelo con las flechas, quitalo con Suprimir' }, [x, es]); mesa.append(c.e); poner(c);
      function ini(modo) { return function (e) { if (e.target === x) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); var q = lugar(e); de = { m: modo, dx: modo === 'm' ? q.x - c.x : q.x - c.w, dy: modo === 'm' ? q.y - c.y : q.y - c.h }; c.e.focus(); }; }
      function mov(e) { if (!de) return; e.stopPropagation(); var q = lugar(e); if (de.m === 'm') { c.x = q.x - de.dx; c.y = q.y - de.dy; } else { c.w = Math.min(1 - c.x, q.x - de.dx); c.h = Math.min(1 - c.y, q.y - de.dy); } poner(c); }
      function fin0() { if (de) { de = null; limpiarSalida(); } }
      [[c.e, 'm'], [es, 't']].forEach(function (k) { k[0].addEventListener('pointerdown', ini(k[1])); k[0].addEventListener('pointermove', mov); k[0].addEventListener('pointerup', fin0); k[0].addEventListener('pointercancel', fin0); });
      c.e.addEventListener('keydown', function (e) {
        if (e.target !== c.e) return; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); sacar(c); return; }
        var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault();
        if (e.shiftKey) { c.w += d[0] * .01; c.h += d[1] * .005; } else { c.x += d[0] * .01; c.y += d[1] * .005; } poner(c); limpiarSalida();
      });
    }
    function nuevaCaja(c) { lista().push(c); dibujarCaja(c); contar(); return c; }
    // Con mouse se dibuja directo sobre la página; con el dedo se usa el botón, para poder bajar por la pantalla
    fondo.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch' || e.button) return; e.preventDefault(); fondo.setPointerCapture(e.pointerId); var q = lugar(e); act = { x0: q.x, y0: q.y, c: null }; });
    fondo.addEventListener('pointermove', function (e) {
      if (!act) return; var q = lugar(e); if (!act.c) { if (Math.abs(q.x - act.x0) + Math.abs(q.y - act.y0) < .008) return; act.c = nuevaCaja({ x: act.x0, y: act.y0, w: .01, h: .01 }); }
      var c = act.c; c.x = Math.min(act.x0, q.x); c.y = Math.min(act.y0, q.y); c.w = Math.abs(q.x - act.x0); c.h = Math.abs(q.y - act.y0); poner(c);
    });
    ['pointerup', 'pointercancel'].forEach(function (t) { fondo.addEventListener(t, function () { act = null; }); });
    async function ver() {
      var d = v; n = +cual.value; var m = n; mesa.querySelectorAll('.negro').forEach(function (e) { e.remove(); });
      var pg = await d.getPage(m), c = await dibujar(pg, Math.min(3, 1400 / pg.getViewport({ scale: 1 }).width)); if (d !== v || m !== n) return;
      fondo.src = c.toDataURL('image/jpeg', .85); c.width = c.height = 0; lista().forEach(dibujarCaja); contar();
    }
    cual.onchange = ver;
    var fin = unPdf(p, async function (d, f) {
      v = d; cajas = {}; n = 1; nom.value = sinExt(f) + ' - tapado';
      cual.replaceChildren.apply(cual, Array.from({ length: d.numPages }, function (_, i) { return el('option', { value: i + 1, text: String(i + 1) + ' de ' + d.numPages }); })); resto.hidden = false; await ver();
    });
    p.append(resto);
    resto.append(el('p', { class: 'cuenta solo-pc', text: 'Arrastrá sobre la página para tapar lo que quieras.' }), el('div', { class: 'campos' }, [campo('Página', cual)]),
      el('div', { class: 'row chico' }, [el('button', { type: 'button', class: 'btn', text: 'Agregar recuadro', onclick: function () { var r = fondo.getBoundingClientRect(), y = r.height ? (innerHeight / 2 - r.top) / r.height : .4; nuevaCaja({ x: .3, y: Math.max(.03, Math.min(.92, y)), w: .4, h: .03 }).e.focus({ preventScroll: true }); } })]),
      cuenta, mesa, el('div', { class: 'campos' }, [campo('Nombre del archivo', nom)]), b);
    b.onclick = function () {
      tarea(b, async function (vale) {
        var d = v, L = await pdfLib(), doc = await L.PDFDocument.create(), copia = {}, nn = limpiarNombre(nom.value, 'tapado');
        Object.keys(cajas).forEach(function (k) { copia[k] = cajas[k].map(function (c) { return [c.x, c.y, c.w, c.h]; }); });
        for (var i = 1; i <= d.numPages; i++) {
          estado('Armando página ' + i + ' de ' + d.numPages + '…'); var pg = await d.getPage(i), vp = pg.getViewport({ scale: 1 }), c = await dibujar(pg, 200 / 72), g = c.getContext('2d');
          g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000';
          (copia[i] || []).forEach(function (q) { g.fillRect(Math.floor(q[0] * c.width), Math.floor(q[1] * c.height), Math.ceil(q[2] * c.width) + 1, Math.ceil(q[3] * c.height) + 1); });
          var im = await doc.embedJpg(await aJpg(c, 'image/jpeg', .85)); doc.addPage([vp.width, vp.height]).drawImage(im, { x: 0, y: 0, width: vp.width, height: vp.height }); pg.cleanup(); if (!vale() || d !== v) return;
        }
        doc.setTitle(nn); sello(doc); var s = await doc.save(); if (!vale()) return;
        await entregar([s], nn + '.pdf', 'application/pdf', d.numPages === 1 ? '1 página' : d.numPages + ' páginas', 'Revisalo antes de mandarlo: fijate que el dato no aparezca en otra página ni en el nombre del archivo.');
      });
    };
    return fin;
  };

  H.firmar = function (p) {
    var datos = null, v = null, firma = null, pos = { x: .7, y: .8 }, ancho = .3, prop = .4, ang = 0; // pos: centro de la firma; ang: giro en grados, hacia la derecha
    var pad = el('canvas', { class: 'pad', width: 900, height: 320, role: 'img', 'aria-label': 'Espacio para dibujar tu firma' }), cx = pad.getContext('2d'), ult = null;
    var color = elegir([['#14307A', 'Azul'], ['#111111', 'Negro']]), b1 = el('div'), b2 = el('div', { hidden: true });
    cx.lineCap = cx.lineJoin = 'round';
    function punto(e) { var r = pad.getBoundingClientRect(); return { x: (e.clientX - r.left) * pad.width / r.width, y: (e.clientY - r.top) * pad.height / r.height }; }
    pad.addEventListener('pointerdown', function (e) { e.preventDefault(); pad.setPointerCapture(e.pointerId); ult = punto(e); ult.m = ult; cx.fillStyle = color.value; cx.beginPath(); cx.arc(ult.x, ult.y, 3, 0, 7); cx.fill(); });
    pad.addEventListener('pointermove', function (e) {
      if (!ult) return; e.preventDefault();
      (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]).forEach(function (q) {
        var a = punto(q), m = { x: (a.x + ult.x) / 2, y: (a.y + ult.y) / 2 };
        cx.strokeStyle = color.value; cx.lineWidth = 6; cx.beginPath(); cx.moveTo(ult.m.x, ult.m.y); cx.quadraticCurveTo(ult.x, ult.y, m.x, m.y); cx.stroke(); a.m = m; ult = a;
      });
    });
    ['pointerup', 'pointercancel'].forEach(function (t) { pad.addEventListener(t, function () { if (ult) { ult = null; usar(pad); } }); });
    function borrar() { cx.clearRect(0, 0, pad.width, pad.height); firma = null; ang = 0; mostrar(); limpiarSalida(); }

    /* Recorta lo vacío y deja la firma con fondo transparente */
    function usar(c) {
      var g = c.getContext('2d'), w = c.width, h = c.height, d = g.getImageData(0, 0, w, h).data, a = w, b = h, x2 = -1, y2 = -1;
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < a) a = x; if (x > x2) x2 = x; if (y < b) b = y; if (y > y2) y2 = y; }
      if (x2 < 0) return false;
      var r = el('canvas'); r.width = x2 - a + 9; r.height = y2 - b + 9; r.getContext('2d').drawImage(c, a - 4, b - 4, r.width, r.height, 0, 0, r.width, r.height);
      firma = r.toDataURL('image/png'); prop = r.height / r.width; mostrar(); limpiarSalida(); return true;
    }
    async function deFoto(fs) {
      var im = new Image(), u = URL.createObjectURL(fs[0]); im.src = u;
      try { await im.decode(); } catch (e) { estado('Tu navegador no puede abrir esa imagen. Probá con una foto JPG o PNG.', true); return; } finally { URL.revokeObjectURL(u); }
      var k = Math.min(1, 1200 / Math.max(im.naturalWidth, im.naturalHeight)), c = el('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      var g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height);
      var D = g.getImageData(0, 0, c.width, c.height), d = D.data, W = c.width, A = c.height, B = 32, cw = Math.ceil(W / B), ch = Math.ceil(A / B), pap = new Float32Array(cw * ch);
      function lum(i) { return d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; }
      // El papel se mide por zonas, así una sombra en la foto no queda como mancha
      for (var y = 0; y < A; y++) for (var x = 0; x < W; x++) { var q = ((y / B) | 0) * cw + ((x / B) | 0), l = d[(y * W + x) * 4 + 3] < 128 ? 255 : lum((y * W + x) * 4); if (l > pap[q]) pap[q] = l; }
      for (y = 0; y < A; y++) for (x = 0; x < W; x++) {
        var i = (y * W + x) * 4, bg = pap[((y / B) | 0) * cw + ((x / B) | 0)], o = d[i + 3] < 128 ? 0 : (bg - lum(i)) / Math.max(40, bg);
        d[i + 3] = Math.max(0, Math.min(255, (o - .28) * 900));
      }
      g.putImageData(D, 0, 0);
      if (!usar(c)) estado('No se encontró una firma en la foto. Probá con tinta oscura sobre papel blanco y buena luz.', true); else estado('');
    }
    /* Firmar con el dedo en el celular, para un documento abierto en la computadora */
    var cel = el('div', { class: 'cel', hidden: true }), reloj = null;
    function cortar() { clearTimeout(reloj); reloj = null; cel.hidden = true; cel.replaceChildren(); }
    async function conCelular() {
      cortar(); estado('');
      try { await Promise.all([cargar('/pdf/firma-celular.js', 'FirmaCelular'), cargar('/pdf/lib/qrcode.js', 'qrcode')]); } catch (e) { estado(explicar(e), true); return; }
      var F = window.FirmaCelular, n = F.nueva(), dir = location.origin + '/pdf/celular/#' + n.id + '.' + n.clave, q = window.qrcode(0, 'M'); q.addData(dir); q.make();
      var lado = q.getModuleCount(), c = el('canvas', { role: 'img', 'aria-label': 'Código QR para firmar con el celular' }), e = 6, g = c.getContext('2d'), tx = el('p', { role: 'status', text: 'Esperando tu firma…' });
      c.width = c.height = (lado + 8) * e; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
      for (var y = 0; y < lado; y++) for (var x = 0; x < lado; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * e, (y + 4) * e, e, e);
      cel.append(c, el('div', {}, [el('p', { class: 'sal-t2', text: 'Escaneá el código con la cámara del celular' }), el('p', { text: 'Se abre un espacio para firmar con el dedo. Cuando toques «Enviar», la firma aparece acá.' }), tx, el('button', { type: 'button', class: 'btn', text: 'Cancelar', onclick: cortar })]));
      cel.hidden = false; var vence = Date.now() + 5 * 60000, fallas = 0;
      function parar(t) { clearTimeout(reloj); reloj = null; c.remove(); tx.textContent = t; }
      async function mirar() {
        var yo = reloj, t = null;
        try { t = await F.buscar(n.id, n.clave); fallas = 0; }
        catch (er) {
          if (reloj !== yo) return; console.error(er);
          if (er.message === 'permiso') { parar('La firma con el celular todavía no está habilitada. Podés dibujarla acá o usar una foto.'); return; }
          if (++fallas > 4) { parar('Se perdió la conexión. Cerrá este cuadro y probá de nuevo.'); return; }
        }
        if (reloj !== yo) return;
        if (t) { cortar(); ang = 0; cx.clearRect(0, 0, pad.width, pad.height); var m = F.marco(t), k = Math.min(pad.width * .9 / m.w, pad.height * .86 / m.h, 6); cx.save(); cx.translate(pad.width / 2 - m.x * k, pad.height / 2 - m.y * k); F.pintar(pad, t, color.value, k); cx.restore(); estado(usar(pad) ? 'Firma recibida.' : 'La firma llegó vacía. Probá de nuevo.'); return; }
        if (Date.now() > vence) { parar('El código venció. Cerrá este cuadro y generá otro.'); return; }
        reloj = setTimeout(mirar, 2500);
      }
      reloj = setTimeout(mirar, 2500);
    }
    var sub = el('input', { type: 'file', accept: 'image/*' }); sub.onchange = function () { var fs = Array.from(sub.files); sub.value = ''; if (fs.length) { borrar(); deFoto(fs); } };
    b1.append(el('h3', { class: 'paso', text: '1. Tu firma' }), el('p', { class: 'cuenta', text: 'Dibujala con el dedo o el mouse, o usá una foto de tu firma en un papel blanco.' }), pad,
      el('div', { class: 'row chico' }, [el('button', { type: 'button', class: 'btn', text: 'Borrar', onclick: borrar }), el('button', { type: 'button', class: 'btn solo-pc', text: 'Firmar con el celular', onclick: conCelular }), el('label', { class: 'btn subir' }, [sub, 'Usar una foto']), el('label', { class: 'tinta' }, ['Tinta ', color])]), cel,
      el('h3', { class: 'paso', text: '2. El documento' }));

    var hoja = el('div', { class: 'mesa' }), fondo = el('img', { alt: 'Página del documento' }), dibujo = el('img', { alt: '', draggable: 'false' }), esquina = el('span', { class: 'esquina' }), giro = el('span', { class: 'giro', 'aria-hidden': 'true', text: '↻' }), sello0 = el('div', { class: 'sello', role: 'group', 'aria-label': 'Tu firma. Movela con las flechas del teclado', tabindex: 0, hidden: true }, [dibujo, giro, esquina]), cual = el('select'), tam = el('input', { type: 'range', min: 8, max: 80, value: 30 }), incl = el('input', { type: 'range', min: -180, max: 180, value: 0 }), grados = el('span', { text: 'Girar la firma' });
    var todas = el('input', { type: 'checkbox' }), nom = nombre(''), b = el('button', { type: 'button', class: 'btn solid', text: 'Crear PDF firmado' });
    hoja.append(fondo, sello0);
    function mostrar() {
      sello0.hidden = !firma; b.disabled = !firma; if (!firma) return;
      if (dibujo.src !== firma) dibujo.src = firma;
      var r = fondo.getBoundingClientRect(); if (!r.height) return;
      var a = ang * Math.PI / 180, co = Math.abs(Math.cos(a)), se = Math.abs(Math.sin(a)), px = ancho * r.width, tope = Math.min(r.width / (co + prop * se), r.height / (se + prop * co)); // girada, tiene que seguir entrando en la hoja
      if (px > tope) { px = tope; ancho = px / r.width; } var al = px * prop, mx = (px * co + al * se) / 2 / r.width, my = (px * se + al * co) / 2 / r.height;
      pos.x = Math.max(mx, Math.min(1 - mx, pos.x)); pos.y = Math.max(my, Math.min(1 - my, pos.y));
      sello0.style.cssText = 'left:' + (pos.x - ancho / 2) * 100 + '%;top:' + (pos.y * r.height - al / 2) / r.height * 100 + '%;width:' + ancho * 100 + '%;transform:rotate(' + ang + 'deg)';
      var gx = pos.x * r.width + Math.sin(a) * (al / 2 + 30), gy = pos.y * r.height - Math.cos(a) * (al / 2 + 30); giro.classList.toggle('abajo', gx < 14 || gy < 14 || gx > r.width - 14 || gy > r.height - 14);
      tam.value = ancho * 100; incl.value = ang; grados.textContent = 'Girar la firma' + (ang ? ': ' + ang + '°' : '');
    }
    var arr = null;
    sello0.addEventListener('pointerdown', function (e) { e.preventDefault(); sello0.focus(); sello0.setPointerCapture(e.pointerId); var r = fondo.getBoundingClientRect(); arr = { x: e.clientX - pos.x * r.width, y: e.clientY - pos.y * r.height }; });
    sello0.addEventListener('pointermove', function (e) { if (!arr) return; var r = fondo.getBoundingClientRect(); pos.x = (e.clientX - arr.x) / r.width; pos.y = (e.clientY - arr.y) / r.height; mostrar(); });
    ['pointerup', 'pointercancel'].forEach(function (t) { sello0.addEventListener(t, function () { arr = null; limpiarSalida(); }); });
    sello0.addEventListener('keydown', function (e) { var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); pos.x += d[0] * .01; pos.y += d[1] * .01; mostrar(); limpiarSalida(); });
    var agr = null;
    esquina.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); esquina.setPointerCapture(e.pointerId); agr = 1; });
    esquina.addEventListener('pointermove', function (e) { if (agr === null) return; e.stopPropagation(); var r = fondo.getBoundingClientRect(); ancho = Math.max(.08, Math.min(.8, Math.hypot(e.clientX - r.left - pos.x * r.width, e.clientY - r.top - pos.y * r.height) * 2 / Math.hypot(1, prop) / r.width)); mostrar(); });
    ['pointerup', 'pointercancel'].forEach(function (t) { esquina.addEventListener(t, function () { agr = null; limpiarSalida(); }); });
    function girar(g) { g = Math.round(g); g = ((g + 180) % 360 + 360) % 360 - 180; var q = Math.round(g / 90) * 90; ang = Math.abs(g - q) < 4 ? q : g; if (ang === -180) ang = 180; mostrar(); limpiarSalida(); }
    var gira = false;
    giro.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); giro.setPointerCapture(e.pointerId); gira = giro.classList.contains('abajo') ? 180 : 0; });
    giro.addEventListener('pointermove', function (e) { if (gira === false) return; e.stopPropagation(); var r = fondo.getBoundingClientRect(), ab = gira; girar(Math.atan2(e.clientX - r.left - pos.x * r.width, pos.y * r.height - e.clientY + r.top) * 180 / Math.PI + ab); });
    ['pointerup', 'pointercancel'].forEach(function (t) { giro.addEventListener(t, function (e) { e.stopPropagation(); gira = false; }); });
    incl.oninput = function () { girar(+incl.value); };
    tam.oninput = function () { ancho = tam.value / 100; mostrar(); limpiarSalida(); };
    async function verPagina() {
      var d = v, n = +cual.value, pg = await d.getPage(n), vp = pg.getViewport({ scale: 1 }), c = await dibujar(pg, Math.min(2, 1100 / vp.width)); if (d !== v || n !== +cual.value) return;
      fondo.onload = mostrar; fondo.src = c.toDataURL('image/jpeg', .85); c.width = c.height = 0; limpiarSalida();
    }
    cual.onchange = verPagina;
    p.append(b1);
    var fin = unPdf(p, async function (d, f) {
      v = d; datos = await leer(f); nom.value = sinExt(f) + ' - firmado';
      cual.replaceChildren.apply(cual, Array.from({ length: d.numPages }, function (_, i) { return el('option', { value: i + 1, text: String(i + 1) + ' de ' + d.numPages }); })); cual.value = d.numPages;
      b2.hidden = false; await verPagina(); estado(firma ? '' : 'Falta tu firma: dibujala arriba.');
    });
    p.append(b2);
    b2.append(el('h3', { class: 'paso', text: '3. Ubicala' }), el('p', { class: 'cuenta', text: 'Arrastrá el recuadro hasta el lugar de la firma. Con la esquina lo agrandás o lo achicás, y con la flecha redonda la girás.' }), el('div', { class: 'campos' }, [campo('Página', cual), campo('Tamaño de la firma', tam), el('label', { class: 'campo' }, [grados, incl])]),
      el('div', { class: 'row chico giros' }, [el('button', { type: 'button', class: 'btn', text: 'Girar 90°', onclick: function () { if (firma) girar(ang + 90); } }), el('button', { type: 'button', class: 'btn', text: 'Enderezar', onclick: function () { girar(0); } })]), hoja,
      el('label', { class: 'tilde' }, [todas, 'Repetirla en todas las páginas']), el('div', { class: 'campos' }, [campo('Nombre del archivo', nom)]), b,
      el('p', { class: 'cuenta', text: 'Es la imagen de tu firma, no una firma electrónica avanzada. Mirá la diferencia en las preguntas de abajo.' }));
    b.onclick = function () {
      tarea(b, async function (vale) {
        estado('Firmando…'); var L = await pdfLib(), doc = await L.PDFDocument.load(datos, { updateMetadata: false }), im = await doc.embedPng(firma), n = limpiarNombre(nom.value, 'firmado');
        var ps = todas.checked ? doc.getPageIndices() : [+cual.value - 1];
        for (var i = 0; i < ps.length; i++) {
          var vp = (await v.getPage(ps[i] + 1)).getViewport({ scale: 1 }), w = ancho * vp.width, h = w * prop, a = ang * Math.PI / 180, co = Math.cos(a), se = Math.sin(a);
          var q = vp.convertToPdfPoint(pos.x * vp.width - w / 2 * co - h / 2 * se, pos.y * vp.height - w / 2 * se + h / 2 * co); // esquina de abajo a la izquierda, ya girada alrededor del centro
          doc.getPage(ps[i]).drawImage(im, { x: q[0], y: q[1], width: w, height: h, rotate: L.degrees(vp.rotation - ang) });
        }
        doc.setTitle(n); var d = await doc.save(); if (!vale()) return;
        await entregar([d], n + '.pdf', 'application/pdf', ps.length === 1 ? 'Firma en la página ' + (ps[0] + 1) : 'Firma en ' + ps.length + ' páginas');
      });
    };
    mostrar(); return function () { cortar(); fin(); };
  };

  var fin = null, actual = null;
  function abrirHerr(id, mover) {
    if (!H[id]) id = 'word';
    if (id !== actual) {
      turno++; if (fin) fin(); limpiarSalida(); estado(''); actual = id;
      document.querySelectorAll('.herr a').forEach(function (a) {
        var si = a.dataset.h === id; if (si) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
        if (si) { $('panel-t').textContent = a.querySelector('b').textContent; $('panel-d').textContent = a.dataset.d; }
      });
      $('marca').closest('label').hidden = /^(aword|aexcel|apresentacion|aimagenes|atexto)$/.test(id); // los que no entregan un PDF no llevan marca
      var p = $('panel-c'); p.replaceChildren(); fin = H[id](p) || null;
    }
    if (mover) $('panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function desdeHash(mover) { var h = location.hash.slice(1); if (H[h]) abrirHerr(h, mover); else if (!actual) abrirHerr('word'); }
  $('marca').onchange = limpiarSalida;
  document.querySelectorAll('.herr a').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); history.replaceState(null, '', '#' + a.dataset.h); abrirHerr(a.dataset.h, true); });
  });
  addEventListener('hashchange', function () { desdeHash(true); });
  // Un archivo soltado fuera de la zona no tiene que sacar a la persona de la página
  ['dragover', 'drop'].forEach(function (t) { addEventListener(t, function (e) { e.preventDefault(); }); });
  desdeHash(!!H[location.hash.slice(1)]);
})();
