// Servidor del truco online de informatica.uy
// Una sola función ("truco") que recibe todas las jugadas. El servidor reparte, guarda las cartas
// en secreto y juega por la IA. Cada jugador solo puede leer sus propias cartas.
'use strict';
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const crypto = require('crypto');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const { crearMotor } = require('./motor');

admin.initializeApp();
const db = admin.firestore();
try { db.settings({ ignoreUndefinedProperties: true }); } catch (e) { }
setGlobalOptions({ region: 'southamerica-east1', maxInstances: 10, memory: '256MiB' });

const ESPERA_MS = 3 * 60 * 1000;   // la mesa espera 3 minutos
const ESPERA_SOCIO_MS = 10 * 60 * 1000;   // mesas privadas de un socio: 10 minutos
const MP_TOKEN = defineSecret('MP_TOKEN');   // Access Token de Mercado Pago (se guarda en el servidor, nunca en la web)
const DIA = 24 * 60 * 60 * 1000;
// ---------- Tienda: nada de esto da porotos ni ventajas en el juego ----------
const PRODUCTOS = {
  pano_azul: { t: 'Paño azul', p: 60, da: ['pano_azul'] },
  pano_bordo: { t: 'Paño bordó', p: 60, da: ['pano_bordo'] },
  pano_negro: { t: 'Paño negro', p: 60, da: ['pano_negro'] },
  pano_madera: { t: 'Mesa de madera', p: 60, da: ['pano_madera'] },
  pack_panos: { t: 'Los 4 paños', p: 150, da: ['pano_azul', 'pano_bordo', 'pano_negro', 'pano_madera'] },
  pano_navidad: { t: 'Paño navideño', p: 60, da: ['pano_navidad'] },
  dorso_navidad: { t: 'Dorso navideño', p: 60, da: ['dorso_navidad'] },
  marco_navidad: { t: 'Marco navideño', p: 80, da: ['marco_navidad'] },
  pack_navidad: { t: 'Diseño navideño completo', p: 150, da: ['pano_navidad', 'dorso_navidad', 'marco_navidad'] },
  dorso_rl: { t: 'Dorso informatica.uy', p: 60, da: ['dorso_rl'] },
  dorso_celeste: { t: 'Dorso celeste', p: 60, da: ['dorso_celeste'] },
  dorso_bordo: { t: 'Dorso bordó', p: 60, da: ['dorso_bordo'] },
  dorso_mate: { t: 'Dorso mate', p: 60, da: ['dorso_mate'] },
  marco_oro: { t: 'Marco dorado', p: 80, da: ['marco_oro'] },
  marco_plata: { t: 'Marco plateado', p: 80, da: ['marco_plata'] },
  marco_mate: { t: 'Marco matero', p: 80, da: ['marco_mate'] },
  stickers: { t: 'Stickers del truco', p: 80, da: ['stickers'] },
  avatar_foto: { t: 'Foto de perfil propia', p: 80, da: ['avatar_foto'] },
  socio: { t: 'Socio del truco (30 días)', p: 99, socio: 30 }
};
const TODO_COSM = [...new Set(Object.values(PRODUCTOS).flatMap(p => p.da || []))];   // todos los cosméticos (para los administradores)
const jugRef = uid => db.collection('truco_jugadores').doc(uid);
// ---------- Porotos ----------
// Son los tantos del partido: una mesa a 24 se juega por 24. Cada día que entrás te dan 100 (se acumulan).
// No se compran ni se venden: solo se ganan jugando, con el diario, el anticipo o si te los da el administrador.
const DIARIO = 100;
// Juego responsable: cada uno puede pausar sus mesas con porotos (1, 7 o 30 días). No se puede acortar.
const enPausa = j => !!(j && j.pausaHasta && j.pausaHasta > Date.now());
const fechaUY = t => new Date(t).toLocaleDateString('es-UY', { timeZone: 'America/Montevideo', day: 'numeric', month: 'numeric', year: 'numeric' });
const msgPausa = j => `Pediste una pausa de las mesas con porotos hasta el ${fechaUY(j.pausaHasta)}. Mientras tanto podés jugar sin porotos.`;
const ADMIN_APODOS = ['ruben2026', 'nati2026'];   // apodos (sin tildes, en minúscula) que pueden usar el panel de administrador
const normApodo = a => String(a || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const esAdmin = auth => !!auth && !(auth.token.firebase && auth.token.firebase.sign_in_provider === 'anonymous') && ADMIN_APODOS.some(a => (auth.token.email || '') === a + '@jugadores.informatica.uy');
const diaUY = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' }).format(new Date(ms));
const logRef = () => db.collection('truco_admin_log').doc();
const compraRef = id => db.collection('truco_compras').doc(id);
const ADMIN_HASTA = Date.UTC(2100, 0, 1);   // los administradores son socios "para siempre"
const esSocio = j => !!(j && j.socioHasta && j.socioHasta > Date.now());
async function extrasDe(uid) {
  const s = await jugRef(uid).get(); const j = s.exists ? s.data() : {};
  const marco = j.equipado && j.equipado.marco;
  const tiene = k => esSocio(j) || (j.cosmeticos || []).includes(k);
  return { marco: marco && tiene(marco) ? marco : null, socio: esSocio(j) };
}
const TURNO_MS = 30 * 1000;        // tiempo para jugar: si se pasa, pierde la mano (se va al mazo o no quiere)
const ENTRE_MS = 6 * 1000;         // pausa entre manos
const IA_NOMBRES = ['Jorgito G', 'Vampiro Enano', 'Zapan', 'Mosquita'];
// Solo se usan si no alcanzan los de arriba (en 3 vs 3 puede haber 5 IA)
const IA_SUPLENTES = ['Pocho', 'Tito', 'Beto', 'Nacho', 'Coco', 'Lalo', 'Pepe', 'Chola', 'Mirta', 'Tota', 'Cacho', 'Nené'];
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

// Al empezar, cada uno con apodo en una mesa con porotos pone lo que se juega (el ganador recupera el doble).
// Necesita leer los saldos antes de escribir nada en la transacción.
async function reservarPorotos(tx, mesa) {
  if (!mesa.apuesta) return;
  const t = mesa.cfg.target, quienes = mesa.asientos.map((a, i) => a && a.uid && a.reg ? i : -1).filter(i => i >= 0);
  const snaps = await Promise.all(quienes.map(i => tx.get(jugRef(mesa.asientos[i].uid))));
  quienes.forEach((i, k) => { const jj = snaps[k].exists ? snaps[k].data() : {}; mesa.asientos[i].apuesta = (jj.porotos || 0) >= t && !enPausa(jj); });
  quienes.forEach(i => { if (mesa.asientos[i].apuesta) tx.set(jugRef(mesa.asientos[i].uid), { porotos: admin.firestore.FieldValue.increment(-t) }, { merge: true }); });
}
// Al terminar: porotos y estadísticas de los que tienen apodo.
function liquidar(tx, mesa, ganador) {
  const t = mesa.cfg.target, inc = admin.firestore.FieldValue.increment, mk = 'm' + mesa.cfg.n / 2;
  mesa.asientos.forEach((a, i) => {
    if (!a || !a.uid || !a.reg) return;
    const gano = i % 2 === ganador;
    const st = { jugados: inc(1), [gano ? 'ganados' : 'perdidos']: inc(1), [mk + 'j']: inc(1) };
    if (gano) st[mk + 'g'] = inc(1);
    const upd = { stats: st };
    if (a.apuesta) { if (gano) { upd.porotos = inc(2 * t); st.porotosGanados = inc(t); upd.racha = 0; } else { st.porotosPerdidos = inc(t); upd.racha = inc(1); } }
    tx.set(jugRef(a.uid), upd, { merge: true });
  });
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
  if (m.E.over && mesa.estado !== 'fin') { upd.resultado = { ganador: m.E.ganador, score: m.E.score, fin: now }; liquidar(tx, mesa, m.E.ganador); }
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
  const ex = esAnonimo(auth) ? { marco: null, socio: false } : await extrasDe(auth.uid);
  const apuesta = d.apuesta === true && !esAnonimo(auth);
  if (d.apuesta === true && esAnonimo(auth)) falla('Las mesas con porotos son para jugadores con apodo. Entrá con tu apodo o creá una mesa sin porotos.');
  if (apuesta) { const j = (await jugRef(auth.uid).get()).data() || {}; if (enPausa(j)) falla(msgPausa(j)); if ((j.porotos || 0) < cfg.target) falla(`Para una mesa a ${cfg.target} necesitás ${cfg.target} porotos y tenés ${j.porotos || 0}. Elegí menos puntos, pedí el anticipo o jugá sin porotos.`); }
  asientos[equipo] = { uid: auth.uid, apodo, reg: !esAnonimo(auth), ...ex };
  await mesaRef(id).set({
    codigo: id, estado: 'espera', publica, creador: auth.uid, creadorApodo: apodo, creada: now, empieza: now + (!publica && ex.socio ? ESPERA_SOCIO_MS : ESPERA_MS),
    cfg, apuesta, asientos, uids: [auth.uid], apodos: { [auth.uid]: apodo }, pub: null, ev: [], seq: 0, limite: null, t: now,
    actualizado: admin.firestore.FieldValue.serverTimestamp()
  });
  return { mesa: id };
}

async function sentarse(auth, d) {
  const id = String(d.mesa || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!id) falla('Falta el código de la mesa.', 'invalid-argument');
  const apodo = await apodoDe(auth);
  const ex = esAnonimo(auth) ? { marco: null, socio: false } : await extrasDe(auth.uid);
  return db.runTransaction(async tx => {
    const s = await tx.get(mesaRef(id));
    if (!s.exists) falla('Esa mesa no existe.', 'not-found');
    const mesa = s.data();
    const ya = mesa.asientos.findIndex(a => a && a.uid === auth.uid);
    if (ya >= 0) return { mesa: id, asiento: ya };
    if (mesa.estado !== 'espera') falla('La mesa ya empezó.');
    if (mesa.apuesta) {
      if (esAnonimo(auth)) falla('Esta mesa es con porotos: entrá con tu apodo para jugarla.');
      const js = await tx.get(jugRef(auth.uid)); const jd = js.exists ? js.data() : {}; if (enPausa(jd)) falla(msgPausa(jd)); const pj = jd.porotos || 0;
      if (pj < mesa.cfg.target) falla(`Esta mesa se juega por ${mesa.cfg.target} porotos y tenés ${pj}. Pedí el anticipo o buscá una mesa a menos puntos.`);
    }
    const libres = mesa.asientos.map((a, i) => a ? -1 : i).filter(i => i >= 0);
    if (!libres.length) falla('La mesa está completa.');
    const pref = d.equipo === 0 || d.equipo === 1 ? libres.filter(i => i % 2 === d.equipo) : [];
    const asiento = (pref.length ? pref : libres)[0];
    mesa.asientos[asiento] = { uid: auth.uid, apodo, reg: !esAnonimo(auth), ...ex };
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
    const mezcla = l => l.slice().sort(() => Math.random() - .5);
    const nombres = [...mezcla(IA_NOMBRES), ...mezcla(IA_SUPLENTES)];
    let k = 0;
    mesa.asientos = mesa.asientos.map(a => a || { uid: null, apodo: nombres[k++] + ' (IA)', ia: true });
    await reservarPorotos(tx, mesa);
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
      mesa.asientos = mesa.asientos.map(a => a && a.uid ? { uid: a.uid, apodo: a.apodo, reg: !!a.reg, marco: a.marco || null, socio: !!a.socio } : a);
      await reservarPorotos(tx, mesa);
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
        m.vencer(a);
        // después de 3 veces seguidas sin jugar, la IA ocupa su lugar para no arruinarle el partido a los demás
        if (strikes[a] >= 3 && mesa.asientos[a]) { mesa.asientos[a].auto = true; m.setHumanos(cfgDe(mesa).humanos); }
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

// ---------- Tienda: comprar, acreditar, equipar ----------
async function mp(path, opts = {}) {
  const r = await fetch('https://api.mercadopago.com' + path, {
    ...opts, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + MP_TOKEN.value(), ...(opts.headers || {}) }
  });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
  if (!r.ok) { console.error('Mercado Pago', r.status, txt.slice(0, 500)); throw new Error('mp ' + r.status); }
  return j;
}
async function comprar(auth, d) {
  if (esAnonimo(auth)) falla('Para comprar tenés que entrar con tu apodo y clave, así lo que comprás queda guardado en tu jugador.');
  const prod = PRODUCTOS[d.producto]; if (!prod) falla('Ese producto no existe.', 'invalid-argument');
  const j = (await jugRef(auth.uid).get()).data() || {};
  if (prod.da && !prod.socio && prod.da.every(k => (j.cosmeticos || []).includes(k))) falla('Eso ya lo tenés.');
  const apodo = await apodoDe(auth), now = Date.now();
  const id = now.toString(36) + crypto.randomBytes(6).toString('hex');
  await compraRef(id).set({ uid: auth.uid, apodo, producto: d.producto, titulo: prod.t, monto: prod.p, estado: 'creada', creada: now });
  let order;
  try {
    order = await mp('/v1/orders', {
      method: 'POST', headers: { 'X-Idempotency-Key': id },
      body: JSON.stringify({
        type: 'online', processing_mode: 'manual', capture_mode: 'automatic_async',
        total_amount: String(prod.p), external_reference: id, description: prod.t,
        items: [{ title: prod.t, quantity: 1, unit_price: String(prod.p), external_code: d.producto }],
        config: { online: {
          success_url: 'https://informatica.uy/truco/?compra=ok', failure_url: 'https://informatica.uy/truco/?compra=error',
          pending_url: 'https://informatica.uy/truco/?compra=pendiente', auto_return: 'approved' } }
      })
    });
  } catch (e) { await compraRef(id).update({ estado: 'error' }); falla('Mercado Pago no respondió. Probá de nuevo en un rato.', 'unavailable'); }
  await compraRef(id).update({ mpOrder: order.id || null });
  if (!order.checkout_url) falla('Mercado Pago no devolvió el enlace de pago.', 'unavailable');
  return { url: order.checkout_url };
}
// Le pregunta a Mercado Pago por la order y, si está pagada, le acredita la compra al jugador (una sola vez).
async function acreditarOrder(orderId) {
  const o = await mp('/v1/orders/' + encodeURIComponent(orderId));
  const id = o && o.external_reference; if (!id) return false;
  const pagada = o.status === 'processed' && (o.status_detail === 'accredited' || !o.status_detail);
  return db.runTransaction(async tx => {
    const s = await tx.get(compraRef(id)); if (!s.exists) return false;
    const c = s.data(); if (c.estado === 'pagada') return true;
    if (!pagada) { if (['canceled', 'failed', 'expired', 'refunded'].includes(o.status)) tx.update(compraRef(id), { estado: o.status }); return false; }
    if (Number(o.total_paid_amount || o.total_amount) < c.monto) { tx.update(compraRef(id), { estado: 'monto_incorrecto' }); return false; }
    const prod = PRODUCTOS[c.producto]; const js = await tx.get(jugRef(c.uid)); const j = js.exists ? js.data() : {};
    const upd = { compras: admin.firestore.FieldValue.increment(1), actualizado: Date.now() };
    if (prod.da) upd.cosmeticos = admin.firestore.FieldValue.arrayUnion(...prod.da);
    if (prod.socio) upd.socioHasta = Math.max(Date.now(), j.socioHasta || 0) + prod.socio * DIA;
    tx.set(jugRef(c.uid), upd, { merge: true });
    const pago = o.transactions && o.transactions.payments && o.transactions.payments[0];
    tx.update(compraRef(id), { estado: 'pagada', pagada: Date.now(), mpOrder: o.id, mpPago: pago ? (pago.reference && pago.reference.id) || pago.id : null, medio: pago && pago.payment_method ? pago.payment_method.type + ' ' + pago.payment_method.id : null });
    return true;
  });
}
// Acredita una compra a partir de un pago aprobado (Mercado Pago a veces no actualiza la order, pero el pago sí llega con nuestra referencia).
async function acreditarConPago(p) {
  const id = p && p.external_reference; if (!id || !/^[a-z0-9]{6,40}$/i.test(id)) return false;
  if (p.status !== 'approved') return false;
  return db.runTransaction(async tx => {
    const s = await tx.get(compraRef(id)); if (!s.exists) return false;
    const c = s.data(); if (c.estado === 'pagada') return true;
    if (Number(p.transaction_amount) < c.monto || (p.currency_id && p.currency_id !== 'UYU')) { tx.update(compraRef(id), { estado: 'monto_incorrecto' }); return false; }
    const prod = PRODUCTOS[c.producto]; const js = await tx.get(jugRef(c.uid)); const j = js.exists ? js.data() : {};
    const upd = { compras: admin.firestore.FieldValue.increment(1), actualizado: Date.now() };
    if (prod.da) upd.cosmeticos = admin.firestore.FieldValue.arrayUnion(...prod.da);
    if (prod.socio) upd.socioHasta = Math.max(Date.now(), j.socioHasta || 0) + prod.socio * DIA;
    tx.set(jugRef(c.uid), upd, { merge: true });
    tx.update(compraRef(id), { estado: 'pagada', pagada: Date.now(), mpPago: String(p.id), medio: (p.payment_type_id || '') + ' ' + (p.payment_method_id || '') });
    return true;
  });
}
async function acreditarPago(pagoId) { return acreditarConPago(await mp('/v1/payments/' + encodeURIComponent(pagoId))); }
async function buscarPagoDeCompra(compraId) {
  const r = await mp('/v1/payments/search?external_reference=' + encodeURIComponent(compraId) + '&sort=date_created&criteria=desc&limit=10');
  for (const p of (r && r.results) || []) if (p.status === 'approved' && await acreditarConPago(p)) return true;
  return false;
}
// ---------- Socio: suscripción con débito automático (Mercado Pago Suscripciones) ----------
const SOCIO_MES = 99;
const subRef = id => db.collection('truco_suscripciones').doc(id);
async function suscribir(auth, d) {
  if (esAnonimo(auth)) falla('Para hacerte socio tenés que entrar con tu apodo.');
  const email = String(d.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) falla('Escribí el correo de tu cuenta de Mercado Pago.', 'invalid-argument');
  const j = (await jugRef(auth.uid).get()).data() || {};
  if (j.socioSub && j.socioSub.estado === 'authorized') falla('Ya tenés la suscripción de socio activa.');
  const apodo = await apodoDe(auth), now = Date.now();
  const id = 's' + now.toString(36) + crypto.randomBytes(5).toString('hex');
  await subRef(id).set({ uid: auth.uid, apodo, email, monto: SOCIO_MES, estado: 'creada', creada: now });
  let pre;
  try {
    pre = await mp('/preapproval', { method: 'POST', body: JSON.stringify({
      reason: 'Socio del truco · informatica.uy', external_reference: id, payer_email: email,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: SOCIO_MES, currency_id: 'UYU' },
      back_url: 'https://informatica.uy/truco/?compra=socio', status: 'pending' }) });
  } catch (e) { await subRef(id).update({ estado: 'error' }); falla('Mercado Pago no respondió. Revisá el correo y probá de nuevo.', 'unavailable'); }
  await subRef(id).update({ mpId: pre.id || null });
  if (!pre.init_point) falla('Mercado Pago no devolvió el enlace para suscribirte.', 'unavailable');
  return { url: pre.init_point };
}
// Pregunta a Mercado Pago cómo está la suscripción y actualiza al jugador. Se puede llamar muchas veces sin duplicar nada.
async function actualizarSub(preId, cobroFecha) {
  const p = await mp('/preapproval/' + encodeURIComponent(preId));
  const id = p && p.external_reference; if (!id) return false;
  return db.runTransaction(async tx => {
    const s = await tx.get(subRef(id)); if (!s.exists) return false;
    const sub = s.data(); const js = await tx.get(jugRef(sub.uid)); const j = js.exists ? js.data() : {};
    const upd = { socioSub: { id, mpId: p.id, estado: p.status } };
    // Cada cobro aprobado da 32 días (el mes más unos días de margen por si el débito se atrasa).
    const ult = cobroFecha || (p.summarized && p.summarized.last_charged_date);
    if (p.status === 'authorized' || cobroFecha) {
      const t = ult ? Date.parse(ult) : NaN;
      if (!isNaN(t)) { const hasta = t + 32 * DIA; if (hasta > (j.socioHasta || 0)) upd.socioHasta = hasta; }
    }
    tx.set(jugRef(sub.uid), upd, { merge: true });
    tx.update(subRef(id), { estado: p.status, mpId: p.id, actualizado: Date.now(), ...(ult ? { ultimoCobro: ult } : {}) });
    return true;
  });
}
async function cobroSub(apId) {
  const a = await mp('/authorized_payments/' + encodeURIComponent(apId));
  if (!a || !a.preapproval_id) return;
  const ok = a.status === 'processed' || (a.payment && a.payment.status === 'approved');
  await actualizarSub(a.preapproval_id, ok ? (a.date_created || a.debit_date || new Date().toISOString()) : null);
}
async function cancelarSocio(auth) {
  const j = (await jugRef(auth.uid).get()).data() || {};
  if (!j.socioSub || !j.socioSub.mpId) falla('No tenés una suscripción de socio.');
  try { await mp('/preapproval/' + encodeURIComponent(j.socioSub.mpId), { method: 'PUT', body: JSON.stringify({ status: 'cancelled' }) }); }
  catch (e) { falla('Mercado Pago no respondió. Probá de nuevo o cancelala desde tu cuenta de Mercado Pago.', 'unavailable'); }
  await actualizarSub(j.socioSub.mpId);
  return { ok: true, hasta: j.socioHasta || 0 };
}

// Por si el aviso de Mercado Pago se demora: revisa las compras sin confirmar del jugador.
async function revisarCompras(auth) {
  const j = (await jugRef(auth.uid).get()).data() || {};
  if (j.socioSub && j.socioSub.mpId) { try { await actualizarSub(j.socioSub.mpId); } catch (e) { console.error(e); } }
  else {
    const qs = await db.collection('truco_suscripciones').where('uid', '==', auth.uid).where('estado', '==', 'creada').limit(5).get();
    for (const d of qs.docs) { const s = d.data(); if (s.mpId) { try { await actualizarSub(s.mpId); } catch (e) { console.error(e); } } }
  }
  const q = await db.collection('truco_compras').where('uid', '==', auth.uid).where('estado', '==', 'creada').limit(10).get();
  let nuevas = 0;
  for (const d of q.docs) {
    const c = d.data();
    let ok = false;
    if (c.mpOrder) { try { ok = await acreditarOrder(c.mpOrder); } catch (e) { console.error(e); } }
    if (!ok) { try { ok = await buscarPagoDeCompra(d.id); } catch (e) { console.error(e); } }
    if (ok) nuevas++;
    if (Date.now() - c.creada > 2 * DIA) await d.ref.update({ estado: 'vencida' }).catch(() => { });
  }
  return { nuevas };
}
async function equipar(auth, d) {
  if (esAnonimo(auth)) falla('Entrá con tu apodo para usar lo que compraste.');
  const k = d.marco || null;
  if (k) { const s = await jugRef(auth.uid).get(); const j = s.exists ? s.data() : {}; if (!esSocio(j) && !(j.cosmeticos || []).includes(k)) falla('Ese marco no lo tenés.'); }
  await jugRef(auth.uid).set({ equipado: { marco: k } }, { merge: true });
  return { ok: true };
}

// ---------- Porotos del día, anticipo y panel del administrador ----------
async function diario(auth) {
  if (esAnonimo(auth)) return { anon: true };
  const apodo = await apodoDe(auth), hoy = diaUY(Date.now());
  return db.runTransaction(async tx => {
    const s = await tx.get(jugRef(auth.uid)); const j = s.exists ? s.data() : {};
    const base = { apodo, apodoN: normApodo(apodo) };
    // Los administradores tienen todo lo de la tienda y el Socio, sin pagar y sin vencimiento.
    if (esAdmin(auth)) { base.socioHasta = ADMIN_HASTA; base.cosmeticos = TODO_COSM; }
    if (j.dia === hoy) { tx.set(jugRef(auth.uid), base, { merge: true }); return { porotos: j.porotos || 0, anticipo: !!j.anticipo, sumados: 0, admin: esAdmin(auth) }; }
    const sumados = j.anticipo ? 0 : DIARIO, porotos = (j.porotos || 0) + sumados;
    tx.set(jugRef(auth.uid), { ...base, porotos, anticipo: false, dia: hoy }, { merge: true });
    return { porotos, anticipo: false, sumados, usasteAnticipo: !!j.anticipo, admin: esAdmin(auth) };
  });
}
async function anticipo(auth) {
  if (esAnonimo(auth)) falla('Los porotos son para jugadores con apodo.');
  return db.runTransaction(async tx => {
    const s = await tx.get(jugRef(auth.uid)); const j = s.exists ? s.data() : {};
    if (j.anticipo) falla('Ya pediste el anticipo: mañana no vas a recibir los 100 del día. Pasado mañana podés pedir otro.');
    tx.set(jugRef(auth.uid), { porotos: (j.porotos || 0) + DIARIO, anticipo: true }, { merge: true });
    return { porotos: (j.porotos || 0) + DIARIO };
  });
}
async function pausa(auth, d) {
  if (esAnonimo(auth)) falla('Los porotos son para jugadores con apodo.');
  const dias = Math.trunc(Number(d.dias)); if (![1, 7, 30].includes(dias)) falla('Elegí 1, 7 o 30 días.', 'invalid-argument');
  return db.runTransaction(async tx => {
    const s = await tx.get(jugRef(auth.uid)); const j = s.exists ? s.data() : {};
    const hasta = Math.max(j.pausaHasta || 0, Date.now() + dias * DIA);
    tx.set(jugRef(auth.uid), { pausaHasta: hasta }, { merge: true });
    return { hasta };
  });
}
async function uidDeApodo(apodo) {
  const id = normApodo(apodo); if (!id) falla('Escribí un apodo.', 'invalid-argument');
  try { return { uid: (await admin.auth().getUserByEmail(id + '@jugadores.informatica.uy')).uid, id }; }
  catch (e) { falla('No hay ningún jugador con ese apodo.', 'not-found'); }
}
async function adminOp(auth, d) {
  if (!esAdmin(auth)) falla('Solo el administrador puede hacer esto.', 'permission-denied');
  const sub = String(d.sub || ''), now = Date.now(), quien = await apodoDe(auth);
  const log = (accion, extra) => logRef().set({ quien, accion, ...extra, t: now });
  if (sub === 'buscar') {
    const { uid, id } = await uidDeApodo(d.apodo);
    const [js, ps, cs] = await Promise.all([jugRef(uid).get(), db.collection('jugadores').doc(uid).get(), db.collection('truco_compras').where('uid', '==', uid).limit(30).get()]);
    const compras = cs.docs.map(x => x.data()).filter(c => c.estado === 'pagada').sort((a, b) => b.pagada - a.pagada).map(c => ({ titulo: c.titulo, monto: c.monto, pagada: c.pagada }));
    return { uid, apodo: (ps.exists && ps.data().apodo) || id, j: js.exists ? js.data() : {}, compras };
  }
  const uid = String(d.uid || ''); if (!uid && !['ventas', 'log', 'avatares'].includes(sub)) falla('Falta el jugador.', 'invalid-argument');
  if (sub === 'porotos') {
    const n = Math.trunc(Number(d.cantidad)); if (!n || Math.abs(n) > 100000) falla('Cantidad inválida.', 'invalid-argument');
    const motivo = String(d.motivo || '').slice(0, 120);
    const r = await db.runTransaction(async tx => { const s = await tx.get(jugRef(uid)); const p = Math.max(0, (s.exists ? s.data().porotos || 0 : 0) + n); tx.set(jugRef(uid), { porotos: p }, { merge: true }); return p; });
    await log('porotos', { uid, cantidad: n, motivo, queda: r });
    return { porotos: r };
  }
  if (sub === 'stats') {
    const ok = ['jugados', 'ganados', 'perdidos', 'porotosGanados', 'porotosPerdidos', 'm1j', 'm1g', 'm2j', 'm2g', 'm3j', 'm3g'], st = {};
    for (const k of ok) if (d.stats && d.stats[k] !== undefined) { const v = Math.trunc(Number(d.stats[k])); if (!(v >= 0)) falla('Los números tienen que ser 0 o más.', 'invalid-argument'); st[k] = v; }
    await jugRef(uid).set({ stats: st }, { merge: true });
    await log('estadisticas', { uid, stats: st, motivo: String(d.motivo || '').slice(0, 120) });
    return { ok: true };
  }
  if (sub === 'regalar') {
    const upd = {};
    if (d.producto) { const p = PRODUCTOS[d.producto]; if (!p || !p.da) falla('Ese cosmético no existe.', 'invalid-argument'); upd.cosmeticos = admin.firestore.FieldValue.arrayUnion(...p.da); }
    if (d.dias) { const n = Math.trunc(Number(d.dias)); if (!(n > 0 && n <= 366)) falla('Días inválidos.', 'invalid-argument'); const j = (await jugRef(uid).get()).data() || {}; upd.socioHasta = Math.max(now, j.socioHasta || 0) + n * DIA; }
    if (!Object.keys(upd).length) falla('Elegí qué regalar.', 'invalid-argument');
    await jugRef(uid).set(upd, { merge: true });
    await log('regalo', { uid, producto: d.producto || null, dias: d.dias || null, motivo: String(d.motivo || '').slice(0, 120) });
    return { ok: true };
  }
  if (sub === 'ventas') {
    const q = await db.collection('truco_compras').where('estado', '==', 'pagada').limit(300).get();
    const v = q.docs.map(x => x.data()).sort((a, b) => b.pagada - a.pagada);
    const porMes = {}; for (const c of v) { const m = diaUY(c.pagada).slice(0, 7); porMes[m] = (porMes[m] || 0) + c.monto; }
    return { ventas: v.slice(0, 60).map(c => ({ apodo: c.apodo, titulo: c.titulo, monto: c.monto, pagada: c.pagada, mpPago: c.mpPago || null })), porMes };
  }
  if (sub === 'avatares') {
    const q = await db.collection('truco_fotos_pendientes').limit(30).get();
    return { pendientes: q.docs.map(x => ({ uid: x.id, apodo: x.data().apodo || '', foto: x.data().foto })) };
  }
  if (sub === 'avatarOk') {
    const p = await pendRef(uid).get();
    if (d.ok && p.exists) await avRef(uid).set({ foto: p.data().foto, t: now }, { merge: true });
    await pendRef(uid).delete().catch(() => { });
    await jugRef(uid).set({ fotoAviso: d.ok ? 'aprobada' : 'rechazada' }, { merge: true });
    await log(d.ok ? 'foto aprobada' : 'foto rechazada', { uid });
    return { ok: true };
  }
  if (sub === 'log') {
    const q = await db.collection('truco_admin_log').orderBy('t', 'desc').limit(40).get();
    return { log: q.docs.map(x => x.data()) };
  }
  falla('Acción desconocida.', 'invalid-argument');
}

// ---------- Imagen de perfil: íconos gratis o foto propia (de pago; gratis para socios y administradores) ----------
const ICONOS = ['🧉', '🐴', '🐂', '🌵', '⚽', '🎸', '🦉', '🐕', '🐓', '🌞', '🃏', '🍖', '🚜', '🎩', '🐟', '⛵', '🦜', '🐢', '🍷', '🎲'];
const avRef = uid => db.collection('truco_avatares').doc(uid);
const pendRef = uid => db.collection('truco_fotos_pendientes').doc(uid);
async function avatar(auth, d) {
  if (d.icono !== undefined) {
    if (!ICONOS.includes(d.icono)) falla('Ese ícono no está disponible.', 'invalid-argument');
    await avRef(auth.uid).set({ icono: d.icono, t: Date.now() }, { merge: true });
    return { ok: true };
  }
  if (d.quitarFoto) { await avRef(auth.uid).set({ foto: admin.firestore.FieldValue.delete() }, { merge: true }); await pendRef(auth.uid).delete().catch(() => { }); return { ok: true }; }
  if (esAnonimo(auth)) falla('Para subir una foto tenés que entrar con tu apodo.');
  const img = String(d.foto || '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 45000) falla('La foto no es válida o es muy grande.', 'invalid-argument');
  const j = (await jugRef(auth.uid).get()).data() || {};
  if (!esAdmin(auth) && !esSocio(j) && !(j.cosmeticos || []).includes('avatar_foto')) falla('Subir una foto propia se compra en la tienda.');
  // La foto queda guardada aparte, donde nadie la ve, hasta que un administrador la aprueba.
  if (esAdmin(auth)) { await avRef(auth.uid).set({ foto: img, t: Date.now() }, { merge: true }); return { estado: 'aprobada' }; }
  await pendRef(auth.uid).set({ foto: img, apodo: await apodoDe(auth), t: Date.now() });
  return { estado: 'pendiente' };
}

// Aviso automático de Mercado Pago cuando cambia una order (se configura en el panel de Mercado Pago).
exports.mpAviso = onRequest({ secrets: [MP_TOKEN], cors: false }, async (req, res) => {
  try {
    const id = (req.query && (req.query['data.id'] || req.query.id)) || (req.body && req.body.data && req.body.data.id);
    const tipo = (req.query && (req.query.type || req.query.topic)) || (req.body && (req.body.type || req.body.topic));
    if (id && tipo === 'subscription_preapproval') await actualizarSub(String(id));
    else if (id && tipo === 'subscription_authorized_payment') await cobroSub(String(id));
    else if (id && (tipo === 'payment' || tipo === 'payment.created' || tipo === 'payment.updated')) await acreditarPago(String(id));
    else if (id && (!tipo || tipo === 'order')) { const ok = await acreditarOrder(String(id)); if (!ok) { const o = await mp('/v1/orders/' + encodeURIComponent(String(id))).catch(() => null); if (o && o.external_reference) await buscarPagoDeCompra(o.external_reference); } }
  } catch (e) { console.error('mpAviso', e); }
  res.status(200).send('ok');
});

exports.truco = onCall({ cors: [/informatica\.uy$/, /localhost(:\d+)?$/, /127\.0\.0\.1(:\d+)?$/], secrets: [MP_TOKEN] }, async req => {
  const auth = req.auth; if (!auth) falla('Tenés que entrar para jugar online.', 'unauthenticated');
  const d = req.data || {};
  switch (d.op) {
    case 'crear': return crearMesa(auth, d);
    case 'sentarse': return sentarse(auth, d);
    case 'equipo': return cambiarEquipo(auth, d);
    case 'empezar': return empezar(auth, d);
    case 'comprar': return comprar(auth, d);
    case 'diario': return diario(auth);
    case 'suscribir': return suscribir(auth, d);
    case 'cancelarSocio': return cancelarSocio(auth);
    case 'avatar': return avatar(auth, d);
    case 'anticipo': return anticipo(auth);
    case 'pausa': return pausa(auth, d);
    case 'admin': return adminOp(auth, d);
    case 'revisarCompras': return revisarCompras(auth);
    case 'equipar': return equipar(auth, d);
    case 'salir': {
      const r = await salirEspera(auth, d);
      if (r.enJuego) return accion(auth, d);
      return r;
    }
    default: return accion(auth, d);
  }
});
