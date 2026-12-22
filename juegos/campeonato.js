/* Campeonatos de informatica.uy/juegos
   Jugadores con apodo + PIN (Firebase Authentication) y campeonatos en Firestore. */
const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
const CONFIG = {
  apiKey: "AIzaSyC0anqLANbD3QASCMdM4DBgFVBlB6mv-xk",
  authDomain: "informatica-uy-juegos.firebaseapp.com",
  projectId: "informatica-uy-juegos",
  storageBucket: "informatica-uy-juegos.firebasestorage.app",
  messagingSenderId: "86322634126",
  appId: "1:86322634126:web:aa2c3f3ee789f6916858df"
};
const DOMINIO = "jugadores.informatica.uy";   // los apodos se guardan como correo interno: apodo@jugadores.informatica.uy
const MAX_JUGADORES = 30;

const NOMBRE_TIPO = { sopa:"Sopas de letras", cruci:"Crucigramas", sudoku:"Sudokus", criptico:"Pistas crípticas", misterio:"Misterio" };
const puntosDe = p => PUNTOS_JUEGOS.puntos(p);

/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* Lo que viene de Firestore lo puede haber escrito otro jugador: se valida antes de mostrarlo o calcular. */
const codValido = cod => /^[A-Z0-9-]{3,30}$/.test(String(cod || ""));
const numero = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const msDe = v => v && typeof v.toMillis === "function" ? v.toMillis() : numero(v, 0, 8.64e15, 0);
function limpiarCamp(c){
  c = c && typeof c === "object" ? c : {};
  const miembros = {};
  if(c.miembros && typeof c.miembros === "object")
    Object.keys(c.miembros).slice(0, MAX_JUGADORES).forEach(uid => { if(/^[A-Za-z0-9]{1,128}$/.test(uid)) miembros[uid] = String(c.miembros[uid] ?? "").slice(0, 30); });
  const modo = c.modo === "meta" ? "meta" : "puntos";
  return {
    nombre: typeof c.nombre === "string" ? c.nombre.slice(0, 60) : "",
    creador: typeof c.creador === "string" ? c.creador : "",
    miembros, modo,
    meta: modo === "meta" ? Math.round(numero(c.meta, 100, 1e6, 100)) : 0,
    minutosDia: Math.round(numero(c.minutosDia, 1, 1440, 60)),
    juegos: Array.isArray(c.juegos) ? c.juegos.filter(t => typeof t === "string" && Object.prototype.hasOwnProperty.call(NOMBRE_TIPO, t)) : [],
    inicio: msDe(c.inicio), fin: msDe(c.fin), cerrado: c.cerrado === true
  };
}
function limpiarPartida(p){
  p = p && typeof p === "object" ? p : {};
  return {
    tipo: typeof p.tipo === "string" && Object.prototype.hasOwnProperty.call(NOMBRE_TIPO, p.tipo) ? p.tipo : "",
    nivel: String(p.nivel ?? "").slice(0, 20),
    puzzle: String(p.puzzle ?? "").slice(0, 80),
    ms: Math.round(numero(p.ms, 15000, 86400000, 86400000)),
    pistas: Math.round(numero(p.pistas, 0, 20, 0)),
    fin: msDe(p.fin)
  };
}
const app = () => $("#app");
const diaUY = ms => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo" }).format(new Date(ms));
const fecha = ms => new Intl.DateTimeFormat("es-UY", { timeZone: "America/Montevideo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
const normApodo = a => a.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
function aviso(t, ms = 4500){ const d = document.createElement("div"); d.className = "camp-aviso"; d.setAttribute("role", "status"); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), ms); }
const PALABRAS = ["PIONONO","TURRON","ALFAJOR","MATE","OMBU","CEIBO","GAUCHO","TERO","HORNERO","CANDOMBE","MURGA","TAMBOR","RAMBLA","FARO","CHAJA","BIZCOCHO","SIDRA","ESTRELLA"];
const codigoNuevo = () => PALABRAS[Math.floor(Math.random() * PALABRAS.length)] + "-" + String(Math.floor(1000 + Math.random() * 9000));
const enlaceDe = cod => `https://informatica.uy/juegos/?campeonato=${encodeURIComponent(cod)}`;

/* ---------- Firebase (se carga solo si hace falta) ---------- */
let fb = null, usuario = null, perfil = null, listo = false, creando = false;
async function cargarFirebase(){
  if(fb) return fb;
  const [A, U, F] = await Promise.all([import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js")]);
  const app = A.initializeApp(CONFIG);
  fb = { ...U, ...F, auth: U.getAuth(app), db: F.getFirestore(app) };
  return fb;
}
async function cargarPerfil(){
  if(!usuario){ perfil = null; return; }
  const s = await fb.getDoc(fb.doc(fb.db, "jugadores", usuario.uid));
  perfil = s.exists() ? s.data() : null;
}

/* ---------- panel de la portada ---------- */
function panel(){
  const el = $("#camp-panel"); if(!el) return;
  if(!listo){ el.innerHTML = `<section class="camp"><h2>🏆 Campeonatos</h2><p class="chico">Conectando…</p></section>`; return; }
  if(!usuario || !perfil){
    el.innerHTML = `<section class="camp"><h2>🏆 Campeonatos entre amigos</h2>
      <p>Armá un campeonato con tu familia, tus amigos o tu clase: cada uno juega desde su celular y todos ven la misma tabla de posiciones.</p>
      <p class="chico">Para jugar sin campeonato no hace falta registrarse. Si creás un jugador, solo se guarda tu apodo y tus partidas: <a href="/privacidad/">cómo se usan los datos</a>.</p>
      <div class="fila-b"><button type="button" class="solid" data-camp="entrar">Entrar con mi apodo</button><button type="button" data-camp="crear-jugador">Crear mi jugador</button><button type="button" data-camp="como-puntos">¿Cómo se ganan puntos?</button></div></section>`;
    return;
  }
  const mis = perfil.campeonatos || [];
  el.innerHTML = `<section class="camp"><h2>🏆 Hola, ${esc(perfil.apodo)}</h2>
    ${mis.length ? `<p>Tus campeonatos:</p><ul class="mis">${mis.map(c => `<li><a href="#camp-${esc(c)}"><b>${esc(c)}</b><span>Ver tabla →</span></a></li>`).join("")}</ul>`
      : `<p>Todavía no estás en ningún campeonato.</p>`}
    <p class="chico">Las partidas que termines mientras estás adentro suman en todos tus campeonatos, si ese juego está habilitado en cada uno.</p>
    <div class="fila-b"><button type="button" class="solid" data-camp="nuevo">Crear campeonato</button><button type="button" data-camp="unirme">Sumarme con un código</button><button type="button" data-camp="como-puntos">¿Cómo se ganan puntos?</button><button type="button" data-camp="salir">Salir</button></div>
    <p class="chico" style="margin-top:12px"><a href="#" data-camp="borrar-jugador">Borrar mi jugador</a></p></section>`;
}

/* ---------- diálogos ---------- */
function dialogo(html){
  const d = document.createElement("dialog"); d.className = "camp-dlg"; d.innerHTML = html; document.body.append(d);
  d.addEventListener("close", () => d.remove()); d.showModal(); return d;
}
const botonesDlg = ok => `<p class="error" aria-live="polite"></p><div class="fila-b" style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="solid">${ok}</button><button type="button" value="x" onclick="this.closest('dialog').close()">Cancelar</button></div>`;

function dlgJugador(crear, motivo = ""){
  const d = dialogo(`<form method="dialog"><h2>${crear ? "Crear mi jugador" : "Entrar"}</h2>${motivo ? `<p>${esc(motivo)}</p>` : ""}
    <label for="ca-apodo">Apodo</label><input id="ca-apodo" autocomplete="username" maxlength="15" required placeholder="Ej.: Pionono23">
    <label for="ca-pin">PIN de 6 números</label><input id="ca-pin" type="password" inputmode="numeric" autocomplete="${crear ? "new-password" : "current-password"}" pattern="[0-9]{6}" maxlength="6" required>
    ${crear ? `<p class="chico">Usá solo letras y números, de 3 a 15. No pongas tu nombre completo. El PIN no se puede recuperar: anotalo.</p>` : `<p class="chico">¿No tenés jugador? <a href="#" data-camp="crear-jugador">Crealo acá</a>.</p>`}
    ${botonesDlg(crear ? "Crear" : "Entrar")}</form>`);
  const f = $("form", d), err = $(".error", d);
  f.addEventListener("submit", async ev => {
    ev.preventDefault();
    const apodo = $("#ca-apodo", d).value.trim(), id = normApodo(apodo), pin = $("#ca-pin", d).value;
    if(id.length < 3 || id.length > 15){ err.textContent = "El apodo tiene que tener entre 3 y 15 letras o números."; return; }
    if(!/^\d{6}$/.test(pin)){ err.textContent = "El PIN tiene que ser de 6 números."; return; }
    err.textContent = "Un momento…";
    try{
      await cargarFirebase();
      const correo = `${id}@${DOMINIO}`;
      if(crear){
        creando = true;
        const c = await fb.createUserWithEmailAndPassword(fb.auth, correo, pin);
        const datos = { apodo: apodo.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 15), campeonatos: [] };
        await fb.setDoc(fb.doc(fb.db, "jugadores", c.user.uid), { ...datos, creado: fb.serverTimestamp() });
        usuario = c.user; perfil = datos; creando = false; d.close(); alEntrar();
      } else { await fb.signInWithEmailAndPassword(fb.auth, correo, pin); d.close(); }
    }catch(e){
      creando = false;
      const c = e.code || "";
      err.textContent = c.includes("email-already-in-use") ? "Ese apodo ya existe. Elegí otro o entrá con tu PIN."
        : c.includes("too-many-requests") ? "Demasiados intentos. Esperá unos minutos."
        : c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found") ? "Apodo o PIN incorrectos."
        : c.includes("network") ? "Sin conexión. Probá de nuevo." : "No se pudo. Probá de nuevo en un rato.";
    }
  });
}

function dlgPuntos(){
  const V = PUNTOS_JUEGOS.valor, fila = (n, x) => `<tr><td>${n}</td><td class="num">${x.base}</td><td class="num">${x.min} min</td></tr>`;
  const filas = [
    ["Sopa · letra grande", V("sopa","grande")], ["Sopa · lectura fácil", V("sopa","facil")], ["Sopa · estándar", V("sopa","std")],
    ["Sudoku 6×6 · fácil", V("sudoku","6-1")], ["Sudoku 6×6 · medio", V("sudoku","6-2")], ["Sudoku 6×6 · difícil", V("sudoku","6-3")],
    ["Sudoku 9×9 · fácil", V("sudoku","9-1")], ["Sudoku 9×9 · medio", V("sudoku","9-2")], ["Sudoku 9×9 · difícil", V("sudoku","9-3")],
    ["Crucigrama · letra grande", V("cruci","grande")], ["Crucigrama · lectura fácil", V("cruci","facil")], ["Crucigrama · estándar", V("cruci","std")],
    ["Pistas crípticas · fácil", V("criptico","facil-std")], ["Pistas crípticas · medio", V("criptico","medio-std")], ["Pistas crípticas · difícil", V("criptico","dificil-std")],
    ["Misterio · lectura fácil o letra grande", V("misterio","facil")], ["Misterio · estándar", V("misterio","std")]
  ];
  dialogo(`<h2>¿Cómo se ganan puntos?</h2>
    <p>Cada juego tiene una base de puntos y un tiempo de referencia. Si lo terminás justo en ese tiempo, sumás la base.</p>
    <table class="tabla-pts"><thead><tr><th>Juego</th><th class="num">Base</th><th class="num">Tiempo</th></tr></thead><tbody>${filas.map(([n, x]) => fila(n, x)).join("")}</tbody></table>
    <p><b>La cuenta:</b> base × tiempo de referencia ÷ tu tiempo. Nunca menos de la mitad de la base ni más de una vez y media.</p>
    <p class="chico">Ejemplo: una sopa estándar (50 puntos, 5 minutos) terminada en 4 minutos suma 50 × 5 ÷ 4 = 63 puntos.</p>
    <p class="chico">Cada ayuda descuenta un 20 %, y «Ver solución» deja la partida sin puntos. En las pistas crípticas de lectura fácil y letra grande, la base es un 20 % menor porque la definición ya viene marcada. Las partidas de menos de 15 segundos no suman.</p>
    <div class="fila-b" style="display:flex"><button type="button" class="solid" onclick="this.closest('dialog').close()">Entendido</button></div>`);
}

function dlgNuevo(){
  const tipos = Object.keys(NOMBRE_TIPO);
  const d = dialogo(`<form method="dialog"><h2>Nuevo campeonato</h2>
    <label for="cn-nombre">Nombre (opcional)</label><input id="cn-nombre" maxlength="40" placeholder="Ej.: Familia Leal">
    <label for="cn-modo">¿Cómo se gana?</label><select id="cn-modo"><option value="puntos">El que sume más puntos en el plazo</option><option value="meta">El primero que llegue a un puntaje</option></select>
    <div id="cn-meta-c" hidden><label for="cn-meta">Puntaje a alcanzar</label><input id="cn-meta" type="number" min="100" max="100000" step="50" value="1000"></div>
    <label for="cn-dias">Plazo (días)</label><input id="cn-dias" type="number" min="1" max="30" value="7">
    <label for="cn-min">Minutos de juego por día que suman</label><input id="cn-min" type="number" min="5" max="240" step="5" value="30">
    <label>Juegos que suman</label><div class="checks">${tipos.map(t => `<label><input type="checkbox" value="${t}" checked> ${NOMBRE_TIPO[t]}</label>`).join("")}</div>
    <p class="chico">Después de crearlo no se pueden cambiar las reglas.</p>
    ${botonesDlg("Crear campeonato")}</form>`);
  $("#cn-modo", d).onchange = e => $("#cn-meta-c", d).hidden = e.target.value !== "meta";
  const err = $(".error", d);
  $("form", d).addEventListener("submit", async ev => {
    ev.preventDefault();
    const modo = $("#cn-modo", d).value, meta = Math.round(+$("#cn-meta", d).value), dias = Math.round(+$("#cn-dias", d).value), min = Math.round(+$("#cn-min", d).value);
    const juegos = [...d.querySelectorAll(".checks input:checked")].map(x => x.value);
    if(!juegos.length){ err.textContent = "Elegí al menos un juego."; return; }
    if(!(dias >= 1 && dias <= 30)){ err.textContent = "El plazo va de 1 a 30 días."; return; }
    if(!(min >= 5 && min <= 240)){ err.textContent = "Los minutos por día van de 5 a 240."; return; }
    if(modo === "meta" && !(meta >= 100)){ err.textContent = "El puntaje tiene que ser 100 o más."; return; }
    err.textContent = "Creando…";
    try{
      let cod;
      for(let i = 0; i < 8; i++){ cod = codigoNuevo(); if(!(await fb.getDoc(fb.doc(fb.db, "campeonatos", cod))).exists()) break; }
      const inicio = Date.now();
      await fb.setDoc(fb.doc(fb.db, "campeonatos", cod), {
        nombre: $("#cn-nombre", d).value.trim().slice(0, 40), creador: usuario.uid, modo, meta: modo === "meta" ? meta : 0,
        inicio, fin: inicio + dias * 86400000, minutosDia: min, juegos, miembros: { [usuario.uid]: perfil.apodo }, cerrado: false
      });
      await fb.updateDoc(fb.doc(fb.db, "jugadores", usuario.uid), { campeonatos: fb.arrayUnion(cod) });
      perfil.campeonatos = [...(perfil.campeonatos || []), cod];
      d.close(); location.hash = "camp-" + cod;
    }catch(e){ console.error(e); err.textContent = "No se pudo crear. Probá de nuevo."; }
  });
}

function dlgUnirme(cod = ""){
  const d = dialogo(`<form method="dialog"><h2>Sumarme a un campeonato</h2>
    <label for="cu-cod">Código</label><input id="cu-cod" required placeholder="Ej.: PIONONO-4821" value="${esc(cod)}" autocapitalize="characters">
    ${botonesDlg("Sumarme")}</form>`);
  const err = $(".error", d);
  $("form", d).addEventListener("submit", async ev => {
    ev.preventDefault(); err.textContent = "Un momento…";
    const r = await unirme($("#cu-cod", d).value);
    if(r === true){ d.close(); } else err.textContent = r;
  });
}

async function unirme(codTxt){
  const cod = codTxt.trim().toUpperCase().replace(/\s+/g, "");
  if(!codValido(cod)) return "Ese código no es válido. Es una palabra, un guion y 4 números (ej.: PIONONO-4821).";
  try{
    const ref = fb.doc(fb.db, "campeonatos", cod), s = await fb.getDoc(ref);
    if(!s.exists()) return "No existe un campeonato con ese código.";
    const c = limpiarCamp(s.data());
    if(!c.miembros[usuario.uid]){
      if(c.cerrado || Date.now() > c.fin) return "Ese campeonato ya terminó.";
      if(Object.keys(c.miembros).length >= MAX_JUGADORES) return `Ese campeonato ya tiene ${MAX_JUGADORES} jugadores.`;
      await fb.updateDoc(ref, { [`miembros.${usuario.uid}`]: perfil.apodo });
    }
    if(!(perfil.campeonatos || []).includes(cod)){
      await fb.updateDoc(fb.doc(fb.db, "jugadores", usuario.uid), { campeonatos: fb.arrayUnion(cod) });
      perfil.campeonatos = [...(perfil.campeonatos || []), cod];
    }
    location.hash = "camp-" + cod; return true;
  }catch(e){ console.error(e); return "No se pudo. Probá de nuevo."; }
}

async function quitarDeMiLista(cod){
  if(!(perfil?.campeonatos || []).includes(cod)) return;
  try{ await fb.updateDoc(fb.doc(fb.db, "jugadores", usuario.uid), { campeonatos: fb.arrayRemove(cod) }); perfil.campeonatos = perfil.campeonatos.filter(c => c !== cod); }catch(e){ console.error(e); }
}

function dlgBorrarJugador(){
  const d = dialogo(`<form method="dialog"><h2>Borrar mi jugador</h2>
    <p>Se borran <b>${esc(perfil.apodo)}</b>, todas tus partidas y tu lugar en los campeonatos. Los campeonatos que creaste se eliminan para todos. No se puede deshacer.</p>
    <label for="cb-pin">Para confirmar, escribí tu PIN</label><input id="cb-pin" type="password" inputmode="numeric" autocomplete="current-password" pattern="[0-9]{6}" maxlength="6" required>
    ${botonesDlg("Borrar todo")}</form>`);
  const err = $(".error", d);
  $("form", d).addEventListener("submit", async ev => {
    ev.preventDefault(); err.textContent = "Borrando…";
    try{
      const u = (await fb.signInWithEmailAndPassword(fb.auth, usuario.email, $("#cb-pin", d).value)).user;
      for(const cod of perfil.campeonatos || []){
        try{
          const ref = fb.doc(fb.db, "campeonatos", cod), c = await fb.getDoc(ref);
          if(!c.exists()) continue;
          if(c.data().creador === u.uid) await fb.deleteDoc(ref);
          else if(c.data().miembros[u.uid]) await fb.updateDoc(ref, { [`miembros.${u.uid}`]: fb.deleteField() });
        }catch(e){ console.error(e); }
      }
      const ps = await fb.getDocs(fb.collection(fb.db, "jugadores", u.uid, "partidas"));
      await Promise.all(ps.docs.map(x => fb.deleteDoc(x.ref)));
      await fb.deleteDoc(fb.doc(fb.db, "jugadores", u.uid));
      await fb.deleteUser(u);
      d.close(); aviso("Tu jugador quedó borrado.");
    }catch(e){
      console.error(e); const c = e.code || "";
      err.textContent = c.includes("invalid-credential") || c.includes("wrong-password") ? "PIN incorrecto." : c.includes("too-many-requests") ? "Demasiados intentos. Esperá unos minutos." : "No se pudo borrar todo. Probá de nuevo.";
    }
  });
}

/* ---------- tabla del campeonato ---------- */
function calcular(c, partidasPor){
  const filas = Object.entries(c.miembros).map(([uid, apodo]) => {
    const lista = (partidasPor[uid] || []).filter(p => p.fin >= c.inicio && p.fin <= c.fin && c.juegos.includes(p.tipo)).sort((a, b) => a.fin - b.fin);
    const usado = {}; let pts = 0, n = 0, llego = null, ultimo = 0, hoy = 0; const tipos = new Set();
    for(const p of lista){
      const d = diaUY(p.fin), antes = usado[d] || 0;
      if(antes >= c.minutosDia * 60000) continue;        // ya usó sus minutos de ese día
      usado[d] = antes + p.ms;
      const x = puntosDe(p); if(!x) continue;
      pts += x; n++; ultimo = p.fin; tipos.add(p.tipo);
      if(c.modo === "meta" && llego === null && pts >= c.meta) llego = p.fin;
    }
    hoy = usado[diaUY(Date.now())] || 0;
    return { uid, apodo, pts, n, llego, ultimo, hoy, tipos: [...tipos] };
  });
  filas.sort((a, b) => c.modo === "meta"
    ? ((a.llego ?? Infinity) - (b.llego ?? Infinity)) || b.pts - a.pts || a.ultimo - b.ultimo
    : b.pts - a.pts || a.ultimo - b.ultimo);
  return filas;
}

let vistaActual = null;
async function vista(cod){
  vistaActual = cod;
  const a = app();
  a.innerHTML = `<p class="migas"><a href="#">← Todos los juegos</a></p><p class="kicker">CAMPEONATO</p><h1>${esc(cod)}</h1><div class="camp" id="camp-vista"><p class="chico">Cargando…</p></div>`;
  document.title = `Campeonato ${cod} · informatica.uy`;
  const caja = $("#camp-vista");
  if(!listo){ caja.innerHTML = `<p>No se pudo conectar con los campeonatos. Revisá tu conexión y recargá la página.</p>`; return; }
  if(!codValido(cod)){ caja.innerHTML = `<p>Ese código de campeonato no es válido.</p>`; return; }
  if(!usuario || !perfil){
    caja.innerHTML = `<p>Para ver la tabla, entrá con tu apodo y tu PIN.</p><div class="fila-b"><button type="button" class="solid" data-camp="entrar">Entrar</button><button type="button" data-camp="crear-jugador">Crear mi jugador</button></div>`;
    return;
  }
  try{
    const s = await fb.getDoc(fb.doc(fb.db, "campeonatos", cod));
    if(vistaActual !== cod) return;
    if(!s.exists()){ caja.innerHTML = `<p>No existe un campeonato con ese código. Puede que el creador lo haya eliminado.</p>`; quitarDeMiLista(cod); return; }
    const c = limpiarCamp(s.data()), soy = !!c.miembros[usuario.uid], creador = c.creador === usuario.uid;
    if(!soy){
      caja.innerHTML = `<p>No estás en este campeonato${(perfil.campeonatos || []).includes(cod) ? " (el creador te sacó)" : ""}.</p>
        ${!c.cerrado && Date.now() < c.fin ? `<div class="fila-b"><button type="button" class="solid" data-camp="unirme-a" data-cod="${esc(cod)}">Sumarme</button></div>` : ""}`;
      return;
    }
    const partidas = {};
    await Promise.all(Object.keys(c.miembros).map(async uid => {
      const q = await fb.getDocs(fb.query(fb.collection(fb.db, "jugadores", uid, "partidas"), fb.where("fin", ">=", fb.Timestamp.fromMillis(c.inicio))));
      partidas[uid] = q.docs.map(x => limpiarPartida(x.data()));
    }));
    if(vistaActual !== cod) return;
    const filas = calcular(c, partidas), ahora = Date.now(), terminado = c.cerrado || ahora > c.fin;
    const ganador = terminado && filas[0] && filas[0].pts > 0 ? filas[0] : (c.modo === "meta" && filas[0]?.llego ? filas[0] : null);
    const resta = c.fin - ahora, dd = Math.floor(resta / 86400000), hh = Math.floor(resta % 86400000 / 3600000);
    const yo = filas.find(f => f.uid === usuario.uid);
    caja.innerHTML = `${c.nombre ? `<h2>${esc(c.nombre)}</h2>` : ""}
      <p><b>${c.modo === "meta" ? `Gana el primero que llegue a ${c.meta} puntos.` : "Gana el que sume más puntos."}</b>
      ${terminado ? (c.cerrado ? "El creador cerró el campeonato." : "El campeonato terminó.") : `Termina en ${dd ? dd + " día" + (dd > 1 ? "s" : "") + " y " : ""}${hh} h (${fecha(c.fin)}).`}</p>
      ${ganador ? `<p>🏆 <b>${terminado ? "Ganó" : "Ya llegó a la meta"}: ${esc(ganador.apodo)}</b></p>` : ""}
      <p class="chico">Suman: ${c.juegos.map(t => NOMBRE_TIPO[t]).join(", ")} · Hasta ${c.minutosDia} minutos de juego por día · ${Object.keys(c.miembros).length} de ${MAX_JUGADORES} jugadores</p>
      ${yo && !terminado ? `<p class="chico">Hoy usaste ${Math.min(c.minutosDia, Math.round(yo.hoy / 60000))} de tus ${c.minutosDia} minutos.</p>` : ""}
      <table class="tabla-camp"><thead><tr><th>#</th><th>Jugador</th><th class="num">Puntos</th><th class="num">Partidas</th>${creador && !terminado ? "<th></th>" : ""}</tr></thead><tbody>
      ${filas.map((f, i) => `<tr${f.uid === usuario.uid ? ' class="yo"' : ""}><td>${i + 1}</td><td>${esc(f.apodo)}${f.uid === c.creador ? " 👑" : ""}
        ${c.modo === "meta" ? `<div class="barra" aria-hidden="true"><i style="width:${Math.min(100, Math.round(f.pts / c.meta * 100))}%"></i></div>` : ""}</td>
        <td class="num">${f.pts}</td><td class="num">${f.n}</td>
        ${creador && !terminado ? `<td>${f.uid !== usuario.uid ? `<button type="button" data-camp="sacar" data-uid="${esc(f.uid)}" data-apodo="${esc(f.apodo)}" aria-label="Sacar a ${esc(f.apodo)}" style="min-height:36px;padding:4px 10px">Sacar</button>` : ""}</td>` : ""}</tr>`).join("")}
      </tbody></table>
      <div class="fila-b">${!terminado ? `<button type="button" class="solid" data-camp="compartir" data-cod="${esc(cod)}">Invitar por WhatsApp</button><button type="button" data-camp="copiar" data-cod="${esc(cod)}">Copiar enlace</button>` : ""}
      <button type="button" data-camp="actualizar">Actualizar tabla</button><button type="button" data-camp="como-puntos">¿Cómo se ganan puntos?</button>${creador && !terminado ? `<button type="button" data-camp="cerrar">Cerrar campeonato</button>` : ""}${creador ? `<button type="button" data-camp="eliminar">Eliminar campeonato</button>` : `<button type="button" data-camp="dejar">Salir de este campeonato</button>`}</div>
      <p class="chico">Código para sumarse: <b>${esc(cod)}</b> · Las sopas y sudokus sorpresa son nuevos en cada partida; los demás juegos suman una sola vez por jugador.</p>`;
    caja.dataset.cod = cod;
  }catch(e){ console.error(e); caja.innerHTML = `<p>No se pudo cargar el campeonato. Probá de nuevo.</p><div class="fila-b"><button type="button" data-camp="actualizar">Reintentar</button></div>`; }
}

/* ---------- guardar una partida terminada ---------- */
document.addEventListener("juego-resuelto", async ev => {
  if(!usuario || !perfil) return;
  const { clave, ms, pistas } = ev.detail;
  const m = /^(sopa|cruci|sudoku|criptico|misterio)-mejor-(.+)$/.exec(clave); if(!m) return;
  const tipo = m[1]; let id, v;
  if(tipo === "misterio"){ id = "pionono"; v = m[2]; } else { const k = m[2].lastIndexOf("-"); id = m[2].slice(0, k); v = m[2].slice(k + 1); }
  const nivel = PUNTOS_JUEGOS.nivelDe(DATOS, tipo, id, v);
  const p = { tipo, nivel, puzzle: `${id}|${v}`, ms: Math.round(ms), pistas: pistas | 0 };
  const pid = `${tipo}_${id}_${v}`.replace(/[^A-Za-z0-9_-]/g, "");
  if(p.ms < 15000){ aviso("¡Muy rápido! Las partidas de menos de 15 segundos no suman."); return; }
  try{
    const ref = fb.doc(fb.db, "jugadores", usuario.uid, "partidas", pid);
    if((await fb.getDoc(ref)).exists()){ aviso("Este juego ya lo habías terminado: no vuelve a sumar. Probá uno sorpresa."); return; }
    await fb.setDoc(ref, { ...p, fin: fb.serverTimestamp() });
    const x = puntosDe(p);
    aviso(x ? `+${x} puntos para tus campeonatos${p.pistas ? ` (usaste ${p.pistas} ayuda${p.pistas > 1 ? "s" : ""})` : ""}` : "Partida guardada, pero con tantas ayudas no suma puntos.");
  }catch(e){ console.error(e); aviso("No se pudo guardar la partida. Revisá tu conexión."); }
});

/* ---------- botones ---------- */
document.addEventListener("click", async ev => {
  const b = ev.target.closest("[data-camp]"); if(!b) return;
  ev.preventDefault();
  const q = b.dataset.camp;
  if(q === "entrar" || q === "crear-jugador"){ b.closest("dialog")?.close(); if(!listo) return aviso("No se pudo conectar. Recargá la página."); return dlgJugador(q === "crear-jugador"); }
  if(q === "salir"){ await fb.signOut(fb.auth); return; }
  if(q === "borrar-jugador") return dlgBorrarJugador();
  if(q === "dejar"){
    if(!confirm("¿Salir de este campeonato? Tus puntos dejan de aparecer en la tabla. Si el campeonato sigue abierto, podés volver a sumarte con el código.")) return;
    try{ await fb.updateDoc(fb.doc(fb.db, "campeonatos", vistaActual), { [`miembros.${usuario.uid}`]: fb.deleteField() }); await quitarDeMiLista(vistaActual); location.hash = ""; aviso("Saliste del campeonato."); }catch(e){ console.error(e); aviso("No se pudo."); }
    return;
  }
  if(q === "eliminar"){
    if(!confirm("¿Eliminar el campeonato para todos? Se borra la tabla y no se puede deshacer. Las partidas de cada jugador no se pierden.")) return;
    try{ await fb.deleteDoc(fb.doc(fb.db, "campeonatos", vistaActual)); await quitarDeMiLista(vistaActual); location.hash = ""; aviso("Campeonato eliminado."); }catch(e){ console.error(e); aviso("No se pudo."); }
    return;
  }
  if(q === "nuevo") return dlgNuevo();
  if(q === "como-puntos") return dlgPuntos();
  if(q === "unirme") return dlgUnirme();
  if(q === "unirme-a"){ const r = await unirme(b.dataset.cod); if(r !== true) aviso(r); else vista(b.dataset.cod); return; }
  if(q === "actualizar") return vista(vistaActual);
  if(q === "compartir"){
    const t = `¡Sumate a mi campeonato de juegos en informatica.uy! Código: ${b.dataset.cod}\n${enlaceDe(b.dataset.cod)}`;
    return window.open("https://wa.me/?text=" + encodeURIComponent(t), "_blank", "noopener");
  }
  if(q === "copiar"){ try{ await navigator.clipboard.writeText(enlaceDe(b.dataset.cod)); aviso("Enlace copiado"); }catch(e){ aviso(enlaceDe(b.dataset.cod), 8000); } return; }
  if(q === "sacar"){
    if(!confirm(`¿Sacar a ${b.dataset.apodo} del campeonato?`)) return;
    try{ await fb.updateDoc(fb.doc(fb.db, "campeonatos", vistaActual), { [`miembros.${b.dataset.uid}`]: fb.deleteField() }); vista(vistaActual); }catch(e){ aviso("No se pudo."); }
    return;
  }
  if(q === "cerrar"){
    if(!confirm("¿Cerrar el campeonato ahora? Queda la tabla como está y no se puede reabrir.")) return;
    try{ await fb.updateDoc(fb.doc(fb.db, "campeonatos", vistaActual), { cerrado: true }); vista(vistaActual); }catch(e){ aviso("No se pudo."); }
  }
});

/* ---------- arranque ---------- */
document.addEventListener("portada-lista", panel);
window.campVista = vista;
let pendiente = new URLSearchParams(location.search).get("campeonato");
async function alEntrar(){
  panel();
  if(location.hash.startsWith("#camp-")) vista(decodeURIComponent(location.hash.slice(6)));
  if(!pendiente) return;
  if(usuario && perfil){
    const cod = pendiente; pendiente = null; history.replaceState(null, "", location.pathname + location.hash);
    const r = await unirme(cod); if(r !== true) aviso(r);
  } else if(!document.querySelector("dialog.camp-dlg")) dlgJugador(false, `Para sumarte al campeonato ${pendiente}, entrá con tu apodo o creá tu jugador.`);
}
(async () => {
  panel();
  try{
    await cargarFirebase();
    fb.onAuthStateChanged(fb.auth, async u => {
      if(u && u.isAnonymous) u = null;            // los anónimos del truco online no cuentan como jugadores
      usuario = u;
      try{ await cargarPerfil(); }catch(e){ console.error(e); perfil = null; }
      listo = true;
      if(u && !perfil){
        if(creando) return;                       // recién creado: sigue alEntrar() cuando se guarda el perfil
        try{ perfil = { apodo: (u.email || "jugador").split("@")[0].slice(0, 15), campeonatos: [] };      // perfil que no llegó a guardarse
             await fb.setDoc(fb.doc(fb.db, "jugadores", u.uid), { ...perfil, creado: fb.serverTimestamp() }); }catch(e){ perfil = null; }
      }
      alEntrar();
    });
  }catch(e){
    console.error(e); listo = false;
    const el = $("#camp-panel"); if(el) el.innerHTML = `<section class="camp"><h2>🏆 Campeonatos</h2><p class="chico">No se pudo conectar. Revisá tu conexión y recargá la página.</p></section>`;
  }
})();
