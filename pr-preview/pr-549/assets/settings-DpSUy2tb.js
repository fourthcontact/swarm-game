import{c as i,bA as R,bB as A,i as T,bC as M,bD as x,bE as O,bF as I,bG as _,bH as C,bI as D,bJ as B,bK as F,bL as N,bM as U,bN as j,bO as P,bP as W,bQ as H,bR as Q,bS as K,bT as V,bU as Y,bV as G,bW as J,bX as X}from"./index-CzLAKBn8.js";import{r as z,s as Z,T as ee}from"./ice-C8ZQ0zcC.js";import{w as ae,s as te}from"./weakSpots-BiE0xxzC.js";const se={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},oe={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},ce={ledges:"Ledges",facets:"Facets",plain:"Plain"},ne={lava:"Lava",classic:"Classic"},le={auto:"Auto",high:"High",low:"Low"};function re(t,o){const s=(e,q)=>`<label class="vol"><span>${q}</span><input type="range" min="0" max="100" value="${Math.round(t.volumes[e]*100)}" data-vol="${e}"></label>`,a=i(`
    <div class="settings">
      <h3>Interface</h3>
      <div class="seg" data-a="mode">${R.map(e=>`<button data-v="${e}">${se[e]}</button>`).join("")}</div>
      <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
      <h3>Who's who</h3>
      <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${A()}Sides</button></div>
      <p class="hint">Side colours: team matches only. ${T()?"Tap the team strip to switch":"Y switches"} in a match.</p>
      <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
      <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>
      <h3>Resolution</h3>
      <div class="seg" data-a="res">${M.map(e=>`<button data-v="${e}">${oe[e]}</button>`).join("")}</div>
      <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
      <h3>Rock</h3>
      <div class="seg" data-a="rock">${x.map(e=>`<button data-v="${e}">${ce[e]}</button>`).join("")}</div>
      <h3>Rifts</h3>
      <div class="seg" data-a="rift">${O.map(e=>`<button data-v="${e}">${ne[e]}</button>`).join("")}</div>
      <h3>Sound</h3>
      <div class="vols">
        ${s("master","Master")}${s("sfx","Effects")}${s("ambience","Ambience")}${s("music","Music")}
      </div>
      <label class="vol"><span>Theme</span><select data-a="theme">
        <option value="auto">Varied (one per match)</option>
        ${I.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
      </select></label>
      <h3>Audio quality</h3>
      <div class="seg" data-a="aq">${_.map(e=>`<button data-v="${e}">${le[e]}</button>`).join("")}</div>
      <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>
      <h3>Recording</h3>
      <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
      <div class="row rec-actions">
        <span class="rec-count hint"></span>
        <button class="small" data-a="rec-dl">Download</button>
        <button class="small" data-a="rec-clear">Clear</button>
      </div>
      <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    </div>`),d=[...a.querySelectorAll("[data-a=mode] button")],h=()=>d.forEach(e=>e.classList.toggle("on",e.dataset.v===K()));d.forEach(e=>e.addEventListener("click",()=>{C(e.dataset.v),h(),o()})),h();const u=[...a.querySelectorAll("[data-a=sides] button")],v=()=>u.forEach(e=>e.classList.toggle("on",e.dataset.v===(V()?"1":"0")));u.forEach(e=>e.addEventListener("click",()=>{D(e.dataset.v==="1"),v()})),v();const c=a.querySelector("[data-a=owners]");c.checked=B(),c.addEventListener("change",()=>F(c.checked));const n=a.querySelector("[data-a=weak]");n.checked=ae(),n.addEventListener("change",()=>te(n.checked));const b=[...a.querySelectorAll("[data-a=res] button")],p=()=>b.forEach(e=>e.classList.toggle("on",e.dataset.v===Y()));b.forEach(e=>e.addEventListener("click",()=>{N(e.dataset.v),p()})),p();const m=[...a.querySelectorAll("[data-a=rock] button")],y=()=>m.forEach(e=>e.classList.toggle("on",e.dataset.v===G()));m.forEach(e=>e.addEventListener("click",()=>{U(e.dataset.v),y()})),y();const g=[...a.querySelectorAll("[data-a=rift] button")],k=()=>g.forEach(e=>e.classList.toggle("on",e.dataset.v===J()));g.forEach(e=>e.addEventListener("click",()=>{j(e.dataset.v),k()})),k();const f=[...a.querySelectorAll("[data-a=aq] button")],E=()=>f.forEach(e=>e.classList.toggle("on",e.dataset.v===t.quality));f.forEach(e=>e.addEventListener("click",()=>{t.setQuality(e.dataset.v),E()})),E(),a.querySelectorAll("[data-vol]").forEach(e=>e.addEventListener("input",()=>t.setVolume(e.dataset.vol,Number(e.value)/100)));const l=a.querySelector("[data-a=theme]");l.value=t.themePin,l.addEventListener("change",()=>t.setTheme(l.value));const r=a.querySelector("[data-a=rec]"),$=a.querySelector(".rec-count"),S=a.querySelector("[data-a=rec-dl]"),L=a.querySelector("[data-a=rec-clear]"),w=()=>X().then(e=>{$.textContent=`${e} game${e===1?"":"s"} saved`,S.disabled=L.disabled=e===0});return r.checked=P(),r.addEventListener("change",()=>W(r.checked)),S.addEventListener("click",()=>void H()),L.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&Q().then(w)}),w(),a}function ve(t,o){const s=i(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="fields"></div>
        <div class="relay-field"></div>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return s.querySelector(".fields").replaceWith(re(t,()=>{})),s.querySelector(".relay-field").replaceWith(ie()),s.querySelector("[data-a=back]").addEventListener("click",o),s}function ie(){const t=i(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),o=t.querySelector("[data-a=relay]"),s=t.querySelector(".hint");return o.checked=z(),o.disabled=!ee,s.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",o.addEventListener("change",()=>Z(o.checked)),t}export{ie as relayField,re as settingsFields,ve as settingsScreen};
