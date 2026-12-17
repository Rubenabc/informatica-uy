// Pruebas del generador de juegos sorpresa (juegos/generador.js). Se ejecuta con: node tests/generador.test.js
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const ctx = { self: {}, crypto: require("crypto").webcrypto };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../juegos/generador.js"), "utf8"), ctx);
const G = ctx.self.GENERADOR;
const html = fs.readFileSync(path.join(__dirname, "../juegos/index.html"), "utf8");
const DATOS = JSON.parse(/const DATOS = (\{.*?\});\n/s.exec(html)[1]);
const plano = w => w.normalize("NFD").replace(/[\u0301\u0308]/g, "").normalize("NFC");

for (const v of ["std", "facil", "grande"]) for (let k = 0; k < 30; k++) {
  const t = DATOS.temasSopa[k % DATOS.temasSopa.length].id, j = G.sopa(DATOS, t, v, 1000 + k);
  assert.ok(j, `sopa ${t} ${v}`);
  j.palabras.forEach((p, i) => assert.strictEqual(j.pos[i].map(([a, b]) => j.grid[a][b]).join(""), plano(p)));
  if (v !== "std") j.pos.forEach(q => q.forEach(([a, b], i) => i && assert.ok(a >= q[i - 1][0] && b >= q[i - 1][1], "lectura fácil: solo hacia la derecha o hacia abajo")));
}
assert.deepStrictEqual(G.sopa(DATOS, "arbol", "std", 7).grid, G.sopa(DATOS, "arbol", "std", 7).grid, "misma semilla, misma sopa");

for (const [n, br] of [[9, 3], [6, 2]]) for (const nivel of [1, 2, 3]) {
  const j = G.sudoku(n, br, 3, nivel, 4242 + nivel);
  for (let i = 0; i < n * n; i++) if (j.p[i] !== "0") assert.strictEqual(j.p[i], j.s[i]);
  for (let r = 0; r < n; r++) {
    assert.strictEqual(new Set(j.s.slice(r * n, r * n + n)).size, n, "fila");
    assert.strictEqual(new Set([...Array(n)].map((_, c) => j.s[c * n + r])).size, n, "columna");
  }
}
console.log("generador: ok");
