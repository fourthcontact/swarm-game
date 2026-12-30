import{bA as f,bB as M,bf as m,R as x,bC as A,bD as C,i as R,c as b,o as k,bE as q,bF as T,bG as D,bH as O,bI as _,bJ as I,bK as B,bL as G,bM as N,bN as U,bO as F,bP as P,bQ as V,bR as j,bS as H,bT as W,bU as K,bV as Q,bW as Y,bX as z,bY as J,bZ as X}from"./index-DHLoYl_j.js";import{r as Z,s as ee,T as ae}from"./ice-CMCRoKuh.js";import{o as L,C as te,s as se,c as oe,a as ce,g as le}from"./clouds-BXURU6IJ.js";import{w as ne,s as re}from"./weakSpots-BmrwxJdG.js";import{g as ie,s as de}from"./setting-RpGI2cST.js";const he={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},ue={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},pe={ledges:"Ledges",facets:"Facets",plain:"Plain"},be={lava:"Lava",classic:"Classic"},ve={off:"Off",thin:"Thin",full:"Full"},ye={auto:"Auto",high:"High",low:"Low"},S=["Game","Display","Sound","Advanced"],ge={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},i=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,p=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,fe={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${f[0]}24 ${f[1]}8</span></h3>
    <div class="row">${m.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${A(e)} ${x[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${C()}Sides</button></div>
    <p class="hint">Side colours: team matches only. ${R()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Display:()=>`
    <h3>Interface</h3>
    ${i("mode",B,he)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${i("res",G,ue)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${i("rock",N,pe)}
    <h3>Rifts</h3>
    ${i("rift",U,be)}
    ${L.groundColors?`<h3>Clouds</h3>${i("clouds",te,ve)}<h3>Ground</h3><label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>`:""}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${p("master","Master")}${p("sfx","Effects")}${p("ambience","Ambience")}${p("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${M.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${i("aq",I,ye)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function r(e,a,t,s){const o=[...e.querySelectorAll(`[data-a=${a}] button`)],l=()=>o.forEach(n=>n.classList.toggle("on",n.dataset.v===t()));o.forEach(n=>n.addEventListener("click",()=>{s(n.dataset.v),l()})),l()}function h(e,a,t,s){const o=e.querySelector(`[data-a=${a}]`);o.checked=t,o.addEventListener("change",()=>s(o.checked))}const Se={Game:e=>{for(const a of m)h(e,`labels-${a}`,ie(a),t=>de(a,t));r(e,"sides",()=>J()?"1":"0",a=>z(a==="1")),h(e,"owners",O(),X),h(e,"weak",ne(),re)},Display:e=>{r(e,"mode",V,a=>P(a)),r(e,"res",H,a=>j(a)),r(e,"rock",K,a=>W(a)),r(e,"rift",Y,a=>Q(a)),L.groundColors&&(r(e,"clouds",oe,a=>se(a)),h(e,"ground",le(),ce))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const o=s.dataset.vol;s.value=String(Math.round(a.volumes[o]*100)),s.addEventListener("input",()=>a.setVolume(o,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),r(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{h(e,"rec",q(),F);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),o=()=>_().then(l=>{a.textContent=`${l} game${l===1?"":"s"} saved`,t.disabled=s.disabled=l===0});t.addEventListener("click",()=>void T()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&D().then(o)}),o(),e.querySelector(".relay-field").replaceWith(ke())}};function E(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function me(e,a,t){const s=e.querySelector(".card"),o=t?[...S,"Controls"]:S,l=b(`<div class="tiles">${o.map(c=>`<button data-page="${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${ge[c]}</svg>${c}</button>`).join("")}</div>`),n=(c,$)=>{const d=b(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${c}</h2></div>
        ${c==="Controls"?t():fe[c]()}
      </div>`);c!=="Controls"&&Se[c](d,a);const u=s.querySelector(":scope > .note");u&&d.querySelector(".page-head").append(u);const w=s.scrollTop,v=()=>{y(),u&&s.querySelector(":scope > h2").after(u),d.remove(),s.classList.remove("paged"),s.scrollTop=w,$.focus({preventScroll:!0})},y=E(v);k(e,y);const g=d.querySelector("[data-a=page-back]");g.addEventListener("click",v),s.classList.add("paged"),s.append(d),s.scrollTop=0,g.focus({preventScroll:!0})};return l.querySelectorAll("button").forEach(c=>c.addEventListener("click",()=>n(c.dataset.page,c))),l}function xe(e,a){const t=b(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return k(t,E(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(me(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function ke(){const e=b(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=Z(),a.disabled=!ae,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>ee(a.checked)),e}export{S as PAGES,fe as PAGE_HTML,E as onEscape,ke as relayField,xe as settingsScreen,me as settingsTiles};
