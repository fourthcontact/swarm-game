import{bC as j,bD as J,bE as Z,bF as W,bG as ee,bH as D,bI as ae,F as T,bJ as K,bK as te,bL as V,bM as B,g as N,bN as P,bO as se,G as F,bP as oe,bQ as k,bR as Y,bS as G,bT as ce,bg as Q,R as le,bU as ne,i as re,d as C,o as X,bV as ie,bW as de,bX as he,bY as ue,bZ as be,b_ as pe,b$ as fe,c0 as ye,c1 as ve,c2 as ge,c3 as Se,c4 as me,c5 as Ee,c6 as ke,c7 as Le,c8 as Me,c9 as we,ca as $e,cb as Ce,cc as Ae,cd as qe}from"./index-BtC56MFc.js";import{r as xe,s as Re,T as Te}from"./ice-ChCgj6Jp.js";import{l as I,r as A,a as Ie,b as Oe,E as _e,C as De,s as Be,e as Ne,c as Pe,d as Fe}from"./sight-DxcDlKZr.js";import{w as Ge,s as Ue}from"./weakSpots-CLQpjOqN.js";import{g as He,s as je}from"./setting-CZPbZU5m.js";const We={off:"Off",rg:"Red-green",by:"Blue-yellow"},U=11,Ke=38;function Ve(e,a){const t=[];return e.forEach((s,l)=>{a.some(c=>I(A(s),c)[0]<Ke)&&t.push({a:s,b:null});for(const c of[...e.slice(l+1),T[F]])Oe(s,c,a)<(c===T[F]?U*.7:U)&&t.push({a:s,b:c})}),t}const Ye=[["#4a7dff","Blue"],["#ff6b4a","Coral"],["#1f9a3a","Green"],["#dfe8ff","Ice"],["#2de2e6","Cyan"],["#ff3cac","Magenta"],["#7a1f2b","Maroon"],["#24356b","Navy"],["#ffffff","White"],["#d8b48a","Sand"]];function Qe(e,a){const t=I(A(e),"normal");let s="Color",l=1/0;for(const[c,r]of[...P.rg,...P.by,...Ye]){const n=Ie(t,I(A(c),"normal"));n<l&&!a.includes(r)&&(l=n,s=r)}return s}const m=e=>e-Math.floor(e),E=(e,a,t)=>{const s=Math.min(1,Math.max(0,(t-e)/(a-e)));return s*s*(3-2*s)};function Xe(e,a,t){const s=Math.abs(m(a)-.5),l=Math.abs(m(t)-.5);return .4+.6*[()=>1,()=>E(.18,.32,Math.abs(m((a+t)*.5)-.5)),()=>E(.2,.34,Math.hypot(s,l)),()=>E(.18,.32,Math.abs(m((a-t)*.36)-.5)),()=>E(.08,.2,Math.min(s,l)),()=>E(-.06,.06,(m(a*.5)-.5)*(m(t*.5)-.5)*8)][e]()}function ze(e,a,t,s){const l=Math.min(2,window.devicePixelRatio||1),c=324,r=132,n=Math.round(c*l),h=Math.round(r*l);e.width=n,e.height=h;const o=e.getContext("2d"),i=o.createImageData(n,h),q=a.map(A),v=a.map((b,d)=>[c*(d%3+.5)/3+(d<3?-8:8),r*(d<3?.27:.74)]);for(let b=0,d=0;b<h;b++)for(let S=0;S<n;S++,d+=4){const f=S/l,p=b/l,M=f+5*Math.sin(p*.13)+2*Math.sin(p*.41+f*.1),w=p+4*Math.sin(f*.11)+2*Math.cos(f*.37);let x=0,R=1/0;for(let u=0;u<v.length;u++){const _=Math.hypot(M-v[u][0],(w-v[u][1])*1.25);_<R&&(R=_,x=u)}const O=t?.3*E(62,50,R)*(s?Xe(x,f/9,p/9):1):0;for(let u=0;u<3;u++)i.data[d+u]=[7,7,11][u]*(1-O)+q[x][u]*O;i.data[d+3]=255}o.putImageData(i,0,0),o.scale(l,l),a.forEach((b,d)=>{const[S,f]=v[d];o.strokeStyle=o.fillStyle=o.shadowColor=b,o.shadowBlur=6,o.lineWidth=2,o.beginPath(),o.arc(S-18,f,10,0,Math.PI*2),o.stroke();for(let p=0;p<22;p++){const M=4.6*Math.sqrt(p+.5),w=p*2.4+d;o.fillRect(S+18+M*Math.cos(w)-1.5,f+M*Math.sin(w)-1.5,3,3)}})}const Je=J.map(e=>`<button data-v="${e}">${We[e]}</button>`).join(""),Ze=()=>`
    <h3>Color blindness</h3>
    <div class="seg" data-a="cb">${Je}</div>
    <canvas class="cb-pic" role="img" aria-label="Six players' colors"></canvas>
    <div class="cb-set">
      <div class="cb-sw">${Array.from({length:j},(e,a)=>`<label class="sw on"><input type="color" data-pick="${a}"></label>`).join("")}<button class="small" data-a="cb-reset">Reset</button></div>
      <p class="hint">Tap a color to change it.</p>
      <div class="cb-bad" role="status"></div>
    </div>
    ${k.groundColors?`<label class="check"><input type="checkbox" data-a="patterns"> Patterns on each player's ground <span class="cb-rec">Recommended</span></label>`:""}
    <div class="cb-many"><h3>More than six players <span class="cb-rec">Sides recommended</span></h3>
    <div class="seg" data-a="cb-sides"><button data-v="0">Players</button><button data-v="1"><span class="cb-trio"></span>Sides</button></div>
    <p class="hint">Past six, no set of colors stays apart. Sides shows you, allies and enemies.</p></div>`;function ea(e){const a=c=>e.querySelector(c),t=[...e.querySelectorAll("[data-pick]")],s=e.querySelector("[data-a=patterns]"),l=()=>{const c=se(),r=T.slice(0,j);e.querySelectorAll("[data-a=cb] button").forEach(o=>o.classList.toggle("on",o.dataset.v===c)),e.querySelectorAll("[data-a=cb-sides] button").forEach(o=>o.classList.toggle("on",o.dataset.v===(K()?"1":"0"))),e.querySelectorAll(".cb-rec").forEach(o=>o.hidden=c==="off");for(const o of[".cb-set",".cb-many"])a(o).hidden=c==="off";a("[data-a=cb-reset]").hidden=!te(),a(".cb-trio").innerHTML=V(),s&&(s.checked=B()),t.forEach((o,i)=>{o.value!==r[i]&&(o.value=r[i]),o.parentElement.style.setProperty("--c",r[i]),o.parentElement.title=N[i],o.setAttribute("aria-label",`${N[i]}: change color`)});const n=c==="off"?[]:Ve(r,oe[c]),h=o=>`<i style="--c:${o}"></i>`;a(".cb-bad").innerHTML=n.slice(0,4).map(o=>`<span>${h(o.a)}${o.b?`${h(o.b)} hard to tell apart`:" too dark"}</span>`).join(""),ze(a(".cb-pic"),r,k.groundColors&&Y(),B())};e.querySelectorAll("[data-a=cb] button").forEach(c=>c.addEventListener("click",()=>(Z(c.dataset.v),l()))),e.querySelectorAll("[data-a=cb-sides] button").forEach(c=>c.addEventListener("click",()=>(W(c.dataset.v==="1"),l()))),t.forEach((c,r)=>c.addEventListener("input",()=>{const n=(ee()??[]).filter((h,o)=>o!==r).map(h=>h[1]);D(r,[c.value.toLowerCase(),Qe(c.value,n)]),l()})),a("[data-a=cb-reset]").addEventListener("click",()=>(D(0,null),l())),s?.addEventListener("change",()=>(ae(s.checked),l())),l()}const aa={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},ta={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},sa={ledges:"Ledges",facets:"Facets",plain:"Plain"},oa={lava:"Lava",classic:"Classic"},ca={off:"Off",thin:"Thin",full:"Full"},la={auto:"Auto",full:"Full",low:"Low"},na={auto:"Auto",high:"High",low:"Low"},H=["Game","Colors","Display","Sound","Advanced"],ra={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Colors:'<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},g=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,$=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,ia={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${G[0]}24 ${G[1]}8</span></h3>
    <div class="row">${Q.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${ne(e)} ${le[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${V()}Sides</button></div>
    <p class="hint">Side colours: team matches only. ${re()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    ${k.groundColors?'<label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>':""}
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Colors:Ze,Display:()=>`
    <h3>Interface</h3>
    ${g("mode",fe,aa)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${g("res",ye,ta)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${g("rock",ve,sa)}
    <h3>Rifts</h3>
    ${g("rift",ge,oa)}
    ${k.groundColors?`<h3>Battle effects</h3>${g("fx",_e,la)}<p class="hint">Low is lighter on the graphics chip and looks nearly the same. Auto picks it on phones and tablets.</p><h3>Clouds</h3>${g("clouds",De,ca)}`:""}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${$("master","Master")}${$("sfx","Effects")}${$("ambience","Ambience")}${$("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${ce.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${g("aq",pe,na)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function y(e,a,t,s){const l=[...e.querySelectorAll(`[data-a=${a}] button`)],c=()=>l.forEach(r=>r.classList.toggle("on",r.dataset.v===t()));l.forEach(r=>r.addEventListener("click",()=>{s(r.dataset.v),c()})),c()}function L(e,a,t,s){const l=e.querySelector(`[data-a=${a}]`);l.checked=t,l.addEventListener("change",()=>s(l.checked))}const da={Game:e=>{for(const a of Q)L(e,`labels-${a}`,He(a),t=>je(a,t));y(e,"sides",()=>K()?"1":"0",a=>W(a==="1")),k.groundColors&&L(e,"ground",Y(),Ae),L(e,"owners",ue(),qe),L(e,"weak",Ge(),Ue)},Colors:ea,Display:e=>{y(e,"mode",Ee,a=>me(a)),y(e,"res",Le,a=>ke(a)),y(e,"rock",we,a=>Me(a)),y(e,"rift",Ce,a=>$e(a)),k.groundColors&&(y(e,"fx",Ne,a=>Be(a)),y(e,"clouds",Fe,a=>Pe(a)))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const l=s.dataset.vol;s.value=String(Math.round(a.volumes[l]*100)),s.addEventListener("input",()=>a.setVolume(l,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),y(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{L(e,"rec",ie(),Se);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),l=()=>be().then(c=>{a.textContent=`${c} game${c===1?"":"s"} saved`,t.disabled=s.disabled=c===0});t.addEventListener("click",()=>void de()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&he().then(l)}),l(),e.querySelector(".relay-field").replaceWith(ua())}};function z(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function ha(e,a,t){const s=e.querySelector(".card"),l=t?[...H,"Controls"]:H,c=C(`<div class="tiles">${l.map(n=>`<button data-page="${n}"><svg viewBox="0 0 24 24" aria-hidden="true">${ra[n]}</svg>${n}</button>`).join("")}</div>`),r=(n,h)=>{const o=C(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${n}</h2></div>
        ${n==="Controls"?t():ia[n]()}
      </div>`);n!=="Controls"&&da[n](o,a);const i=s.querySelector(":scope > .note");i&&o.querySelector(".page-head").append(i);const q=s.scrollTop,v=()=>{b(),i&&s.querySelector(":scope > h2").after(i),o.remove(),s.classList.remove("paged"),s.scrollTop=q,h.focus({preventScroll:!0})},b=z(v);X(e,b);const d=o.querySelector("[data-a=page-back]");d.addEventListener("click",v),s.classList.add("paged"),s.append(o),s.scrollTop=0,d.focus({preventScroll:!0})};return c.querySelectorAll("button").forEach(n=>n.addEventListener("click",()=>r(n.dataset.page,n))),c}function ga(e,a){const t=C(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return X(t,z(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(ha(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function ua(){const e=C(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=xe(),a.disabled=!Te,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>Re(a.checked)),e}export{H as PAGES,ia as PAGE_HTML,z as onEscape,ua as relayField,ga as settingsScreen,ha as settingsTiles};
