// Servidor del truco online de informatica.uy
// Una sola función ("truco") que recibe todas las jugadas. El servidor reparte, guarda las cartas
// en secreto y juega por la IA. Cada jugador solo puede leer sus propias cartas.
'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const { crearMotor } = require('./motor');

admin.initializeApp();
const db = admin.firestore();
try { db.settings({ ignoreUndefinedProperties: true }); } catch (e) { }
setGlobalOptions({ region: 'southamerica-east1', maxInstances: 10, memory: '256MiB' });

const ESPERA_MS = 3 * 60 * 1000;   // la mesa espera 3 minutos
const TURNO_MS = 45 * 1000;        // tiempo para jugar
const ENTRE_MS = 6 * 1000;         // pausa entre manos
const IA_NOMBRES = ['Pocho', 'Tito', 'Beto', 'Nacho', 'Coco', 'Lalo', 'Pepe', 'Chola', 'Mirta', 'Tota', 'Cacho', 'Nené'];
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const falla = (msg, code = 'failed-precondition') => { throw new HttpsError(code, msg); };
const mesaRef = id => db.collection('truco_mesas').doc(id);
const privRef = id => db.collection('truco_priv').doc(id);
const manoRef = (id, uid) => mesaRef(id).collection('manos').doc(uid);
const num = uid => { let h = 0; for (const c of uid) h = (h * 31 + c.charCodeAt(0)) >>> 0; return String(1000 + h % 9000); };
const esAnonimo = auth => auth.token.firebase && auth.token.firebase.sign_in_provider === 'anonymous';

async function apodoDe(auth) {
  if (esAnonimo(auth)) return 'Anónimo #' + num(auth.uid);
  const s = await db.collection('jugadores').doc(auth.uid).get();
  if (s.exists && s.data().apodo) return String(s.data().apodo).slice(0, 15);
  return ((auth.token.email || 'jugador').split('@')[0]).slice(0, 15);
}
function cfgDe(mesa) {
  return {
    n: mesa.cfg.n, var: mesa.cfg.var, target: mesa.cfg.target, nivel: mesa.cfg.nivel,
    nombres: mesa.asientos.map(a => a ? a.apodo : ''),
    humanos: mesa.asientos.map((a, i) => a && a.uid && !a.auto ? i : -1).filter(i => i >= 0)
  };
}
function validarCfg(d) {
  const n = Number(d.n), target = Number(d.target);
  if (![2, 4, 6].includes(n)) falla('Modo inválido.', 'invalid-argument');
  if (![12, 24, 30, 36, 40].includes(target)) falla('Puntos inválidos.', 'invalid-argument');
  const v = d.var === 'ar' ? 'ar' : 'uy';
  const nivel = ['facil', 'medio', 'dificil'].includes(d.nivel) ? d.nivel : 'medio';
  return { n, target, var: v, nivel };
}

// Guarda todo después de una jugada: estado secreto, lo público y las cartas de cada persona.
function guardar(tx, id, mesa, m, strikes, now) {
  const pub = m.publico();
  let seq = mesa.seq || 0;
  const nuevos = m.ev.map(e => ({ ...e, q: ++seq }));
  const ev = (mesa.ev || []).concat(nuevos).slice(-40);
  let limite = null;
  if (m.E.over) limite = null;
  else if (m.F.ended) limite = now + ENTRE_MS + Math.min(nuevos.length, 10) * 900;
  else if (m.esHumanoActor()) limite = now + TURNO_MS + Math.min(nuevos.length, 10) * 900;
  const estado = m.E.over ? 'fin' : 'jugando';
  const upd = { pub, ev, seq, limite, estado, t: now, actualizado: admin.firestore.FieldValue.serverTimestamp(), asientos: mesa.asientos };
  if (m.E.over && mesa.estado !== 'fin') upd.resultado = { ganador: m.E.ganador, score: m.E.score, fin: now };
  tx.update(mesaRef(id), upd);
  tx.set(privRef(id), { E: m.E, F: m.F, strikes: strikes || {} });
  mesa.asientos.forEach((a, s) => {
    if (!a || !a.uid) return;
    const evp = m.evp.filter(e => e.team === s % 2).map(e => ({ ...e, q: seq }));
    tx.set(manoRef(id, a.uid), { ...m.privado(s), auto: !!a.auto, evp, q: seq, t: now });
  });
}

async function crearMesa(auth, d) {
  const cfg = validarCfg(d);
  const apodo = await apodoDe(auth);
  const publica = d.publica !== false;
  const now = Date.now();
  const equipo = d.equipo === 1 ? 1 : 0;
  let id = '';
  for (let k = 0; k < 8; k++) {
    id = Array.from({ length: 6 }, () => LETRAS[Math.random() * LETRAS.length | 0]).join('');
    if (!(await mesaRef(id).get()).exists) break;
  }
  const asientos = Array(cfg.n).fill(null);
  asientos[equipo] = { uid: auth.uid, apodo };
  await mesaRef(id).set({
    codigo: id, estado: 'espera', publica, creador: auth.uid, creadorApodo: apodo, creada: now, empieza: now + ESPERA_MS,
    cfg, asientos, uids: [auth.uid], apodos: { [auth.uid]: apodo }, pub: null, ev: [], seq: 0, limite: null, t: now,
    actualizado: admin.firestore.FieldValue.serverTimestamp()
  });
  return { mesa: id };
}

async function sentarse(auth, d) {
  const id = String(d.mesa || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!id) falla('Falta el código de la mesa.', 'invalid-argument');
  const apodo = await apodoDe(auth);
  return db.runTransaction(async tx => {
    const s = await tx.get(mesaRef(id));
    if (!s.exists) falla('Esa mesa no existe.', 'not-found');
    const mesa = s.data();
    const ya = mesa.asientos.findIndex(a => a && a.uid === auth.uid);
    if (ya >= 0) return { mesa: id, asiento: ya };
    if (mesa.estado !== 'espera') falla('La mesa ya empezó.');
    const libres = mesa.asientos.map((a, i) => a ? -1 : i).filter(i => i >= 0);
    if (!libres.length) falla('La mesa está completa.');
    const pref = d.equipo === 0 || d.equipo === 1 ? libres.filter(i => i % 2 === d.equipo) : [];
    const asiento = (pref.length ? pref : libres)[0];
    mesa.asientos[asiento] = { uid: auth.uid, apodo };
    tx.update(mesaRef(id), {
      asientos: mesa.asientos, uids: admin.firestore.FieldValue.arrayUnion(auth.uid),
      [`apodos.${auth.uid}`]: apodo, t: Date.now()
    });
    return { mesa: id, asiento };
  });
}

// Cambiar de equipo mientras se espera
async function cambiarEquipo(auth, d) {
  const id = String(d.mesa || '');
  return db.runTransaction(async tx => {
    const s = await tx.get(mesaRef(id)); if (!s.exists) falla('Esa mesa no existe.', 'not-found');
    const mesa = s.data(); if (mesa.estado !== 'espera') falla('La mesa ya empezó.');
    const yo = mesa.asientos.findIndex(a => a && a.uid === auth.uid); if (yo < 0) falla('No estás en esta mesa.');
    const libre = mesa.asientos.findIndex((a, i) => !a && i % 2 !== yo % 2);
    if (libre < 0) falla('No hay lugar en el otro equipo.');
    mesa.asientos[libre] = mesa.asientos[yo]; mesa.asientos[yo] = null;
    tx.update(mesaRef(id), { asientos: mesa.asientos, t: Date.now() });
    return { asiento: libre };
  });
}

async function empezar(auth, d) {
  const id = String(d.mesa || '');
  return db.runTransaction(async tx => {
    const s = await tx.get(mesaRef(id)); if (!s.exists) falla('Esa mesa no existe.', 'not-found');
    const mesa = s.data(), now = Date.now();
    if (mesa.estado !== 'espera') return { ya: true };
    if (!mesa.asientos.some(a => a && a.uid === auth.uid)) falla('No estás en esta mesa.');
    if (mesa.creador !== auth.uid && now < mesa.empieza) falla('Todavía no pasaron los 3 minutos de espera.');
    const nombres = IA_NOMBRES.slice().sort(() => Math.random() - .5);
    let k = 0;
    mesa.asientos = mesa.asientos.map(a => a || { uid: null, apodo: nombres[k++] + ' (IA)', ia: true });
    const m = crearMotor(null, cfgDe(mesa));
    m.nuevo(); m.correrIA();
    mesa.estado = 'jugando';
    guardar(tx, id, mesa, m, {}, now);
    return { ok: true };
  });
}

// Todas las acciones del partido pasan por acá.
async function accion(auth, d) {
  const id = String(d.mesa || ''), op = String(d.op);
  return db.runTransaction(async tx => {
    const [s, p] = await Promise.all([tx.get(mesaRef(id)), tx.get(privRef(id))]);
    if (!s.exists || !p.exists) falla('Esa mesa no existe o no empezó.', 'not-found');
    const mesa = s.data(), priv = p.data(), now = Date.now();
    const yo = mesa.asientos.findIndex(a => a && a.uid === auth.uid);
    if (yo < 0) falla('No estás sentado en esta mesa.', 'permission-denied');
    if (mesa.estado === 'fin' && op !== 'revancha') falla('El partido terminó.');
    const strikes = priv.strikes || {};

    if (op === 'revancha') {
      if (mesa.estado !== 'fin') falla('El partido todavía no terminó.');
      mesa.asientos = mesa.asientos.map(a => a && a.uid ? { uid: a.uid, apodo: a.apodo } : a);
      const m = crearMotor(null, cfgDe(mesa)); m.nuevo(); m.correrIA();
      mesa.estado = 'jugando'; guardar(tx, id, mesa, m, {}, now);
      tx.update(mesaRef(id), { resultado: admin.firestore.FieldValue.delete() });
      return { ok: true };
    }
    if (op === 'volver') { if (mesa.asientos[yo].auto) { mesa.asientos[yo].auto = false; delete strikes[yo]; } }

    const m = crearMotor({ E: priv.E, F: priv.F }, cfgDe(mesa));
    let err = null;
    switch (op) {
      case 'jugar':
        if (mesa.asientos[yo].auto) { mesa.asientos[yo].auto = false; m.setHumanos(cfgDe(mesa).humanos); }
        err = m.jugar(yo, String(d.a), d.x); if (!err) delete strikes[yo]; break;
      case 'sena': err = m.sena(yo, String(d.k)); break;
      case 'pedido': err = m.pedido(yo, String(d.k)); break;
      case 'perros':   // echar los perros entre manos
        if (!m.F.ended || m.E.over) err = 'Los perros se echan cuando termina la mano.';
        else if (m.E.var === 'ar') err = 'En el argentino no se echan los perros.';
        else m.siguiente(yo);
        break;
      case 'siguiente':
        if (!m.F.ended || m.E.over) return { ya: true };
        if (mesa.limite && now < mesa.limite - 1500) return { espera: mesa.limite - now };
        m.siguiente(null); break;
      case 'vencido': {
        if (!mesa.limite || now < mesa.limite) return { espera: (mesa.limite || now) - now };
        if (m.F.ended) { m.siguiente(null); break; }
        const a = m.actor(); if (a === null || !m.esHumanoActor()) return { ya: true };
        strikes[a] = (strikes[a] || 0) + 1;
        m.jugarPor(a);
        if (strikes[a] >= 2 && mesa.asientos[a]) { mesa.asientos[a].auto = true; m.setHumanos(cfgDe(mesa).humanos); }
        break;
      }
      case 'volver': m.setHumanos(cfgDe(mesa).humanos); break;
      case 'salir':
        mesa.asientos[yo] = { uid: null, apodo: mesa.asientos[yo].apodo + ' (IA)', ia: true };
        m.setHumanos(cfgDe(mesa).humanos);
        tx.update(mesaRef(id), { uids: admin.firestore.FieldValue.arrayRemove(auth.uid) });
        if (!mesa.asientos.some(a => a && a.uid)) { tx.update(mesaRef(id), { estado: 'abandonada', asientos: mesa.asientos }); tx.delete(manoRef(id, auth.uid)); return { ok: true }; }
        tx.delete(manoRef(id, auth.uid));
        break;
      default: falla('Acción desconocida.', 'invalid-argument');
    }
    if (err) falla(err);
    m.correrIA();
    guardar(tx, id, mesa, m, strikes, now);
    return { ok: true };
  });
}

async function salirEspera(auth, d) {
  const id = String(d.mesa || '');
  return db.runTransaction(async tx => {
    const s = await tx.get(mesaRef(id)); if (!s.exists) return { ok: true };
    const mesa = s.data();
    if (mesa.estado !== 'espera') return accionSalirEnJuego();
    const yo = mesa.asientos.findIndex(a => a && a.uid === auth.uid); if (yo < 0) return { ok: true };
    mesa.asientos[yo] = null;
    const quedan = mesa.asientos.filter(a => a && a.uid);
    const upd = { asientos: mesa.asientos, uids: admin.firestore.FieldValue.arrayRemove(auth.uid), t: Date.now() };
    if (!quedan.length) upd.estado = 'cancelada';
    else if (mesa.creador === auth.uid) { upd.creador = quedan[0].uid; upd.creadorApodo = quedan[0].apodo; }
    tx.update(mesaRef(id), upd);
    return { ok: true };
  });
  function accionSalirEnJuego() { return { enJuego: true }; }
}

exports.truco = onCall({ cors: [/informatica\.uy$/, /localhost(:\d+)?$/, /127\.0\.0\.1(:\d+)?$/] }, async req => {
  const auth = req.auth; if (!auth) falla('Tenés que entrar para jugar online.', 'unauthenticated');
  const d = req.data || {};
  switch (d.op) {
    case 'crear': return crearMesa(auth, d);
    case 'sentarse': return sentarse(auth, d);
    case 'equipo': return cambiarEquipo(auth, d);
    case 'empezar': return empezar(auth, d);
    case 'salir': {
      const r = await salirEspera(auth, d);
      if (r.enJuego) return accion(auth, d);
      return r;
    }
    default: return accion(auth, d);
  }
});
