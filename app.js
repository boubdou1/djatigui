"use strict";
{
// ---------- Données de référence ----------
const CITIES=["Bamako","Ségou","Mopti","Sikasso","Kayes","Tombouctou","Djenné","Koutiala","Kita"];
const TYPES=["Tous","Hôtel","Auberge","Maison d'hôtes","Appartement","Campement"];
const AM={clim:"Climatisation",ge:"Groupe électrogène",solaire:"Solaire",wifi:"Wi-Fi",park:"Parking",pisc:"Piscine",dej:"Petit-déj inclus"};
const PAY=[["om","Orange Money","#ff7900"],["moov","Moov Money","#0066b3"],["carte","Carte bancaire (Visa / Mastercard)","#2b2f8f"],["place","Payer sur place","#8a8a8a"]];
const HOST_TYPES=["Particulier","Hôtel / auberge","Agence immobilière"];
const ST={attente_paiement:["Paiement en attente","#f5a400"],"confirmée":["Confirmée","#1f9d55"],"annulée":["Annulée","#8a8a8a"],"expirée":["Expirée","#8a8a8a"],"échec":["Paiement refusé","#c0262d"],litige:["En vérification","#c0262d"]};
const LST={attente:["En attente de validation","#f5a400"],"en ligne":["En ligne","#1f9d55"],"refusée":["Refusée","#c0262d"],"retirée":["Retirée","#8a8a8a"]};

// ---------- Outils ----------
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
const F=n=>(Number(n)||0).toLocaleString("fr-FR").replace(/ | /g," ")+" FCFA";
const iso=d=>d.toISOString().slice(0,10);
const today=new Date();const T=iso(today);
const nights=(a,b)=>Math.max(0,Math.round((new Date(b)-new Date(a))/864e5));
const fmtD=s=>{const d=new Date(s);return isNaN(d)?"":d.toLocaleDateString("fr-FR",{day:"numeric",month:"short"})};
const hash=s=>{let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))|0;return Math.abs(h)};
const okImg=v=>typeof v==="string"&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);
const payLabel=k=>(PAY.find(p=>p[0]===k)||[0,"—"])[1];
const store={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

// Clé de l'appareil : identifie le voyageur ou l'annonceur sans mot de passe.
let KEY=store.get("djk",null);
if(!KEY||!/^[A-Za-z0-9-]{20,80}$/.test(KEY)){KEY=(crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join(""))+"-"+Date.now().toString(36);store.set("djk",KEY)}

async function api(path,opt={}){
  const h={"X-Djatigui-Key":KEY};
  if(opt.body!==undefined)h["Content-Type"]="application/json";
  if(opt.admin)h.Authorization="Bearer "+S.adminToken;
  let r;
  try{r=await fetch(path,{method:opt.body!==undefined?"POST":"GET",headers:h,body:opt.body!==undefined?JSON.stringify(opt.body):undefined})}
  catch(e){const x=new Error("Pas de connexion. Vérifie ton réseau et réessaie.");x.status=0;throw x}
  const j=await r.json().catch(()=>({}));
  if(!r.ok){const x=new Error(j.error||"Erreur "+r.status);x.status=r.status;x.data=j;throw x}
  return j;
}
const clean=x=>({id:String(x.id),n:String(x.n||"Logement"),c:String(x.c||""),q:String(x.q||""),t:String(x.t||""),p:Math.max(0,Number(x.p)||0),a:Array.isArray(x.a)?x.a.filter(k=>AM[k]):[],d:String(x.d||""),h:(Number(x.h)||0)%5,cover:okImg(x.cover)?x.cover:"",k:hash(x.id)});

// ---------- État ----------
let D=[];
const S={tab:"explore",city:"Tous",type:"Tous",max:90000,am:[],fav:store.get("djfav",[]),res:[],showF:false,load:"wait",
  q:{c:"Bamako",in:iso(new Date(today.getTime()+864e5)),out:iso(new Date(today.getTime()+3*864e5)),g:2},
  confirm:null,host:null,hostErr:"",adminToken:"",admin:null,adminErr:"",notes:{},detail:null};
try{S.adminToken=sessionStorage.getItem("djadm")||""}catch(e){}

// ---------- Illustrations ----------
const SKY=[["#ffb54d","#ffe2a8"],["#5b8fd9","#cfe3ff"],["#ff8a5c","#ffd3a1"],["#3a3f9e","#9aa6ff"],["#f7c873","#fff1cf"]];
function art(l){
  const [a,b]=SKY[l.h%5];const g="g"+l.k;let bld="";
  if(l.t==="Hôtel"||l.t==="Appartement"){
    bld=`<rect x="110" y="70" width="110" height="110" rx="4" fill="#efe6d6"/><rect x="110" y="70" width="110" height="10" fill="#2b2f8f"/>`+
    [0,1,2].map(r=>[0,1,2,3].map(c=>`<rect x="${122+c*24}" y="${92+r*26}" width="14" height="16" rx="2" fill="${(r+c+l.k)%3?'#9fb7e8':'#f5a400'}"/>`).join("")).join("")+
    `<rect x="230" y="110" width="60" height="70" rx="4" fill="#e3d6bf"/><rect x="242" y="124" width="12" height="14" fill="#9fb7e8"/><rect x="264" y="124" width="12" height="14" fill="#9fb7e8"/>`;
  }else if(l.t==="Campement"){
    bld=[0,1,2].map(i=>`<g transform="translate(${100+i*70},${120-(i%2)*8})"><rect x="0" y="20" width="50" height="40" fill="#c98a52"/><path d="M-6 22 L25 -8 L56 22Z" fill="#8a5a2b"/><rect x="18" y="38" width="14" height="22" fill="#5a3415"/></g>`).join("");
  }else{
    bld=`<path d="M100 180 V95 h20 v-14 h12 v14 h40 v-24 h12 v24 h40 v-14 h12 v14 h20 V180Z" fill="#c6824a"/>`+
    [110,138,176,214,244].map(x=>`<rect x="${x}" y="60" width="4" height="14" fill="#8a5a2b"/>`).join("")+
    `<rect x="164" y="130" width="28" height="50" rx="14" fill="#5a3415"/><rect x="118" y="115" width="18" height="18" fill="#5a3415"/><rect x="222" y="115" width="18" height="18" fill="#5a3415"/>`;
  }
  const river=["Ségou","Mopti","Bamako"].includes(l.c);
  return `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
  <rect width="400" height="220" fill="url(#${g})"/><circle cx="${320-(l.k%14)*7}" cy="58" r="26" fill="#fff6d8" opacity=".9"/>
  <path d="M0 175 Q100 160 200 172 T400 168 V220 H0Z" fill="#d9a066"/>
  ${river?'<path d="M0 196 Q120 186 220 196 T400 192 V220 H0Z" fill="#3f7fbf"/><path d="M40 200 h60 l-8 6 h-44z" fill="#5a3415"/>':''}
  <g>${bld}</g><g transform="translate(330,120)"><rect x="-4" y="10" width="8" height="55" fill="#6b4420"/><ellipse cx="0" cy="8" rx="34" ry="18" fill="#4f7a3a"/></g></svg>`;
}
const pic=l=>l.cover?`<img src="${l.cover}" alt="" loading="lazy">`:art(l);
const heart=on=>`<svg width="22" height="22" viewBox="0 0 24 24" fill="${on?'#e5484d':'none'}" stroke="${on?'#e5484d':'#14152b'}" stroke-width="2"><path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z"/></svg>`;
function logo(){return `<svg width="38" height="38" viewBox="0 0 40 40"><rect width="40" height="40" rx="11" fill="#f5a400"/><path d="M9 31V17h4v-4h3v4h8v-4h3v4h4v14Z" fill="#2b2f8f"/><rect x="17" y="22" width="6" height="9" rx="3" fill="#f5a400"/></svg>`}
const badge=(txt,col)=>`<span class="badge" style="background:${col};color:#fff">${esc(txt)}</span>`;

// ---------- Vues voyageur ----------
function card(l){
  return `<div class="card" role="button" tabindex="0" data-open="${esc(l.id)}"><div class="pic">${pic(l)}<span class="tag">${esc(l.t)}</span><button class="fav" data-fav="${esc(l.id)}" aria-label="Favori">${heart(S.fav.includes(l.id))}</button></div>
  <div class="body"><h3>${esc(l.n)}</h3><div class="mut">${esc(l.q)}, ${esc(l.c)}</div>
  <div class="row" style="margin-top:6px"><span class="price">${F(l.p)} <small>/ nuit</small></span></div>
  <div class="am">${l.a.slice(0,3).map(k=>`<span>${AM[k]}</span>`).join("")}${l.a.length>3?`<span>+${l.a.length-3}</span>`:""}</div></div></div>`;
}
const filtered=()=>D.filter(l=>(S.city==="Tous"||l.c===S.city)&&(S.type==="Tous"||l.t===S.type)&&l.p<=S.max&&S.am.every(k=>l.a.includes(k)));
function explore(){
  const L=filtered();
  return `<header class="top"><div class="brand"><div class="logo">${logo()}<div>Djatigui<small>Location de logements au Mali</small></div></div></div>
  <h1>Trouve où dormir, de Kayes à <span>Tombouctou</span>.</h1>
  <form class="search" id="sf"><label class="w">Destination<select id="qc">${CITIES.map(c=>`<option ${c===S.q.c?"selected":""}>${c}</option>`).join("")}</select></label>
  <label>Arrivée<input type="date" id="qi" value="${S.q.in}" min="${T}"></label><label>Départ<input type="date" id="qo" value="${S.q.out}" min="${T}"></label>
  <label class="w">Voyageurs<select id="qg">${[1,2,3,4,5,6].map(n=>`<option ${n==S.q.g?"selected":""} value="${n}">${n} voyageur${n>1?"s":""}</option>`).join("")}</select></label>
  <button class="btn full">Rechercher</button></form></header>
  <div class="chips" aria-label="Villes">${["Tous",...CITIES].map(c=>`<button class="chip ${S.city===c?"on":""}" data-city="${c}">${c==="Tous"?"Tout le Mali":c}</button>`).join("")}</div>
  <div class="chips" aria-label="Types">${TYPES.map(t=>`<button class="chip ${S.type===t?"on":""}" data-type="${t}">${t}</button>`).join("")}</div>
  <div class="sec row"><span class="mut">${L.length} logement${L.length>1?"s":""} ${S.city!=="Tous"?"à "+esc(S.city):"au Mali"}</span><button class="chip ${S.showF?"on":""}" id="tf">Filtres${S.am.length?" ("+S.am.length+")":""}</button></div>
  <div class="filters ${S.showF?"on":""}"><label class="fld">Prix max : ${F(S.max)} / nuit<input type="range" id="pm" min="10000" max="90000" step="5000" value="${S.max}"></label>
  <div class="toggles">${Object.keys(AM).map(k=>`<button class="chip ${S.am.includes(k)?"on":""}" data-am="${k}">${AM[k]}</button>`).join("")}</div></div>
  ${S.load==="wait"?`<div class="empty">Chargement des logements…</div>`:S.load==="off"?`<div class="empty">Impossible de charger les logements. <button class="chip" data-reload>Réessayer</button></div>`:L.length?`<div class="list">${L.map(card).join("")}</div>`:`<div class="empty">${D.length?"Aucun logement ne correspond. Essaie d'élargir les filtres.":"Aucun logement publié pour l'instant."}</div>`}
  <div class="sec" style="padding-bottom:24px;text-align:center"><a href="#annonceur" style="color:var(--ind2);font-weight:600">Propriétaire ou hôtelier ? Espace annonceur</a></div>`;
}
function favs(){
  const L=D.filter(l=>S.fav.includes(l.id));
  return `<div class="sec" style="padding-top:24px"><h2 style="font-size:32px">Favoris</h2></div>${L.length?`<div class="list">${L.map(card).join("")}</div>`:`<div class="empty">Touche le cœur sur un logement pour le garder ici.</div>`}`;
}
function trips(){
  const rows=S.res.map(r=>{
    const l=D.find(x=>x.id===r.id)||{n:r.listing||"Logement",c:"",t:"",h:0,k:hash(r.id),id:r.id};
    const st=ST[r.status]||[r.status,"#8a8a8a"];const off=["annulée","expirée","échec"].includes(r.status);
    const payTxt=r.status==="confirmée"?(r.pay==="place"?"À payer sur place":"Payé · "+payLabel(r.pay)):"";
    const refund=r.refund==="à rembourser"?"Remboursement en cours":r.refund==="remboursée"?"Remboursée":"";
    const canCancel=["confirmée","attente_paiement"].includes(r.status)&&r.in>T;
    return `<div class="res" style="${off?"opacity:.65":""}"><div class="pic">${pic(l)}</div><div class="b">${badge(st[0],st[1])}
      <h3 style="font-size:17px;margin-top:4px">${esc(l.n)}</h3><div class="mut">${fmtD(r.in)} → ${fmtD(r.out)} · ${r.nights} nuit${r.nights>1?"s":""}</div>
      <div class="mut">Code <b>${esc(r.code)}</b> · ${F(r.tot)}${payTxt?" · "+esc(payTxt):""}</div>${refund?`<div class="mut"><b>${refund}</b></div>`:""}
      ${canCancel?`<button class="chip" style="margin-top:6px" data-cancel="${esc(r.code)}">${S.confirm==="c:"+r.code?"Confirmer l'annulation":"Annuler"}</button>`:""}</div></div>`}).join("");
  return `<div class="sec" style="padding-top:24px"><h2 style="font-size:32px">Mes réservations</h2></div>
  <div class="list" style="grid-template-columns:1fr">${rows||`<div class="empty">Pas encore de réservation. Ton prochain séjour t'attend.</div>`}</div>
  <div class="sec"><details class="box"><summary style="cursor:pointer;font-weight:600">Retrouver une réservation faite sur un autre téléphone</summary>
  <form id="ff" style="display:grid;gap:10px;margin-top:10px"><div class="grid2"><label class="fld">Code<input id="fc" required placeholder="DJ-XXXXXX" maxlength="12" autocapitalize="characters"></label><label class="fld">Téléphone<input id="fp" required inputmode="tel" placeholder="+223 ..."></label></div>
  <button class="btn ind">Retrouver</button><div id="fmsg" class="mut"></div></form></details></div>`;
}

// ---------- Fiche logement et réservation ----------
async function open(id){
  const l=D.find(x=>x.id===id);if(!l)return;
  S.detail={id,busy:[]};
  $("pane").innerHTML=`<div class="pic"><div class="gal" id="gal"><div>${pic(l)}</div></div><button class="x" data-close aria-label="Fermer">×</button><button class="fav" data-fav="${esc(l.id)}" aria-label="Favori">${heart(S.fav.includes(l.id))}</button></div>
  <div style="padding:16px 18px 28px"><span class="badge">${esc(l.t)}</span><h2 style="font-size:30px;margin-top:8px">${esc(l.n)}</h2><div class="mut">${esc(l.q)}, ${esc(l.c)}</div>
  <p>${esc(l.d)}</p><div class="am">${l.a.map(k=>`<span>${AM[k]}</span>`).join("")}</div><div id="busy" class="mut" style="margin-top:10px"></div>
  <form id="bf" class="box"><div class="grid2"><label class="fld">Arrivée<input type="date" id="bi" value="${S.q.in}" min="${T}"></label><label class="fld">Départ<input type="date" id="bo" value="${S.q.out}" min="${T}"></label></div>
  <div class="grid2" style="margin-top:10px"><label class="fld">Nom complet<input id="bn" required autocomplete="name" maxlength="80" value="${esc(store.get("djname",""))}"></label><label class="fld">Téléphone<input id="bp" required inputmode="tel" placeholder="+223 ..." autocomplete="tel" value="${esc(store.get("djphone",""))}"></label></div>
  <div class="fld" style="margin-top:12px">Moyen de paiement</div><div class="pay">${PAY.map(([k,t,c],i)=>`<label><input type="radio" name="pay" value="${k}" ${i?"":"checked"}><span class="dot" style="background:${c}"></span>${t}</label>`).join("")}</div>
  <label class="fld" id="emw" style="margin-top:10px;display:none">E-mail (pour la carte bancaire)<input id="be" type="email" maxlength="120" autocomplete="email"></label>
  <div class="sum box" id="sum"></div><div id="berr" class="err"></div><button class="btn full" style="margin-top:12px">Réserver</button></form></div>`;
  $("sheet").classList.add("on");$("sheet").dataset.id=id;sum();
  try{
    const x=await api("/api/listings/"+encodeURIComponent(id));
    if($("sheet").dataset.id!==id)return;
    S.detail.busy=Array.isArray(x.busy)?x.busy.map(String):[];
    const nb=S.detail.busy.slice(0,40);
    $("busy").textContent=nb.length?"Déjà pris : "+ranges(nb).slice(0,6).map(([a,b])=>fmtD(a)+(a!==b?" → "+fmtD(b):"")).join(", "):"";
    const ph=(x.photos||[]).filter(okImg);
    if(ph.length){const g=$("gal");g.innerHTML=ph.map((u,i)=>`<div><img src="${u}" alt="Photo ${i+1} de ${esc(l.n)}"></div>`).join("");
      if(ph.length>1){g.insertAdjacentHTML("afterend",`<button class="gnav" style="left:10px;top:auto;bottom:6px;transform:none" data-gal="-1" aria-label="Photo précédente">‹</button><button class="gnav" style="left:56px;top:auto;bottom:6px;transform:none" data-gal="1" aria-label="Photo suivante">›</button><span class="gcount" id="gc">1 / ${ph.length}</span>`);
        g.addEventListener("scroll",()=>{const c=$("gc");if(c)c.textContent=(Math.round(g.scrollLeft/g.clientWidth)+1)+" / "+ph.length},{passive:true})}}
    sum();
  }catch(e){}
}
function sum(){
  const l=D.find(x=>x.id===$("sheet").dataset.id);if(!l||!$("sum"))return{n:0};
  const n=nights($("bi").value,$("bo").value),sub=l.p*n,fee=Math.round(sub*.03/50)*50;
  const clash=n?nightsList($("bi").value,$("bo").value).filter(d=>S.detail&&S.detail.busy.includes(d)):[];
  $("sum").innerHTML=n?`<div><span>${F(l.p)} × ${n} nuit${n>1?"s":""}</span><span>${F(sub)}</span></div><div><span>Frais de service (3 %)</span><span>${F(fee)}</span></div><div class="tot"><span>Total</span><span>${F(sub+fee)}</span></div>${clash.length?`<div class="err">Indisponible le ${clash.map(fmtD).join(", ")}</div>`:""}`:`<div class="mut">Choisis une date de départ après l'arrivée.</div>`;
  return {n,tot:sub+fee};
}
const nightsList=(a,b)=>{const o=[];for(let d=new Date(a);d<new Date(b);d=new Date(d.getTime()+864e5))o.push(iso(d));return o};
const ranges=arr=>{const a=[...new Set(arr)].sort(),o=[];for(const d of a){const l=o[o.length-1];if(l&&iso(new Date(new Date(l[1]).getTime()+864e5))===d)l[1]=d;else o.push([d,d])}return o};

async function book(e){
  e.preventDefault();const err=$("berr");err.textContent="";
  const {n}=sum();if(!n){err.textContent="Dates invalides.";return}
  const pay=document.querySelector("input[name=pay]:checked").value;
  const body={listingId:$("sheet").dataset.id,in:$("bi").value,out:$("bo").value,name:$("bn").value.trim(),phone:$("bp").value.trim(),email:$("be").value.trim(),pay};
  store.set("djname",body.name);store.set("djphone",body.phone);
  const btn=e.target.querySelector("button.btn");btn.disabled=true;btn.textContent=pay==="place"?"Réservation…":"Connexion au paiement…";
  try{
    const r=await api("/api/bookings",{body});
    if(r.payment_url){store.set("djpending",r.code);location.href=r.payment_url;return}
    showResult(r.code,"confirmée",r.total,"place");
  }catch(x){
    err.textContent=x.data&&x.data.taken?"Déjà pris le "+x.data.taken.map(fmtD).join(", ")+". Choisis d'autres dates.":x.message;
    btn.disabled=false;btn.textContent="Réserver";
  }
}
function showResult(code,status,total,pay){
  const ok=status==="confirmée",wait=status==="attente_paiement";
  $("pane").innerHTML=`<div class="ok">${logo()}<h2 style="font-size:28px;margin-top:12px">${ok?"Réservation confirmée":wait?"Paiement en cours…":"Paiement non abouti"}</h2>
  <div class="code">${esc(code)}</div>
  <p class="mut">${ok?(pay==="place"?"Tu régleras "+F(total)+" à l'arrivée. ":"Paiement de "+F(total)+" reçu. ")+"Présente ce code à ton arrivée.":wait?"On attend la confirmation de l'opérateur. Valide le paiement sur ton téléphone si on te le demande.":"Le paiement a été refusé ou a expiré. Les dates ont été libérées, tu peux réessayer."}</p>
  ${wait?`<p class="mut" id="pollmsg"></p>`:""}<button class="btn ind full" data-go="trips" style="margin-top:14px">Voir mes réservations</button></div>`;
  $("sheet").classList.add("on");
}
async function pollPayment(code){
  showResult(code,"attente_paiement",0,"");
  for(let i=0;i<40;i++){
    try{const b=await api("/api/bookings/"+encodeURIComponent(code));
      if(b.status!=="attente_paiement"){showResult(code,b.status,b.tot,b.pay);store.set("djpending",null);loadTrips();return}}catch(e){}
    const m=$("pollmsg");if(m)m.textContent="Vérification… ("+(i+1)+")";
    await new Promise(r=>setTimeout(r,3000));
  }
  const m=$("pollmsg");if(m)m.textContent="Toujours en attente. Ta réservation se mettra à jour toute seule dans « Mes réservations ».";
}
async function loadTrips(){try{S.res=await api("/api/bookings/mine")}catch(e){}if(S.tab==="trips")render()}

// ---------- Espace annonceur ----------
function host(){
  const top=`<div class="sec" style="padding-top:20px"><button class="chip" data-tab="explore">← Retour à l'appli</button><h2 style="font-size:32px;margin-top:14px">Espace annonceur</h2>`;
  if(!S.host)return top+`<p class="mut">${esc(S.hostErr||"Chargement…")}</p></div>`;
  const pr=S.host.profile||{},ls=S.host.listings||[];
  return top+`<p class="mut">Publie ton logement gratuitement. Chaque annonce est vérifiée par l'équipe Djatigui avant d'apparaître dans l'appli, en général sous 24 h.</p>
  <p class="mut" style="font-size:13px">Ton espace est lié à ce téléphone. Utilise toujours le même appareil pour gérer tes annonces.</p>
  ${ls.length?`<h3 style="font-size:20px;margin-top:18px">Mes annonces</h3>`+ls.map((x,i)=>hostCard(x,i)).join(""):""}
  <h3 style="font-size:20px;margin-top:22px">${ls.length?"Nouvelle annonce":"Déposer une annonce"}</h3>
  <form id="hf" class="box" style="display:grid;gap:10px">
  <div class="grid2"><label class="fld">Ton nom<input id="cn" required maxlength="80" autocomplete="name" value="${esc(pr.name||"")}"></label><label class="fld">Téléphone<input id="cp" required inputmode="tel" placeholder="+223 ..." maxlength="20" value="${esc(pr.phone||"")}"></label></div>
  <label class="fld">Tu es<select id="cs">${HOST_TYPES.map(o=>`<option ${pr.type===o?"selected":""}>${o}</option>`).join("")}</select></label>
  <label class="fld">Nom du logement<input id="hn" required maxlength="60"></label>
  <div class="grid2"><label class="fld">Ville<select id="hc">${CITIES.map(c=>`<option>${c}</option>`).join("")}</select></label><label class="fld">Type<select id="ht">${TYPES.slice(1).map(t=>`<option>${t}</option>`).join("")}</select></label></div>
  <div class="grid2"><label class="fld">Quartier<input id="hq" required maxlength="40"></label><label class="fld">Prix / nuit (FCFA)<input id="hp" type="number" min="2000" step="500" required></label></div>
  <label class="fld">Description<textarea id="hd" rows="3" maxlength="240"></textarea></label>
  <div class="fld">Photos (6 max, la première sert de couverture)</div>
  <label class="drop"><input type="file" accept="image/*" multiple id="hph"><b>Choisir des photos</b><span class="mut">Depuis ta galerie ou ton appareil photo</span></label>
  <div class="thumbs" id="hth"></div>
  <div class="toggles">${Object.keys(AM).map(k=>`<label class="chip" style="display:flex;align-items:center;gap:6px"><input type="checkbox" value="${k}" class="ha">${AM[k]}</label>`).join("")}</div>
  <button class="btn ind">Envoyer pour validation</button><div id="hmsg" class="mut"></div></form></div>`;
}
function hostCard(x,i){
  const s=LST[x.status]||LST.attente;
  const live=x.status==="en ligne";
  const bk=(x.bookings||[]);
  return `<div class="box"><div class="row"><b>${esc(x.n)}</b>${badge(s[0],s[1])}</div><div class="mut">${esc(x.c)} · ${F(x.p)} / nuit · ${x.photos} photo${x.photos>1?"s":""}</div>${x.note?`<div class="mut">Motif : ${esc(x.note)}</div>`:""}
  ${x.photos<6&&x.status!=="retirée"?`<label class="chip" style="display:inline-flex;align-items:center;margin-top:8px;cursor:pointer">+ Photos<input type="file" accept="image/*" multiple data-addph="${esc(x.id)}" style="position:absolute;width:1px;height:1px;opacity:0"></label><span class="mut" id="ap-${i}" style="margin-left:8px"></span>`:""}
  ${live?`<div class="fld" style="margin-top:12px">Réservations à venir</div>${bk.length?`<div style="display:grid;gap:6px;margin-top:4px">${bk.map(b=>{const st=ST[b.status]||[b.status,"#8a8a8a"];return `<div style="border-top:1px solid var(--line);padding-top:6px;${b.status==="annulée"?"opacity:.55":""}"><div class="row"><span><b>${esc(b.code)}</b> · ${fmtD(b.in)} → ${fmtD(b.out)} · ${b.nights} nuit${b.nights>1?"s":""}</span>${badge(st[0],st[1])}</div>
    <div class="mut">${F(b.tot)} · ${b.pay==="place"?"à encaisser sur place":"payé en ligne ("+esc(payLabel(b.pay))+")"}</div>${b.guest?`<div>Voyageur : ${esc(b.guest.name)} · <a href="tel:+223${esc(b.guest.phone)}">+223 ${esc(b.guest.phone)}</a></div>`:""}</div>`}).join("")}</div>`:`<p class="mut" style="margin:4px 0">Aucune réservation à venir.</p>`}
    <div class="fld" style="margin-top:12px">Bloquer des dates (logement indisponible)</div>
    <div class="grid2" style="margin-top:4px"><label class="fld">Du<input type="date" id="bk-in-${i}" min="${T}"></label><label class="fld">Au (inclus)<input type="date" id="bk-out-${i}" min="${T}"></label></div>
    <button class="chip" style="margin-top:8px" data-blk="${esc(x.id)}" data-i="${i}">Bloquer</button><span class="mut" id="bk-msg-${i}" style="margin-left:8px"></span>
    ${x.blocked&&x.blocked.length?`<div class="am" style="margin-top:8px">${ranges(x.blocked).map(([a,b])=>`<span>Bloqué ${fmtD(a)}${a!==b?" → "+fmtD(b):""} <button class="chip" style="min-height:30px;padding:0 8px;margin-left:4px" data-unblk="${esc(x.id)}|${a}|${b}">Débloquer</button></span>`).join("")}</div>`:""}`:""}</div>`;
}
async function loadHost(){try{S.host=await api("/api/host/me");S.hostErr=""}catch(e){S.hostErr=e.message}if(S.tab==="host"&&!typing())render()}

// ---------- Photos ----------
const MAXP=6;let PICK=[];
async function shrink(file,max,q){
  const img=u=>new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=ko;i.src=u});
  let src;if(typeof file==="string")src=await img(file);else{try{src=await createImageBitmap(file,{imageOrientation:"from-image"})}catch(e){src=await img(URL.createObjectURL(file))}}
  const w=src.width,h=src.height,r=Math.min(1,max/Math.max(w,h)),c=document.createElement("canvas");c.width=Math.round(w*r);c.height=Math.round(h*r);
  c.getContext("2d").drawImage(src,0,0,c.width,c.height);
  let out=c.toDataURL("image/jpeg",q);while(out.length>(max>600?380000:85000)&&q>0.3){q-=0.1;out=c.toDataURL("image/jpeg",q)}
  return out;
}
const cover=u=>shrink(u,520,0.6);
async function readFiles(files,room){const out=[];for(const f of [...files].filter(f=>/^image\//.test(f.type)).slice(0,room)){try{out.push(await shrink(f,1280,0.75))}catch(e){}}return out}
function thumbs(){const t=$("hth");if(!t)return;t.innerHTML=PICK.map((u,i)=>`<div><img src="${u}" alt="Photo ${i+1}">${i?"":'<span class="cov">Couverture</span>'}<button type="button" data-rmph="${i}" aria-label="Retirer">×</button></div>`).join("")}

async function addListing(e){
  e.preventDefault();const m=$("hmsg");
  const body={profile:{name:$("cn").value,phone:$("cp").value,type:$("cs").value},
    listing:{n:$("hn").value.trim(),c:$("hc").value,q:$("hq").value.trim(),t:$("ht").value,p:Math.round(+$("hp").value),a:[...document.querySelectorAll(".ha:checked")].map(x=>x.value),d:$("hd").value.trim()},
    photos:PICK,cover:PICK.length?await cover(PICK[0]):""};
  m.textContent=PICK.length?"Envoi des photos…":"Envoi…";
  try{await api("/api/host/listings",{body});PICK=[];await loadHost();render();const mm=$("hmsg");if(mm)mm.textContent="Annonce envoyée ! Elle sera visible après validation par l'équipe."}
  catch(x){m.textContent=x.message}
}

// ---------- Administration ----------
function admin(){
  const top=`<div class="sec" style="padding-top:20px"><button class="chip" data-tab="explore">← Retour à l'appli</button><h2 style="font-size:32px;margin-top:14px">Modération</h2>`;
  if(!S.adminToken||!S.admin)return top+`<form id="af" class="box" style="display:grid;gap:10px"><label class="fld">Mot de passe administrateur<input id="at" type="password" required autocomplete="current-password"></label><button class="btn ind">Entrer</button><div class="err">${esc(S.adminErr)}</div></form></div>`;
  const A=S.admin,nt=k=>esc(S.notes[k]||"");
  const stats=`<div class="grid2" style="margin:10px 0"><div class="box" style="margin:0"><div class="mut">Réservations payées</div><b style="font-size:22px">${A.stats.paid}</b></div><div class="box" style="margin:0"><div class="mut">Volume encaissé</div><b style="font-size:22px">${F(A.stats.volume)}</b><div class="mut">dont frais Djatigui ${F(A.stats.fees)}</div></div></div>`;
  const pend=A.pending.map(l=>{const L=clean(l);return `<div class="box"><div class="res" style="border:0;grid-template-columns:110px minmax(0,1fr)"><div class="pic">${okImg(l.photos&&l.photos[0])?`<img src="${l.photos[0]}" alt="">`:art(L)}</div><div class="b"><b>${esc(L.n)}</b><div class="mut">${esc(L.t)} · ${esc(L.q)}, ${esc(L.c)}</div><div class="price">${F(L.p)} <small>/ nuit</small></div><div class="mut">Par ${esc(l.host?l.host.name:"?")} (${esc(l.host?l.host.type:"")}) · ${l.host?`<a href="tel:+223${esc(l.host.phone)}">+223 ${esc(l.host.phone)}</a>`:""}</div></div></div>
    ${(l.photos||[]).length>1?`<div class="thumbs" style="margin-top:8px">${l.photos.filter(okImg).map(u=>`<div><img src="${u}" alt=""></div>`).join("")}</div>`:""}
    <p style="margin:8px 0">${esc(L.d)}</p><div class="am">${L.a.map(k=>`<span>${AM[k]}</span>`).join("")}</div>
    <label class="fld" style="margin-top:8px">Motif si refus<input data-note="${esc(l.id)}" value="${nt(l.id)}" maxlength="140"></label>
    <div class="row" style="margin-top:10px;justify-content:flex-start"><button class="btn ind" data-adm="publish|${esc(l.id)}">Publier</button><button class="chip" data-adm="refuse|${esc(l.id)}">Refuser</button></div></div>`}).join("");
  const bks=A.bookings.map(b=>{const st=ST[b.status]||[b.status,"#8a8a8a"];return `<div class="box" style="margin:0;${["annulée","expirée","échec"].includes(b.status)?"opacity:.65":""}"><div class="row"><b>${esc(b.code)}</b>${badge(st[0],st[1])}</div>
    <div>${esc(b.listing)} · ${fmtD(b.in)} → ${fmtD(b.out)} · ${F(b.tot)} · ${esc(payLabel(b.pay))}${b.pay_ref?` <span class="mut">réf. ${esc(b.pay_ref)}</span>`:""}</div>
    <div class="mut">Voyageur : ${esc(b.guest.name)} · <a href="tel:+223${esc(b.guest.phone)}">+223 ${esc(b.guest.phone)}</a>${b.guest.email?" · "+esc(b.guest.email):""}</div>
    <div class="mut">Hôte : ${b.host?esc(b.host.name)+` · <a href="tel:+223${esc(b.host.phone)}">+223 ${esc(b.host.phone)}</a>`:"annonce d'exemple"}</div>
    ${b.refund==="à rembourser"?`<div class="row" style="margin-top:6px"><b style="color:#c0262d">À rembourser : ${F(b.tot)}</b><button class="chip" data-refund="${esc(b.code)}">Marquer remboursée</button></div>`:b.refund?`<div class="mut">${esc(b.refund)}</div>`:""}</div>`}).join("");
  const onl=A.online.map(l=>`<div class="row box" style="margin:0"><span><b>${esc(l.n)}</b> <span class="mut">${esc(l.c)} · ${F(l.p)}</span></span><button class="chip" data-adm="remove|${esc(l.id)}">${S.confirm==="r:"+l.id?"Confirmer le retrait":"Retirer"}</button></div>`).join("");
  return top+`<p class="mut">Paiement : ${A.mode==="live"?"<b>réel (CinetPay)</b>":"<b>mode test</b>, aucun argent réel"}</p>${stats}
  <h3 style="font-size:20px;margin-top:18px">Annonces à valider (${A.pending.length})</h3>${pend||`<p class="mut">Aucune annonce en attente.</p>`}
  <h3 style="font-size:20px;margin-top:22px">Réservations (${A.bookings.length})</h3><div style="display:grid;gap:8px;margin-top:8px">${bks||`<p class="mut">Aucune réservation.</p>`}</div>
  <h3 style="font-size:20px;margin-top:22px">Annonces en ligne (${A.online.length})</h3><div style="display:grid;gap:6px;margin-top:8px">${onl}</div>
  <button class="chip" style="margin-top:18px" data-logout>Se déconnecter</button></div>`;
}
async function loadAdmin(){
  if(!S.adminToken){render();return}
  try{S.admin=await api("/api/admin/overview",{admin:true});S.adminErr=""}
  catch(e){S.admin=null;if(e.status===401){S.adminToken="";try{sessionStorage.removeItem("djadm")}catch(x){}S.adminErr="Mot de passe incorrect."}else S.adminErr=e.message}
  if(S.tab==="admin")render();
}
async function adminAct(action,id){
  if(action==="remove"&&S.confirm!=="r:"+id){S.confirm="r:"+id;render();return}
  S.confirm=null;
  try{await api(`/api/admin/listings/${encodeURIComponent(id)}/${action}`,{admin:true,body:{note:S.notes[id]||""}});toast(action==="publish"?"Annonce publiée.":action==="refuse"?"Annonce refusée.":"Annonce retirée.");await Promise.all([loadAdmin(),loadListings()])}
  catch(e){toast(e.message)}
}

// ---------- Rendu et navigation ----------
const NAV=[["explore","Explorer",'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'],["favs","Favoris",'<path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z"/>'],["trips","Réservations",'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>']];
function render(){
  $("app").innerHTML={explore,favs,trips,host,admin}[S.tab]();
  $("nav").innerHTML=NAV.map(([k,t,p])=>`<button class="${S.tab===k?"on":""}" data-tab="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${p}</svg>${t}</button>`).join("");
  if(S.tab==="host")thumbs();
}
const typing=()=>{const a=document.activeElement;return a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&$("app").contains(a)};
function toast(t){let b=$("toast");if(!b){b=document.createElement("div");b.id="toast";b.setAttribute("role","status");b.style.cssText="position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#14152b;color:#fff;padding:10px 16px;border-radius:12px;z-index:20;font-size:14px;max-width:90vw";document.body.appendChild(b)}b.textContent=t;clearTimeout(b._t);b._t=setTimeout(()=>b.remove(),3500)}
function go(tab){
  S.tab=tab;scrollTo(0,0);
  const h=tab==="host"?"#annonceur":tab==="admin"?"#admin":"";
  if(location.hash!==h)history.replaceState(null,"",location.pathname+h);
  render();
  if(tab==="trips")loadTrips();if(tab==="host")loadHost();if(tab==="admin")loadAdmin();
}
const route=()=>{$("sheet").classList.remove("on");S.detail=null;const h=location.hash.slice(1);go(h==="annonceur"?"host":h==="admin"?"admin":S.tab==="host"||S.tab==="admin"?"explore":S.tab)};
addEventListener("hashchange",route);
async function loadListings(){try{D=(await api("/api/listings")).map(clean);S.load="ok"}catch(e){S.load=D.length?"ok":"off"}if(!typing())render()}

// ---------- Événements ----------
document.addEventListener("click",async e=>{
  const t=e.target.closest("[data-fav],[data-open],[data-city],[data-type],[data-am],[data-tab],[data-close],[data-go],#tf,[data-reload],[data-cancel],[data-blk],[data-unblk],[data-adm],[data-refund],[data-logout],[data-rmph],[data-gal]");if(!t)return;
  if(t.dataset.fav){e.stopPropagation();const id=t.dataset.fav;S.fav=S.fav.includes(id)?S.fav.filter(x=>x!==id):[...S.fav,id];store.set("djfav",S.fav);t.innerHTML=heart(S.fav.includes(id));render();return}
  if(t.dataset.open)return open(t.dataset.open);
  if(t.dataset.rmph!==undefined){PICK.splice(+t.dataset.rmph,1);thumbs();return}
  if(t.dataset.gal){const el=$("gal");el&&el.scrollBy({left:el.clientWidth*(+t.dataset.gal),behavior:"smooth"});return}
  if(t.dataset.reload!==undefined){S.load="wait";render();return loadListings()}
  if(t.dataset.cancel){const k="c:"+t.dataset.cancel;if(S.confirm!==k){S.confirm=k;render();return}S.confirm=null;
    try{const r=await api("/api/bookings/"+encodeURIComponent(t.dataset.cancel)+"/cancel",{body:{}});toast(r.refund?"Réservation annulée. Le remboursement va être traité par l'équipe.":"Réservation annulée, les dates sont libérées.")}catch(x){toast(x.message)}
    return loadTrips()}
  if(t.dataset.blk||t.dataset.unblk){
    let id,from,to,msg;
    if(t.dataset.blk){id=t.dataset.blk;from=$("bk-in-"+t.dataset.i).value;to=$("bk-out-"+t.dataset.i).value;msg=$("bk-msg-"+t.dataset.i);if(!from||!to||to<from){msg.textContent="Choisis une date de début et de fin.";return}}
    else [id,from,to]=t.dataset.unblk.split("|");
    try{const r=await api(`/api/host/listings/${encodeURIComponent(id)}/${t.dataset.blk?"block":"unblock"}`,{body:{from,to}});toast(t.dataset.blk?(r.skipped?"Bloqué, sauf les nuits déjà réservées.":"Dates bloquées."):"Dates débloquées.");await loadHost();render()}catch(x){toast(x.message)}
    return}
  if(t.dataset.adm){const [a,id]=t.dataset.adm.split("|");return adminAct(a,id)}
  if(t.dataset.refund){try{await api("/api/admin/bookings/"+encodeURIComponent(t.dataset.refund)+"/refunded",{admin:true,body:{}});await loadAdmin()}catch(x){toast(x.message)}return}
  if(t.dataset.logout!==undefined){S.adminToken="";S.admin=null;try{sessionStorage.removeItem("djadm")}catch(x){}return go("explore")}
  if(t.dataset.city){S.city=t.dataset.city;if(S.city!=="Tous")S.q.c=S.city}
  if(t.dataset.type)S.type=t.dataset.type;
  if(t.dataset.am){const k=t.dataset.am;S.am=S.am.includes(k)?S.am.filter(x=>x!==k):[...S.am,k]}
  if(t.id==="tf")S.showF=!S.showF;
  if(t.dataset.tab)return go(t.dataset.tab);
  if(t.dataset.close!==undefined||t.dataset.go){$("sheet").classList.remove("on");S.detail=null;if(t.dataset.go)return go(t.dataset.go)}
  render();
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){$("sheet").classList.remove("on");S.detail=null}const c=e.target.closest&&e.target.closest("[data-open]");if(c&&(e.key==="Enter"||e.key===" ")&&e.target===c){e.preventDefault();open(c.dataset.open)}});
$("sheet").addEventListener("click",e=>{if(e.target.id==="sheet"){$("sheet").classList.remove("on");S.detail=null}});
document.addEventListener("input",e=>{
  if(e.target.id==="pm"){S.max=+e.target.value;render();const p=$("pm");p&&p.focus()}
  if(e.target.id==="bi"||e.target.id==="bo")sum();
  if(e.target.dataset&&e.target.dataset.note)S.notes[e.target.dataset.note]=e.target.value;
});
document.addEventListener("change",async e=>{
  if(e.target.name==="pay"){const w=$("emw");if(w)w.style.display=e.target.value==="carte"?"grid":"none";$("be").required=e.target.value==="carte"}
  if(e.target.id==="hph"){const m=$("hmsg");m.textContent="Préparation des photos…";PICK=[...PICK,...await readFiles(e.target.files,MAXP-PICK.length)];e.target.value="";thumbs();m.textContent=PICK.length>=MAXP?"6 photos maximum.":""}
  if(e.target.dataset&&e.target.dataset.addph){
    const id=e.target.dataset.addph,x=(S.host.listings||[]).find(l=>l.id===id);if(!x)return;
    toast("Envoi des photos…");
    try{const ph=await readFiles(e.target.files,6-x.photos);if(!ph.length)return toast("Aucune image valide.");
      await api(`/api/host/listings/${encodeURIComponent(id)}/photos`,{body:{photos:ph,cover:await cover(ph[0])}});toast(ph.length+" photo(s) ajoutée(s).");await loadHost();render()}
    catch(x){toast(x.message)}
  }
});
document.addEventListener("submit",async e=>{
  e.preventDefault();
  if(e.target.id==="sf"){S.q={c:$("qc").value,in:$("qi").value,out:$("qo").value,g:$("qg").value};S.city=S.q.c;render()}
  if(e.target.id==="bf")book(e);
  if(e.target.id==="hf")addListing(e);
  if(e.target.id==="af"){S.adminToken=$("at").value;try{sessionStorage.setItem("djadm",S.adminToken)}catch(x){}loadAdmin()}
  if(e.target.id==="ff"){const m=$("fmsg");m.textContent="Recherche…";try{await api("/api/bookings/find",{body:{code:$("fc").value.trim(),phone:$("fp").value}});m.textContent="Réservation retrouvée !";loadTrips()}catch(x){m.textContent=x.message}}
});

// ---------- Démarrage ----------
route();
loadListings();
const back=new URLSearchParams(location.search).get("paiement");
if(back){history.replaceState(null,"",location.pathname+location.hash);pollPayment(back)}
else{const p=store.get("djpending",null);if(p)loadTrips()}
setInterval(()=>{if(document.visibilityState==="visible"&&S.tab==="explore"&&!$("sheet").classList.contains("on"))loadListings()},120000);
}
