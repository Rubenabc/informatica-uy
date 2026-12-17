/* Generador de juegos nuevos para informatica.uy/juegos
   Sopas de letras y sudokus que se arman al momento, a partir de una semilla:
   la misma semilla da siempre el mismo juego (para poder recargar la página). */
(function(){
  function azar(semilla){ let a = semilla >>> 0; return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function mezclar(lista, r){ const a = lista.slice(); for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const sinTilde = w => w.normalize("NFD").replace(/[\u0301\u0308]/g, "").normalize("NFC").toUpperCase();
  const RELLENO = "AAAAEEEEEIIIOOOOUUSSSRRRNNNLLLDDTTCCMMPPBGVHFJÑ";

  /* ---------- sopa de letras ---------- */
  function sopa(datos, tema, v, semilla){
    const base = datos.sopas[`${tema}|${v}`]; if(!base) return null;
    const n = base.grid.length, palabras = base.palabras.slice();
    const dirs = v === "std" ? [[0,1],[1,0],[1,1],[-1,1],[0,-1],[-1,0],[-1,-1],[1,-1]] : [[0,1],[1,0]];
    const r = azar(semilla);
    for(let intento = 0; intento < 200; intento++){
      const g = Array.from({length:n}, () => Array(n).fill("")), pos = [];
      const orden = palabras.map((p,i) => i).sort((a,b) => sinTilde(palabras[b]).length - sinTilde(palabras[a]).length);
      let ok = true;
      for(const i of orden){
        const w = [...sinTilde(palabras[i])]; let puesta = null;
        for(let k = 0; k < 400 && !puesta; k++){
          const [df, dc] = dirs[Math.floor(r() * dirs.length)], f = Math.floor(r() * n), c = Math.floor(r() * n);
          const ff = f + df * (w.length - 1), cf = c + dc * (w.length - 1);
          if(ff < 0 || ff >= n || cf < 0 || cf >= n) continue;
          let cabe = true;
          for(let t = 0; t < w.length; t++){ const x = g[f + df*t][c + dc*t]; if(x && x !== w[t]){ cabe = false; break; } }
          if(cabe){ puesta = w.map((_, t) => [f + df*t, c + dc*t]); }
        }
        if(!puesta){ ok = false; break; }
        puesta.forEach(([a,b], t) => g[a][b] = w[t]); pos[i] = puesta;
      }
      if(!ok) continue;
      for(let a = 0; a < n; a++) for(let b = 0; b < n; b++) if(!g[a][b]) g[a][b] = RELLENO[Math.floor(r() * RELLENO.length)];
      return { titulo: `${base.titulo} (sorpresa)`, palabras, grid: g, pos, generado: true };
    }
    return null;
  }

  /* ---------- sudoku ---------- */
  function sudoku(n, br, bc, nivel, semilla){
    const r = azar(semilla), N = n * n, TODOS = (1 << (n + 1)) - 2;
    const fila = i => Math.floor(i / n), col = i => i % n, caja = i => Math.floor(fila(i) / br) * (n / bc) + Math.floor(col(i) / bc);
    const bits = x => { let c = 0; while(x){ x &= x - 1; c++; } return c; };
    function resolver(t, limite, aleatorio){
      const F = Array(n).fill(0), C = Array(n).fill(0), B = Array(n).fill(0); let sol = 0;
      for(let i = 0; i < N; i++) if(t[i]){ const m = 1 << t[i]; F[fila(i)] |= m; C[col(i)] |= m; B[caja(i)] |= m; }
      function paso(){
        let mejor = -1, libres = 0, menos = 99;
        for(let i = 0; i < N; i++) if(!t[i]){ const l = TODOS & ~(F[fila(i)] | C[col(i)] | B[caja(i)]), k = bits(l); if(k < menos){ menos = k; mejor = i; libres = l; if(!k) return false; } }
        if(mejor < 0){ sol++; return sol >= limite; }
        let ds = []; for(let d = 1; d <= n; d++) if(libres & (1 << d)) ds.push(d);
        if(aleatorio) ds = mezclar(ds, r);
        for(const d of ds){
          const m = 1 << d, a = fila(mejor), b = col(mejor), c = caja(mejor);
          t[mejor] = d; F[a] |= m; C[b] |= m; B[c] |= m;
          if(paso()) return true;
          t[mejor] = 0; F[a] &= ~m; C[b] &= ~m; B[c] &= ~m;
        }
        return false;
      }
      paso(); return sol;
    }
    const lleno = Array(N).fill(0); resolver(lleno, 1, true);
    const objetivo = n === 9 ? {1:36, 2:30, 3:26}[nivel] : {1:20, 2:16, 3:13}[nivel];
    const p = lleno.slice(); let pistas = N;
    for(const i of mezclar([...Array(N).keys()], r)){
      if(pistas <= objetivo) break;
      const x = p[i]; p[i] = 0;
      if(resolver(p.slice(), 2, false) !== 1) p[i] = x; else pistas--;
    }
    return { titulo: "Sudoku sorpresa", nivel: ["", "fácil", "medio", "difícil"][nivel], n, br, bc, p: p.join(""), s: lleno.join(""), generado: true };
  }

  /* Prepara en DATOS el juego generado que pide la dirección (#sopa-g…, #sudoku-g…) */
  function preparar(datos, base, v){
    let m = /^sopa-g([0-9a-f]{6,8})$/.exec(base);
    if(m){ const k = `g${m[1]}|${v}`; if(!datos.sopas[k]){ const s = parseInt(m[1], 16), temas = datos.temasSopa; const j = sopa(datos, temas[s % temas.length].id, v, s); if(j) datos.sopas[k] = j; } return; }
    m = /^sudoku-g([123])([0-9a-f]{6,8})$/.exec(base);
    if(m){ const k = `g${m[1]}${m[2]}|${v}`; if(!datos.sudokus[k]){ const s = parseInt(m[2], 16), nueve = v === "std"; datos.sudokus[k] = sudoku(nueve ? 9 : 6, nueve ? 3 : 2, 3, +m[1], s ^ (nueve ? 0 : 0x9E3779B9)); } }
  }
  const semillaNueva = () => { const a = new Uint32Array(1); (self.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : (a[0] = Math.random() * 4294967296); return a[0].toString(16).padStart(8, "0"); };
  self.GENERADOR = { sopa, sudoku, preparar, semillaNueva };

  /* ---------- puntos de los campeonatos: [base, minutos de referencia] ---------- */
  const PUNTOS = {
    "sopa:grande":[30,3], "sopa:facil":[40,4], "sopa:std":[50,5],
    "cruci:grande":[60,6], "cruci:facil":[80,8], "cruci:std":[100,10],
    "misterio:grande":[120,12], "misterio:facil":[120,12], "misterio:std":[150,15],
    "criptico:facil":[100,8], "criptico:medio":[120,10], "criptico:dificil":[150,14],
    "sudoku:6-1":[60,5], "sudoku:6-2":[80,7], "sudoku:6-3":[100,9],
    "sudoku:9-1":[100,12], "sudoku:9-2":[150,20], "sudoku:9-3":[200,30]
  };
  const NIVEL_NUM = {"fácil":1, "medio":2, "difícil":3};
  /* nivel con el que se guarda la partida */
  function nivelDe(datos, tipo, id, v){
    if(tipo === "sudoku"){ const j = datos.sudokus[`${id}|${v}`]; return j ? `${j.n}-${NIVEL_NUM[j.nivel] || 1}` : "9-1"; }
    if(tipo === "criptico") return `${id}-${v}`;
    return v;
  }
  /* base y referencia de una partida: {base, min} (base ya con el descuento de las versiones con ayuda) */
  function valor(tipo, nivel){
    const k = tipo === "criptico" ? `criptico:${nivel.split("-")[0]}` : `${tipo}:${nivel}`, t = PUNTOS[k]; if(!t) return null;
    return { base: tipo === "criptico" && !nivel.endsWith("-std") ? Math.round(t[0] * .8) : t[0], min: t[1] };
  }
  function puntos(p){
    const x = valor(p.tipo, p.nivel); if(!x) return 0;
    return Math.max(0, Math.round(x.base * Math.min(1.5, Math.max(.5, x.min * 60000 / p.ms)) * Math.max(0, 1 - .2 * (p.pistas || 0))));
  }
  self.PUNTOS_JUEGOS = { tabla: PUNTOS, nivelDe, valor, puntos };
})();
