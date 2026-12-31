import{bC as W,bD as ee,bE as ae,bF as j,bG as te,bH as D,bI as se,bJ as K,bK as V,F as T,bL as Y,bM as oe,bN as Q,bO as B,g as N,bP as L,bQ as X,bR as P,bS as ce,G as F,bT as le,bU as ne,bV as G,bW as re,bg as z,R as ie,bX as de,i as he,d as A,o as J,bY as ue,bZ as be,b_ as pe,b$ as fe,c0 as ye,c1 as ve,c2 as ge,c3 as me,c4 as Se,c5 as Ee,c6 as ke,c7 as Le,c8 as we,c9 as Me,ca as $e,cb as Ce,cc as Ae,cd as qe,ce as xe}from"./index-B6vkmNx_.js";import{r as Re,s as Te,T as Ie}from"./ice-5YaavS6f.js";import{l as I,r as q,a as Oe,b as _e,E as De,C as Be,s as Ne,e as Pe,c as Fe,d as Ge}from"./sight-BId3OeRf.js";import{w as Ue,s as He}from"./weakSpots-C-LKZQZy.js";import{g as We,s as je}from"./setting-CdanCH5v.js";import{d as Ke}from"./weaves-D3PR7MGA.js";const Ve={off:"Off",rg:"Red-green",by:"Blue-yellow"},U=11,Ye=38;function Qe(e,a){const t=[];return e.forEach((s,o)=>{a.some(r=>I(q(s),r)[0]<Ye)&&t.push({a:s,b:null});for(const r of[...e.slice(o+1),T[F]])_e(s,r,a)<(r===T[F]?U*.7:U)&&t.push({a:s,b:r})}),t}const Xe=[["#4a7dff","Blue"],["#ff6b4a","Coral"],["#1f9a3a","Green"],["#dfe8ff","Ice"],["#2de2e6","Cyan"],["#ff3cac","Magenta"],["#7a1f2b","Maroon"],["#24356b","Navy"],["#ffffff","White"],["#d8b48a","Sand"]];function ze(e,a){const t=I(q(e),"normal");let s="Color",o=1/0;for(const[r,l]of[...P.rg,...P.by,...Xe]){const n=Oe(t,I(q(r),"normal"));n<o&&!a.includes(l)&&(o=n,s=l)}return s}const E=e=>e-Math.floor(e),k=(e,a,t)=>{const s=Math.min(1,Math.max(0,(t-e)/(a-e)));return s*s*(3-2*s)};function Je(e,a,t){const s=Math.abs(E(a)-.5),o=Math.abs(E(t)-.5);return .4+.6*[()=>1,()=>k(.18,.32,Math.abs(E((a+t)*.5)-.5)),()=>k(.2,.34,Math.hypot(s,o)),()=>k(.18,.32,Math.abs(E((a-t)*.36)-.5)),()=>k(.08,.2,Math.min(s,o)),()=>k(-.06,.06,(E(a*.5)-.5)*(E(t*.5)-.5)*8)][e]()}function Ze(e,a,t,s){const o=Math.min(2,window.devicePixelRatio||1),r=324,l=132,n=Math.round(r*o),u=Math.round(l*o);e.width=n,e.height=u;const i=e.getContext("2d"),c=i.createImageData(n,u),b=a.map(q),g=a.map((p,d)=>[r*(d%3+.5)/3+(d<3?-8:8),l*(d<3?.27:.74)]);for(let p=0,d=0;p<u;p++)for(let S=0;S<n;S++,d+=4){const y=S/o,f=p/o,M=y+5*Math.sin(f*.13)+2*Math.sin(f*.41+y*.1),$=f+4*Math.sin(y*.11)+2*Math.cos(y*.37);let x=0,R=1/0;for(let h=0;h<g.length;h++){const _=Math.hypot(M-g[h][0],($-g[h][1])*1.25);_<R&&(R=_,x=h)}const O=t?.3*k(62,50,R)*(s?Je(s[x],y/9,f/9):1):0;for(let h=0;h<3;h++)c.data[d+h]=[7,7,11][h]*(1-O)+b[x][h]*O;c.data[d+3]=255}i.putImageData(c,0,0),i.scale(o,o),a.forEach((p,d)=>{const[S,y]=g[d];i.strokeStyle=i.fillStyle=i.shadowColor=p,i.shadowBlur=6,i.lineWidth=2,i.beginPath(),i.arc(S-18,y,10,0,Math.PI*2),i.stroke();for(let f=0;f<22;f++){const M=4.6*Math.sqrt(f+.5),$=f*2.4+d;i.fillRect(S+18+M*Math.cos($)-1.5,y+M*Math.sin($)-1.5,3,3)}})}const ea=ee.map(e=>`<button data-v="${e}">${Ve[e]}</button>`).join(""),aa=()=>`
    <h3>Color blindness</h3>
    <div class="seg" data-a="cb">${ea}</div>
    <canvas class="cb-pic" role="img" aria-label="Six players' colors"></canvas>
    <div class="cb-set">
      <div class="cb-sw">${Array.from({length:W},(e,a)=>`<label class="sw on"><input type="color" data-pick="${a}"></label>`).join("")}<button class="small" data-a="cb-reset">Reset</button></div>
      <p class="hint">Tap a color to change it.</p>
      <div class="cb-bad" role="status"></div>
    </div>
    ${L.groundColors?`<label class="check"><input type="checkbox" data-a="patterns"> Patterns on each player's ground <span class="cb-rec">Recommended</span></label>`:""}
    <label class="check mouse-only"><input type="checkbox" data-a="cb-owners"> Names on hover <span class="cb-rec">Recommended</span></label>
    <div class="cb-many"><h3>Who's who <span class="cb-rec">Sides for more than six</span></h3>
    <div class="seg" data-a="cb-sides"><button data-v="0">Players</button><button data-v="1"><span class="cb-trio"></span>Sides</button></div>
    <p class="hint">Sides shows you, allies and enemies. Past six players, no set of colors stays apart.</p></div>`;function ta(e){const a=l=>e.querySelector(l),t=[...e.querySelectorAll("[data-pick]")],s=e.querySelector("[data-a=patterns]"),o=()=>{const l=ce(),n=T.slice(0,W);e.querySelectorAll("[data-a=cb] button").forEach(c=>c.classList.toggle("on",c.dataset.v===l)),e.querySelectorAll("[data-a=cb-sides] button").forEach(c=>c.classList.toggle("on",c.dataset.v===(Y()?"1":"0"))),e.querySelectorAll(".cb-rec").forEach(c=>c.hidden=l==="off");for(const c of[".cb-set",".cb-many"])a(c).hidden=l==="off";a("[data-a=cb-reset]").hidden=!oe(),a(".cb-trio").innerHTML=Q(),s&&(s.checked=B()),t.forEach((c,b)=>{c.value!==n[b]&&(c.value=n[b]),c.parentElement.style.setProperty("--c",n[b]),c.parentElement.title=N[b],c.setAttribute("aria-label",`${N[b]}: change color`)});const u=l==="off"?[]:Qe(n,le[l]),i=c=>`<i style="--c:${c}"></i>`;a(".cb-bad").innerHTML=u.slice(0,4).map(c=>`<span>${i(c.a)}${c.b?`${i(c.b)} hard to tell apart`:" too dark"}</span>`).join(""),Ze(a(".cb-pic"),n,L.groundColors&&X(),B()?Ke(n,ne()):null)};e.querySelectorAll("[data-a=cb] button").forEach(l=>l.addEventListener("click",()=>(ae(l.dataset.v),o()))),e.querySelectorAll("[data-a=cb-sides] button").forEach(l=>l.addEventListener("click",()=>(j(l.dataset.v==="1"),o()))),t.forEach((l,n)=>l.addEventListener("input",()=>{const u=(te()??[]).filter((i,c)=>c!==n).map(i=>i[1]);D(n,[l.value.toLowerCase(),ze(l.value,u)]),o()})),a("[data-a=cb-reset]").addEventListener("click",()=>(D(0,null),o())),s?.addEventListener("change",()=>(se(s.checked),o()));const r=a("[data-a=cb-owners]");r.checked=K(),r.addEventListener("change",()=>V(r.checked)),o()}const sa={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},oa={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},ca={ledges:"Ledges",facets:"Facets",plain:"Plain"},la={lava:"Lava",classic:"Classic"},na={off:"Off",thin:"Thin",full:"Full"},ra={auto:"Auto",full:"Full",low:"Low"},ia={auto:"Auto",high:"High",low:"Low"},H=["Game","Colors","Display","Sound","Advanced"],da={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Colors:'<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},m=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,C=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,ha={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${G[0]}24 ${G[1]}8</span></h3>
    <div class="row">${z.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${de(e)} ${ie[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${Q()}Sides</button></div>
    <p class="hint">Side colours: team matches, or any match with color blindness set. ${he()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    ${L.groundColors?'<label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>':""}
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Colors:aa,Display:()=>`
    <h3>Interface</h3>
    ${m("mode",ve,sa)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${m("res",ge,oa)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${m("rock",me,ca)}
    <h3>Rifts</h3>
    ${m("rift",Se,la)}
    ${L.groundColors?`<h3>Battle effects</h3>${m("fx",De,ra)}<p class="hint">Low is lighter on the graphics chip and looks nearly the same. Auto picks it on phones and tablets.</p><h3>Clouds</h3>${m("clouds",Be,na)}`:""}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${C("master","Master")}${C("sfx","Effects")}${C("ambience","Ambience")}${C("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${re.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${m("aq",ye,ia)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function v(e,a,t,s){const o=[...e.querySelectorAll(`[data-a=${a}] button`)],r=()=>o.forEach(l=>l.classList.toggle("on",l.dataset.v===t()));o.forEach(l=>l.addEventListener("click",()=>{s(l.dataset.v),r()})),r()}function w(e,a,t,s){const o=e.querySelector(`[data-a=${a}]`);o.checked=t,o.addEventListener("change",()=>s(o.checked))}const ua={Game:e=>{for(const a of z)w(e,`labels-${a}`,We(a),t=>je(a,t));v(e,"sides",()=>Y()?"1":"0",a=>j(a==="1")),L.groundColors&&w(e,"ground",X(),xe),w(e,"owners",K(),V),w(e,"weak",Ue(),He)},Colors:ta,Display:e=>{v(e,"mode",Le,a=>ke(a)),v(e,"res",Me,a=>we(a)),v(e,"rock",Ce,a=>$e(a)),v(e,"rift",qe,a=>Ae(a)),L.groundColors&&(v(e,"fx",Pe,a=>Ne(a)),v(e,"clouds",Ge,a=>Fe(a)))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const o=s.dataset.vol;s.value=String(Math.round(a.volumes[o]*100)),s.addEventListener("input",()=>a.setVolume(o,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),v(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{w(e,"rec",ue(),Ee);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),o=()=>fe().then(r=>{a.textContent=`${r} game${r===1?"":"s"} saved`,t.disabled=s.disabled=r===0});t.addEventListener("click",()=>void be()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&pe().then(o)}),o(),e.querySelector(".relay-field").replaceWith(pa())}};function Z(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function ba(e,a,t){const s=e.querySelector(".card"),o=t?[...H,"Controls"]:H,r=A(`<div class="tiles">${o.map(n=>`<button data-page="${n}"><svg viewBox="0 0 24 24" aria-hidden="true">${da[n]}</svg>${n}</button>`).join("")}</div>`),l=(n,u)=>{const i=A(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${n}</h2></div>
        ${n==="Controls"?t():ha[n]()}
      </div>`);n!=="Controls"&&ua[n](i,a);const c=s.querySelector(":scope > .note");c&&i.querySelector(".page-head").append(c);const b=s.scrollTop,g=()=>{p(),c&&s.querySelector(":scope > h2").after(c),i.remove(),s.classList.remove("paged"),s.scrollTop=b,u.focus({preventScroll:!0})},p=Z(g);J(e,p);const d=i.querySelector("[data-a=page-back]");d.addEventListener("click",g),s.classList.add("paged"),s.append(i),s.scrollTop=0,d.focus({preventScroll:!0})};return r.querySelectorAll("button").forEach(n=>n.addEventListener("click",()=>l(n.dataset.page,n))),r}function Ea(e,a){const t=A(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return J(t,Z(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(ba(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function pa(){const e=A(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=Re(),a.disabled=!Ie,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>Te(a.checked)),e}export{H as PAGES,ha as PAGE_HTML,Z as onEscape,pa as relayField,Ea as settingsScreen,ba as settingsTiles};
