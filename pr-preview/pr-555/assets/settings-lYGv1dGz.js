import{bA as m,bB as $,bf as f,R as M,bC as x,bD as A,i as R,c as b,o as k,bE as q,bF as T,bG as C,bH as D,bI as I,bJ as O,bK as _,bL as N,bM as B,bN as G,bO as U,bP as P,bQ as F,bR as j,bS as H,bT as V,bU as W,bV as K,bW as Q,bX as Y,bY as z,bZ as J}from"./index-DHVJ8Q6O.js";import{r as X,s as Z,T as ee}from"./ice-D5mKGGbF.js";import{w as ae,s as te}from"./weakSpots--uvdwNCN.js";import{g as se,s as oe}from"./setting-BsluJhE6.js";const ce={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},le={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},ne={ledges:"Ledges",facets:"Facets",plain:"Plain"},re={lava:"Lava",classic:"Classic"},ie={auto:"Auto",high:"High",low:"Low"},S=["Game","Display","Sound","Advanced"],de={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},d=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,u=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,he={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${m[0]}24 ${m[1]}8</span></h3>
    <div class="row">${f.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${x(e)} ${M[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${A()}Sides</button></div>
    <p class="hint">Side colours: team matches only. ${R()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Display:()=>`
    <h3>Interface</h3>
    ${d("mode",_,ce)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${d("res",N,le)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${d("rock",B,ne)}
    <h3>Rifts</h3>
    ${d("rift",G,re)}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${u("master","Master")}${u("sfx","Effects")}${u("ambience","Ambience")}${u("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${$.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${d("aq",O,ie)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function r(e,a,t,s){const o=[...e.querySelectorAll(`[data-a=${a}] button`)],l=()=>o.forEach(n=>n.classList.toggle("on",n.dataset.v===t()));o.forEach(n=>n.addEventListener("click",()=>{s(n.dataset.v),l()})),l()}function p(e,a,t,s){const o=e.querySelector(`[data-a=${a}]`);o.checked=t,o.addEventListener("change",()=>s(o.checked))}const ue={Game:e=>{for(const a of f)p(e,`labels-${a}`,se(a),t=>oe(a,t));r(e,"sides",()=>z()?"1":"0",a=>Y(a==="1")),p(e,"owners",D(),J),p(e,"weak",ae(),te)},Display:e=>{r(e,"mode",F,a=>P(a)),r(e,"res",H,a=>j(a)),r(e,"rock",W,a=>V(a)),r(e,"rift",Q,a=>K(a))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const o=s.dataset.vol;s.value=String(Math.round(a.volumes[o]*100)),s.addEventListener("input",()=>a.setVolume(o,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),r(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{p(e,"rec",q(),U);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),o=()=>I().then(l=>{a.textContent=`${l} game${l===1?"":"s"} saved`,t.disabled=s.disabled=l===0});t.addEventListener("click",()=>void T()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&C().then(o)}),o(),e.querySelector(".relay-field").replaceWith(be())}};function E(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function pe(e,a,t){const s=e.querySelector(".card"),o=t?[...S,"Controls"]:S,l=b(`<div class="tiles">${o.map(c=>`<button data-page="${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${de[c]}</svg>${c}</button>`).join("")}</div>`),n=(c,L)=>{const i=b(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${c}</h2></div>
        ${c==="Controls"?t():he[c]()}
      </div>`);c!=="Controls"&&ue[c](i,a);const h=s.querySelector(":scope > .note");h&&i.querySelector(".page-head").append(h);const w=s.scrollTop,v=()=>{y(),h&&s.querySelector(":scope > h2").after(h),i.remove(),s.classList.remove("paged"),s.scrollTop=w,L.focus({preventScroll:!0})},y=E(v);k(e,y);const g=i.querySelector("[data-a=page-back]");g.addEventListener("click",v),s.classList.add("paged"),s.append(i),s.scrollTop=0,g.focus({preventScroll:!0})};return l.querySelectorAll("button").forEach(c=>c.addEventListener("click",()=>n(c.dataset.page,c))),l}function Se(e,a){const t=b(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return k(t,E(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(pe(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function be(){const e=b(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=X(),a.disabled=!ee,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>Z(a.checked)),e}export{S as PAGES,he as PAGE_HTML,E as onEscape,be as relayField,Se as settingsScreen,pe as settingsTiles};
