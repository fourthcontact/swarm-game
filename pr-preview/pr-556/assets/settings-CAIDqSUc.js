import{bQ as W,bR as ae,bS as te,bT as j,bU as se,bV as D,bW as oe,bX as K,bY as V,F as T,bZ as Y,b_ as ce,b$ as Q,aA as B,g as N,az as X,c0 as P,c1 as le,G as F,c2 as ne,aE as re,c3 as G,c4 as ie,bu as z,R as de,c5 as he,i as ue,d as A,o as Z,c6 as pe,c7 as be,c8 as fe,c9 as ve,ca as ye,cb as ge,cc as me,cd as Se,ce as ke,cf as Ee,cg as Le,ch as we,ci as Me,cj as $e,ck as Ae,aw as Ce,cl as xe,av as qe,cm as Re}from"./index-CV5DKLKr.js";import{r as Te,s as Oe,T as Ie}from"./ice-RxwVsyxT.js";import{w as J,e as R,l as O,r as C,a as _e,b as De,E as Be,C as Ne,s as Pe,d as Fe,f as Ge,c as Ue}from"./sight-WhO7hWvD.js";import{w as He,s as We}from"./weakSpots-DrzavUz5.js";import{g as je,s as Ke}from"./setting-DiUVHfpO.js";import{d as Ve}from"./weaves-Br-2sYiE.js";const Ye={off:"Off",rg:"Red-green",by:"Blue-yellow"},U=11,Qe=38;function Xe(e,a){const t=[];return e.forEach((s,o)=>{a.some(r=>O(C(s),r)[0]<Qe)&&t.push({a:s,b:null});for(const r of[...e.slice(o+1),T[F]])De(s,r,a)<(r===T[F]?U*.7:U)&&t.push({a:s,b:r})}),t}const ze=[["#4a7dff","Blue"],["#ff6b4a","Coral"],["#1f9a3a","Green"],["#dfe8ff","Ice"],["#2de2e6","Cyan"],["#ff3cac","Magenta"],["#7a1f2b","Maroon"],["#24356b","Navy"],["#ffffff","White"],["#d8b48a","Sand"]];function Ze(e,a){const t=O(C(e),"normal");let s="Color",o=1/0;for(const[r,l]of[...P.rg,...P.by,...ze]){const n=_e(t,O(C(r),"normal"));n<o&&!a.includes(l)&&(o=n,s=l)}return s}const k=e=>e-Math.floor(e),E=(e,a,t)=>{const s=Math.min(1,Math.max(0,(t-e)/(a-e)));return s*s*(3-2*s)};function Je(e,a,t){const s=Math.abs(k(a)-.5),o=Math.abs(k(t)-.5);return .4+.6*[()=>1,()=>E(.18,.32,Math.abs(k((a+t)*.5)-.5)),()=>E(.2,.34,Math.hypot(s,o)),()=>E(.18,.32,Math.abs(k((a-t)*.36)-.5)),()=>E(.08,.2,Math.min(s,o)),()=>E(-.06,.06,(k(a*.5)-.5)*(k(t*.5)-.5)*8)][e]()}function ea(e,a,t,s){const o=Math.min(2,window.devicePixelRatio||1),r=324,l=132,n=Math.round(r*o),u=Math.round(l*o);e.width=n,e.height=u;const i=e.getContext("2d"),c=i.createImageData(n,u),p=a.map(C),g=a.map((b,d)=>[r*(d%3+.5)/3+(d<3?-8:8),l*(d<3?.27:.74)]);for(let b=0,d=0;b<u;b++)for(let S=0;S<n;S++,d+=4){const v=S/o,f=b/o,w=v+5*Math.sin(f*.13)+2*Math.sin(f*.41+v*.1),M=f+4*Math.sin(v*.11)+2*Math.cos(v*.37);let x=0,q=1/0;for(let h=0;h<g.length;h++){const _=Math.hypot(w-g[h][0],(M-g[h][1])*1.25);_<q&&(q=_,x=h)}const I=t?.3*E(62,50,q)*(s?Je(s[x],v/9,f/9):1):0;for(let h=0;h<3;h++)c.data[d+h]=[7,7,11][h]*(1-I)+p[x][h]*I;c.data[d+3]=255}i.putImageData(c,0,0),i.scale(o,o),a.forEach((b,d)=>{const[S,v]=g[d];i.strokeStyle=i.fillStyle=i.shadowColor=b,i.shadowBlur=6,i.lineWidth=2,i.beginPath(),i.arc(S-18,v,10,0,Math.PI*2),i.stroke();for(let f=0;f<22;f++){const w=4.6*Math.sqrt(f+.5),M=f*2.4+d;i.fillRect(S+18+w*Math.cos(M)-1.5,v+w*Math.sin(M)-1.5,3,3)}})}const aa=ae.map(e=>`<button data-v="${e}">${Ye[e]}</button>`).join(""),ta=()=>`
    <h3>Color blindness</h3>
    <div class="seg" data-a="cb">${aa}</div>
    <canvas class="cb-pic" role="img" aria-label="Six players' colors"></canvas>
    <div class="cb-set">
      <div class="cb-sw">${Array.from({length:W},(e,a)=>`<label class="sw on"><input type="color" data-pick="${a}"></label>`).join("")}<button class="small" data-a="cb-reset">Reset</button></div>
      <p class="hint">Tap a color to change it.</p>
      <div class="cb-bad" role="status"></div>
    </div>
    <label class="check"><input type="checkbox" data-a="patterns"> Patterns on each player's ground <span class="cb-rec">Recommended</span></label>
    <label class="check mouse-only"><input type="checkbox" data-a="cb-owners"> Names on hover <span class="cb-rec">Recommended</span></label>
    <div class="cb-many"><h3>Who's who <span class="cb-rec">Sides for more than six</span></h3>
    <div class="seg" data-a="cb-sides"><button data-v="0">Players</button><button data-v="1"><span class="cb-trio"></span>Sides</button></div>
    <p class="hint">Sides shows you, allies and enemies. Past six players, no set of colors stays apart.</p></div>`;function sa(e){const a=l=>e.querySelector(l),t=[...e.querySelectorAll("[data-pick]")],s=a("[data-a=patterns]"),o=()=>{const l=le(),n=T.slice(0,W);e.querySelectorAll("[data-a=cb] button").forEach(c=>c.classList.toggle("on",c.dataset.v===l)),e.querySelectorAll("[data-a=cb-sides] button").forEach(c=>c.classList.toggle("on",c.dataset.v===(Y()?"1":"0"))),e.querySelectorAll(".cb-rec").forEach(c=>c.hidden=l==="off");for(const c of[".cb-set",".cb-many"])a(c).hidden=l==="off";a("[data-a=cb-reset]").hidden=!ce(),a(".cb-trio").innerHTML=Q(),s.checked=B()&&R()!=="off",t.forEach((c,p)=>{c.value!==n[p]&&(c.value=n[p]),c.parentElement.style.setProperty("--c",n[p]),c.parentElement.title=N[p],c.setAttribute("aria-label",`${N[p]}: change color`)});const u=l==="off"?[]:Xe(n,ne[l]),i=c=>`<i style="--c:${c}"></i>`;a(".cb-bad").innerHTML=u.slice(0,4).map(c=>`<span>${i(c.a)}${c.b?`${i(c.b)} hard to tell apart`:" too dark"}</span>`).join(""),ea(a(".cb-pic"),n,X()&&R()!=="off",B()&&R()!=="off"?Ve(n,re()):null)};e.querySelectorAll("[data-a=cb] button").forEach(l=>l.addEventListener("click",()=>(te(l.dataset.v),o()))),e.querySelectorAll("[data-a=cb-sides] button").forEach(l=>l.addEventListener("click",()=>(j(l.dataset.v==="1"),o()))),t.forEach((l,n)=>l.addEventListener("input",()=>{const u=(se()??[]).filter((i,c)=>c!==n).map(i=>i[1]);D(n,[l.value.toLowerCase(),Ze(l.value,u)]),o()})),a("[data-a=cb-reset]").addEventListener("click",()=>(D(0,null),o())),s.addEventListener("change",()=>(oe(s.checked),s.checked&&J(),o()));const r=a("[data-a=cb-owners]");r.checked=K(),r.addEventListener("change",()=>V(r.checked)),o()}const oa={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},ca={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},la={ledges:"Ledges",facets:"Facets",plain:"Plain"},na={lava:"Lava",classic:"Classic"},ra={off:"Off",thin:"Thin",full:"Full"},ia={auto:"Auto",full:"Full",low:"Low",off:"Off"},da={auto:"Auto",high:"High",low:"Low"},H=["Game","Colors","Display","Sound","Advanced"],ha={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Colors:'<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},m=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,$=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,ua={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${G[0]}24 ${G[1]}8</span></h3>
    <div class="row">${z.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${he(e)} ${de[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${Q()}Sides</button></div>
    <p class="hint">Side colours: team matches, or any match with color blindness set. ${ue()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    <label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Colors:ta,Display:()=>`
    <h3>Interface</h3>
    ${m("mode",ge,oa)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${m("res",me,ca)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${m("rock",Se,la)}
    <h3>Rifts</h3>
    ${m("rift",ke,na)}
    <h3>Battle effects</h3>
    ${m("fx",Be,ia)}
    <p class="hint">Low is lighter on the graphics chip and looks nearly the same. Auto picks it on phones and tablets. Off is the plain look and sound.</p>
    <h3>Clouds</h3>
    ${m("clouds",Ne,ra)}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${$("master","Master")}${$("sfx","Effects")}${$("ambience","Ambience")}${$("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${ie.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${m("aq",ye,da)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function y(e,a,t,s){const o=[...e.querySelectorAll(`[data-a=${a}] button`)],r=()=>o.forEach(l=>l.classList.toggle("on",l.dataset.v===t()));o.forEach(l=>l.addEventListener("click",()=>{s(l.dataset.v),r()})),r()}function L(e,a,t,s){const o=e.querySelector(`[data-a=${a}]`);o.checked=t,o.addEventListener("change",()=>s(o.checked))}const pa={Game:e=>{for(const a of z)L(e,`labels-${a}`,je(a),t=>Ke(a,t));y(e,"sides",()=>Y()?"1":"0",a=>j(a==="1")),L(e,"ground",X(),a=>{Re(a),a&&J()}),L(e,"owners",K(),V),L(e,"weak",He(),We)},Colors:sa,Display:e=>{y(e,"mode",we,a=>Le(a)),y(e,"res",$e,a=>Me(a)),y(e,"rock",Ce,a=>Ae(a)),y(e,"rift",qe,a=>xe(a)),y(e,"fx",Fe,a=>Pe(a)),y(e,"clouds",Ue,a=>Ge(a))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const o=s.dataset.vol;s.value=String(Math.round(a.volumes[o]*100)),s.addEventListener("input",()=>a.setVolume(o,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),y(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{L(e,"rec",pe(),Ee);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),o=()=>ve().then(r=>{a.textContent=`${r} game${r===1?"":"s"} saved`,t.disabled=s.disabled=r===0});t.addEventListener("click",()=>void be()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&fe().then(o)}),o(),e.querySelector(".relay-field").replaceWith(fa())}};function ee(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function ba(e,a,t){const s=e.querySelector(".card"),o=t?[...H,"Controls"]:H,r=A(`<div class="tiles">${o.map(n=>`<button data-page="${n}"><svg viewBox="0 0 24 24" aria-hidden="true">${ha[n]}</svg>${n}</button>`).join("")}</div>`),l=(n,u)=>{const i=A(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${n}</h2></div>
        ${n==="Controls"?t():ua[n]()}
      </div>`);n!=="Controls"&&pa[n](i,a);const c=s.querySelector(":scope > .note");c&&i.querySelector(".page-head").append(c);const p=s.scrollTop,g=()=>{b(),c&&s.querySelector(":scope > h2").after(c),i.remove(),s.classList.remove("paged"),s.scrollTop=p,u.focus({preventScroll:!0})},b=ee(g);Z(e,b);const d=i.querySelector("[data-a=page-back]");d.addEventListener("click",g),s.classList.add("paged"),s.append(i),s.scrollTop=0,d.focus({preventScroll:!0})};return r.querySelectorAll("button").forEach(n=>n.addEventListener("click",()=>l(n.dataset.page,n))),r}function Ea(e,a){const t=A(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return Z(t,ee(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(ba(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function fa(){const e=A(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=Te(),a.disabled=!Ie,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>Oe(a.checked)),e}export{H as PAGES,ua as PAGE_HTML,ee as onEscape,fa as relayField,Ea as settingsScreen,ba as settingsTiles};
