const assert = require('node:assert/strict');
const L = require('../pdf/lib/pdf-lib.min.js');
const P = require('../pdf/herramientas.js');

(async () => {
  // CRC-32: valor de referencia del estándar
  assert.equal(P.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);

  assert.equal(P.limpiarNombre('  mi/archivo: "final".pdf', 'x'), 'mi archivo final');
  assert.equal(P.limpiarNombre('???', 'documento'), 'documento');
  assert.equal(P.tamano(1572864), '1,5 MB');

  // Texto a PDF: español completo, emojis afuera y varias páginas
  const r = await P.textoAPdf(L, { titulo: 'Ñandú', texto: 'áéíóú ¿qué? “sí” 😀\n- uno\n' + 'palabra '.repeat(3000) + 'x'.repeat(400), tam: 12, numerar: true });
  assert.equal(r.quitados, 1);
  assert.ok(r.paginas > 3);
  const doc = await L.PDFDocument.load(r.datos, { updateMetadata: false });
  assert.equal(doc.getTitle(), 'Ñandú');

  // Unir y reordenar
  async function hojas(anchos) { const d = await L.PDFDocument.create(); anchos.forEach(a => d.addPage([a, 500]).drawText('x')); return d.save(); }
  const u = await P.unir(L, [{ nombre: 'a', datos: await hojas([101, 102]) }, { nombre: 'b', datos: await hojas([103]) }], 'todo');
  assert.equal(u.paginas, 3);
  const ud = await P.abrir(L, u.datos);
  const o = await L.PDFDocument.load(await P.armarPaginas(L, ud, [{ i: 2, giro: 90 }, { i: 0, giro: 0 }], 't'));
  assert.deepEqual(o.getPages().map(p => [p.getWidth(), p.getRotation().angle]), [[103, 90], [101, 0]]);

  // Comprimir: cambia la imagen, respeta la máscara y no toca lo que no conviene
  assert.deepEqual([...P.sinPredictor(Uint8Array.from([1, 5, 1, 2, 2, 1, 1, 1]), 3, 1, 15)], [5, 6, 8, 6, 7, 9]);
  const cd = await L.PDFDocument.create(), gr = new Uint8Array(200 * 200 * 3).map((_, i) => (i * 7919) % 251), ms = cd.context.register(cd.context.flateStream(new Uint8Array(40000), { Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const ir = cd.context.register(cd.context.flateStream(gr, { Type: 'XObject', Subtype: 'Image', Width: 200, Height: 200, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, SMask: ms })); cd.addPage().node.newXObject('Im', ir);
  const cl = await L.PDFDocument.load(await cd.save()), vistos = [];
  assert.equal(await P.comprimir(L, cl, async o => { vistos.push(o); return { w: 50, h: 50, jpg: new Uint8Array(10) }; }), 1);
  assert.equal(vistos.length, 1); assert.deepEqual([...vistos[0].pix.slice(0, 50)], [...gr.slice(0, 50)]);
  const nu = cl.context.enumerateIndirectObjects().map(o => o[1]).find(o => o.dict && o.dict.get(L.PDFName.of('SMask')));
  assert.equal(nu.dict.get(L.PDFName.of('Width')).asNumber(), 50);

  // Marca: una sola vez por página, aunque el PDF se vuelva a pasar
  const png = require('node:fs').readFileSync(__dirname + '/../favicon-32.png');
  const m1 = await P.marcar(L, await hojas([600, 600]), png), m2 = await L.PDFDocument.load(await P.marcar(L, (await P.unir(L, [{ nombre: 'm', datos: m1 }, { nombre: 'n', datos: await hojas([600]) }], 'x')).datos, png));
  assert.deepEqual(m2.getPages().map(p => p.node.Annots().size()), [1, 1, 1]);

  console.log('pdf: todo bien');
})().catch(e => { console.error(e); process.exit(1); });

// Conversores: formatos de Excel y números en formato uruguayo
const C = require('../pdf/conversores.js');
[[1234.5, '#,##0.00', '1.234,50'], [-1234.5, '"$" #,##0.00', '-$ 1.234,50'], [0.225, '0.0%', '22,5%'], [46023, 'dd/mm/yyyy', '01/01/2026'], [0.5, 'h:mm', '12:00'], [5, '000', '005'],
 [46023, 'd "de" mmmm "de" yyyy', '1 de enero de 2026'], [-5, '0;(0)', '(5)'], [1 / 3, 'General', '0,3333333333'], [1234, '[$$-380A] #,##0', '$ 1.234'], [1.5, '0.##', '1,5'], [2, '0.##', '2']]
  .forEach(([v, f, e]) => assert.equal(C.formatear(v, f), e, f));
const num = s => { const n = C.aNumero(s); return n && n.v; };
assert.equal(num('1.234,56'), 1234.56); assert.equal(num('1.234'), 1234); assert.equal(num('$ 450'), 450); assert.equal(num('12.5'), 12.5); assert.equal(num('-3,5'), -3.5); assert.equal(num('22%'), .22);
['099123456', '1.234.567-8', '01/02/2026', 'Centro 3', '1.2.3'].forEach(s => assert.equal(num(s), null, s));
assert.deepEqual(C.leerCsv('a;b\n"x;""y""";2\n'), [['a', 'b'], ['x;"y"', '2']]);
// Debe y Haber: títulos a la izquierda, importes a la derecha, nunca los dos en el mismo renglón
const reng = (y, ...g) => ({ y, t: 10, x: g[0][0], x2: g[g.length - 1][1], seg: g.map(([x, x2, s]) => ({ x, x2, s, r: [{ s, b: false }] })) });
const tb = [reng(10, [0, 30, 'Fecha'], [100, 125, 'Debe'], [200, 228, 'Haber']), reng(20, [0, 50, '01/02/2026'], [150, 180, '100']), reng(30, [0, 50, '02/02/2026'], [250, 280, '50']), reng(40, [0, 50, '03/02/2026'], [150, 180, '70']), reng(50, [0, 50, '04/02/2026'], [150, 180, '70'])];
assert.deepEqual(C.filasDe(tb).map(f => Array.from(f.c, x => x || '')), [['Fecha', 'Debe', 'Haber'], ['01/02/2026', '100'], ['02/02/2026', '', '50'], ['03/02/2026', '70'], ['04/02/2026', '70']]);
assert.deepEqual(['ABCDEF+OpenSans-BoldItalic', 'TimesNewRomanPS-BoldMT', 'ArialMT', 'BCDEEE+Calibri,Bold', 'AAAAAA+Montserrat-SemiBold'].map(n => C.nombreLetra(n, '')), ['Open Sans', 'Times New Roman', 'Arial', 'Calibri', 'Montserrat']);
// Tabla de 2 columnas y 3 filas con la última unida
const hz = [0, 20, 40, 60].map(p => ({ p, a: 0, b: 100, g: 1 })), tt = C.tablasDe(hz, [{ p: 0, a: 0, b: 60, g: 1 }, { p: 50, a: 0, b: 40, g: 1 }, { p: 100, a: 0, b: 60, g: 1 }]);
assert.equal(tt.length, 1); assert.deepEqual(tt[0].ce.map(q => [q.r, q.c, q.rs, q.cs]), [[0, 0, 1, 1], [0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 1, 1], [2, 0, 1, 2]]);
console.log('conversores: todo bien');
