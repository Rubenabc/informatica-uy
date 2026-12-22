// Motor del truco para el servidor: reglas e IA, sin pantalla.
// Es el mismo motor del juego contra la IA (equipos), adaptado para que cualquier asiento sea una persona.
'use strict';
function crearMotor(estado, cfg){
  // estado: {E,F} guardado (o null para un partido nuevo)
  // cfg: {n, var, target, nivel, nombres:[...], humanos:[asientos controlados por personas]}
  const VAR={ar:cfg.var==='ar'};
const SUITS={e:{n:'Espadas',s:'🗡️',c:'#2b5fab'},b:{n:'Bastos',s:'🪵',c:'#2f7a2a'},o:{n:'Oros',s:'🪙',c:'#a87400'},c:{n:'Copas',s:'🍷',c:'#b3261e'}};
const NUMS=[1,2,3,4,5,6,7,10,11,12];
const PZ=[2,4,5,11,10],PZV={2:30,4:29,5:28,11:27,10:27},PZR={2:100,4:99,5:98,11:97,10:96};
const REST={3:14,2:13,1:12,12:11,11:10,10:9,7:8,6:7,5:6,4:5};
const TRUCO_N=['','Truco','Retruco','Vale cuatro'];
const ENV_V={envido:2,real:3};
const ev2=c=>typeof c==='number'?c:ENV_V[c];
const ENV_L={envido:'¡Envido!',real:'¡Real envido!',falta:'¡Falta envido!'};

const deck=()=>{const d=[];for(const s of 'eboc')for(const n of NUMS)d.push({s,n,id:s+n});return d};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const AR=()=>VAR.ar;
const pz=(c,m)=>{if(AR()||!c||!m||c.s!==m.s)return null;if(PZ.includes(c.n)&&c.n!==m.n)return c.n;if(c.n===12&&PZ.includes(m.n))return m.n;return null};
const mata=c=>(c.n===1&&(c.s==='e'||c.s==='b'))||(c.n===7&&(c.s==='e'||c.s==='o'));
const rank=(c,m)=>{const p=pz(c,m);if(p!==null)return PZR[p];if(c.n===1&&c.s==='e')return 90;if(c.n===1&&c.s==='b')return 89;if(c.n===7&&c.s==='e')return 88;if(c.n===7&&c.s==='o')return 87;return REST[c.n]};
const ev=c=>c.n<=7?c.n:0;
const cname=c=>`${c.n} de ${SUITS[c.s].n.toLowerCase()}`;

function tanto(h,m){
  let best=0;
  for(const c of h)best=Math.max(best,ev(c));
  for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++){const a=h[i],b=h[j];if(pz(a,m)===null&&pz(b,m)===null&&a.s===b.s)best=Math.max(best,20+ev(a)+ev(b))}
  for(const p of h){const pn=pz(p,m);if(pn===null)continue;let mx=0;for(const o of h){if(o===p)continue;const on=pz(o,m);mx=Math.max(mx,on!==null?PZV[on]%10:ev(o))}best=Math.max(best,PZV[pn]+mx)}
  return best;
}
function florInfo(h,m){
  const ps=h.filter(c=>pz(c,m)!==null),non=h.filter(c=>pz(c,m)===null);
  let has;
  if(ps.length>=2)has=true;else if(ps.length===1)has=non[0].s===non[1].s;else has=non.every(c=>c.s===non[0].s);
  if(!has)return{has:false,val:0};
  const pv=ps.map(c=>PZV[pz(c,m)]).sort((a,b)=>b-a);
  let val=pv.length?pv[0]+pv.slice(1).reduce((s,v)=>s+v%10,0):20;
  for(const c of non)val+=ev(c);
  return{has:true,val};
}
function handWinner(r,mano){
  const[a,b,c]=r;
  if(r.length===2){if(a!=='p'&&(a===b||b==='p'))return a;if(a==='p'&&b!=='p')return b;return null}
  if(r.length===3){if(a==='p'&&b==='p')return c==='p'?mano:c;return c==='p'?a:c}
  return null;
}


  const SENV={p2:1,p4:1,p5:1,p11:.9,mata:.8,tres:.45,dos:.35,ancho:.25,flor:.3,nada:0};
  const SENAS=['p2','p4','p5','p11','mata','tres','dos','ancho','flor','nada'];
  function senaDe(cards,m){
    if(florInfo(cards,m).has)return 'flor';
    let best=null,br=-1;
    for(const c of cards){const p=pz(c,m),r=rank(c,m);let k=null;
      if(p!==null)k=p===2?'p2':p===4?'p4':p===5?'p5':'p11';
      else if(mata(c))k='mata';else if(c.n===3)k='tres';else if(c.n===2)k='dos';else if(c.n===1)k='ancho';
      if(k&&r>br){br=r;best=k}}
    return best||'nada';
  }
  const pick=a=>a[Math.random()*a.length|0];
  const S={target:cfg.target,level:cfg.nivel};
  let E=estado?estado.E:null,F=estado?estado.F:null;
  let H=new Set(cfg.humanos);            // asientos que deciden personas
  const EV=[];                           // eventos públicos de esta jugada
  const evp=[];                          // eventos solo para un equipo: {team,...}
  const TEAMN=['Nosotros','Ellos'];
  const tmTeam=s=>s%2;
  const tmName=s=>cfg.nombres[s]||('Jugador '+(s+1));
  const tmOrder=from=>F.active.slice().sort((a,b)=>((a-from+E.n)%E.n)-((b-from+E.n)%E.n));
  const tmLog=t=>{E.log.unshift(t);if(E.log.length>40)E.log.pop()};
  function tmSay(s,t){tmLog(`${tmName(s)}: ${t}`);EV.push({k:'say',s,t})}
  function tmToast(t){EV.push({k:'toast',t})}
  const tmVal=()=>[1,2,3,4][F.truco];
  const tmFalta=()=>F.tipo!=='r'?6:S.target-Math.max(...E.score);
  const tmResto=w=>F.tipo!=='r'?12:S.target-E.score[w];

  function tmNew(){
    E={n:cfg.n,var:VAR.ar?'ar':'uy',score:[0,0],mano:Math.random()*cfg.n|0,over:false,ganador:null,log:[],cyc:0,pico:cfg.n===6,req:{},ultima:null,mano_n:0};
    tmStart(null);
  }
  function tmStart(perros){
    const d=shuffle(deck());let tipo='r',active=[...Array(E.n).keys()],mano=E.mano;
    if(E.pico&&Math.max(...E.score)>=S.target/2){E.pico=false;tmLog('— Un equipo llegó a la mitad: desde ahora, solo redondillas.')}
    if(E.pico){const seq=['r','p0','p1','p2'];tipo=seq[E.cyc%4];
      if(tipo!=='r'){const pairs={p0:[0,3],p1:[2,5],p2:[4,1]};active=pairs[tipo];mano=active.find(s=>tmTeam(s)===tmTeam(E.mano))}}
    F={tipo,active,mano,cards:{},orig:{},played:[{}],baza:0,res:[],truco:0,raiseBy:null,envidoDone:false,flor:{},florSung:{},florLost:{},pending:null,stash:null,ended:false,sena:{},hsena:{},show:false,florEnd:false};
    let k=0;for(const s of tmOrder(mano)){F.cards[s]=d.slice(k,k+3);k+=3;F.orig[s]=F.cards[s].slice()}
    F.muestra=d[k];
    for(const s of active){F.flor[s]=florInfo(F.orig[s],F.muestra);F.sena[s]=senaDe(F.orig[s],F.muestra)}
    F.turn=F.leader=mano;
    E.req={};E.ultima=null;E.mano_n=(E.mano_n||0)+1;
    EV.push({k:'mano'});
    tmLog(`— Nueva mano${tipo==='r'?'':' de pico a pico'}. Es mano: ${tmName(mano)}.${AR()?'':` Muestra: ${cname(F.muestra)}.`}`);
    if(perros!==null){F.pending={type:'perros',from:perros,team:tmTeam(perros),to:tmResp(1-tmTeam(perros))};tmSay(perros,'¡Echo los perros! 🐕')}
  }
  // Responde por el equipo: primero una persona de ese equipo (la más cercana al mano); si no hay, la IA.
  function tmResp(team){const o=tmOrder(F.mano).filter(s=>tmTeam(s)===team);return o.find(s=>H.has(s))??o[0]}
  const tmCanPlay=s=>!F.ended&&!E.over&&!F.pending&&F.turn===s;
  const tmHasFlor=s=>F.flor[s]&&F.flor[s].has&&!F.florLost[s];
  const tmCanEnv=s=>tmCanPlay(s)&&F.baza===0&&!F.envidoDone&&!F.played[0][s]&&!tmHasFlor(s);
  const tmEnvInTruco=s=>{const p=F.pending;return p&&p.type==='truco'&&p.to===s&&p.level===1&&F.baza===0&&!F.envidoDone&&!F.played[0][s]&&!F.stash&&!tmHasFlor(s)};
  // Regla uruguaya: si los rivales ya jugaron su última carta y es un 4 que no es pieza (la más baja de la mesa, a la vista), se juega quieto: no se puede cantar.
  const tmCuatro=s=>{if(AR())return false;const b=F.played[F.baza]||{},riv=F.active.filter(x=>tmTeam(x)!==tmTeam(s));return riv.length>0&&riv.every(x=>b[x]&&!F.cards[x].length&&b[x].n===4&&rank(b[x],F.muestra)===REST[4])};
  const tmCanTruco=s=>tmCanPlay(s)&&F.truco<3&&(F.raiseBy===null?F.truco===0:F.raiseBy===tmTeam(s))&&!tmCuatro(s);
  const tmFlorAvail=s=>!F.ended&&tmHasFlor(s)&&!F.florSung[s]&&!F.played[0][s]&&F.baza===0&&(!F.pending||F.pending.to===s)&&!(F.pending&&(F.pending.type==='flor'||F.pending.type==='perros'));
  function tmAddPts(t,n,why){
    if(E.over)return;E.score[t]+=n;tmLog(`${TEAMN[t]==='Nosotros'?'Equipo 1':'Equipo 2'} suma ${n} (${why}).`);EV.push({k:'pts',team:t,n,why});
    if(E.score[t]>=S.target){E.score[t]=S.target;E.over=true;E.ganador=t;F.ended=true;E.ultima={winner:t,pts:n,why,fin:true}}
  }
  function tmEndHand(w,pts,why){
    if(F.ended)return;F.pending=null;
    if(F.florEnd){F.florEnd=false;const fw=tmBestTeam('flor');tmAddPts(fw.team,3,`la mía es flor (${fw.txt})`);if(E.over){F.ended=true;return}}
    tmAddPts(w,pts,why);
    if(E.over)return;
    F.ended=true;E.ultima={winner:w,pts,why};
  }
  function tmBestTeam(kind){
    const ord=tmOrder(F.mano),best=[null,null];
    for(const s of ord){const v=kind==='flor'?(tmHasFlor(s)?F.flor[s].val:-1):tanto(F.orig[s],F.muestra);if(v<0)continue;const t=tmTeam(s);if(!best[t]||v>best[t].v)best[t]={v,s}}
    let team;
    if(!best[0])team=1;else if(!best[1])team=0;else if(best[0].v!==best[1].v)team=best[0].v>best[1].v?0:1;else team=ord.indexOf(best[0].s)<ord.indexOf(best[1].s)?0:1;
    // Canto en orden desde el mano: cada uno dice su número si le gana a lo dicho por el otro equipo; si no, «son buenas».
    const d={};let bb=null;for(const s of ord){const v=kind==='flor'?(tmHasFlor(s)?F.flor[s].val:-1):tanto(F.orig[s],F.muestra);if(v<0)continue;
      if(!bb){d[s]=v;bb={t:tmTeam(s),v}}else if(tmTeam(s)===bb.t)continue;else if(v>bb.v){d[s]=v;bb={t:tmTeam(s),v}}else d[s]='buenas'}
    F.dijo={kind,d};EV.push({k:'dijo',kind,d});
    const txt=[0,1].map(t=>best[t]?`${best[t].v} (${tmName(best[t].s)})`:`equipo ${t+1} sin ${kind}`).join(' · ');
    tmLog(kind==='flor'?`Flor: ${txt}`:`Tantos: ${txt}`);
    return {team,txt};
  }
  function tmAct(s,a,x){
    if(F.ended||E.over)return;
    const p=F.pending,t=tmTeam(s);
    switch(a){
      case 'play':{
        if(F.baza===0&&tmHasFlor(s)&&!F.florSung[s]){F.florLost[s]=true;tmLog(`${tmName(s)} no cantó la flor y la perdió.`)}
        const card=F.cards[s].splice(x,1)[0];F.played[F.baza][s]=card;tmLog(`${tmName(s)} juega el ${cname(card)}.`);EV.push({k:'play',s,c:card});
        const ord=tmOrder(F.leader);
        if(Object.keys(F.played[F.baza]).length>=F.active.length){tmResolveBaza();return}
        F.turn=ord[ord.indexOf(s)+1];break}
      case 'truco':{const L=F.truco+1;tmSay(s,`¡${TRUCO_N[L]}!`);F.pending={type:'truco',level:L,from:s,team:t,to:tmResp(1-t)};break}
      case 'raise':{const L=p.level+1;tmSay(s,`¡Quiero ${TRUCO_N[L].toLowerCase()}!`);F.truco=p.level;F.raiseBy=null;F.pending={type:'truco',level:L,from:s,team:t,to:tmResp(1-t)};break}
      case 'tantos':case 'envido':case 'real':case 'falta':{
        if(a==='tantos')a=x;
        tmSay(s,a===+a?`¡${a} de envido!`:ENV_L[a]);
        if(p&&p.type==='envido'){p.calls.push(a);p.from=s;p.team=t;p.to=tmResp(1-t)}
        else{if(p&&p.type==='truco')F.stash=p;F.pending={type:'envido',calls:[a],from:s,team:t,to:tmResp(1-t)}}
        break}
      case 'quiero':
        tmSay(s,p.type==='envido'&&p.calls.includes('falta')?'Quiero la falta':'¡Quiero!');
        if(p.type==='truco'){F.truco=p.level;F.raiseBy=t;F.pending=null}
        else if(p.type==='envido')tmEnv(true);
        else tmFlorResp('quiero',s);
        break;
      case 'noquiero':
        tmSay(s,p.type==='envido'&&p.calls.includes('falta')?'No quiero la falta':'No quiero');
        if(p.type==='truco'){tmEndHand(p.team,p.level,`${TRUCO_N[p.level].toLowerCase()} no querido`);return}
        if(p.type==='envido')tmEnv(false);else tmFlorResp('noquiero',s);
        break;
      case 'flor':tmCantarFlor(s);break;
      case 'mia':case 'conenvido':case 'contraflor':case 'alresto':case 'achico':tmFlorResp(a,s);break;
      case 'mazo':tmSay(s,'Me voy al mazo');tmEndHand(1-t,tmVal(),'se fueron al mazo');return;
    }
  }
  function tmResolveBaza(){
    const b=F.played[F.baza],m=F.muestra,ord=tmOrder(F.leader);
    let mx=-1;for(const s of ord)mx=Math.max(mx,rank(b[s],m));
    const win=ord.filter(s=>rank(b[s],m)===mx),teams=[...new Set(win.map(tmTeam))];
    const r=teams.length===1?teams[0]:'p';F.res.push(r);
    tmLog(r==='p'?`Baza ${F.baza+1}: parda.`:`Baza ${F.baza+1}: la gana ${tmName(win[0])}.`);
    EV.push({k:'baza',r});
    const w=handWinner(F.res,tmTeam(F.mano));
    if(w!==null){tmEndHand(w,tmVal(),F.truco?TRUCO_N[F.truco].toLowerCase():'la mano');return}
    F.baza++;F.played.push({});
    F.leader=F.turn=r==='p'?F.mano:win[0];
  }
  function tmEnv(acc){
    const p=F.pending,hasF=p.calls.includes('falta');let w,pts,why;
    if(acc){const b=tmBestTeam('tanto');w=b.team;F.show=true;pts=hasF?tmFalta():p.calls.reduce((a,c)=>a+ev2(c),0);why='envido'}
    else{const prev=p.calls.slice(0,-1);w=p.team;pts=prev.length?prev.reduce((a,c)=>a+ev2(c),0)+1:1;why='envido no querido'}
    F.envidoDone=true;F.pending=F.stash;F.stash=null;tmAddPts(w,pts,why);
  }
  function tmCantarFlor(s){
    const p=F.pending,t=tmTeam(s);
    F.florSung[s]=true;F.envidoDone=true;F.show=true;tmSay(s,'¡Flor!');
    const base=p&&p.type==='envido'?F.stash:p;F.stash=null;
    if(p&&p.type==='envido')tmLog('La flor anula el envido.');
    const rivales=F.active.filter(x=>tmTeam(x)!==t&&tmHasFlor(x)&&!F.florSung[x]);
    if(rivales.length){F.stash=base||null;F.pending={type:'flor',stage:'flor',from:s,team:t,to:rivales.find(x=>H.has(x))??rivales[0]};return}
    F.pending=base||null;tmAddPts(t,3,'flor');
  }
  function tmFlorResp(a,s){
    const p=F.pending,t=tmTeam(s);
    const fin=()=>{F.pending=F.stash;F.stash=null;for(const x of F.active)if(tmHasFlor(x))F.florSung[x]=true};
    if(p.stage==='flor'){
      if(a==='achico'){tmSay(s,'Con flor me achico');fin();tmAddPts(p.team,4,'flor')}
      else if(a==='mia'){tmSay(s,'La mía es flor');F.florEnd=true;F.show=true;fin();tmLog('Las flores se cuentan al final de la mano: la más alta suma 3.')}
      else if(a==='conenvido'){tmSay(s,'¡Con flor envido!');fin();const b=tmBestTeam('flor');tmAddPts(b.team,5,'con flor envido')}
      else if(a==='contraflor'){F.florSung[s]=true;tmSay(s,'¡Contraflor!');F.pending={type:'flor',stage:'contraflor',from:s,team:t,to:p.from}}
      else{F.florSung[s]=true;tmSay(s,'¡Contraflor al resto!');F.pending={type:'flor',stage:'alresto',from:s,team:t,to:p.from,base:3}}
    }else if(p.stage==='contraflor'){
      if(a==='quiero'){fin();const b=tmBestTeam('flor');tmAddPts(b.team,6,'contraflor')}
      else if(a==='noquiero'){fin();tmAddPts(p.team,4,'contraflor no querida')}
      else{tmSay(s,'¡Contraflor al resto!');F.pending={type:'flor',stage:'alresto',from:s,team:t,to:p.from,base:6}}
    }else{
      fin();
      if(a==='quiero'){const b=tmBestTeam('flor');tmAddPts(b.team,tmResto(b.team),'contraflor al resto')}
      else tmAddPts(p.team,p.base+1,'contraflor al resto no querida');
    }
  }
  function tmPerros(ch){
    const p=F.pending,e=p.from,et=tmTeam(e),rt=1-et,s=p.to;
    const tf=t=>F.active.some(x=>tmTeam(x)===t&&tmHasFlor(x));
    const eF=tf(et),rF=tf(rt);
    tmSay(s,ch.truco||ch.tanto?'¡Quiero!':'No quiero');
    F.pending=null;F.envidoDone=true;for(const x of F.active)F.florSung[x]=true;
    if(eF||rF||ch.tanto)F.show=true;
    if(!eF&&!rF){if(ch.tanto){const b=tmBestTeam('tanto');tmAddPts(b.team,tmFalta(),'falta envido')}else tmAddPts(et,1,'falta no querida')}
    else if(!eF&&rF)tmAddPts(rt,3,'flor');
    else if(eF&&!rF)tmAddPts(et,3,'flor');
    else{if(ch.tanto){const b=tmBestTeam('flor');tmAddPts(b.team,tmResto(b.team),'contraflor al resto')}else tmAddPts(et,3,'flor')}
    if(E.over)return;
    if(ch.truco){F.truco=1;F.raiseBy=rt;tmLog(`El equipo ${rt+1} quiso el truco.`)}else{tmEndHand(et,1,'truco no querido');return}
  }
  // ---------- IA ----------
  function tmFuerza(s){
    const m=F.muestra;let v=0;
    for(const c of F.cards[s]){const r=rank(c,m);v+=r>=96?1:r>=87?.8:r>=12?.4:r>=9?.15:0}
    for(const x of F.active){if(x===s||tmTeam(x)!==tmTeam(s))continue;const k=cfg.humanos.includes(x)?F.hsena[x]:F.sena[x];if(k)v+=(SENV[k]||0)*(F.played[F.baza]&&F.played[F.baza][x]?.4:.7)}
    const my=tmTeam(s);for(const r of F.res){if(r===my)v+=.6;else if(r!=='p')v-=.6}
    let p=Math.max(0,Math.min(1,.12+v*.22));
    const nz=S.level==='facil'?.35:S.level==='medio'?.14:.06;
    return Math.max(0,Math.min(1,p+(Math.random()-.5)*nz));
  }
  function tmPick(s){
    const m=F.muestra,h=F.cards[s],srt=h.slice().sort((a,b)=>rank(a,m)-rank(b,m)),b=F.played[F.baza];
    if(S.level==='facil')return h[Math.random()*h.length|0];
    const jugadas=Object.keys(b).map(Number);
    if(!jugadas.length){if(srt.length===3)return srt[1];return srt[srt.length-1]}
    let mx=-1,dueño=null;for(const x of jugadas){const r=rank(b[x],m);if(r>mx){mx=r;dueño=x}}
    const faltan=tmOrder(F.leader).filter(x=>!(x in b)&&x!==s);
    const rivalesFaltan=faltan.some(x=>tmTeam(x)!==tmTeam(s));
    if(tmTeam(dueño)===tmTeam(s)&&(!rivalesFaltan||mx>=87))return srt[0];
    const gana=srt.find(c=>rank(c,m)>mx);
    if(gana){if(rivalesFaltan&&S.level==='dificil'){const fuerte=srt.filter(c=>rank(c,m)>mx);return fuerte.find(c=>rank(c,m)>=87)||fuerte[fuerte.length-1]}return gana}
    return srt[0];
  }
  function tmEnvCall(s){
    const t=tanto(F.orig[s],F.muestra),lv=S.level;
    if(E.req[tmTeam(s)]==='toca'){E.req[tmTeam(s)]=null;return 'envido'}
    if(lv==='facil')return t>=28&&Math.random()<.5?'envido':null;
    if(t>=31)return Math.random()<.5?'real':'envido';
    if(t>=(lv==='dificil'?27:28))return 'envido';
    return null;
  }
  function tmEnvResp(s,p){
    const ts=F.active.filter(x=>tmTeam(x)===tmTeam(s)).map(x=>tanto(F.orig[x],F.muestra));
    const t=tanto(F.orig[s],F.muestra)+(S.level==='dificil'?Math.max(0,Math.max(...ts)-tanto(F.orig[s],F.muestra))*.5:0);
    const hasF=p.calls.includes('falta');
    if(S.level==='facil')return Math.random()<.5?'quiero':'noquiero';
    if(hasF)return t>=30?'quiero':'noquiero';
    if(t>=32&&p.calls.length<3)return 'real';
    return t>=27?'quiero':'noquiero';
  }
  // Hace una jugada de la IA si le toca a algún asiento que no es de una persona. Devuelve true si jugó.
  function tmAiAct(){
    if(!F||F.ended||E.over)return false;
    for(const s of tmOrder(F.mano)){if(!H.has(s)&&tmFlorAvail(s)&&(F.pending?F.pending.to===s:F.turn===s)){tmCantarFlor(s);return true}}
    const p=F.pending;
    if(p&&!H.has(p.to)){
      const s=p.to,lv=S.level;
      if(p.type==='perros'){const pw=tmFuerza(s),t=tanto(F.orig[s],F.muestra);tmPerros({tanto:lv==='facil'?Math.random()<.5:t>=29,truco:pw>.45});return true}
      if(p.type==='truco'){
        if(tmEnvInTruco(s)){const c=tmEnvCall(s);if(c){tmAct(s,c);return true}}
        const pw=tmFuerza(s),can=p.level<3;
        tmAct(s,can&&pw>.82?'raise':pw>(lv==='dificil'?.4:.45)?'quiero':'noquiero');return true}
      if(p.type==='envido'){tmAct(s,tmEnvResp(s,p));return true}
      if(p.type==='flor'){const v=F.flor[s].val;
        if(p.stage==='flor')tmAct(s,lv==='facil'?pick(['mia','conenvido','achico']):v>=44?'alresto':v>=40?'contraflor':v>=36?'conenvido':v>=31?'mia':'achico');
        else if(p.stage==='contraflor')tmAct(s,v>=44?'alresto':v>=37?'quiero':'noquiero');
        else tmAct(s,v>=40?'quiero':'noquiero');
        return true}
    }
    if(p)return false;
    const s=F.turn;if(H.has(s))return false;
    if(tmCanEnv(s)){const c=tmEnvCall(s);if(c){tmAct(s,c);return true}}
    if(tmCanTruco(s)){const pw=tmFuerza(s);let call=S.level==='facil'?Math.random()<.1:pw>(S.level==='dificil'?.66:.72);
      if(E.req[tmTeam(s)]==='grita'){call=true;E.req[tmTeam(s)]=null}
      if(!call&&S.level==='dificil'&&pw<.2&&F.baza<2&&Math.random()<.08)call=true;
      if(call){tmAct(s,'truco');return true}}
    const c=tmPick(s);tmAct(s,'play',F.cards[s].indexOf(c));return true;
  }
  // ---------- Opciones de cada asiento (para validar y para los botones) ----------
  function opciones(s){
    const p=F.pending,o=[];if(!F||F.ended||E.over||!F.active.includes(s))return o;
    if(p){
      if(p.to!==s)return o;
      if(p.type==='perros'){o.push('perros');return o}
      // Con flor es obligatorio cantarla: antes de contestar, solo se puede cantar la flor.
      if(tmFlorAvail(s)&&p.type!=='flor'){o.push('flor');return o}
      if(p.type==='truco'){o.push('quiero');if(p.level<3)o.push('raise');if(tmEnvInTruco(s))o.push('envido','real','tantos','falta');o.push('noquiero')}
      else if(p.type==='envido'){o.push('quiero');if(!p.calls.includes('falta'))o.push('envido','real','tantos','falta');o.push('noquiero')}
      else if(p.type==='flor'){
        if(p.stage==='flor')o.push('mia','conenvido','contraflor','alresto','achico');
        else if(p.stage==='contraflor')o.push('quiero','alresto','noquiero');
        else o.push('quiero','noquiero')}
      return o;
    }
    if(F.turn!==s)return o;
    if(tmFlorAvail(s)){o.push('flor','mazo');return o}
    o.push('play');
    if(tmCanEnv(s))o.push('envido','real','tantos','falta');
    if(tmCanTruco(s))o.push('truco');
    o.push('mazo');
    return o;
  }
  const maxTantos=()=>Math.max(3,tmFalta()-1);
  // A quién le toca decidir ahora (persona o IA)
  function actor(){
    if(!F||F.ended||E.over)return null;
    return F.pending?F.pending.to:F.turn;
  }
  // Corre la IA hasta que le toque a una persona o termine la mano.
  function correrIA(){let k=0;while(k++<80&&tmAiAct());}
  // Una persona juega. Devuelve un texto de error o null si está bien.
  function jugar(s,a,x){
    if(!F||F.ended||E.over)return 'La mano ya terminó.';
    if(a==='perros'){const p=F.pending;if(!p||p.type!=='perros'||p.to!==s)return 'No te toca responder.';tmPerros({tanto:!!(x&&x.tanto),truco:!!(x&&x.truco)});return null}
    const o=opciones(s);
    if(a==='play'){if(!o.includes('play'))return 'No es tu turno.';x=Number(x);if(!Number.isInteger(x)||x<0||x>=F.cards[s].length)return 'Carta inválida.';tmAct(s,'play',x);return null}
    if(a==='tantos'){if(!o.includes('tantos'))return 'Ahora no podés cantar envido.';x=Number(x);if(!Number.isInteger(x)||x<3||x>maxTantos())return 'Cantidad de tantos inválida.';tmAct(s,'tantos',x);return null}
    if(!o.includes(a))return 'Esa jugada no está permitida ahora.';
    tmAct(s,a);return null;
  }
  // Se le terminó el tiempo: si le cantaron algo, no quiere; si le tocaba jugar, se va al mazo (pierde la mano).
  function vencer(s){
    const p=F.pending;
    if(p&&p.to===s){
      if(p.type==='perros'){tmLog(`${tmName(s)} no respondió a tiempo.`);tmPerros({tanto:false,truco:false});return true}
      if(p.type==='flor'){tmLog(`${tmName(s)} no respondió a tiempo.`);tmAct(s,p.stage==='flor'?'achico':'noquiero');return true}
      tmLog(`${tmName(s)} no respondió a tiempo.`);tmAct(s,'noquiero');return true}
    if(!p&&F.turn===s&&!F.ended){tmLog(`${tmName(s)} no jugó a tiempo.`);tmAct(s,'mazo');return true}
    return false;
  }
  // La IA juega una vez por una persona que se quedó sin tiempo.
  function jugarPor(s){const antes=H.has(s);H.delete(s);const ok=tmAiAct();if(antes)H.add(s);return ok}
  function siguiente(perros){E.mano=(E.mano+1)%E.n;E.cyc++;
    if(perros===null&&!VAR.ar){const ias=[...Array(E.n).keys()].filter(s=>!H.has(s));if(ias.length&&Math.random()<(S.level==='dificil'?.04:.02))perros=pick(ias)}
    tmStart(perros)}
  function sena(s,k){if(!SENAS.includes(k)||!F.active.includes(s)||F.ended)return 'Seña inválida.';F.hsena[s]=k;EV.push({k:'sena',s});evp.push({team:tmTeam(s),k:'sena',s,v:k});return null}
  function pedido(s,k){if(!['toca','grita','canto'].includes(k)||F.ended)return 'Pedido inválido.';const t=tmTeam(s);
    if(k!=='canto')E.req[t]=k;
    EV.push({k:'req',s,v:k});
    if(k==='canto'){const comps=F.active.filter(x=>x!==s&&tmTeam(x)===t&&!H.has(x));for(const c of comps)evp.push({team:t,k:'canto',s:c,v:tmHasFlor(c)})}
    return null}
  // ---------- Lo que ve cada uno ----------
  function publico(){
    const p=F.pending;
    const show=F.ended&&F.show?F.active.map(s=>({s,cards:F.orig[s],flor:F.flor[s].has?F.flor[s].val:null,tanto:tanto(F.orig[s],F.muestra)})):null;
    const nc={};for(const s of F.active)nc[s]=F.cards[s].length;
    return {n:E.n,var:E.var,score:E.score,mano:F.mano,tipo:F.tipo,active:F.active,muestra:AR()?null:F.muestra,played:F.played,baza:F.baza,res:F.res,
      turn:F.turn,truco:F.truco,envidoDone:F.envidoDone,florSung:F.florSung,nc,
      pending:p?{type:p.type,level:p.level||null,calls:p.calls||null,from:p.from,team:p.team,to:p.to,stage:p.stage||null}:null,
      ended:F.ended,over:E.over,ganador:E.ganador,ultima:E.ultima,show,dijo:F.dijo||null,log:E.log.slice(0,25),manoN:E.mano_n,actor:actor(),pico:F.tipo!=='r'};
  }
  function privado(s){
    const t=tmTeam(s),act=F.active.includes(s);
    const senas={};for(const x of F.active){if(x===s||tmTeam(x)!==t)continue;const k=cfg.humanos.includes(x)?F.hsena[x]:F.sena[x];if(k)senas[x]=k}
    return {seat:s,cards:act?F.cards[s]:[],tanto:act?tanto(F.orig[s],F.muestra):null,flor:act&&F.flor[s].has?F.flor[s].val:null,
      opciones:opciones(s),maxTantos:maxTantos(),senas,miSena:F.hsena[s]||null,manoN:E.mano_n};
  }
  return {nuevo:tmNew,jugar,jugarPor,vencer,correrIA,siguiente,sena,pedido,publico,privado,actor,opciones,
    get E(){return E},get F(){return F},ev:EV,evp,esHumanoActor:()=>{const a=actor();return a!==null&&H.has(a)},setHumanos:h=>{H=new Set(h)}};
}
module.exports={crearMotor};
