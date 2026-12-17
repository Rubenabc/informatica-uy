/* Conversores de Office de informatica.uy. Se carga recién cuando hace falta.
   Hacia PDF:  Word (.docx), Excel (.xlsx, .csv) y HTML. El documento se dibuja en un marco oculto
               y de ahí se copia cada texto, línea e imagen al PDF (queda con texto de verdad).
   Desde PDF:  Word, Excel y PowerPoint.
   Todo en el navegador: ningún archivo se envía a un servidor. */
(function (raiz) {
  'use strict';

  /* ================= Utilidades ================= */

  function esc(s) {
    return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function aviso(t) { return { aviso: t }; }
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var enc = new TextEncoder();
  function arch(nombre, d) { return { nombre: nombre, datos: typeof d === 'string' ? enc.encode(d) : d }; }

  function script(src) {
    return new Promise(function (ok, mal) {
      var s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = function () { s.remove(); mal(new Error('carga')); }; document.head.appendChild(s);
    });
  }
  var cargados = {};
  function una(src) { return cargados[src] || (cargados[src] = script(src).catch(function (e) { delete cargados[src]; throw e; })); }

  async function abrirZip(datos) {
    await una('/pdf/lib/jszip.min.js');
    try { return await raiz.JSZip.loadAsync(datos); }
    catch (e) {
      if (datos[0] === 0xD0 && datos[1] === 0xCF) throw aviso('Este archivo tiene contraseña o es de una versión vieja de Office (.doc o .xls). Abrilo, guardalo como .docx o .xlsx sin contraseña y probá de nuevo.');
      throw e;
    }
  }
  function xml(t) { return new DOMParser().parseFromString(t, 'application/xml'); }
  function tags(n, t) { return Array.from(n.getElementsByTagNameNS('*', t)); }

  /* ================= Letras ================= */

  var FAM = {
    c: ['c-r', 'c-b', 'c-i', 'c-bi'], a: ['a-r', 'a-b', 'a-i', 'a-bi'], s: ['s-r', 's-b', 's-i', 's-bi'], m: ['m-r', 'm-b', 'm-i', 'm-bi']
  };
  function familia(n) {
    n = String(n || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase();
    if (/courier|consolas|mono|menlo|lucida console/.test(n)) return 'm';
    if (/times|georgia|garamond|cambria|palatino|book antiqua|bookman|century|baskerville|didot|bodoni|merriweather|playfair|lora/.test(n) || (/serif/.test(n) && !/sans/.test(n))) return 's';
    if (/calibri|carlito|aptos|candara|corbel|segoe|lato/.test(n)) return 'c';
    return 'a';
  }
  var bytesLetra = {};
  function letra(k) {
    return bytesLetra[k] || (bytesLetra[k] = fetch('/pdf/lib/letras/' + k + '.ttf').then(function (r) { if (!r.ok) throw new Error('carga'); return r.arrayBuffer(); })
      .catch(function () { delete bytesLetra[k]; throw new Error('carga'); }));
  }

  /* Marco aislado, para que los estilos del sitio no se mezclen con los del documento */
  async function marco(nombres) {
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-same-origin'); // el documento se dibuja, pero no puede ejecutar código
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.title = '';
    f.style.cssText = 'position:fixed;left:-20000px;top:0;width:2400px;height:1200px;border:0;pointer-events:none';
    document.body.appendChild(f);
    var d = f.contentDocument; d.open(); d.write('<!DOCTYPE html><html lang="es"><head></head><body></body></html>'); d.close();
    var st = d.createElement('style');
    st.textContent = 'body{margin:0;font:11pt/1.2 Arial;font-kerning:none;font-variant-ligatures:none;-webkit-text-size-adjust:none;text-size-adjust:none}*{hyphens:manual!important}';
    d.head.appendChild(st);
    try { await sumarLetras(f, nombres.concat(['Arial'])); } catch (e) { f.remove(); throw e; }
    return f;
  }
  async function sumarLetras(f, nombres) {
    var FF = f.contentWindow.FontFace, usar = {}, d = f.contentDocument;
    nombres.forEach(function (n) { if (n) usar[n] = familia(n); });
    var ps = [];
    Object.keys(usar).forEach(function (n) {
      FAM[usar[n]].forEach(function (k, i) {
        ps.push(letra(k).then(function (b) {
          var ff = new FF(n, b.slice(0), { weight: i & 1 ? '700' : '400', style: i & 2 ? 'italic' : 'normal' });
          return ff.load().then(function (x) { d.fonts.add(x); });
        }));
      });
    });
    await Promise.all(ps);
  }

  /* ================= De la pantalla al PDF ================= */

  function color(c) {
    var m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/.exec(c);
    if (!m || (m[4] !== undefined && +m[4] < .05)) return null;
    return [m[1] / 255, m[2] / 255, m[3] / 255];
  }

  /* Junta lo que hay para dibujar dentro de un elemento, con posiciones relativas a (ox, oy) en px */
  function juntar(el, ox, oy, sal, deco, enlace) {
    var win = el.ownerDocument.defaultView, cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return;
    var tag = el.localName, r = el.getBoundingClientRect();
    if (tag === 'style' || tag === 'script' || tag === 'svg' || tag === 'math') { if (tag !== 'style' && tag !== 'script') sal.omitidos++; return; }
    if (cs.display !== 'contents') {
      var bg = color(cs.backgroundColor);
      if (!bg && /gradient/.test(cs.backgroundImage)) bg = color(cs.backgroundImage); // un degradado queda con su primer color
      if (bg && r.width && r.height) sal.push({ t: 'r', x: r.left - ox, y: r.top - oy, w: r.width, h: r.height, c: bg });
      if (cs.display.slice(0, 6) !== 'inline' || tag === 'img') {
        [['Top', r.left, r.top, r.right, r.top], ['Bottom', r.left, r.bottom, r.right, r.bottom], ['Left', r.left, r.top, r.left, r.bottom], ['Right', r.right, r.top, r.right, r.bottom]].forEach(function (b) {
          var g = parseFloat(cs['border' + b[0] + 'Width']), es = cs['border' + b[0] + 'Style'];
          if (!g || es === 'none' || es === 'hidden') return;
          var c = color(cs['border' + b[0] + 'Color']); if (!c) return;
          sal.push({ t: 'l', x: b[1] - ox, y: b[2] - oy, x2: b[3] - ox, y2: b[4] - oy, g: g, c: c });
        });
      }
    }
    if (tag === 'tr' && r.height) sal.push({ t: 'f', x: r.left - ox, y: r.top - oy, w: r.width, h: r.height });
    if (tag === 'img') { if (r.width && r.height) sal.push({ t: 'i', x: r.left - ox, y: r.top - oy, w: r.width, h: r.height, el: el }); return; }
    var dl = cs.textDecorationLine || '';
    deco = { u: (deco && deco.u) || /underline/.test(dl), s: (deco && deco.s) || /line-through/.test(dl) };
    if (tag === 'a' && /^(https?:|mailto:|tel:)/i.test(el.getAttribute('href') || '')) enlace = el.getAttribute('href');
    var est = null;
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1) { juntar(n, ox, oy, sal, deco, enlace); continue; }
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      if (!est) est = {
        k: FAM[familia(cs.fontFamily)][(parseInt(cs.fontWeight, 10) >= 600 ? 1 : 0) + (/italic|oblique/.test(cs.fontStyle) ? 2 : 0)],
        tam: parseFloat(cs.fontSize), c: color(cs.color) || [0, 0, 0], just: cs.textAlign === 'justify', tr: cs.textTransform
      };
      trozos(n, est, ox, oy, sal, deco, enlace);
    }
  }
  function trozos(n, est, ox, oy, sal, deco, enlace) {
    var re = /[^\s]+[ \u00a0]*/g, m, ra = n.ownerDocument.createRange(), act = null, txt = n.data;
    function soltar() { if (act) sal.push(act); act = null; }
    function poner(a, b) {
      ra.setStart(n, a); ra.setEnd(n, b);
      var rs = Array.from(ra.getClientRects()).filter(function (q) { return q.width > 0; });
      if (!rs.length) return;
      if (rs.length > 1 && b - a > 1 && Math.abs(rs[0].top - rs[rs.length - 1].top) > 2) { // palabra partida en dos renglones
        for (var i = a; i < b; i++) poner(i, i + 1); return;
      }
      var q = rs[0], s = txt.slice(a, b);
      if (est.tr === 'uppercase') s = s.toUpperCase(); else if (est.tr === 'lowercase') s = s.toLowerCase();
      var der = rs[rs.length - 1].right;
      if (act && !est.just && Math.abs(act.y - (q.top - oy)) < 1 && Math.abs(act.x + act.w - (q.left - ox)) < .6) { act.s += s; act.w = der - ox - act.x; return; }
      soltar();
      act = { t: 't', x: q.left - ox, y: q.top - oy, w: der - q.left, h: q.height, s: s, e: est, u: deco.u, ta: deco.s, href: enlace };
    }
    while ((m = re.exec(txt))) poner(m.index, m.index + m[0].length);
    soltar();
  }

  /* Corta el cuerpo en páginas sin partir renglones, imágenes ni filas de tabla */
  function paginar(items, tope, alto) {
    var atom = items.filter(function (i) { return (i.t !== 'r' && i.t !== 'l') && i.h < alto * .95 && !(i.t === 'f' && i.h > alto * .5); }).sort(function (a, b) { return a.y - b.y; });
    var grandes = items.filter(function (i) { return i.t === 'i' && i.h >= alto * .95; });
    var cortes = [tope], ini = tope, guarda = 0;
    for (; guarda < 2000; guarda++) {
      var sig = Infinity;
      atom.forEach(function (i) { if (i.y + i.h / 2 >= ini && i.y + i.h > ini + alto + .5) sig = Math.min(sig, i.y); });
      atom.forEach(function (i) { if (i.t === 'f' && i.y > sig && i.y < sig + 5) sig = i.y; }); // corta justo en el borde de la fila
      grandes.forEach(function (i) { if (i.y > ini + 1) sig = Math.min(sig, i.y); else if (Math.abs(i.y - ini) <= 1) { atom.forEach(function (j) { if (j.y >= i.y + i.h - 1) sig = Math.min(sig, j.y); }); } });
      if (sig === Infinity) break;
      if (sig <= ini + .5) sig = ini + alto;
      cortes.push(sig); ini = sig;
    }
    return cortes;
  }

  async function imagen(L, doc, el, cache) {
    if (cache.has(el.src)) return cache.get(el.src);
    var r = null;
    try {
      var m = /^data:[^,]*;base64,/.exec(el.src), b = m ? Uint8Array.from(atob(el.src.slice(m[0].length)), function (c) { return c.charCodeAt(0); }) : new Uint8Array(await (await fetch(el.src)).arrayBuffer());
      if (b[0] === 0xFF && b[1] === 0xD8) r = await doc.embedJpg(b);
      else if (b[0] === 0x89 && b[1] === 0x50) r = await doc.embedPng(b);
      else {
        var c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
        c.getContext('2d').drawImage(el, 0, 0);
        r = await doc.embedPng(new Uint8Array(await (await new Promise(function (ok) { c.toBlob(ok, 'image/png'); })).arrayBuffer()));
      }
    } catch (e) { r = null; }
    cache.set(el.src, r); return r;
  }

  var PAG = '\ue0f1', TOT = '\ue0f2'; // marcas de «número de página» y «total de páginas»

  /* hojas: [{el, cuerpo:[el], enc, pie, w, h (pt), sup, inf (pt), k (pt por px)}] */
  async function aPdf(L, hojas, titulo, paso) {
    await una('/pdf/lib/fontkit.umd.min.js');
    var doc = await L.PDFDocument.create(), letras = {}, cache = new Map(), omitidos = 0, planes = [];
    doc.registerFontkit(raiz.fontkit);
    hojas.forEach(function (h) {
      var r = h.el.getBoundingClientRect(), k = h.k;
      function de(els) { var s = []; s.omitidos = 0; els.forEach(function (e) { if (e) juntar(e, r.left, r.top, s, null, null); }); omitidos += s.omitidos; return s; }
      var cu = de(h.cuerpo), en = de([h.enc]), pi = de([h.pie]);
      var tope = h.cuerpo[0].getBoundingClientRect().top - r.top, alto = (h.h - h.inf) / k - tope;
      paginar(cu, tope, alto).forEach(function (ini, i, cs) { planes.push({ uno: !i, h: h, k: k, cu: cu, en: en, pi: pi, ini: ini, fin: i + 1 < cs.length ? cs[i + 1] : Infinity, tope: tope, alto: alto, altoEl: r.height }); });
    });
    async function fu(k) {
      if (!letras[k]) { var f = await doc.embedFont(await letra(k), { subset: true, features: { kern: false, liga: false, clig: false } }); letras[k] = { f: f, si: new Set(f.getCharacterSet()) }; }
      return letras[k];
    }
    for (var n = 0; n < planes.length; n++) {
      var p = planes[n], pag = doc.addPage([p.h.w, p.h.h]), k = p.k;
      if (paso) paso(n + 1, planes.length);
      var lote = [];
      var corr = p.tope - p.ini, lim = p.fin === Infinity ? Infinity : p.fin;
      p.cu.forEach(function (i) {
        if (i.t === 'f') return;
        if (i.t === 'r' || (i.t === 'l' && i.x === i.x2)) { // fondos y líneas verticales: se recortan
          var a = Math.max(i.y, p.ini), b = Math.min(i.t === 'r' ? i.y + i.h : i.y2, lim, p.ini + p.alto);
          if (b - a < .2) return;
          lote.push(i.t === 'r' ? { i: i, d: corr, y: a, h: b - a } : { i: i, d: corr, y: a, y2: b }); return;
        }
        if (i.t === 'l') { if ((p.uno || i.y >= p.ini - 1) && i.y <= Math.min(lim, p.ini + p.alto) + 1) lote.push({ i: i, d: corr }); return; }
        var mit = i.y + i.h / 2; if ((p.uno || mit >= p.ini) && mit < lim) lote.push({ i: i, d: corr });
      });
      p.en.forEach(function (i) { if (i.t !== 'f') lote.push({ i: i, d: 0 }); });
      var bajar = p.h.h / k - p.altoEl;
      p.pi.forEach(function (i) { if (i.t !== 'f') lote.push({ i: i, d: bajar }); });
      var orden = { r: 0, i: 1, l: 2, t: 3 };
      lote.sort(function (a, b) { return orden[a.i.t] - orden[b.i.t]; });
      for (var q = 0; q < lote.length; q++) {
        var o = lote[q], i = o.i, H = p.h.h;
        var y = ((o.y !== undefined ? o.y : i.y) + o.d) * k, x = i.x * k;
        if (i.t === 'r') pag.drawRectangle({ x: x, y: H - y - o.h * k || H - y - i.h * k, width: i.w * k, height: (o.h || i.h) * k, color: L.rgb.apply(null, i.c) });
        else if (i.t === 'l') { var y2 = ((o.y2 !== undefined ? o.y2 : i.y2) + o.d) * k; pag.drawLine({ start: { x: x, y: H - y }, end: { x: i.x2 * k, y: H - y2 }, thickness: Math.max(.4, i.g * k), color: L.rgb.apply(null, i.c) }); }
        else if (i.t === 'i') {
          var im = await imagen(L, doc, i.el, cache); if (!im) { omitidos++; continue; }
          var w = i.w * k, h = i.h * k, tp = p.alto * k; if (h > tp) { w *= tp / h; h = tp; }
          pag.drawImage(im, { x: x, y: H - y - h, width: w, height: h });
        } else {
          var s = i.s.split(PAG).join(String(n + 1)).split(TOT).join(String(planes.length)).replace(/[\u200b-\u200d\ufe0f\u00ad]/g, ''), F = await fu(i.e.k), G = await fu('a-r');
          // Si la letra no tiene un carácter se prueba con otra; los emojis no tienen reemplazo
          var partes = [];
          Array.from(s).forEach(function (c) {
            var cp = c.codePointAt(0), f = F.si.has(cp) ? F.f : G.si.has(cp) ? G.f : null;
            if (!f) { if (c.trim()) omitidos++; return; }
            var u = partes[partes.length - 1]; if (u && u.f === f) u.s += c; else partes.push({ f: f, s: c });
          });
          var tam = i.e.tam * k, X = x, col = L.rgb.apply(null, i.e.c);
          var me = F.f.embedder.font, tot = F.f.heightAtSize(tam), asc = tot * me.ascent / (me.ascent - me.descent);
          var base = H - y - (i.h * k - tot) / 2 - asc;
          partes.forEach(function (z) { pag.drawText(z.s, { x: X, y: base, size: tam, font: z.f, color: col }); X += z.f.widthOfTextAtSize(z.s, tam); });
          if (i.u) pag.drawLine({ start: { x: x, y: base - tam * .1 }, end: { x: x + i.w * k, y: base - tam * .1 }, thickness: Math.max(.5, tam * .05), color: col });
          if (i.ta) pag.drawLine({ start: { x: x, y: base + tam * .27 }, end: { x: x + i.w * k, y: base + tam * .27 }, thickness: Math.max(.5, tam * .05), color: col });
          if (i.href) pag.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, base - tam * .2, x + i.w * k, base + tam * .8], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: L.PDFString.of(encodeURI(decodeURI(i.href))) } })));
        }
      }
    }
    doc.setTitle(titulo); doc.setProducer('informatica.uy/pdf'); doc.setCreator('informatica.uy/pdf'); doc.setLanguage('es-UY');
    return { datos: await doc.save(), paginas: planes.length, omitidos: omitidos };
  }

  /* ================= Word a PDF ================= */

  var W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  /* El número de página guardado en el archivo es siempre el mismo: se cambia por una marca */
  function marcarCampos(d) {
    function cual(s) { return /^\s*PAGE\b/i.test(s) ? PAG : /^\s*(NUMPAGES|SECTIONPAGES)\b/i.test(s) ? TOT : null; }
    tags(d, 'fldSimple').forEach(function (f) {
      var m = cual(f.getAttributeNS(W, 'instr') || ''); if (!m) return;
      tags(f, 't').forEach(function (t, i) { t.textContent = i ? '' : m; });
    });
    tags(d, 'p').forEach(function (p) {
      var est = 0, ins = '', m = null, puesto = false;
      tags(p, 'r').forEach(function (r) {
        Array.from(r.children).forEach(function (c) {
          if (c.localName === 'fldChar') {
            var t = c.getAttributeNS(W, 'fldCharType');
            if (t === 'begin') { est = 1; ins = ''; puesto = false; } else if (t === 'separate') { est = 2; m = cual(ins); } else { est = 0; m = null; }
          } else if (c.localName === 'instrText' && est === 1) ins += c.textContent;
          else if (c.localName === 't' && est === 2 && m) { c.textContent = puesto ? '' : m; puesto = true; }
        });
      });
    });
  }

  function cifra(n, f) {
    function rom(x) { var s = ''; [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].forEach(function (p) { while (x >= p[0]) { s += p[1]; x -= p[0]; } }); return s; }
    function alf(x) { var s = ''; while (x > 0) { x--; s = String.fromCharCode(97 + x % 26) + s; x = Math.floor(x / 26); } return s; }
    switch (f) {
      case 'lower-roman': return rom(n); case 'upper-roman': return rom(n).toUpperCase();
      case 'lower-alpha': case 'lower-latin': return alf(n); case 'upper-alpha': case 'upper-latin': return alf(n).toUpperCase();
      case 'decimal-leading-zero': return (n < 10 ? '0' : '') + n; case 'none': return ''; default: return String(n);
    }
  }
  var VINETA = { '\uf0b7': '•', '\uf0a7': '▪', '\uf06e': '■', '\uf0d8': '›', '\uf0fc': '✓', '\uf076': '◆', '\uf0a8': '□', '\uf02d': '–', '\uf0e0': '→' };

  /* Los números y viñetas son contenido generado por CSS: se pasan a texto real */
  function numeracion(cont) {
    var win = cont.ownerDocument.defaultView, cta = {};
    function leerCta(v, suma) { var re = /([\w-]+)\s+(-?\d+)/g, m; if (!v || v === 'none') return; while ((m = re.exec(v))) cta[m[1]] = suma ? (cta[m[1]] || 0) + +m[2] : +m[2]; }
    Array.from(cont.querySelectorAll('*')).forEach(function (e) { if (e.localName !== 'p' && e.localName !== 'section') { var c = win.getComputedStyle(e); if (c.counterReset !== 'none') leerCta(c.counterReset); } });
    leerCta(win.getComputedStyle(cont).counterReset);
    var pend = [];
    cont.querySelectorAll('p').forEach(function (p) {
      var cs = win.getComputedStyle(p); leerCta(cs.counterSet);
      if (!/\bdocx-num-/.test(p.className)) return;
      var b = win.getComputedStyle(p, '::before'); leerCta(b.counterIncrement, true);
      if (!b.content || b.content === 'none') return;
      var t = '', re = /counter\(([\w-]+)(?:,\s*([\w-]+))?\)|"((?:[^"\\]|\\.)*)"/g, m;
      while ((m = re.exec(b.content))) t += m[1] ? cifra(cta[m[1]] || 0, m[2]) : m[3].replace(/\\(["\\])/g, '$1').replace(/\\([0-9a-f]{1,6}) ?/gi, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); });
      pend.push({ p: p, t: t, c: b.color, w: b.fontWeight, s: b.fontSize, f: b.fontFamily, ind: parseFloat(cs.textIndent) || 0 });
    });
    var st = cont.ownerDocument.createElement('style'); st.textContent = 'p::before{content:none!important}'; cont.ownerDocument.head.appendChild(st);
    pend.forEach(function (q) {
      var t = q.t.replace(/\s+$/, ''), sp = cont.ownerDocument.createElement('span');
      if (t === 'o' && /courier/i.test(q.f)) t = '○';
      t = t.replace(/[\uf000-\uf0ff]/g, function (c) { return VINETA[c] || '•'; });
      sp.textContent = t; q.p.style.display = 'block';
      sp.style.cssText = 'display:inline-block;text-indent:0;text-align:left;white-space:pre;color:' + q.c + ';font-weight:' + q.w + ';font-size:' + q.s + ';' + (q.ind < -2 ? 'min-width:' + (-q.ind) + 'px' : 'margin-right:.5em');
      q.p.insertBefore(sp, q.p.firstChild);
    });
  }

  /* docx-preview solo marca filas y columnas si el archivo lo trae escrito: se completa acá */
  function bandas(cont) {
    cont.querySelectorAll('table').forEach(function (t) {
      if (!/\bdocx_/.test(t.className)) return; var k = t.classList, fs = Array.from(t.rows), pf = k.contains('first-row') ? 1 : 0;
      fs.forEach(function (r, i) {
        if (pf && !i) r.classList.add('first-row'); else if (k.contains('last-row') && i === fs.length - 1) r.classList.add('last-row');
        else if (!k.contains('no-hband')) r.classList.add((i - pf) % 2 ? 'even-row' : 'odd-row');
        Array.from(r.cells).forEach(function (c, j) { if (k.contains('first-col') && !j) c.classList.add('first-col'); else if (k.contains('last-col') && j === r.cells.length - 1) c.classList.add('last-col'); else if (!k.contains('no-vband')) c.classList.add((j - (k.contains('first-col') ? 1 : 0)) % 2 ? 'even-col' : 'odd-col'); });
      });
    });
  }

  async function wordAPdf(L, datos, titulo, paso) {
    var z = await abrirZip(datos);
    if (!z.file('word/document.xml')) throw aviso('Ese archivo no es un Word .docx. Si es .doc u .odt, abrilo y guardalo como .docx.');
    await una('/pdf/lib/docx-preview.min.js');
    var nombres = new Set(), ar = Object.keys(z.files);
    for (var i = 0; i < ar.length; i++) {
      if (!/^word\/(document|styles|numbering|header\d*|footer\d*|theme\/theme\d*)\.xml$/.test(ar[i])) continue;
      var t = await z.file(ar[i]).async('string'), re = /(?:w:(?:ascii|hAnsi)|<a:latin typeface|\btypeface)="([^"]+)"/g, m;
      while (!/theme/.test(ar[i]) && (m = re.exec(t))) nombres.add(m[1]);
      if (/theme/.test(ar[i])) { re = /<a:latin typeface="([^"]+)"/g; while ((m = re.exec(t))) nombres.add(m[1]); }
      if (/header|footer/.test(ar[i])) { var d = xml(t); marcarCampos(d); z.file(ar[i], new XMLSerializer().serializeToString(d)); }
    }
    var f = await marco(Array.from(nombres));
    try {
      var b = f.contentDocument.body, cont = f.contentDocument.createElement('div'), est = f.contentDocument.createElement('div'); b.append(est, cont);
      await raiz.docx.renderAsync(await z.generateAsync({ type: 'uint8array' }), cont, est, {
        className: 'docx', inWrapper: false, ignoreLastRenderedPageBreak: true, experimental: true, useBase64URL: true, renderChanges: false, renderComments: false
      });
      bandas(cont); numeracion(cont);
      await Promise.all(Array.from(cont.querySelectorAll('img')).map(function (x) { return x.decode().catch(function () { }); }));
      await new Promise(function (ok) { setTimeout(ok, 750); }); // docx-preview acomoda las tabulaciones a los 500 ms
      // Una fecha alineada con tabulador que pasa al renglón de abajo: se achica el espacio hasta que entre
      cont.querySelectorAll('p').forEach(function (p) {
        var ts = p.querySelectorAll('.docx-tab-stop'), t = ts[ts.length - 1]; if (!t) return;
        var ra = p.ownerDocument.createRange(); ra.setStartAfter(t); ra.setEndAfter(p.lastChild);
        function baja() { var q = Array.from(ra.getClientRects()).filter(function (x) { return x.width > 1; }); return q.length && q[q.length - 1].top - t.getBoundingClientRect().top > 6; }
        if (!baja()) return; var an = t.getBoundingClientRect().width, prev = t.style.cssText;
        t.style.cssText = 'display:inline-block;overflow:hidden;white-space:pre;height:1em;vertical-align:bottom;width:' + an + 'px';
        while (an > 12 && baja()) { an -= 4; t.style.width = an + 'px'; }
        if (baja()) t.style.cssText = prev;
      });
      var secs = Array.from(cont.querySelectorAll('section.docx')); if (!secs.length) throw new Error('vacío');
      var hojas = secs.map(function (s) {
        var cs = f.contentWindow.getComputedStyle(s), k = .75;
        s.style.overflow = 'visible';
        var alto = parseFloat(s.style.minHeight) * (/(px)$/.test(s.style.minHeight) ? .75 : 1) || 841.9, ancho = s.getBoundingClientRect().width * k;
        var cu = Array.from(s.children).filter(function (e) { return e.localName !== 'header' && e.localName !== 'footer'; });
        return { el: s, cuerpo: cu.length ? cu : [s], enc: s.querySelector(':scope>header'), pie: s.querySelector(':scope>footer'), w: ancho, h: alto, sup: parseFloat(cs.paddingTop) * k, inf: parseFloat(cs.paddingBottom) * k, k: k };
      });
      return await aPdf(L, hojas, titulo, paso);
    } finally { f.remove(); }
  }

  /* ================= HTML a PDF ================= */

  async function htmlAPdf(L, codigo, titulo, op, paso) {
    var h = new DOMParser().parseFromString(codigo, 'text/html'), f = await marco([]);
    try {
      var d = f.contentDocument, w = op === 'h' ? 841.89 : 595.28, H = op === 'h' ? 595.28 : 841.89, M = 40, k = .75;
      h.querySelectorAll('script,noscript,base,meta,iframe,object,embed,video,audio').forEach(function (e) { e.remove(); });
      h.querySelectorAll('style').forEach(function (e) { e.textContent = e.textContent.replace(/@font-face\s*\{[^}]*\}/gi, '').replace(/@import[^;]+;/gi, ''); });
      f.style.width = Math.round((w - 2 * M) / k) + 'px';
      var st = d.createElement('style'); st.textContent = 'body{font-family:Arial;line-height:1.35}*{animation:none!important;transition:none!important}'; d.head.appendChild(st);
      h.querySelectorAll('head style').forEach(function (e) { d.head.appendChild(d.importNode(e, true)); });
      var ult = d.createElement('style'); ult.textContent = 'html,body{margin:0!important;padding:0!important;width:auto!important;max-width:none!important;min-height:0!important;height:auto!important;overflow:visible!important}'; d.head.appendChild(ult);
      Array.from(h.body.attributes).forEach(function (a) { if (!/^on/i.test(a.name)) d.body.setAttribute(a.name, a.value); });
      Array.from(h.body.childNodes).forEach(function (n) { d.body.appendChild(d.importNode(n, true)); });
      d.querySelectorAll('img').forEach(function (i) { i.loading = 'eager'; });
      var ns = new Set(), win = f.contentWindow;
      d.querySelectorAll('body,body *').forEach(function (e) { ns.add(win.getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim()); });
      // Los nombres genéricos no se pueden reemplazar: se cambia el estilo del elemento
      d.querySelectorAll('body,body *').forEach(function (e) { var n = win.getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim(); if (/^(serif|sans-serif|monospace|cursive|fantasy|math|system-ui|ui-.*|-apple-system|blinkmacsystemfont)$/i.test(n)) { var r = 'X' + familia(n); ns.add(r); e.dataset.letra = r; } });
      d.querySelectorAll('[data-letra]').forEach(function (e) { e.style.setProperty('font-family', e.dataset.letra, 'important'); });
      await sumarLetras(f, Array.from(ns).filter(function (n) { return n && !/^(serif|sans-serif|monospace|cursive|fantasy|math|system-ui|ui-.*|-apple-system|blinkmacsystemfont|arial)$/i.test(n); }));
      await Promise.race([Promise.all(Array.from(d.images).map(function (x) { return x.decode().catch(function () { }); })), new Promise(function (ok) { setTimeout(ok, 10000); })]);
      listas(d);
      var cont = d.createElement('div'), env = d.createElement('div'); while (d.body.firstChild) cont.appendChild(d.body.firstChild); env.appendChild(cont); d.body.appendChild(env);
      if (!cont.textContent.trim() && !cont.querySelector('img')) throw aviso('Ese HTML no tiene contenido para mostrar. Si la página se arma con JavaScript, abrila en el navegador y usá Imprimir → Guardar como PDF.');
      // Si algo es más ancho que la hoja, se achica todo para que entre
      var util = (w - 2 * M) / k, real = Math.max(cont.scrollWidth, d.documentElement.scrollWidth);
      if (real > util + 2) { k = Math.max(.35, k * util / real); f.style.width = Math.round((w - 2 * M) / k) + 'px'; }
      f.style.width = Math.round(w / k) + 'px';
      env.style.cssText = 'box-sizing:border-box;width:' + w / k + 'px;padding:' + M / k + 'px';
      return await aPdf(L, [{ el: env, cuerpo: [cont], enc: null, pie: null, w: w, h: H, sup: M, inf: M, k: k }], titulo, paso);
    } finally { f.remove(); }
  }
  /* Viñetas y números de las listas comunes */
  function listas(d) {
    var win = d.defaultView;
    d.querySelectorAll('ol,ul').forEach(function (l) {
      var n = l.localName === 'ol' ? (parseInt(l.getAttribute('start'), 10) || 1) : 0;
      Array.from(l.children).forEach(function (li) {
        if (li.localName !== 'li') return; var cs = win.getComputedStyle(li), t = cs.listStyleType;
        if (li.hasAttribute('value')) n = parseInt(li.getAttribute('value'), 10) || n;
        if (cs.display === 'list-item' && t !== 'none') {
          var s = d.createElement('span'); s.textContent = { disc: '•', circle: '○', square: '▪' }[t] || cifra(n, t) + '.';
          s.style.cssText = 'display:inline-block;box-sizing:border-box;width:26px;margin-left:-26px;padding-right:7px;text-align:right;text-indent:0;white-space:nowrap'; li.style.listStyle = 'none';
          var en = li; while (en.firstElementChild && /^(p|div)$/.test(en.firstElementChild.localName) && !(en.firstChild.nodeType === 3 && en.firstChild.data.trim())) en = en.firstElementChild;
          en.insertBefore(s, en.firstChild);
        }
        n++;
      });
    });
  }

  /* ================= Excel a PDF ================= */

  function colNum(ref) { var n = 0; ref.replace(/[^A-Z]/g, '').split('').forEach(function (c) { n = n * 26 + c.charCodeAt(0) - 64; }); return n - 1; }
  function colLetra(n) { var s = ''; n++; while (n > 0) { n--; s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26); } return s; }
  var FMT = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm', 37: '#,##0;-#,##0', 38: '#,##0;-#,##0', 39: '#,##0.00;-#,##0.00', 40: '#,##0.00;-#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss', 49: '@' };
  var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'], DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

  function miles(n, dec, sep) {
    var s = Math.abs(n).toFixed(dec).split('.');
    if (sep) s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return s.join(',');
  }
  function formatear(v, f, d1904) {
    if (!f || /^general$/i.test(f) || f === '@') {
      if (Number.isInteger(v)) return String(v);
      return String(parseFloat(v.toPrecision(10))).replace('.', ',');
    }
    var secs = f.match(/(?:"[^"]*"|\\.|\[[^\]]*\]|[^;])+/g) || [f], sec = secs[0], neg = v < 0;
    if (neg && secs[1]) { sec = secs[1]; neg = false; } else if (v === 0 && secs[2]) sec = secs[2];
    var sinLit = sec.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    if (/[dmyhs]/i.test(sinLit) && !/[0#]/.test(sinLit.replace(/\.0+/g, ''))) {
      var ms = Math.round((v + (d1904 ? 1462 : 0) - 25569) * 86400) * 1000, D = new Date(ms), ampm = /am\/pm/i.test(sinLit), h = D.getUTCHours(), ant = '';
      var tk = sec.match(/"[^"]*"|\\.|\[h+\]|\[[^\]]*\]|am\/pm|y+|m+|d+|h+|s+|\.0+|./gi) || [];
      return tk.map(function (t, i) {
        var c = t[0].toLowerCase(), p2 = function (n) { return t.length > 1 ? String(n).padStart(2, '0') : String(n); };
        if (t[0] === '"') return t.slice(1, -1); if (t[0] === '\\') return t[1];
        if (/^\[h/i.test(t)) { ant = 'h'; return String(Math.floor(v * 24 + 1e-9)); } if (t[0] === '[') return '';
        if (/^am\/pm$/i.test(t)) return h < 12 ? 'a. m.' : 'p. m.';
        if (c === 'y') return t.length > 2 ? String(D.getUTCFullYear()) : String(D.getUTCFullYear()).slice(-2);
        if (c === 'd') return t.length > 3 ? DIA[D.getUTCDay()] : t.length === 3 ? DIA[D.getUTCDay()].slice(0, 3) : p2(D.getUTCDate());
        if (c === 'h') { ant = 'h'; return p2(ampm ? h % 12 || 12 : h); }
        if (c === 's') { ant = 's'; return p2(D.getUTCSeconds()); }
        if (c === 'm') {
          var sig = tk.slice(i + 1).find(function (x) { return /^[ydhs]/i.test(x); });
          if (t.length < 3 && (ant === 'h' || (sig && /^s/i.test(sig)))) return p2(D.getUTCMinutes());
          return t.length > 3 ? MES[D.getUTCMonth()] : t.length === 3 ? MES[D.getUTCMonth()].slice(0, 3) : p2(D.getUTCMonth() + 1);
        }
        return t[0] === '.' && t.length > 1 ? '' : t;
      }).join('');
    }
    if (!/[0#?]/.test(sinLit)) return sec.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1').replace(/\[[^\]]*\]|[_*]./g, '');
    var pct = (sinLit.match(/%/g) || []).length, n = v * Math.pow(100, pct), marcado = false;
    var limpio = sec.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]/g, '').replace(/_./g, '').replace(/\*./g, '');
    var num = /[0#?][0#?,.]*(?:E[+-]0+)?/i.exec(limpio.replace(/"[^"]*"|\\./g, function (q) { return ' '.repeat(q.length); }));
    var dm = /\.([0#?]+)/.exec(num[0]), dec = dm ? dm[1].length : 0, min = dm ? (dm[1].match(/0/g) || []).length : 0;
    var t = /E/i.test(num[0]) ? n.toExponential(dec).replace('.', ',').toUpperCase() : miles(n, dec, /[0#?],[0#?]/.test(num[0]));
    if (dec > min) t = t.replace(new RegExp('0{1,' + (dec - min) + '}$'), '').replace(/,$/, '');
    var izq = (/^0+/.exec(num[0].replace(/[.,].*/, '').replace(/#/g, '')) || [''])[0].length;
    if (izq > 1 && !dec) t = t.padStart(izq, '0');
    var lit = function (s) { return s.replace(/"([^"]*)"/g, '$1').replace(/\\(.)/g, '$1'); };
    marcado = neg && /[1-9]/.test(t);
    return (marcado ? '-' : '') + lit(limpio.slice(0, num.index)) + t + lit(limpio.slice(num.index + num[0].length));
  }

  function leerCsv(t) {
    t = t.replace(/^\ufeff/, ''); var l1 = t.split('\n', 1)[0], s = [';', '\t', ','].sort(function (a, b) { return l1.split(b).length - l1.split(a).length; })[0];
    var fs = [[]], c = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var x = t[i];
      if (q) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; }
      else if (x === '"' && !c) q = true; else if (x === s) { fs[fs.length - 1].push(c); c = ''; }
      else if (x === '\n') { fs[fs.length - 1].push(c.replace(/\r$/, '')); c = ''; fs.push([]); } else c += x;
    }
    fs[fs.length - 1].push(c); return fs.filter(function (f) { return f.some(function (y) { return y.trim(); }); });
  }

  async function leerXlsx(datos) {
    var z = await abrirZip(datos);
    async function px(n) { var f = z.file(n.replace(/^\//, '')); return f ? xml(await f.async('string')) : null; }
    var wb = await px('xl/workbook.xml'); if (!wb) throw aviso('Ese archivo no es un Excel .xlsx. Si es .xls u .ods, abrilo y guardalo como .xlsx.');
    var rels = {}; tags(await px('xl/_rels/workbook.xml.rels'), 'Relationship').forEach(function (r) { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });
    var ss = await px('xl/sharedStrings.xml'), com = ss ? tags(ss, 'si').map(function (s) { return tags(s, 't').filter(function (t) { return t.parentNode.localName !== 'rPh'; }).map(function (t) { return t.textContent; }).join(''); }) : [];
    var te = await px('xl/theme/theme1.xml'), tem = [];
    if (te) { var es = tags(te, 'clrScheme')[0]; if (es) tem = Array.from(es.children).map(function (c) { var q = c.children[0]; return q.getAttribute('lastClr') || q.getAttribute('val'); }); [[0, 1], [2, 3]].forEach(function (p) { var a = tem[p[0]]; tem[p[0]] = tem[p[1]]; tem[p[1]] = a; }); }
    function col(n) {
      if (!n) return null; var c = n.getAttribute('rgb'); if (c) c = c.slice(-6); else if (n.hasAttribute('theme')) c = tem[+n.getAttribute('theme')]; else if (n.getAttribute('indexed') && +n.getAttribute('indexed') < 64) c = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF'][+n.getAttribute('indexed') % 8];
      if (!c) return null; var ti = +n.getAttribute('tint') || 0;
      return 'rgb(' + [0, 2, 4].map(function (i) { var v = parseInt(c.substr(i, 2), 16); return Math.round(ti < 0 ? v * (1 + ti) : v + (255 - v) * ti); }).join(',') + ')';
    }
    var st = await px('xl/styles.xml'), xf = [], fm = {};
    if (st) {
      tags(st, 'numFmt').forEach(function (n) { fm[n.getAttribute('numFmtId')] = n.getAttribute('formatCode'); });
      var hijos = function (t) { var n = tags(st, t)[0]; return n ? Array.from(n.children) : []; };
      var fo = hijos('fonts').map(function (f) {
        function on(t) { var n = tags(f, t)[0]; return n && !/^(0|false|none)$/.test(n.getAttribute('val') || ''); }
        var s = tags(f, 'sz')[0], nm = tags(f, 'name')[0];
        return (on('b') ? 'font-weight:700;' : '') + (on('i') ? 'font-style:italic;' : '') + (on('u') ? 'text-decoration:underline;' : '') + 'font-size:' + (s ? +s.getAttribute('val') : 11) + 'pt;' + 'font-family:X' + familia(nm && nm.getAttribute('val')) + ';' + (col(tags(f, 'color')[0]) ? 'color:' + col(tags(f, 'color')[0]) + ';' : '');
      });
      var fi = hijos('fills').map(function (f) { var p = tags(f, 'patternFill')[0], c = p && p.getAttribute('patternType') === 'solid' && col(tags(p, 'fgColor')[0]); return c ? 'background:' + c + ';' : ''; });
      var bo = hijos('borders').map(function (b) { return ['left', 'right', 'top', 'bottom'].map(function (l) { var n = tags(b, l)[0], s = n && n.getAttribute('style'); return s && s !== 'none' ? 'border-' + l + ':' + (/thick/.test(s) ? 2.5 : /medium/.test(s) ? 1.7 : .8) + 'px solid ' + (col(tags(n, 'color')[0]) || '#000') + ';' : ''; }).join(''); });
      xf = hijos('cellXfs').map(function (x) {
        var a = tags(x, 'alignment')[0], id = x.getAttribute('numFmtId'), h = a && a.getAttribute('horizontal'), v = a && a.getAttribute('vertical');
        return { f: fm[id] || FMT[id], wrap: !!(a && /^(1|true)$/.test(a.getAttribute('wrapText') || '')), al: h && /left|right|center|justify/.test(h) ? (/center/.test(h) ? 'center' : h) : '', css: (fo[+x.getAttribute('fontId')] || '') + (fi[+x.getAttribute('fillId')] || '') + (bo[+x.getAttribute('borderId')] || '') + 'vertical-align:' + (v === 'center' ? 'middle' : v === 'top' ? 'top' : 'bottom') + ';' };
      });
    }
    var pr = tags(wb, 'workbookPr')[0], d04 = !!pr && /^(1|true)$/.test(pr.getAttribute('date1904') || ''), hojas = [], sinValor = 0, shs = tags(wb, 'sheet');
    for (var k = 0; k < shs.length; k++) {
      var s = shs[k]; if (/idden/.test(s.getAttribute('state') || '')) continue;
      var tg = rels[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')]; if (!tg || !/worksheets/.test(tg)) continue;
      var d = await px(tg[0] === '/' ? tg : 'xl/' + tg); if (!d) continue;
      var H = { nombre: s.getAttribute('name'), filas: [], an: {}, oc: {}, un: [] }, sf = tags(d, 'sheetFormatPr')[0];
      H.def = sf && +sf.getAttribute('defaultColWidth') || 10.7;
      tags(d, 'col').forEach(function (c) { for (var i = +c.getAttribute('min') - 1; i < Math.min(+c.getAttribute('max'), 400); i++) { if (c.getAttribute('width')) H.an[i] = +c.getAttribute('width'); if (/^(1|true)$/.test(c.getAttribute('hidden') || '')) H.oc[i] = true; } });
      var nf = -1;
      tags(d, 'row').forEach(function (r) {
        nf = r.getAttribute('r') ? +r.getAttribute('r') - 1 : nf + 1; if (/^(1|true)$/.test(r.getAttribute('hidden') || '')) { H.filas[nf] = null; return; }
        var F = H.filas[nf] = { h: r.getAttribute('ht') ? +r.getAttribute('ht') : 0, c: {} }, nc = -1;
        Array.from(r.children).forEach(function (c) {
          if (c.localName !== 'c') return; nc = c.getAttribute('r') ? colNum(c.getAttribute('r')) : nc + 1;
          var t = c.getAttribute('t'), v = tags(c, 'v')[0], e = xf[+c.getAttribute('s') || 0] || { css: '' }, x = v ? v.textContent : '', num = false;
          if (t === 's') x = com[+x] || ''; else if (t === 'inlineStr') x = tags(c, 't').map(function (q) { return q.textContent; }).join('');
          else if (t === 'b') x = x === '1' ? 'VERDADERO' : 'FALSO'; else if (t !== 'str' && t !== 'e' && x !== '') { num = true; x = formatear(+x, e.f, d04); }
          if (!v && tags(c, 'f').length) sinValor++;
          F.c[nc] = { x: x, num: num, e: e };
        });
      });
      tags(d, 'mergeCell').forEach(function (m) { var p = m.getAttribute('ref').split(':'); if (!p[1]) return; H.un.push([+p[0].replace(/\D/g, '') - 1, colNum(p[0]), +p[1].replace(/\D/g, '') - 1, colNum(p[1])]); });
      if (H.filas.some(function (f) { return f && Object.keys(f.c).some(function (c) { return f.c[c].x !== ''; }); })) hojas.push(H);
    }
    return { hojas: hojas, sinValor: sinValor };
  }

  function tabla(H) {
    var mc = 0, mf = 0;
    H.filas.forEach(function (f, i) { if (f) Object.keys(f.c).forEach(function (c) { if (f.c[c].x !== '' || /border|background/.test(f.c[c].e.css)) { mc = Math.max(mc, +c); mf = i; } }); });
    H.un.forEach(function (u) { if (u[0] <= mf && u[1] <= mc) mc = Math.max(mc, Math.min(u[3], mc + 50)); });
    var cols = [], tap = {}, de = {}; for (var c = 0; c <= mc; c++) if (!H.oc[c]) cols.push(c);
    var fv = []; for (var f = 0; f <= mf; f++) if (H.filas[f] !== null) fv.push(f);
    H.un.forEach(function (u) {
      var cs = cols.filter(function (c) { return c >= u[1] && c <= u[3]; }), fs = fv.filter(function (f) { return f >= u[0] && f <= u[2]; }); if (!cs.length || !fs.length) return;
      fs.forEach(function (f) { cs.forEach(function (c) { tap[f + ',' + c] = 1; }); }); delete tap[fs[0] + ',' + cs[0]]; de[fs[0] + ',' + cs[0]] = [fs.length, cs.length, u[0] + ',' + u[1]];
    });
    var an = cols.map(function (c) { return Math.round((H.an[c] || H.def) * 7 + 5); }), tot = an.reduce(function (a, b) { return a + b; }, 0);
    var h = '<table style="border-collapse:collapse;table-layout:fixed;width:' + tot + 'px"><colgroup>' + an.map(function (a) { return '<col style="width:' + a + 'px">'; }).join('') + '</colgroup>';
    fv.forEach(function (f) {
      var F = H.filas[f] || { c: {} };
      h += '<tr style="height:' + (F.h || 15) + 'pt">' + cols.map(function (c, i) {
        if (tap[f + ',' + c]) return ''; var x = F.c[c], m = de[f + ',' + c], e = x ? x.e : { css: '' }, vec = F.c[cols[i + (m ? m[1] : 1)]];
        var partir = e.wrap || m || (x && !x.num && ((vec && vec.x !== '') || i === cols.length - 1 || e.al === 'center' || e.al === 'right'));
        return '<td' + (m ? ' rowspan="' + m[0] + '" colspan="' + m[1] + '"' : '') + ' style="padding:1px 3px;' + e.css + 'text-align:' + (e.al || (x && x.num ? 'right' : 'left')) + ';white-space:' + (partir ? 'pre-wrap;overflow-wrap:break-word' : 'pre') + '">' + (x ? esc(x.x) : '') + '</td>';
      }).join('') + '</tr>';
    });
    return { html: h + '</table>', ancho: tot };
  }

  async function excelAPdf(L, datos, esCsv, titulo, op, paso) {
    var R;
    if (esCsv) {
      var t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(datos); } catch (e) { t = new TextDecoder('windows-1252').decode(datos); }
      var fs = leerCsv(t), H = { nombre: titulo, an: {}, oc: {}, un: [], def: 10, filas: fs.map(function (f, i) { var c = {}; f.forEach(function (x, j) { c[j] = { x: x.trim(), num: /^-?[$\s]*[\d.,]+\s*%?$/.test(x.trim()) && /\d/.test(x), e: { css: 'border:.8px solid #C9D2DC;vertical-align:top;' + (i ? '' : 'font-weight:700;background:#E8F0FA;') } }; }); return { h: 0, c: c }; }) };
      fs.forEach(function (f) { f.forEach(function (x, j) { H.an[j] = Math.max(H.an[j] || 6, Math.min(40, x.trim().length + 2)); }); });
      R = { hojas: fs.length ? [H] : [], sinValor: 0 };
    } else R = await leerXlsx(datos);
    if (!R.hojas.length) throw aviso('La planilla no tiene datos para pasar a PDF.');
    var f = await marco(['Xa', 'Xs', 'Xm', 'Xc']), d = f.contentDocument;
    try {
      var hojas = R.hojas.map(function (H) {
        var T = tabla(H), caja = d.createElement('div'); caja.style.cssText = 'position:relative;width:' + T.ancho + 'px;margin-bottom:50px;color:#000'; caja.innerHTML = T.html; d.body.appendChild(caja);
        var ac = op === 'h' || (op !== 'v' && T.ancho * .75 > 540), M = 34, w = ac ? 841.89 : 595.28, h = ac ? 595.28 : 841.89, k = Math.min(.75, (w - 2 * M) / T.ancho);
        // El margen se suma corriendo el origen: la tabla arranca en (M, M)
        var env = d.createElement('div'); d.body.insertBefore(env, caja); env.appendChild(caja); env.style.cssText = 'padding:' + M / k + 'px 0 0 ' + M / k + 'px;width:' + (w / k) + 'px;box-sizing:border-box';
        return { el: env, cuerpo: [caja], enc: null, pie: null, w: w, h: h, sup: M, inf: M, k: k };
      });
      var r = await aPdf(L, hojas, titulo, paso); r.sinValor = R.sinValor; return r;
    } finally { f.remove(); }
  }

  /* ================= Leer un PDF por renglones ================= */

  var COMUNES = { arial: 'Arial', helvetica: 'Arial', helveticaneue: 'Arial', liberationsans: 'Arial', arimo: 'Arial', informaticauysans: 'Arial', nimbussans: 'Arial', timesnewroman: 'Times New Roman', times: 'Times New Roman', liberationserif: 'Times New Roman', tinos: 'Times New Roman', informaticauyserif: 'Times New Roman', nimbusroman: 'Times New Roman', calibri: 'Calibri', carlito: 'Calibri', informaticauytexto: 'Calibri', couriernew: 'Courier New', courier: 'Courier New', liberationmono: 'Courier New', informaticauymono: 'Courier New', cambria: 'Cambria', caladea: 'Cambria', georgia: 'Georgia', verdana: 'Verdana', tahoma: 'Tahoma', trebuchetms: 'Trebuchet MS', garamond: 'Garamond', segoeui: 'Segoe UI', aptos: 'Aptos', centurygothic: 'Century Gothic', comicsansms: 'Comic Sans MS', bookantiqua: 'Book Antiqua', impact: 'Impact', consolas: 'Consolas' };
  /* «ABCDEF+OpenSans-BoldItalic» → «Open Sans» */
  function nombreLetra(r, generica) {
    var n = String(r || '').replace(/^[A-Z]{6}\+/, '').replace(/[-,_](?=[A-Z]?[a-z]*(bold|italic|oblique|regular|light|medium|black|semi|extra|thin|roman|book|heavy|condensed)).*$/i, '').replace(/(PS)?MT$/, '').replace(/(Bold|Italic|Oblique|Regular)+$/, '').replace(/PS$/, '');
    var k = n.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k || /^(g_d|f\d|tt\d|cidfont|type3|c\d_)/.test(k)) return /serif/.test(generica) && !/sans/.test(generica) ? 'Times New Roman' : /mono/.test(generica) ? 'Courier New' : 'Arial';
    return COMUNES[k] || n.replace(/^DejaVu/, 'Dejavu').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^Dejavu/, 'DejaVu').replace(/[-_]+/g, ' ').trim();
  }
  function clase(r, gen) { return /mono|courier|consol|code/i.test(r) || /mono/.test(gen) ? 'm' : /sans|gothic|grotes|roboto|lato|poppins|inter\b|nunito|raleway|oswald|ubuntu/i.test(r) ? 'a' : /serif|roman|garamond|playfair|merriweather|lora|baskerville|bodoni|didot|caslon|palatino|century|bookman|minion/i.test(r) || (/serif/.test(gen) && !/sans/.test(gen)) ? 's' : 'a'; }
  async function leerTextos(pag, Util) {
    await pag.getOperatorList(); // deja disponibles los nombres de las letras
    var vp = pag.getViewport({ scale: 1 }), tc = await pag.getTextContent(), its = [], fam = {};
    function info(n) {
      if (fam[n]) return fam[n]; var r = '', o = null; try { o = pag.commonObjs.get(n); r = o.name || ''; } catch (e) { /* sin nombre */ }
      return fam[n] = { b: !!(o && (o.bold || o.black)) || /bold|black|heavy|semibold|demi|-b\b|,b/i.test(r), i: !!(o && o.italic) || /italic|oblique/i.test(r), f: nombreLetra(r, (tc.styles[n] || {}).fontFamily || ''), cl: clase(r, (tc.styles[n] || {}).fontFamily || '') };
    }
    tc.items.forEach(function (it) {
      if (!it.str || !it.str.trim()) return;
      var m = Util.transform(vp.transform, it.transform), t = Math.hypot(m[2], m[3]), i = info(it.fontName);
      if (Math.abs(m[1]) > Math.abs(m[0])) return; // texto vertical
      var simb = /symbol|wingdings|dingbats/i.test(i.f), tx = it.str.replace(/[\ue000-\uf8ff]/g, function (c) { return VINETA[c] || '•'; });
      its.push({ s: tx, x: m[4], y: m[5], w: it.width, t: t, b: i.b, i: i.i, f: simb ? 'Arial' : i.f, c: '000000', u: false, cl: i.cl });
    });
    return its;
  }
  function armarRenglones(its, corte) { // corte: hueco que separa columnas, en tamaños de letra
    its = its.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var ls = [];
    its.forEach(function (i) {
      var l = ls[ls.length - 1];
      if (l && Math.abs(l.y - i.y) < Math.max(l.t, i.t) * .4) { l.its.push(i); if (i.t > l.t) { l.t = i.t; l.y = i.y; } } else ls.push({ y: i.y, t: i.t, its: [i] });
    });
    ls.forEach(function (l) {
      l.its.sort(function (a, b) { return a.x - b.x; }); l.seg = [];
      l.its.forEach(function (i) {
        var s = l.seg[l.seg.length - 1], hueco = s ? i.x - s.x2 : 0;
        if (!s || hueco > l.t * (corte || 1.05)) l.seg.push(s = { x: i.x, x2: i.x, y: i.y, t: i.t, r: [] });
        else if (hueco > l.t * .4 && s.r.length === 1 && /^\s*([•●▪■◦○‣·–▸►✓○-]|\(?\w{1,3}[.)])\s*$/.test(s.r[0].s)) { s.r[0].s = s.r[0].s.trim() + '\t'; s.tab = i.x; }
        else if (hueco > l.t * .14 && !/\s$/.test(s.r[s.r.length - 1].s) && !/^\s/.test(i.s)) s.r[s.r.length - 1].s += ' ';
        var u = s.r[s.r.length - 1];
        if (u && u.b === i.b && u.i === i.i && u.f === i.f && u.c === i.c && u.u === i.u && u.e === i.e && Math.abs(u.t - i.t) < .4) u.s += i.s; else s.r.push({ s: i.s, b: i.b, i: i.i, f: i.f, t: i.t, c: i.c, u: i.u, e: i.e });
        if (i.t > s.t) { s.t = i.t; s.y = i.y; } // dos columnas pueden tener renglones a distinta altura
        s.x2 = Math.max(s.x2, i.x + i.w);
      });
      l.seg.forEach(function (s) { s.s = s.r.map(function (r) { return r.s; }).join('').trim(); });
      l.x = l.seg[0].x; l.x2 = l.seg[l.seg.length - 1].x2; delete l.its;
    });
    return ls;
  }
  async function renglones(pag, Util, corte) {
    var vp = pag.getViewport({ scale: 1 }); return { w: vp.width, h: vp.height, ls: armarRenglones(await leerTextos(pag, Util), corte) };
  }

  /* ================= Reconocer el diseño de una página ================= */

  /* Recorre las instrucciones de dibujo y devuelve rayas, imágenes y trazos, en puntos, tal como se ve la página */
  function geometria(ol, OPS, Util, vp) {
    var m = vp.transform, pila = [], H = [], V = [], im = [], ancho = 1, cam = null;
    function pt(x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
    function caja(a, b) { return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), x2: Math.max(a[0], b[0]), y2: Math.max(a[1], b[1]) }; }
    function raya(q, g) { if (q.x2 - q.x > q.y2 - q.y) { if (q.x2 - q.x > 4) H.push({ p: (q.y + q.y2) / 2, a: q.x, b: q.x2, g: g }); } else if (q.y2 - q.y > 4) V.push({ p: (q.x + q.x2) / 2, a: q.y, b: q.y2, g: g }); }
    function pintar(borde, relleno) {
      if (!cam) return; var g = Math.max(.25, ancho * Math.hypot(m[0], m[1]));
      cam.r.forEach(function (q) {
        if (relleno && Math.min(q.x2 - q.x, q.y2 - q.y) <= 3.2) raya(q, Math.max(.25, Math.min(q.x2 - q.x, q.y2 - q.y)));
        else if (borde) { raya({ x: q.x, y: q.y, x2: q.x2, y2: q.y }, g); raya({ x: q.x, y: q.y2, x2: q.x2, y2: q.y2 }, g); raya({ x: q.x, y: q.y, x2: q.x, y2: q.y2 }, g); raya({ x: q.x2, y: q.y, x2: q.x2, y2: q.y2 }, g); }
      });
      if (borde) cam.l.forEach(function (q) { if (Math.min(q.x2 - q.x, q.y2 - q.y) < .6) raya(q, g); });
    }
    for (var i = 0; i < ol.fnArray.length; i++) {
      var f = ol.fnArray[i], a = ol.argsArray[i];
      if (f === OPS.save) pila.push([m, ancho]); else if (f === OPS.restore) { var z = pila.pop(); if (z) { m = z[0]; ancho = z[1]; } }
      else if (f === OPS.transform) m = Util.transform(m, a);
      else if (f === OPS.paintFormXObjectBegin) { pila.push([m, ancho]); if (a[0]) m = Util.transform(m, a[0]); }
      else if (f === OPS.paintFormXObjectEnd) { z = pila.pop(); if (z) { m = z[0]; ancho = z[1]; } }
      else if (f === OPS.setLineWidth) ancho = a[0];
      else if (f === OPS.constructPath) {
        if (!cam) cam = { r: [], l: [] }; var o = a[0], k = a[1], j = 0, x = 0, y = 0, x0 = 0, y0 = 0, ll = [], curva = false;
        for (var n = 0; n < o.length; n++) {
          if (o[n] === OPS.rectangle) { var w = k[j + 2], h = k[j + 3]; cam.r.push(caja(pt(k[j], k[j + 1]), pt(k[j] + w, k[j + 1] + h))); j += 4; }
          else if (o[n] === OPS.moveTo) { cerrar(); x = x0 = k[j++]; y = y0 = k[j++]; }
          else if (o[n] === OPS.lineTo) { ll.push(caja(pt(x, y), pt(k[j], k[j + 1]))); x = k[j++]; y = k[j++]; }
          else if (o[n] === OPS.curveTo) { curva = true; j += 6; x = k[j - 2]; y = k[j - 1]; } else if (o[n] === OPS.curveTo2 || o[n] === OPS.curveTo3) { curva = true; j += 4; x = k[j - 2]; y = k[j - 1]; }
          else if (o[n] === OPS.closePath) { if (x !== x0 || y !== y0) ll.push(caja(pt(x, y), pt(x0, y0))); x = x0; y = y0; }
        }
        cerrar();
      } else if (f === OPS.stroke || f === OPS.closeStroke) { pintar(true, false); cam = null; }
      else if (f === OPS.fill || f === OPS.eoFill) { pintar(false, true); cam = null; }
      else if (f === OPS.fillStroke || f === OPS.eoFillStroke || f === OPS.closeFillStroke || f === OPS.closeEOFillStroke) { pintar(true, true); cam = null; }
      else if (f === OPS.endPath) cam = null;
      else if (f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject) {
        var ps = [pt(0, 0), pt(1, 0), pt(0, 1), pt(1, 1)], xs = ps.map(function (q) { return q[0]; }), ys = ps.map(function (q) { return q[1]; });
        im.push({ x: Math.max(0, Math.min.apply(null, xs)), y: Math.max(0, Math.min.apply(null, ys)), x2: Math.min(vp.width, Math.max.apply(null, xs)), y2: Math.min(vp.height, Math.max.apply(null, ys)) });
      }
    }
    // Cuatro rayas rectas cerradas son un rectángulo
    function cerrar() {
      if (!ll || !ll.length) return;
      if (!curva && ll.length === 4 && ll.every(function (q) { return Math.min(q.x2 - q.x, q.y2 - q.y) < .3; })) cam.r.push({ x: Math.min.apply(null, ll.map(function (q) { return q.x; })), y: Math.min.apply(null, ll.map(function (q) { return q.y; })), x2: Math.max.apply(null, ll.map(function (q) { return q.x2; })), y2: Math.max.apply(null, ll.map(function (q) { return q.y2; })) });
      else if (!curva) cam.l = cam.l.concat(ll); ll = []; curva = false;
    }
    return { H: unirRayas(H), V: unirRayas(V), im: im.filter(function (q) { return q.x2 - q.x > 3 && q.y2 - q.y > 3; }) };
  }
  function unirRayas(l) {
    l.sort(function (a, b) { return a.p - b.p || a.a - b.a; }); var gs = [];
    l.forEach(function (r) { var g = gs[gs.length - 1]; if (g && r.p - g.p < 1.6) g.l.push(r); else gs.push({ p: r.p, l: [r] }); });
    var s = [];
    gs.forEach(function (g) {
      var p = g.l.reduce(function (a, r) { return a + r.p; }, 0) / g.l.length; g.l.sort(function (a, b) { return a.a - b.a; }); var u = null;
      g.l.forEach(function (r) { if (u && r.a <= u.b + 3) { u.b = Math.max(u.b, r.b); u.g = Math.max(u.g, r.g); } else s.push(u = { p: p, a: r.a, b: r.b, g: r.g }); });
    });
    return s;
  }
  function tablasDe(H, V) {
    var n = H.length, pa = H.concat(V).map(function (_, i) { return i; }), T = 2.5;
    function raizDe(i) { while (pa[i] !== i) i = pa[i] = pa[pa[i]]; return i; }
    H.forEach(function (h, i) { V.forEach(function (v, j) { if (v.p >= h.a - T && v.p <= h.b + T && h.p >= v.a - T && h.p <= v.b + T) pa[raizDe(i)] = raizDe(n + j); }); });
    var g = {}; H.concat(V).forEach(function (r, i) { var k = raizDe(i); (g[k] = g[k] || { H: [], V: [] })[i < n ? 'H' : 'V'].push(r); });
    function ejes(l) { var r = []; l.map(function (x) { return x.p; }).sort(function (a, b) { return a - b; }).forEach(function (p) { if (!r.length || p - r[r.length - 1] > 3) r.push(p); }); return r; }
    var ts = [];
    Object.keys(g).forEach(function (k) {
      var q = g[k], xs = ejes(q.V), ys = ejes(q.H); if (xs.length < 2 || ys.length < 2 || (xs.length < 3 && ys.length < 3)) return;
      function hay(l, p, m) { return l.find(function (r) { return Math.abs(r.p - p) < 3 && r.a <= m && r.b >= m; }); }
      var R = ys.length - 1, C = xs.length - 1, ya = {}, ce = [];
      for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) {
        if (ya[r + ',' + c]) continue; var cs = 1, rs = 1, my = (ys[r] + ys[r + 1]) / 2, mx = (xs[c] + xs[c + 1]) / 2;
        while (c + cs < C && !ya[r + ',' + (c + cs)] && !hay(q.V, xs[c + cs], my)) cs++;
        while (r + rs < R && !hay(q.H, ys[r + rs], mx)) rs++;
        for (var i = r; i < r + rs; i++) for (var j = c; j < c + cs; j++) ya[i + ',' + j] = 1;
        ce.push({ r: r, c: c, rs: rs, cs: cs, x: xs[c], y: ys[r], x2: xs[c + cs], y2: ys[r + rs], b: { top: hay(q.H, ys[r], mx), bottom: hay(q.H, ys[r + rs], mx), left: hay(q.V, xs[c], my), right: hay(q.V, xs[c + cs], my) } });
      }
      ts.push({ x: xs[0], y: ys[0], x2: xs[C], y2: ys[R], xs: xs, ys: ys, ce: ce });
    });
    return ts;
  }

  /* Color del texto: lo que cambia entre la página con texto y sin texto. Devuelve cuántos son invisibles */
  function colorear(its, dT, dS, W, A, k) {
    var invis = 0;
    its.forEach(function (t) {
      var x0 = Math.max(0, Math.floor(t.x * k)), x1 = Math.min(W, Math.ceil((t.x + Math.min(t.w, t.t * 12)) * k)), y0 = Math.max(0, Math.floor((t.y - t.t * .8) * k)), y1 = Math.min(A, Math.ceil((t.y + t.t * .1) * k)), mx = 0, l = [];
      for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) { var i = (y * W + x) * 4, d = Math.abs(dT[i] - dS[i]) + Math.abs(dT[i + 1] - dS[i + 1]) + Math.abs(dT[i + 2] - dS[i + 2]); if (d > mx) mx = d; if (d > 24) l.push(d, i); }
      if (mx < 30) { t.inv = true; invis++; return; }
      var s = [0, 0, 0], n = 0; for (var j = 0; j < l.length; j += 2) if (l[j] >= mx * .93) { s[0] += dT[l[j + 1]]; s[1] += dT[l[j + 1] + 1]; s[2] += dT[l[j + 1] + 2]; n++; }
      s = s.map(function (v) { return v / n; }); t.c = Math.max.apply(null, s) < 40 ? '000000' : Math.min.apply(null, s) > 245 ? 'FFFFFF' : s.map(function (v) { return Math.round(v).toString(16).padStart(2, '0'); }).join('').toUpperCase();
    });
    return invis;
  }
  /* Textos de la página con letra, tamaño y color, para escribir con el mismo formato */
  async function textosConFormato(pag, J, dib) {
    var its = await leerTextos(pag, J.Util), a = await dib(pag, false), b = await dib(pag, true), W = a.width, A = a.height, vp = pag.getViewport({ scale: 1 });
    colorear(its, a.getContext('2d').getImageData(0, 0, W, A).data, b.getContext('2d').getImageData(0, 0, W, A).data, W, A, W / vp.width); a.width = a.height = b.width = b.height = 0;
    return its.filter(function (t) { return !t.inv; }).map(function (t) { return { x: t.x, y: t.y, w: t.w, t: t.t, fam: familia(t.f), f: t.f, b: t.b, i: t.i, c: '#' + t.c }; });
  }
  /* Deja las letras listas en la página, con los nombres UY-a, UY-s, UY-m y UY-c */
  var enPagina = {};
  function usarLetra(f) {
    return enPagina[f] || (enPagina[f] = Promise.all(FAM[f].map(function (k, i) { return letra(k).then(function (b) { var ff = new FontFace('UY-' + f, b.slice(0), { weight: i & 1 ? '700' : '400', style: i & 2 ? 'italic' : 'normal' }); return ff.load().then(function (x) { document.fonts.add(x); }); }); })).catch(function (e) { delete enPagina[f]; throw e; }));
  }
  async function incrustar(doc, cache, k) {
    if (cache[k]) return cache[k]; await una('/pdf/lib/fontkit.umd.min.js'); doc.registerFontkit(raiz.fontkit);
    var f = await doc.embedFont(await letra(k), { subset: true, features: { kern: false, liga: false, clig: false } }), me = f.embedder.font, u = me.unitsPerEm, al = (me.ascent - me.descent) / u;
    return cache[k] = { f: f, si: new Set(f.getCharacterSet()), base: (1.2 - al) / 2 + me.ascent / u }; // base: del borde de arriba a la línea del texto, con interlineado 1.2
  }

  /* ---- Letras que Word no trae: se cambian por la más parecida que sí trae, estirada o angostada para ocupar lo mismo ---- */

  // Ancho de cada letra (normal y negrita), en hexadecimal, en 1/200 del tamaño
  var LETRAS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~áéíóúüñÁÉÍÓÚÜÑ¿¡°ºª–—“”‘’…•€';
  var ANCHOS = { 'Arial': ['3838476f6fb2852643434e75384338386f6f6f6f6f6f6f6f6f6f38387575756fcb85859090857a9c903864856fa7909c859c90857a9085bd85857a3838385e6f436f6f646f6f386f6f2c2c642ca76f6f6f6f4364386f6490646464433443756f6f386f6f6f6f8585389c9090907a4350494a6fc843432c2cc8466f', '38435f6f6fb2903043434e75384338386f6f6f6f6f6f6f6f6f6f43437575757ac390909090857a9c90386f907aa7909c859c90857a9085bd85857a433843756f436f7a6f7a6f437a7a38386f38b27a7a7a7a4e6f437a6f9c6f6f644e384e756f6f387a7a7a7a9085389c9090907a4350494a6fc864643838c8466f'], 'Calibri': ['2d415064658f882c3d3d6464323d324d6565656565656565656536366464645db3746d6b7b625c7e7d32406854ab818467876d5c618071b268615e3d4d3d64643a60695569643d5e692e305b2ea069696969464e43695a8f575b4f3f5c3f6460642e69696969746232848080815d4144545064b5545432328a6465', '2d41586465928d2f3e3e6464343d35566565656565656565656537376464645db479706a7e625c7f7e35426d55af84876a89715f638376b56e686041564164643c636b546b653f5f6b31336031a36b6c6b6b4750456b5f955c5f4f455f45646365316c6b6b6b796235878383845d4144575364b5575734348e6465'], 'Times New Roman': ['3243526464a79c24434364713243323864646464646464646464383871717159b8908585907a6f9090434e907ab290906f90856f7a9090bd90907a4338435e64435964596459436464383864389c64646464434e386464906464596028606c59593864646464907a43909090905943503e3764c859594343c84664', '32436f6464c8a738434364723243323864646464646464646464434372727264ba90859090857a9c9c4e649c85bd909c7a9c906f859090c8909085433843746443646f596f5943646f38436f38a76f646f6f594e436f64906464594f2c4f68645938646f6f6f90854e9c909090644350423c64c864644343c84664'], 'Cambria': ['2c394f7c65b2892f4c4c556f2942296267485e5c625f5e5e616035356f6f6f54b17874687d6c666c8b453d7e64b28b786b787b5b6f8978b2726f654662466f4a1e5e685468583f5c6f37336936a3706068644f4e416d5e906160564d3f4d8e5e5837606d6d70786c457889898b54394b565364c84b4b2c2c96597e', '2c43547c6dc3943252525b762e3e2e656b5c65666f686c636f6b38387676765ab8837f6e85706b75904844886ca989817781805f758b7ec07b756f4a654a764a2569725a72674366783e3b763eb2796a73705b59497a689c69685d4f404f7669673e6a7a7a79837048818b8b895a434c575464c850502f2f9a5980'], 'Georgia': ['304252817aa38e2b4b4b5e81364b365e7b56706e716a716477713e3e81818160ba86838096837891a34e688b79b999957a958c707c9785c38e7b784b5e4b81816465705b73614166743b3a6b39b0766c7270525645736393656259564b568165613b6c73737686834e95979799604254646481ab52522d2da14f80', '334b668d80b0a0365959608d424c425e8c627d7d8278826f878249498d8d8d6ec198978fa79086a1b75977a389cda8a48ca49f8289a798e1a2928a595e598d8d6477816a85724f738847457e45cb8a7f848268674f8771ad767069644e648d7772477f87878a989059a4a7a7a86e4b546e6e8dba68683636bc588f'], 'Verdana': ['40505ca87fbe9c374e4e64a8404840437f7f7f7f7f7f7f7f7f7f4343a8a8a86ac889898c9a7e739b963b3b836fad969d799d8b7f7a9289c6897a894e434ea864647b7f6e7f7b467f7f38387438c37f7a7f7f52684e7f76a47676697f437fa87b7b387a7f7f7f897e3b9d9292966a50645e5e64c868684040c8767f', '465b68a88bc8ae3d5b5b69a84c534c498b8b8b8b8b8b8b8b8b8b5050a8a8a874c89b9893a68989a4a74a4a9b7fc7a7aa93aa9a9088a29bdd9a91915b495ba86464878f778f88578f8e45458545d08e898f8f6377608e82b98182748e498ea8878845898e8e8e9b894aaaa2a2a7745b64717164c883834c4cc8808b'] };
  function anchoEn(f, b, s) { var t = ANCHOS[f][b ? 1 : 0], r = 0; Array.from(s).forEach(function (c) { var i = LETRAS.indexOf(c); if (i < 0) i = LETRAS.indexOf('n'); r += parseInt(t.substr(i * 2, 2), 16) / 200; }); return r; }
  var PARECIDAS = { dejavuserif: 'Georgia', bitstreamveraserif: 'Georgia', dejavusans: 'Verdana', bitstreamverasans: 'Verdana', dejavusansmono: 'Courier New' };
  /* med: {letra: {cl: 's' con remate | 'a' sin remate | 'm' ancho fijo, r: [ancho real por tamaño, texto], b: [ídem negrita]}} */
  function reemplazos(pags) {
    var si = new Set(Object.keys(COMUNES).map(function (k) { return COMUNES[k]; })), j = {}, sal = {};
    pags.forEach(function (p) { Object.keys(p.med || {}).forEach(function (f) { if (si.has(f)) return; var m = p.med[f], o = j[f] = j[f] || { cl: m.cl, r: [0, ''], b: [0, ''] }; ['r', 'b'].forEach(function (z) { if (o[z][1].length < 4000) { o[z][0] += m[z][0]; o[z][1] += m[z][1]; } }); }); });
    Object.keys(j).forEach(function (f) {
      var m = j[f], k = f.toLowerCase().replace(/[^a-z]/g, ''), fijo = PARECIDAS[k] || (m.cl === 'm' ? 'Courier New' : '');
      function e(n, z) { if (!ANCHOS[n] || !m[z][1]) return 1; return m[z][0] / anchoEn(n, z === 'b', m[z][1]); }
      var prin = m.r[1].length >= m.b[1].length ? 'r' : 'b', n = fijo || (m.cl === 's' ? ['Cambria', 'Georgia', 'Times New Roman'] : ['Calibri', 'Arial', 'Verdana']).sort(function (a, b) { return Math.abs(Math.log(e(a, prin))) - Math.abs(Math.log(e(b, prin))); })[0];
      function pc(x) { x = Math.round(x * 100); return x < 70 || x > 135 ? 100 : x; }
      sal[f] = { f: n, r: pc(e(n, 'r')), b: pc(e(n, 'b')) };
    });
    return sal;
  }

  /* ---- Páginas que son una imagen: con lo que devuelve el lector de texto, cada renglón vuelve a ser texto y se borra de la imagen ---- */

  /* Copia de la página para el lector: sin las rayas de las tablas y con el papel parejo */
  function paraLeer(c) {
    var W = c.width, A = c.height, o = document.createElement('canvas'); o.width = W; o.height = A; var g = o.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0);
    var D = g.getImageData(0, 0, W, A), d = D.data, B = 32, cw = Math.ceil(W / B), ch = Math.ceil(A / B), pap = new Float32Array(cw * ch), l = new Uint8ClampedArray(W * A), osc = new Uint8Array(W * A), ray = new Uint8Array(W * A), x, y, i, q;
    for (y = 0; y < A; y++) for (x = 0; x < W; x++) { i = y * W + x; l[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; q = ((y / B) | 0) * cw + ((x / B) | 0); if (l[i] > pap[q]) pap[q] = l[i]; }
    for (y = 0; y < A; y++) for (x = 0; x < W; x++) { i = y * W + x; if (l[i] < pap[((y / B) | 0) * cw + ((x / B) | 0)] * .78) osc[i] = 1; }
    var largo = Math.max(60, Math.round(Math.max(W, A) / 32)), fino = Math.max(5, Math.round(Math.max(W, A) / 320));
    function buscar(n, m, paso, cruz) { // recorre n líneas de m puntos
      for (var a = 0; a < n; a++) for (var b = 0; b < m;) {
        var p = a * cruz + b * paso; if (!osc[p]) { b++; continue; } var e = b; while (e < m && osc[a * cruz + e * paso]) e++;
        if (e - b >= largo) for (var z = b; z < e; z++) { var r = a, s = a; while (r > 0 && a - r <= fino && osc[(r - 1) * cruz + z * paso]) r--; while (s < n - 1 && s - a <= fino && osc[(s + 1) * cruz + z * paso]) s++; if (s - r < fino) { for (var t = Math.max(0, r - 1); t <= Math.min(n - 1, s + 1); t++) ray[t * cruz + z * paso] = 1; } }
        b = e;
      }
    }
    buscar(A, W, 1, W); buscar(W, A, W, 1);
    // Papel parejo: se compensan las sombras y el gris del escaneo. Una zona oscura de verdad (un título sobre azul) queda oscura
    var piso = medio(Array.from(pap)) * .6, su = new Float32Array(cw * ch);
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) { var sm = 0, n = 0; for (var v = -1; v <= 1; v++) for (var u = -1; u <= 1; u++) if (pap[(y + v) * cw + x + u] !== undefined && x + u >= 0 && x + u < cw) { sm += Math.max(piso, pap[(y + v) * cw + x + u]); n++; } su[y * cw + x] = sm / n; }
    for (y = 0; y < A; y++) {
      var fy = Math.max(0, Math.min(ch - 1.001, y / B - .5)), y0 = fy | 0, ky = fy - y0, y1 = Math.min(ch - 1, y0 + 1);
      for (x = 0; x < W; x++) {
        var fx = Math.max(0, Math.min(cw - 1.001, x / B - .5)), x0 = fx | 0, kx = fx - x0, x1 = Math.min(cw - 1, x0 + 1), pa = (su[y0 * cw + x0] * (1 - kx) + su[y0 * cw + x1] * kx) * (1 - ky) + (su[y1 * cw + x0] * (1 - kx) + su[y1 * cw + x1] * kx) * ky;
        i = y * W + x; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = ray[i] ? 255 : Math.max(0, Math.min(255, (l[i] / pa - .25) / .6 * 255));
      }
    }
    g.putImageData(D, 0, 0); return o;
  }
  function medio(l) { l.sort(function (a, b) { return a - b; }); return l.length ? l[l.length >> 1] : 255; }
  async function reconocer(c, w, h, lineas, aBytes, todo) { // todo: acepta también lo que el lector leyó con dudas (para Excel y texto, donde no queda la imagen atrás)
    var W = c.width, A = c.height, k = W / w, g = c.getContext('2d', { willReadFrequently: true }), D = g.getImageData(0, 0, W, A), d = D.data, segs = [], fams = [['a', 'Arial'], ['s', 'Times New Roman'], ['c', 'Calibri']];
    await Promise.all(fams.map(function (f) { return usarLetra(f[0]); }));
    lineas.forEach(function (l) {
      var u = null, alto = l.bbox.y1 - l.bbox.y0;
      l.words.forEach(function (p) {
        var t = p.text.trim().replace(/gii(?=[eé])/g, 'gü').replace(/GII(?=[EÉ])/g, 'GÜ'), q = p.bbox, cf = t === p.text.trim() ? p.confidence : 80; if (!t || (cf < (todo ? 15 : 60) && !(todo && /^\p{L}{4,}$/u.test(t))) || q.x1 - q.x0 < 2 || (!/[\p{L}\p{N}]/u.test(t) && (!u || t.length > 2))) { u = null; return; }
        if (u && q.x0 - u.x2 < alto * 1.1) { u.s += ' ' + t; u.x2 = q.x1; u.y = Math.min(u.y, q.y0); u.y2 = Math.max(u.y2, q.y1); u.n++; u.cf += cf; } else segs.push(u = { s: t, x: q.x0, x2: q.x1, y: q.y0, y2: q.y1, n: 1, cf: cf });
      });
    });
    var lz = document.createElement('canvas'), gl = lz.getContext('2d', { willReadFrequently: true }), votos = { a: 0, s: 0, c: 0 };
    segs = segs.filter(function (s) {
      if (!todo && (s.cf / s.n < 70 || (s.s.replace(/[^\p{L}\p{N}]/gu, '').length < 2 && s.cf / s.n < 90))) return false;
      // El fondo es el color que rodea al texto; lo que se aparta del fondo es tinta
      var a = Math.max(0, s.x - 2), b = Math.max(0, s.y - 2), x2 = Math.min(W - 1, s.x2 + 2), y2 = Math.min(A - 1, s.y2 + 2), R = [[], [], []], x, y, i, j;
      for (x = a; x <= x2; x++) [b, y2].forEach(function (y) { i = (y * W + x) * 4; R[0].push(d[i]); R[1].push(d[i + 1]); R[2].push(d[i + 2]); });
      var F = R.map(medio), an = x2 - a + 1, al = y2 - b + 1, m = new Float32Array(an * al), mx = 0;
      for (y = 0; y < al; y++) for (x = 0; x < an; x++) { i = ((y + b) * W + x + a) * 4; j = Math.abs(d[i] - F[0]) + Math.abs(d[i + 1] - F[1]) + Math.abs(d[i + 2] - F[2]); m[y * an + x] = j; if (j > mx) mx = j; }
      if (mx < 60) return false;
      var lim = mx * .75, n = 0, S = [0, 0, 0], Q = [0, 0, 0], bx = an, by = al, bx2 = -1, by2 = -1;
      for (y = 0; y < al; y++) for (x = 0; x < an; x++) {
        var v = m[y * an + x] = Math.min(1, m[y * an + x] / lim); if (v > .4) { if (x < bx) bx = x; if (x > bx2) bx2 = x; if (y < by) by = y; if (y > by2) by2 = y; }
        if (v === 1) { i = ((y + b) * W + x + a) * 4; n++; for (j = 0; j < 3; j++) { S[j] += d[i + j]; Q[j] += d[i + j] * d[i + j]; } }
      }
      if (!n || by2 - by < 4) return false;
      S = S.map(function (v) { return v / n; }); if (Q.some(function (v, j) { return Math.sqrt(Math.max(0, v / n - S[j] * S[j])) > 48; })) return false; // letras de varios colores: es un logo
      s.c = Math.max.apply(null, S) < 48 ? '000000' : Math.min.apply(null, S) > 240 ? 'FFFFFF' : S.map(function (v) { return Math.round(v).toString(16).padStart(2, '0'); }).join('').toUpperCase();
      s.bx = a + bx; s.bw = bx2 - bx + 1; s.by = b + by; s.bh = by2 - by + 1; s.cand = {};
      // Se dibuja el mismo texto con cada letra y se elige la que más se parece
      var H = Math.min(40, s.bh), L = Math.min(900, Math.round(s.bw * H / s.bh)); if (L < 2) return false;
      fams.forEach(function (f) {
        [400, 700].forEach(function (ng) {
          gl.font = ng + ' 100px UY-' + f[0]; var me = gl.measureText(s.s), at = me.actualBoundingBoxAscent + me.actualBoundingBoxDescent, aw = me.actualBoundingBoxLeft + me.actualBoundingBoxRight; if (!at || !aw) return;
          lz.width = L; lz.height = H; gl.font = ng + ' 100px UY-' + f[0]; gl.setTransform(L / aw, 0, 0, H / at, 0, 0); gl.fillText(s.s, me.actualBoundingBoxLeft, me.actualBoundingBoxAscent);
          var z = gl.getImageData(0, 0, L, H).data, er = 0, t = s.bh / at * 100; gl.setTransform(1, 0, 0, 1, 0, 0);
          for (var y = 0; y < H; y++) for (var x = 0; x < L; x++) er += Math.abs(z[(y * L + x) * 4 + 3] / 255 - m[(by + Math.min(s.bh - 1, ((y + .5) * s.bh / H) | 0)) * an + bx + Math.min(s.bw - 1, ((x + .5) * s.bw / L) | 0)]);
          er = er / (L * H) * (1 + Math.abs(Math.log(s.bw / (aw * t / 100))) * .8); var o = s.cand[f[0]]; if (!o || er < o.er) s.cand[f[0]] = { er: er, b: ng === 700, t: t / k, des: me.actualBoundingBoxDescent / 100, iz: me.actualBoundingBoxLeft / 100, av: me.width / 100, raz: s.bw / aw * 100 };
        });
        if (s.cand[f[0]]) votos[f[0]] += s.cand[f[0]].er * s.s.length;
      });
      return Object.keys(s.cand).length === 3;
    });
    if (!segs.length) return null;
    var gana = ['a', 's', 'c'].sort(function (a, b) { return votos[a] - votos[b]; })[0];
    segs.forEach(function (s) { var f = gana; ['a', 's', 'c'].forEach(function (z) { if (s.cand[z].er < s.cand[f].er * (f === gana ? .85 : 1)) f = z; }); s.f = f; Object.assign(s, s.cand[f]); });
    // Tamaños casi iguales son el mismo tamaño
    segs.slice().sort(function (a, b) { return a.t - b.t; }).reduce(function (gr, s) { var u = gr[gr.length - 1]; if (u && s.t < u[0].t * 1.1) u.push(s); else gr.push([s]); return gr; }, []).forEach(function (u) { var n = 0, t = u.reduce(function (a, s) { n += s.s.length; return a + s.t * s.s.length; }, 0) / n; u.forEach(function (s) { s.tf = Math.max(4, Math.round(t * 2) / 2); }); });
    var its = segs.map(function (s) {
      var e = s.raz / k / s.tf; // ancho real sobre el ancho normal de esa letra
      return { s: s.s, x: s.bx / k + s.iz * s.tf * e, y: (s.by + s.bh) / k - s.des * s.t, w: s.av * s.tf * e, t: s.tf, b: s.b, i: false, f: fams.find(function (f) { return f[0] === s.f; })[1], c: s.c, u: false, e: Math.max(60, Math.min(150, Math.round(e * 100))) };
    });
    // Se tapa cada texto con el color que tiene arriba y abajo, por tramos
    segs.forEach(function (s) {
      var m = Math.max(2, Math.round(s.bh * .06)), a = Math.max(0, s.bx - m), b = Math.max(0, s.by - m), x2 = Math.min(W, s.bx + s.bw + m), y2 = Math.min(A, s.by + s.bh + m), paso = Math.max(8, s.bh * 2 | 0);
      for (var x0 = a; x0 < x2; x0 += paso) {
        var x1 = Math.min(x2, x0 + paso), bor = [Math.max(0, b - 1), Math.min(A - 1, y2)].map(function (y) { var R = [[], [], []]; for (var x = x0; x < x1; x++) { var i = (y * W + x) * 4; R[0].push(d[i]); R[1].push(d[i + 1]); R[2].push(d[i + 2]); } return R.map(medio); });
        for (var y = b; y < y2; y++) { var q = (y - b) / Math.max(1, y2 - b); for (var x = x0; x < x1; x++) { var i = (y * W + x) * 4; for (var j = 0; j < 3; j++) d[i + j] = bor[0][j] * (1 - q) + bor[1][j] * q; } }
      }
    });
    g.putImageData(D, 0, 0);
    return { w: w, h: h, its: its, ls: armarRenglones(its), ts: [], dibs: [], fotos: [{ x: 0, y: 0, w: w, h: h, d: await aBytes(c, 'image/jpeg', .88) }], leida: true };
  }

  /* dib(pag, sinTexto) → canvas. Devuelve textos con color, tablas, imágenes y dibujos por separado */
  async function analizar(pag, J, dib, aBytes) {
    var vp = pag.getViewport({ scale: 1 }), its = await leerTextos(pag, J.Util), G = geometria(await pag.getOperatorList(), J.OPS, J.Util, vp);
    var cT = await dib(pag, false), cS = await dib(pag, true), k = cT.width / vp.width, W = cT.width, A = cT.height;
    var dT = cT.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, A).data, gS = cS.getContext('2d'), dS = gS.getImageData(0, 0, W, A).data; cT.width = cT.height = 0;
    function hex(a) { return a.map(function (v) { return Math.round(v).toString(16).padStart(2, '0'); }).join('').toUpperCase(); }
    function px(x, y) { var i = (Math.max(0, Math.min(A - 1, Math.round(y * k))) * W + Math.max(0, Math.min(W - 1, Math.round(x * k)))) * 4; return [dS[i], dS[i + 1], dS[i + 2]]; }
    function blanco(q) { return q[0] > 250 && q[1] > 250 && q[2] > 250; }

    var invis = colorear(its, dT, dS, W, A, k);
    dT = null;
    var area = vp.width * vp.height, escaneo = its.length > 5 && invis > its.length * .8; // escaneo con texto reconocido
    if (!escaneo) its = its.filter(function (t) { return !t.inv; });

    var med = {}; its.forEach(function (i) { var m = med[i.f] = med[i.f] || { cl: i.cl, r: [0, ''], b: [0, ''] }, z = m[i.b ? 'b' : 'r']; z[0] += i.w / i.t; z[1] += i.s; });
    function borrar(x, y, x2, y2) { var a = Math.floor(x * k + .01), b = Math.floor(y * k + .01); gS.clearRect(a, b, Math.ceil(x2 * k - .01) - a, Math.ceil(y2 * k - .01) - b); }
    // Imágenes: se recortan de la página ya dibujada, así salen con sus transparencias y recortes
    var ims = []; G.im.filter(function (q) { return (q.x2 - q.x) * (q.y2 - q.y) < area * .6; }).sort(function (a, b) { return (b.x2 - b.x) * (b.y2 - b.y) - (a.x2 - a.x) * (a.y2 - a.y); }).forEach(function (q) {
      q = { x: Math.floor(q.x * k) / k, y: Math.floor(q.y * k) / k, x2: Math.min(W, Math.ceil(q.x2 * k)) / k, y2: Math.min(A, Math.ceil(q.y2 * k)) / k };
      if (ims.some(function (o) { return q.x >= o.x - 1 && q.y >= o.y - 1 && q.x2 <= o.x2 + 1 && q.y2 <= o.y2 + 1; })) return; ims.push(q); // adentro de otra: ya está en el recorte
    });
    if (ims.length > 60) ims = []; // dibujo hecho con cientos de pedacitos: queda en el fondo
    async function recorte(q, filtro) {
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round((q.x2 - q.x) * k)); c.height = Math.max(1, Math.round((q.y2 - q.y) * k)); var g = c.getContext('2d');
      g.drawImage(cS, Math.round(q.x * k), Math.round(q.y * k), c.width, c.height, 0, 0, c.width, c.height); if (filtro) filtro(g, c);
      return { x: q.x, y: q.y, w: q.x2 - q.x, h: q.y2 - q.y, png: !!filtro, d: await aBytes(c, filtro ? 'image/png' : 'image/jpeg', .9) };
    }
    var fotos = []; if (!escaneo) for (var n = 0; n < ims.length; n++) fotos.push(await recorte(ims[n]));

    // Tablas con rayas
    var ts = tablasDe(G.H, G.V).filter(function (t) {
      var con = 0; t.ce.forEach(function (c) { c.its = []; });
      its.forEach(function (i) { var mx = i.x + i.w / 2, my = i.y - i.t * .3; if (mx < t.x || mx > t.x2 || my < t.y || my > t.y2) return; var c = t.ce.find(function (c) { return mx >= c.x && mx <= c.x2 && my >= c.y && my <= c.y2; }); if (c) c.its.push(i); });
      t.ce.forEach(function (c) { if (c.its.length) con++; }); return con >= 2 && con >= t.ce.length * .15;
    });
    ts = ts.filter(function (t) { return !ts.some(function (o) { return o !== t && t.x >= o.x - 2 && t.y >= o.y - 2 && t.x2 <= o.x2 + 2 && t.y2 <= o.y2 + 2 && o.ce.length > t.ce.length; }); });
    var en = new Set();
    ts.forEach(function (t) {
      t.ce.forEach(function (c) {
        c.its.forEach(function (i) { en.add(i); });
        var q = px(c.x + Math.min(3.5, (c.x2 - c.x) / 3), c.y + Math.min(3.5, (c.y2 - c.y) / 3)); c.fondo = blanco(q) ? null : hex(q);
        ['top', 'bottom', 'left', 'right'].forEach(function (l) { var r = c.b[l]; if (!r) return; var v = l === 'left' || l === 'right'; c.b[l] = { g: r.g, c: hex(v ? px(r.p, (c.y + c.y2) / 2) : px((c.x + c.x2) / 2, r.p)) }; if (c.b[l].c === 'FFFFFF' && !c.fondo) c.b[l].c = 'BFBFBF'; });
      });
    });
    ts.forEach(function (t) { t.ce.forEach(function (c) { c.ls = armarRenglones(c.its, 3); delete c.its; }); });
    its = its.filter(function (i) { return !en.has(i); });
    // Subrayados: una raya fina pegada abajo del texto
    its.forEach(function (i) { var h = G.H.find(function (r) { return r.p > i.y && r.p < i.y + i.t * .28 && r.g < i.t * .14 && r.a <= i.x + 3 && r.b >= i.x + i.w - 3 && r.b - r.a < i.w * 6; }); if (h) { i.u = true; h.sub = h.sub || []; h.sub.push(i); } });
    G.H.forEach(function (h) { if (h.sub) { var cub = h.sub.reduce(function (a, i) { return a + i.w; }, 0); if (cub > (h.b - h.a) * .8) borrar(h.a - 1, h.p - h.g, h.b + 1, h.p + h.g); else h.sub.forEach(function (i) { i.u = false; }); } });

    fotos.forEach(function (f) { var d = Math.min(2 / k, f.w / 4, f.h / 4); borrar(f.x + d, f.y + d, f.x + f.w - d, f.y + f.h - d); }); // el fondo asoma apenas bajo la foto, para que no quede una línea blanca
    ts.forEach(function (t) { borrar(t.x - 1.5, t.y - 1.5, t.x2 + 1.5, t.y2 + 1.5); });
    // Lo que queda (logos vectoriales, líneas, franjas de color) se separa en piezas
    var dibs = [];
    if (!escaneo) {
      var P = 3, cw = Math.ceil(vp.width / P), ch = Math.ceil(vp.height / P), mk = new Int16Array(cw * ch), dd = gS.getImageData(0, 0, W, A).data;
      for (var y = 0; y < A; y++) { var fy = Math.min(ch - 1, (y / k / P) | 0) * cw; for (var x = 0; x < W; x++) { var i = (y * W + x) * 4; if (dd[i + 3] > 20 && (dd[i] < 250 || dd[i + 1] < 250 || dd[i + 2] < 250)) mk[fy + Math.min(cw - 1, (x / k / P) | 0)] = -1; } }
      var id = 0, cj = [];
      for (var s0 = 0; s0 < mk.length; s0++) {
        if (mk[s0] !== -1) continue; id++; var q = { x: 1e9, y: 1e9, x2: 0, y2: 0, id: id }, pl = [s0]; mk[s0] = id;
        while (pl.length) { var u = pl.pop(), cx = u % cw, cy = (u / cw) | 0; q.x = Math.min(q.x, cx); q.y = Math.min(q.y, cy); q.x2 = Math.max(q.x2, cx); q.y2 = Math.max(q.y2, cy); for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) { var ex = cx + dx, ey = cy + dy; if (ex >= 0 && ey >= 0 && ex < cw && ey < ch && mk[ey * cw + ex] === -1) { mk[ey * cw + ex] = id; pl.push(ey * cw + ex); } } }
        cj.push({ x: q.x * P, y: q.y * P, x2: Math.min(vp.width, (q.x2 + 1) * P), y2: Math.min(vp.height, (q.y2 + 1) * P), id: id });
      }
      if (cj.length > 40) cj = [{ x: 0, y: 0, x2: vp.width, y2: vp.height, id: 0 }];
      for (n = 0; n < cj.length; n++) dibs.push(await recorte(cj[n], (function (z) { return function (g, c) {
        var D = g.getImageData(0, 0, c.width, c.height), d = D.data, ox = Math.round(z.x * k), oy = Math.round(z.y * k);
        for (var y = 0; y < c.height; y++) for (var x = 0; x < c.width; x++) { var i = (y * c.width + x) * 4, e = mk[Math.min(ch - 1, ((y + oy) / k / P) | 0) * cw + Math.min(cw - 1, ((x + ox) / k / P) | 0)]; if ((z.id && e !== z.id) || (d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250)) d[i + 3] = 0; }
        g.putImageData(D, 0, 0);
      }; })(cj[n])));
    }
    cS.width = cS.height = 0;
    return { w: vp.width, h: vp.height, its: its, ls: armarRenglones(its), ts: ts, fotos: fotos, dibs: dibs, escaneo: escaneo, med: med, grande: !escaneo && G.im.some(function (q) { return (q.x2 - q.x) * (q.y2 - q.y) > area * .6; }) };
  }

  /* Junta renglones en bloques que se leen seguidos */
  function bloques(its) {
    var bs = [], segs = []; armarRenglones(its, 1.3).forEach(function (l) { l.seg.forEach(function (s) { segs.push({ x: s.x, x2: s.x2, y: s.y, t: Math.max.apply(null, s.r.map(function (r) { return r.t; })), r: s.r, s: s.s, tab: s.tab }); }); });
    segs.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    segs.forEach(function (s) {
      var m = null; bs.forEach(function (b) {
        var u = b.l[b.l.length - 1], dy = s.y - u.y; if (dy < u.t * .7 || dy > Math.max(u.t, s.t) * 1.9 || Math.abs(s.t - u.t) > .8) return; if (b.p && Math.abs(dy - b.p) > s.t * .3) return;
        if (Math.min(s.x2, u.x2) - Math.max(s.x, u.x) < 2) return;
        var al = Math.abs(s.x - b.x) < 3 || Math.abs(s.x - u.x) < 3, ce = Math.abs(s.x + s.x2 - u.x - u.x2) < 7, de = Math.abs(s.x2 - u.x2) < 3, sg = b.l.length === 1 && Math.abs(s.x - u.x) < 40;
        if (al || ce || de || sg) m = !m || u.y > m.l[m.l.length - 1].y ? b : m;
      });
      if (m) { m.p = s.y - m.l[m.l.length - 1].y; m.l.push(s); m.x = Math.min(m.x, s.x); m.x2 = Math.max(m.x2, s.x2); } else bs.push({ x: s.x, x2: s.x2, l: [s], p: 0 });
    });
    bs.forEach(function (b) {
      var n = b.l.length, iz = b.l.every(function (l, i) { return !i || Math.abs(l.x - b.l[1].x) < 3; }); b.al = 'left';
      if (n > 1) {
        var ce = b.l.every(function (l) { return Math.abs(l.x + l.x2 - b.x - b.x2) < 8; }), de = b.l.every(function (l) { return Math.abs(l.x2 - b.x2) < 3; });
        if (iz && n > 2 && b.l.slice(0, -1).filter(function (l) { return b.x2 - l.x2 < 2; }).length >= Math.max(2, (n - 1) * .6)) b.al = 'both'; else if (!iz && ce) b.al = 'center'; else if (!iz && de) b.al = 'right';
      }
    });
    return bs;
  }
  function enColumnas(p) {
    if (p.dibs.some(function (d) { return d.h > p.h * .5 && d.w > p.w * .14 && d.w < p.w * .62 && p.its.filter(function (i) { return i.x >= d.x && i.x + i.w <= d.x + d.w; }).length > 3; })) return true; // franja de color al costado
    for (var f = .2; f < .8; f += .02) { // un pasillo vertical vacío con texto independiente a cada lado
      var X = p.w * f, iz = [], de = []; if (p.its.some(function (i) { return i.y > 60 && i.x < X + 5 && i.x + i.w > X - 5 && i.w < p.w * .5; })) continue;
      p.its.forEach(function (i) { if (i.x >= X) de.push(i); else if (i.x + i.w <= X) iz.push(i); }); if (iz.length < 8 || de.length < 8) continue;
      var lg = function (q) { return q.filter(function (i) { return i.w > p.w * .17; }).length; }; if (lg(iz) < 4 || lg(de) < 4) continue;
      var par = iz.filter(function (i) { return de.some(function (j) { return Math.abs(i.y - j.y) < 1.2; }); }).length; if (par < Math.min(iz.length, de.length) * .6) return true;
    }
    var bs = bloques(p.its).filter(function (b) { return b.l.length > 2 && b.x2 - b.x > 50; });
    return bs.some(function (a, i) { return bs.some(function (b, j) { if (j <= i || Math.min(a.x2, b.x2) - Math.max(a.x, b.x) > -4) return false; var t = function (q) { return q.l[0].y; }, f = function (q) { return q.l[q.l.length - 1].y; }; return Math.min(f(a), f(b)) - Math.max(t(a), t(b)) > 25; }); });
  }

  /* ================= PDF a Word ================= */

  var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PK = 'http://schemas.openxmlformats.org/package/2006/';
  function tipos(defs, over) {
    return XML + '<Types xmlns="' + PK + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + defs + over.map(function (o) { return '<Override PartName="' + o[0] + '" ContentType="application/vnd.openxmlformats-officedocument.' + o[1] + '+xml"/>'; }).join('') + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>';
  }
  function relac(l) { return XML + '<Relationships xmlns="' + PK + 'relationships">' + l.map(function (r, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + (r[0].indexOf('http') ? REL + '/' + r[0] : r[0]) + '" Target="' + r[1] + '"/>'; }).join('') + '</Relationships>'; }
  function raizRel(doc) { return relac([['officeDocument', doc], [PK + 'relationships/metadata/core-properties', 'docProps/core.xml']]); }
  function core(t) { return XML + '<cp:coreProperties xmlns:cp="' + PK + 'metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + esc(t) + '</dc:title><dc:creator>informatica.uy/pdf</dc:creator></cp:coreProperties>'; }
  var JPG = '<Default Extension="jpg" ContentType="image/jpeg"/>';

  var VINR = /^[•●▪■◦○‣·–▸►✓-]\s|^[•●▪■◦○▸►]|^\(?\d{1,2}[.)]\s/;

  /* pags: lo que devuelve analizar(), o {w, h, img} cuando la página es solo una imagen.
     modo: 'lugar' (cada bloque en su sitio), 'corrido' (texto seguido) o 'auto' (según tenga columnas) */
  function docxDesde(pags, titulo, modo) {
    var tw = function (p) { return Math.round(p * 20); }, emu = function (p) { return Math.round(p * 12700); }, med = [], rel = [['styles', 'styles.xml']], nid = 0, rem = reemplazos(pags);
    function foto(d, png) { var n = med.length + 1, ext = png ? 'png' : 'jpg'; med.push(arch('word/media/image' + n + '.' + ext, d)); rel.push(['image', 'media/image' + n + '.' + ext]); return 'rId' + rel.length; }
    function grafico(id, cx, cy) { return '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="' + nid + '" name="Imagen ' + nid + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'; }
    function anclado(x, y, w, h, dentro, detras, rv) {
      nid++; return '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="' + (nid + (detras ? 0 : 100000)) + '" behindDoc="' + (detras ? 1 : 0) + '" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>' + emu(x) + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + (rv || 'page') + '"><wp:posOffset>' + emu(y) + '</wp:posOffset></wp:positionV><wp:extent cx="' + Math.max(1, emu(w)) + '" cy="' + Math.max(1, emu(h)) + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="' + nid + '" name="Objeto ' + nid + '"/><wp:cNvGraphicFramePr/>' + dentro() + '</wp:anchor></w:drawing></w:r>';
    }
    function fotoEn(f, detras, rv, y) { return anclado(f.x, y === undefined ? f.y : y, f.w, f.h, function () { return grafico(foto(f.d, f.png), emu(f.w), emu(f.h)); }, detras, rv); }
    function tramos(rs) { return rs.map(function (r) { var z = rem[r.f], e = r.e || (z ? z[r.b ? 'b' : 'r'] : 100); if (z) r = Object.assign({}, r, { f: z.f }); return '<w:r><w:rPr><w:rFonts w:ascii="' + esc(r.f) + '" w:hAnsi="' + esc(r.f) + '" w:eastAsia="' + esc(r.f) + '" w:cs="' + esc(r.f) + '"/>' + (r.b ? '<w:b/>' : '') + (r.i ? '<w:i/>' : '') + '<w:color w:val="' + (r.c || '000000') + '"/>' + (e !== 100 ? '<w:w w:val="' + e + '"/>' : '') + '<w:sz w:val="' + Math.max(2, Math.round(r.t * 2)) + '"/>' + (r.u ? '<w:u w:val="single"/>' : '') + '</w:rPr>' + r.s.split('\t').map(function (z, i) { return (i ? '<w:tab/>' : '') + (z ? '<w:t xml:space="preserve">' + esc(z) + '</w:t>' : ''); }).join('') + '</w:r>'; }).join(''); }
    function sangria(tab, px, ref) { return '<w:ind w:left="' + Math.max(0, tw(tab - ref)) + '" w:hanging="' + Math.max(0, Math.min(tw(tab - px), tw(tab - ref))) + '"/>'; }
    function pegar(a, b) { // une dos renglones del mismo párrafo
      var q = a[a.length - 1]; if (/[a-záéíóúñ]-\s*$/i.test(q.s) && /^[a-záéíóúñ]/.test(b[0].s)) q.s = q.s.replace(/-\s*$/, ''); else if (!/\s$/.test(q.s)) q.s += ' ';
      b.forEach(function (r) { var u = a[a.length - 1]; if (u.b === r.b && u.i === r.i && u.f === r.f && u.c === r.c && u.u === r.u && u.e === r.e && Math.abs(u.t - r.t) < .4) u.s += r.s; else a.push(Object.assign({}, r)); });
    }
    var copia = function (r) { return r.map(function (x) { return Object.assign({}, x); }); };
    /* Párrafos de un bloque, con interlineado exacto para que cada renglón caiga donde estaba */
    function parrafos(b, paso) {
      var ps = [], ant = null, angosto = Math.max.apply(null, b.l.map(function (l) { return l.s.length; })) < 28;
      b.l.forEach(function (l) {
        // Es el mismo párrafo si la primera palabra de abajo no entraba en el renglón de arriba
        var u = ps[ps.length - 1], pal = (l.x2 - l.x) * (l.s.split(/\s/)[0].length + 1) / l.s.length, largo = ant && !angosto && b.x2 - ant.x2 < pal + 4;
        if (u && largo && !VINR.test(l.s) && (b.al !== 'left' || Math.abs(l.x - u.x) < 3 || (u.n === 1 && Math.abs(l.x - u.x) < 40)) && l.r[0].b === ant.r[ant.r.length - 1].b && l.r[0].c === ant.r[ant.r.length - 1].c) { pegar(u.r, l.r); if (u.n === 1) u.x = l.x; u.n++; } else ps.push({ r: copia(l.r), x: l.x, px: l.x, n: 1, tab: l.tab });
        ant = l;
      });
      return ps.map(function (q) {
        var iz = Math.max(0, q.x - b.x), pr = q.px - q.x, ind = q.tab ? sangria(q.tab, q.px, b.x) : b.al === 'left' || b.al === 'both' ? '<w:ind w:left="' + tw(iz) + '"' + (pr > 1 ? ' w:firstLine="' + tw(pr) + '"' : pr < -1 ? ' w:hanging="' + tw(Math.min(-pr, iz)) + '"' : '') + '/>' : '';
        return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="' + tw(paso) + '" w:lineRule="exact"/>' + ind + '<w:jc w:val="' + b.al + '"/></w:pPr>' + tramos(q.r) + '</w:p>';
      }).join('');
    }
    function arriba(y, paso, t) { return y - (paso * .8 + paso - t * .212) / 2; } // Word y LibreOffice reparten distinto el interlineado exacto
    function cajaTexto(b) {
      var t = b.l[0].t, n = b.l.length, paso = n > 1 ? (b.l[n - 1].y - b.l[0].y) / (n - 1) : t * 1.22, an = b.x2 - b.x, ho = Math.max(3, an * .035), x = b.al === 'right' ? b.x - ho : b.al === 'center' ? b.x - ho / 2 : b.x;
      return anclado(x, arriba(b.l[0].y, paso, t), b.al === 'both' ? an + .6 : an + ho, paso * n + 2, function () { return '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + emu(an + ho) + '" cy="' + emu(paso * n + 2) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>' + parrafos(b, paso) + '</w:txbxContent></wps:txbx><wps:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic>'; }).replace('<w:r><w:drawing>', '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>').replace(/<\/w:drawing><\/w:r>$/, '</w:drawing></mc:Choice></mc:AlternateContent></w:r>');
    }
    function celda(c) {
      if (!c.ls.length) return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';
      var min = Math.min.apply(null, c.ls.map(function (l) { return l.x; })), max = Math.max.apply(null, c.ls.map(function (l) { return l.x2; })), an = c.x2 - c.x, iz = min - c.x, de = c.x2 - max, al = 'left';
      if (c.ls.every(function (l) { return Math.abs((l.x - c.x) - (c.x2 - l.x2)) < Math.max(3, an * .04); }) && iz > 6) al = 'center'; else if (iz > an * .3 && de < 12 && c.ls.every(function (l) { return max - l.x2 < 2; })) al = 'right';
      var ps = [], ant = null;
      c.ls.forEach(function (l) {
        var u = ps[ps.length - 1], r = []; l.seg.forEach(function (s, i) { var k = copia(s.r); if (i) k[0].s = '   ' + k[0].s; r = r.concat(k); });
        if (u && l.y - ant.y < l.t * 1.6 && Math.abs(l.t - ant.t) < .6 && !VINR.test(l.seg[0].s) && c.x2 - ant.x2 < Math.max(24, an * .25)) { pegar(u.r, r); u.n++; } else ps.push({ r: r, n: 1, an: ant ? Math.max(0, l.y - ant.y - l.t * 1.22) : 0, x: l.x, t: l.t });
        ant = l;
      });
      var tot = ps.reduce(function (a, q) { return a + q.n * q.t * 1.2 + q.an; }, 0), ap = Math.min(1, (c.y2 - c.y - 1.2) / tot);
      return ps.map(function (q) { return '<w:p><w:pPr><w:spacing w:before="' + tw(q.an * ap) + '" w:after="0" w:line="' + tw(Math.max(q.t * .9, q.t * 1.2 * ap)) + '" w:lineRule="exact"/>' + (al === 'left' ? '<w:ind w:left="' + tw(Math.max(0, q.x - c.x)) + '"/>' : al === 'right' ? '<w:ind w:right="' + tw(Math.max(0, de)) + '"/>' : '') + '<w:jc w:val="' + al + '"/></w:pPr>' + tramos(q.r) + '</w:p>'; }).join('');
    }
    function tabla(t, flota, mi, antes) {
      var R = t.ys.length - 1, C = t.xs.length - 1, pos = flota ? '<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:topFromText="0" w:bottomFromText="0" w:vertAnchor="page" w:horzAnchor="page" w:tblpX="' + Math.max(1, tw(t.x)) + '" w:tblpY="' + Math.max(1, tw(t.y)) + '"/><w:tblOverlap w:val="overlap"/>' : '';
      var x = '<w:tbl><w:tblPr>' + pos + '<w:tblW w:w="' + tw(t.x2 - t.x) + '" w:type="dxa"/>' + (flota ? '' : '<w:tblInd w:w="' + tw(t.x - mi) + '" w:type="dxa"/>') + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + t.xs.slice(1).map(function (v, i) { return '<w:gridCol w:w="' + tw(v - t.xs[i]) + '"/>'; }).join('') + '</w:tblGrid>';
      for (var r = 0; r < R; r++) {
        x += '<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="' + tw(t.ys[r + 1] - t.ys[r]) + '" w:hRule="atLeast"/></w:trPr>';
        for (var c = 0; c < C;) {
          var z = t.ce.find(function (q) { return r >= q.r && r < q.r + q.rs && c >= q.c && c < q.c + q.cs; }); if (!z) { x += '<w:tc><w:tcPr><w:tcW w:w="' + tw(t.xs[c + 1] - t.xs[c]) + '" w:type="dxa"/></w:tcPr><w:p/></w:tc>'; c++; continue; }
          var ini = z.r === r, va = 'top'; if (z.ls.length) { var ar = z.ls[0].y - z.ls[0].t * .95 - z.y, ab = z.y2 - z.ls[z.ls.length - 1].y - z.ls[0].t * .25; va = Math.abs(ar - ab) < 4 ? 'center' : ab < ar ? 'bottom' : 'top'; }
          x += '<w:tc><w:tcPr><w:tcW w:w="' + tw(z.x2 - z.x) + '" w:type="dxa"/>' + (z.cs > 1 ? '<w:gridSpan w:val="' + z.cs + '"/>' : '') + (z.rs > 1 ? '<w:vMerge' + (ini ? ' w:val="restart"' : '') + '/>' : '') + '<w:tcBorders>' + ['top', 'left', 'bottom', 'right'].map(function (l) { var q = z.b[l]; return q ? '<w:' + l + ' w:val="single" w:sz="' + Math.max(2, Math.min(48, Math.round(q.g * 8))) + '" w:space="0" w:color="' + q.c + '"/>' : '<w:' + l + ' w:val="nil"/>'; }).join('') + '</w:tcBorders>' + (z.fondo ? '<w:shd w:val="clear" w:color="auto" w:fill="' + z.fondo + '"/>' : '') + '<w:vAlign w:val="' + va + '"/></w:tcPr>' + (ini ? celda(z) : '<w:p/>') + '</w:tc>';
          c = z.c + z.cs;
        }
        x += '</w:tr>';
      }
      return x + '</w:tbl>';
    }
    var MINI = '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>', mini = function (d, pp) { return '<w:p><w:pPr>' + (pp || '') + MINI + '<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>' + (d || '') + '</w:p>'; };

    function enLugar(p, salto) {
      var a = p.dibs.map(function (f) { return fotoEn(f, true); }).concat(p.fotos.map(function (f) { return fotoEn(f, true); }), bloques(p.its).map(cajaTexto)).join('');
      return mini(a, salto ? '<w:pageBreakBefore/>' : '') + p.ts.map(function (t) { return tabla(t, true) + mini(); }).join('');
    }
    function corrido(p, salto, mi) {
      // Lo que está en el borde de la hoja (encabezado, pie, número de página) va en cajas fijas
      var borde = p.its.filter(function (i) { return i.y < 50 || i.y > p.h - 62; }), fijas = borde.length ? bloques(borde).map(cajaTexto).join('') : '', mr = Math.min(mi, 30);
      if (borde.length) p = Object.assign({}, p, { ls: armarRenglones(p.its.filter(function (i) { return borde.indexOf(i) < 0; })) });
      var der = p.ls.length ? Math.max.apply(null, p.ls.map(function (l) { return l.x2; })) : p.w - mi, ps = [], ant = null, cu = [], sueltos = p.dibs.concat(p.fotos).sort(function (a, b) { return a.y - b.y; });
      p.ls.concat(p.ts.map(function (t) { return { tabla: t, y: t.y }; })).sort(function (a, b) { return a.y - b.y; }).forEach(function (l) {
        var u = ps[ps.length - 1]; if (l.tabla) { ps.push({ tabla: l.tabla, y: l.tabla.y, fin: l.tabla.y2 }); ant = null; return; }
        var sigue = u && ant && !VINR.test(l.seg[0].s) && l.seg.length === 1 && ant.seg.length === 1 && !u.cen && Math.abs(l.t - ant.t) < .6 && l.y - ant.y < l.t * 1.75 && ant.x2 > der - Math.max(60, (der - mi) * .16) && (Math.abs(l.x - ant.x) < 3 || (u.n === 1 && l.x - u.x < 40 && l.x > mi - 3)) && l.seg[0].r[0].b === ant.seg[0].r[ant.seg[0].r.length - 1].b && l.seg[0].r[0].c === ant.seg[0].r[ant.seg[0].r.length - 1].c;
        if (sigue) { pegar(u.seg[0].r, l.seg[0].r); if (u.n === 1) u.x = l.x; u.n++; u.ult = l.y; u.f.push(l.x2); }
        else { var cen = l.seg.length === 1 && l.x - mi > 24 && Math.abs((l.x + l.x2) / 2 - p.w / 2) < 5; ps.push({ x: l.x, px: l.x, n: 1, cen: cen, t: l.t, y: l.y, ult: l.y, f: [l.x2], tab: l.seg[0].tab, seg: l.seg.map(function (s) { return { x: s.x, r: copia(s.r) }; }) }); }
        ant = l;
      });
      var fin = 36; // margen de arriba
      ps.forEach(function (q) {
        if (q.tabla) { var an = Math.max(1, q.y - fin); cu.push('<w:p><w:pPr>' + (salto ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="' + tw(an) + '" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>' + anclas(q.y, fin) + '</w:p>' + tabla(q.tabla, false, mi)); salto = false; fin = q.fin; return; }
        var mx = Math.max.apply(null, q.f), jus = q.n > 2 && q.f.slice(0, -1).filter(function (v) { return mx - v < 2; }).length >= (q.n - 1) * .6, rg = q.n > 1 ? ' w:right="' + Math.max(0, tw(p.w - mr - mx - (jus ? 0 : Math.min(8, (mx - q.x) * .02)))) + '"' : '';
        var L = q.n > 1 ? (q.ult - q.y) / (q.n - 1) : q.t * 1.2, ar = arriba(q.y, L, q.t), bef = Math.max(0, ar - fin), d = anclas(ar + L, ar - bef);
        var tabs = q.seg.slice(1).map(function (s) { return '<w:tab w:val="left" w:pos="' + tw(s.x - mi) + '"/>'; }).join(''), iz = Math.max(0, tw(q.x - mi)), pr = tw(q.px - q.x);
        cu.push('<w:p><w:pPr>' + (salto ? '<w:pageBreakBefore/>' : '') + (tabs ? '<w:tabs>' + tabs + '</w:tabs>' : '') + '<w:spacing w:before="' + tw(bef) + '" w:after="0" w:line="' + tw(L) + '" w:lineRule="exact"/>' + (q.cen ? (Math.abs(mi - mr) > 1 ? '<w:ind w:right="' + tw(mi - mr) + '"/>' : '') + '<w:jc w:val="center"/>' : q.tab ? sangria(q.tab, q.px, mi).replace('/>', rg + '/>') : '<w:ind w:left="' + iz + '"' + rg + (pr > 20 ? ' w:firstLine="' + pr + '"' : pr < -20 ? ' w:hanging="' + Math.min(-pr, iz) + '"' : '') + '/>') + (jus ? '<w:jc w:val="both"/>' : '') + '</w:pPr>' + d + q.seg.map(function (s, i) { return (i ? '<w:r><w:tab/></w:r>' : '') + tramos(s.r); }).join('') + '</w:p>');
        salto = false; fin = q.ult + L - (q.y - ar);
      });
      function anclas(hasta) { var r = fijas; fijas = ''; while (sueltos.length && sueltos[0].y < hasta) { var f = sueltos.shift(); r += fotoEn(f, true); } return r; }
      if (sueltos.length || fijas || !ps.length) cu.push(mini(anclas(1e9), salto ? '<w:pageBreakBefore/>' : ''));
      return cu.join('');
    }
    function soloFoto(p, salto) { return mini(fotoEn({ x: 0, y: 0, w: p.w, h: p.h, d: p.img }, true), salto ? '<w:pageBreakBefore/>' : ''); }

    var sec = function (p, mi) { return '<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="' + tw(p.w) + '" w:h="' + tw(p.h) + '"' + (p.w > p.h ? ' w:orient="landscape"' : '') + '/><w:pgMar w:top="720" w:right="' + tw(Math.min(mi, 30)) + '" w:bottom="300" w:left="' + tw(mi) + '" w:header="200" w:footer="200" w:gutter="0"/></w:sectPr>'; };
    var cuerpo = '', gr = [];
    pags.forEach(function (p) { if (p.leida && modo === 'corrido') p = Object.assign({}, p, { fotos: [] }); var m = p.img ? 'foto' : modo === 'lugar' || (p.leida && modo !== 'corrido') || (modo !== 'corrido' && enColumnas(p)) ? 'lugar' : 'corrido', g = gr[gr.length - 1]; if (!g || Math.abs(g.p.w - p.w) > 1 || Math.abs(g.p.h - p.h) > 1) gr.push(g = { p: p, l: [] }); g.l.push([p, m]); });
    gr.forEach(function (g, k) {
      var mi = 56, xs = []; g.l.forEach(function (q) { if (q[1] === 'corrido') { q[0].ls.forEach(function (l) { xs.push(l.x); }); q[0].ts.forEach(function (t) { xs.push(t.x); }); } }); if (xs.length) mi = Math.max(14, Math.min(90, Math.min.apply(null, xs)));
      g.l.forEach(function (q, i) { cuerpo += q[1] === 'foto' ? soloFoto(q[0], i > 0) : q[1] === 'lugar' ? enLugar(q[0], i > 0) : corrido(q[0], i > 0, mi); });
      cuerpo += k < gr.length - 1 ? '<w:p><w:pPr>' + MINI + '<w:rPr><w:sz w:val="2"/></w:rPr>' + sec(g.p, mi) + '</w:pPr></w:p>' : mini() + sec(g.p, mi);
    });
    var doc = XML + '<w:document xmlns:w="' + W + '" xmlns:r="' + REL + '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><w:body>' + cuerpo + '</w:body></w:document>';
    var est = XML + '<w:styles xmlns:w="' + W + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="es-UY"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
    return [arch('[Content_Types].xml', tipos(JPG + '<Default Extension="png" ContentType="image/png"/>', [['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles']])), arch('_rels/.rels', raizRel('word/document.xml')), arch('docProps/core.xml', core(titulo)), arch('word/document.xml', doc), arch('word/styles.xml', est), arch('word/_rels/document.xml.rels', relac(rel))].concat(med);
  }

  /* ================= PDF a Excel ================= */

  /* Formato uruguayo: 1.234,56. Lo que parece cédula, teléfono o código queda como texto */
  function aNumero(s) {
    var t = s.trim(), m = /^(\(?-?)\s*(U\$S|US\$|USD|\$U|UYU|\$|€)?\s*(-?)\s*(\d[\d.,]*)\s*(%?)\)?$/.exec(t); if (!m) return null;
    var n = m[4], v;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) v = n.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(n) || /^\d{1,3}(,\d{3}){2,}$/.test(n)) v = n.replace(/,/g, '');
    else if (/^\d+,\d+$/.test(n)) v = n.replace(',', '.'); else if (/^\d+(\.\d+)?$/.test(n)) v = n; else return null;
    if (/^0\d/.test(v) || v.replace('.', '').length > 15) return null;
    var dec = (v.split('.')[1] || '').length; v = +v; if (/[(-]/.test(m[1] + m[3])) v = -v;
    return { v: m[5] ? v / 100 : v, pct: !!m[5], dec: dec, mon: m[2] || '', mil: /\d\.\d{3}|\d,\d{3}\./.test(n) };
  }
  function columnas(ls) {
    var cs = []; // se superponen en horizontal → misma columna
    ls.forEach(function (l, n) { if (l.seg.length > 1) l.seg.forEach(function (s) { cs.push([s.x, s.x2, n]); }); });
    cs.sort(function (a, b) { return a[0] - b[0]; }); var r = [];
    cs.forEach(function (c) { var u = r[r.length - 1]; if (u && c[0] < u[1] - 1) { u[1] = Math.max(u[1], c[1]); u[2].add(c[2]); } else r.push([c[0], c[1], new Set([c[2]])]); });
    // Un título a la izquierda y sus números a la derecha no se superponen, pero son la misma columna:
    // se reconocen porque nunca aparecen en el mismo renglón y uno de los dos está en uno o dos renglones
    for (var i = 0; i + 1 < r.length;) {
      var p = r[i], q = r[i + 1], junto = Array.from(p[2]).some(function (n) { return q[2].has(n); });
      if (!junto && Math.min(p[2].size, q[2].size) <= 2 && q[0] - p[1] < 60) { p[1] = Math.max(p[1], q[1]); q[2].forEach(function (n) { p[2].add(n); }); r.splice(i + 1, 1); } else i++;
    }
    return r;
  }
  function filasDe(ls) {
    // Un renglón ancho que cruza columnas (un título con huecos) no define columnas
    var cs = columnas(ls), mejor = cs, max = Math.max.apply(null, ls.map(function (l) { return l.seg.length; }).concat([1]));
    if (cs.length < max) { var b = ls.filter(function (l) { return l.seg.length === max; }); mejor = columnas(b); }
    if (!mejor.length) mejor = [[0, 1e9]];
    return ls.map(function (l) {
      var f = [];
      l.seg.forEach(function (s) {
        var m = 0, d = Infinity; mejor.forEach(function (c, i) { var sup = Math.min(c[1], s.x2) - Math.max(c[0], s.x), q = sup > 0 ? -sup : -sup; if (l.seg.length === 1) q = s.x >= c[0] - 3 && s.x <= c[1] ? -1 : Math.abs(s.x - c[0]); if (q < d) { d = q; m = i; } });
        f[m] = f[m] ? f[m] + ' ' + s.s : s.s;
      });
      return { c: f, b: l.seg.every(function (s) { return s.r.every(function (r) { return r.b; }); }) };
    });
  }
  /* Todas las páginas en una hoja: las que comparten columnas se arman juntas; si la tabla cambia, se empieza de nuevo */
  function filasJuntas(pags) {
    var gs = [];
    pags.forEach(function (ls) {
      var g = gs[gs.length - 1], n = columnas(ls).length;
      if (g) { var ju = g.ls.concat(ls), nj = columnas(ju).length; if (n === 0 || (n === g.n && nj === n)) { g.ls = ju; return; } }
      gs.push({ ls: ls, n: n });
    });
    return gs.reduce(function (a, g) { return a.concat(filasDe(g.ls)); }, []);
  }
  function xlsxDesde(hojas, titulo) {
    var fm = [], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'], ya = {};
    function estilo(cod, b) { var k = cod + b; if (ya[k] === undefined) { var i = fm.indexOf(cod); if (i < 0) i = fm.push(cod) - 1; ya[k] = xfs.push('<xf numFmtId="' + (164 + i) + '" fontId="' + (b ? 1 : 0) + '" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>') - 1; } return ya[k]; }
    var sh = hojas.map(function (h) {
      var an = [];
      var fs = h.filas.map(function (f, i) {
        var t = ''; for (var c = 0; c < f.c.length; c++) {
          var x = f.c[c]; if (!x) continue; var ref = colLetra(c) + (i + 1), n = aNumero(x);
          if (f.c.filter(Boolean).length > 1 || n) an[c] = Math.max(an[c] || 8, Math.min(60, x.length + 2));
          if (n) { var d = n.dec ? '.' + '0'.repeat(n.dec) : '', cod = n.pct ? '0' + d + '%' : (n.mon ? '"' + n.mon + '" ' : '') + (n.mil || n.mon ? '#,##0' : '0') + d; t += '<c r="' + ref + '" s="' + estilo(cod, f.b) + '"><v>' + (n.pct ? +n.v.toPrecision(15) : n.v) + '</v></c>'; }
          else t += '<c r="' + ref + '" t="inlineStr"' + (f.b ? ' s="1"' : '') + '><is><t xml:space="preserve">' + esc(x.slice(0, 32767)) + '</t></is></c>';
        }
        return '<row r="' + (i + 1) + '">' + t + '</row>';
      }).join('');
      var cs = ''; for (var c = 0; c < an.length; c++) if (an[c]) cs += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + an[c] + '" customWidth="1"/>';
      return XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + (cs ? '<cols>' + cs + '</cols>' : '') + '<sheetData>' + fs + '</sheetData></worksheet>';
    });
    var st = XML + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + (fm.length ? '<numFmts count="' + fm.length + '">' + fm.map(function (f, i) { return '<numFmt numFmtId="' + (164 + i) + '" formatCode="' + esc(f) + '"/>'; }).join('') + '</numFmts>' : '') + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs></styleSheet>';
    var wb = XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '"><sheets>' + hojas.map(function (h, i) { return '<sheet name="' + esc(h.nombre) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>';
    return [arch('[Content_Types].xml', tipos('', [['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/styles.xml', 'spreadsheetml.styles']].concat(hojas.map(function (h, i) { return ['/xl/worksheets/sheet' + (i + 1) + '.xml', 'spreadsheetml.worksheet']; })))), arch('_rels/.rels', raizRel('xl/workbook.xml')), arch('docProps/core.xml', core(titulo)), arch('xl/workbook.xml', wb), arch('xl/_rels/workbook.xml.rels', relac(hojas.map(function (h, i) { return ['worksheet', 'worksheets/sheet' + (i + 1) + '.xml']; }).concat([['styles', 'styles.xml']]))), arch('xl/styles.xml', st)].concat(sh.map(function (x, i) { return arch('xl/worksheets/sheet' + (i + 1) + '.xml', x); }));
  }

  /* ================= PDF a PowerPoint ================= */

  function pptxDesde(pags, titulo) {
    var A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + REL + '" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    var esc0 = Math.min(1, 4000 / Math.max(pags[0].w, pags[0].h)), CX = Math.max(914400, Math.round(pags[0].w * esc0 * 12700)), CY = Math.max(914400, Math.round(pags[0].h * esc0 * 12700));
    var grp = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
    var sol = function (c) { return '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(c); };
    var col = [['dk1', '000000'], ['lt1', 'FFFFFF'], ['dk2', '14304A'], ['lt2', 'E1E7ED'], ['accent1', '1F5FA8'], ['accent2', 'F28C28'], ['accent3', '1D7A45'], ['accent4', '6A4FB3'], ['accent5', '0E7C7B'], ['accent6', 'C2185B'], ['hlink', '1F5FA8'], ['folHlink', '6A4FB3']].map(function (c) { return '<a:' + c[0] + '><a:srgbClr val="' + c[1] + '"/></a:' + c[0] + '>'; }).join('');
    var fu = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>', ln = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3);
    var tema = XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="informatica.uy"><a:themeElements><a:clrScheme name="informatica.uy">' + col + '</a:clrScheme><a:fontScheme name="informatica.uy"><a:majorFont>' + fu + '</a:majorFont><a:minorFont>' + fu + '</a:minorFont></a:fontScheme><a:fmtScheme name="informatica.uy"><a:fillStyleLst>' + sol(3) + '</a:fillStyleLst><a:lnStyleLst>' + ln + '</a:lnStyleLst><a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst><a:bgFillStyleLst>' + sol(3) + '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
    var mas = XML + '<p:sldMaster ' + A + '><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>' + grp + '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
    var lay = XML + '<p:sldLayout ' + A + ' type="blank" preserve="1"><p:cSld name="En blanco"><p:spTree>' + grp + '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
    var pre = XML + '<p:presentation ' + A + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + pags.map(function (p, i) { return '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>'; }).join('') + '</p:sldIdLst><p:sldSz cx="' + CX + '" cy="' + CY + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
    var sal = [arch('[Content_Types].xml', tipos(JPG, [['/ppt/presentation.xml', 'presentationml.presentation.main'], ['/ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['/ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'], ['/ppt/theme/theme1.xml', 'theme']].concat(pags.map(function (p, i) { return ['/ppt/slides/slide' + (i + 1) + '.xml', 'presentationml.slide']; })))),
      arch('_rels/.rels', raizRel('ppt/presentation.xml')), arch('docProps/core.xml', core(titulo)), arch('ppt/presentation.xml', pre),
      arch('ppt/_rels/presentation.xml.rels', relac([['slideMaster', 'slideMasters/slideMaster1.xml']].concat(pags.map(function (p, i) { return ['slide', 'slides/slide' + (i + 1) + '.xml']; }), [['theme', 'theme/theme1.xml']]))),
      arch('ppt/slideMasters/slideMaster1.xml', mas), arch('ppt/slideMasters/_rels/slideMaster1.xml.rels', relac([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']])),
      arch('ppt/slideLayouts/slideLayout1.xml', lay), arch('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relac([['slideMaster', '../slideMasters/slideMaster1.xml']])), arch('ppt/theme/theme1.xml', tema)];
    pags.forEach(function (p, i) {
      var e = Math.min(CX / p.w, CY / p.h), w = Math.round(p.w * e), h = Math.round(p.h * e);
      sal.push(arch('ppt/slides/slide' + (i + 1) + '.xml', XML + '<p:sld ' + A + '><p:cSld><p:spTree>' + grp + '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Página ' + (i + 1) + '" descr="' + esc((p.texto || '').slice(0, 1500)) + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + Math.round((CX - w) / 2) + '" y="' + Math.round((CY - h) / 2) + '"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'),
        arch('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', relac([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['image', '../media/image' + (i + 1) + '.jpg']])), arch('ppt/media/image' + (i + 1) + '.jpg', p.img));
    });
    return sal;
  }

  var api = { formatear: formatear, aNumero: aNumero, leerCsv: leerCsv, filasDe: filasDe, filasJuntas: filasJuntas, docxDesde: docxDesde, xlsxDesde: xlsxDesde, pptxDesde: pptxDesde, renglones: renglones, analizar: analizar, tablasDe: tablasDe, nombreLetra: nombreLetra, reemplazos: reemplazos, reconocer: reconocer, paraLeer: paraLeer, armarRenglones: armarRenglones, textosConFormato: textosConFormato, usarLetra: usarLetra, incrustar: incrustar, FAM: FAM, wordAPdf: wordAPdf, excelAPdf: excelAPdf, htmlAPdf: htmlAPdf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.ConversoresPdf = api;
})(typeof window !== 'undefined' ? window : globalThis);
