/* Firmar desde el celular para un documento abierto en la computadora.
   El celular manda solo el trazo, cifrado (AES-GCM). La clave va en el código QR, después del «#»,
   así que nunca pasa por el servidor. La computadora baja el trazo y lo borra.
   Usa el Firestore del proyecto informatica-uy-juegos, colección «firmas» (reglas en el README). */
(function (raiz) {
  'use strict';
  var BASE = 'https://firestore.googleapis.com/v1/projects/informatica-uy-juegos/databases/(default)/documents/firmas';
  var CLAVE = 'AIzaSyC0anqLANbD3QASCMdM4DBgFVBlB6mv-xk'; // clave pública de la app web: los permisos los dan las reglas

  function b64(b) { var s = ''; b.forEach(function (x) { s += String.fromCharCode(x); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function deB64(s) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); }); }
  function azar(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function hex(b) { return Array.from(b, function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }
  function nueva() { return { id: hex(azar(16)), clave: b64(azar(16)) }; }
  function llave(c) { return crypto.subtle.importKey('raw', deB64(c), 'AES-GCM', false, ['encrypt', 'decrypt']); }
  async function cifrar(o, c) {
    var iv = azar(12), d = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, await llave(c), new TextEncoder().encode(JSON.stringify(o)))), r = new Uint8Array(12 + d.length);
    r.set(iv); r.set(d, 12); return b64(r);
  }
  async function descifrar(s, c) {
    var b = deB64(s), d = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await llave(c), b.slice(12));
    return JSON.parse(new TextDecoder().decode(d));
  }
  async function pedir(metodo, ruta, cuerpo) {
    return fetch(BASE + ruta + (ruta.indexOf('?') < 0 ? '?' : '&') + 'key=' + CLAVE, { method: metodo, cache: 'no-store', headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  }
  async function mandar(id, clave, trazo) {
    var r = await pedir('POST', '?documentId=' + id, { fields: { d: { stringValue: await cifrar(trazo, clave) } } });
    if (r.status === 409) throw new Error('usado'); if (!r.ok) throw new Error('red ' + r.status);
  }
  /* null si todavía no llegó */
  async function buscar(id, clave) {
    var r = await pedir('GET', '/' + id);
    if (r.status === 404) return null; if (r.status === 403) throw new Error('permiso'); if (!r.ok) throw new Error('red ' + r.status);
    var t = await descifrar((await r.json()).fields.d.stringValue, clave);
    pedir('DELETE', '/' + id).catch(function () { });
    if (!t || !Array.isArray(t.t) || !(t.w > 0 && t.w < 5000 && t.h > 0 && t.h < 5000)) throw new Error('formato');
    return t;
  }
  /* Dibuja un trazo {w, h, t: [[x, y, x, y…]…]} */
  function pintar(c, trazo, color, escala) {
    var g = c.getContext('2d'), k = escala || 1; g.strokeStyle = g.fillStyle = color; g.lineWidth = 6; g.lineCap = g.lineJoin = 'round';
    g.save(); g.scale(k, k); g.lineWidth = Math.max(3, trazo.w * .0065);
    trazo.t.forEach(function (p) {
      p = p.map(Number); g.beginPath();
      if (p.length < 4) { g.arc(p[0], p[1], g.lineWidth * .6, 0, 7); g.fill(); return; }
      g.moveTo(p[0], p[1]);
      for (var i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
      g.lineTo(p[p.length - 2], p[p.length - 1]); g.stroke();
    });
    g.restore();
  }
  /* Centro y tamaño de lo dibujado, para agrandarlo sin que se vea borroso */
  function marco(trazo) {
    var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    trazo.t.forEach(function (p) { for (var i = 0; i + 1 < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } });
    return a === Infinity ? { x: 0, y: 0, w: 1, h: 1 } : { x: (a + c) / 2, y: (b + d) / 2, w: Math.max(8, c - a), h: Math.max(8, d - b) };
  }
  raiz.FirmaCelular = { marco: marco, nueva: nueva, mandar: mandar, buscar: buscar, pintar: pintar, cifrar: cifrar, descifrar: descifrar };
})(typeof window !== 'undefined' ? window : globalThis);
