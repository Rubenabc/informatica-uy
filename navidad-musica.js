/* NAVIDAD 2026 — botón de música navideña (temporal: en enero borrar este archivo y la última línea de menu-compartir.js)
   «Noche de paz» (Franz Gruber, 1818, dominio público), tocada por el navegador con sonido de cajita musical. */
(function(){
  if(window.__navidadMusica) return; window.__navidadMusica = true;
  // melodía: [nota, duración en corcheas]; bajo: acorde de cada compás de 6/8
  const N = {C4:261.63,D4:293.66,E4:329.63,F4:349.23,G4:392,A4:440,B4:493.88,C5:523.25,D5:587.33,E5:659.25,F5:698.46};
  const M = [["G4",1.5],["A4",.5],["G4",1],["E4",3], ["G4",1.5],["A4",.5],["G4",1],["E4",3],
    ["D5",2],["D5",1],["B4",3], ["C5",2],["C5",1],["G4",3],
    ["A4",2],["A4",1],["C5",1.5],["B4",.5],["A4",1], ["G4",1.5],["A4",.5],["G4",1],["E4",3],
    ["A4",2],["A4",1],["C5",1.5],["B4",.5],["A4",1], ["G4",1.5],["A4",.5],["G4",1],["E4",3],
    ["D5",2],["D5",1],["F5",1.5],["D5",.5],["B4",1], ["C5",3],["E5",3],
    ["C5",1.5],["G4",.5],["E4",1],["G4",1.5],["F4",.5],["D4",1], ["C4",6]];
  const BAJO = [130.81,130.81,98,130.81,174.61,130.81,174.61,130.81,98,130.81,130.81,130.81]; // C C G C F C F C G C C C
  const CORCHEA = .55, PAUSA = 3;   // duración de cada unidad (negra) en segundos
  let ctx = null, vol = null, activa = false, timer = null;
  const leer = () => { try{ return localStorage.getItem("musicaNavidad") === "1"; }catch(e){ return false; } };
  const guardar = v => { try{ localStorage.setItem("musicaNavidad", v ? "1" : "0"); }catch(e){} };

  function nota(f, t, dur, fuerza){
    [[1,1],[2,.25],[4,.08]].forEach(([k, a]) => {            // fundamental + armónicos: suena a campanita
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f * k;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * fuerza, t + .008);
      g.gain.exponentialRampToValueAtTime(.0001, t + Math.max(.9, dur * 1.6));
      o.connect(g).connect(vol); o.start(t); o.stop(t + Math.max(1, dur * 1.7));
    });
  }
  function vuelta(){
    if(!activa) return;
    if(ctx.state !== "running"){ timer = setTimeout(vuelta, 1000); return; }   // pestaña oculta: espera
    let t = ctx.currentTime + .1, enCompas = 0, compas = 0;
    for(const [n, d] of M){
      if(enCompas === 0 && BAJO[compas]) nota(BAJO[compas], t, 6 * CORCHEA, .35);
      nota(N[n], t, d * CORCHEA, .6);
      t += d * CORCHEA; enCompas += d; if(enCompas >= 6){ enCompas = 0; compas++; }
    }
    timer = setTimeout(vuelta, (t - ctx.currentTime + PAUSA) * 1000);
  }
  function prender(){
    if(!ctx){ const AC = window.AudioContext || window.webkitAudioContext; if(!AC) return false; ctx = new AC(); vol = ctx.createGain(); vol.gain.value = .07; vol.connect(ctx.destination); }
    ctx.resume(); if(!activa){ activa = true; vuelta(); } return true;
  }
  function apagar(){ activa = false; clearTimeout(timer); if(ctx) ctx.suspend(); }

  const css = document.createElement("style");
  css.textContent = `.musica-nav{position:fixed;left:14px;bottom:14px;z-index:40;width:48px;height:48px;border-radius:50%;border:2px solid #F2C46D;background:#14304A;color:#fff;font-size:22px;line-height:1;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.25);display:grid;place-items:center}
  .musica-nav[aria-pressed="true"]{background:#D7263D;border-color:#fff}
  .musica-nav:focus-visible{outline:3px solid #F28C28;outline-offset:2px}
  @media print{.musica-nav{display:none}}`;
  document.head.appendChild(css);
  const b = document.createElement("button");
  b.type = "button"; b.className = "musica-nav"; b.textContent = "🎵";
  const pintar = () => { b.setAttribute("aria-pressed", activa ? "true" : "false"); b.setAttribute("aria-label", activa ? "Apagar la música navideña" : "Escuchar música navideña (Noche de paz)"); b.title = b.getAttribute("aria-label"); };
  b.addEventListener("click", () => { if(activa){ apagar(); guardar(false); } else if(prender()) guardar(true); pintar(); });
  const poner = () => { document.body.appendChild(b); pintar(); };
  document.body ? poner() : document.addEventListener("DOMContentLoaded", poner);

  // si la dejó prendida en otra página, sigue al primer toque (los navegadores no dejan sonar sin un toque)
  if(leer()){
    const seguir = ev => { if(ev.target === b) return; prender(); pintar(); quitar(); };
    const quitar = () => ["pointerdown", "keydown"].forEach(e => document.removeEventListener(e, seguir, true));
    ["pointerdown", "keydown"].forEach(e => document.addEventListener(e, seguir, true));
  }
  document.addEventListener("visibilitychange", () => { if(!ctx) return; if(document.hidden) ctx.suspend(); else if(activa) ctx.resume(); });
})();
