import{bA as S,bB as A,bf as k,R as M,bC as x,bD as C,i as R,c as b,o as L,bE as T,bF as q,bG as D,bH as O,bI as _,bJ as I,bK as B,bL as F,bM as N,bN as U,bO as G,bP as P,bQ as V,bR as j,bS as H,bT as W,bU as K,bV as Q,bW as Y,bX as X,bY as z,bZ as J}from"./index-B2_nzsH5.js";import{r as Z,s as ee,T as ae}from"./ice-sKsomn0Y.js";import{o as v,E as te,C as se,s as oe,e as ce,a as le,c as ne,b as re,g as ie}from"./battleEffects-BBY08TYh.js";import{w as de,s as he}from"./weakSpots-DGhBQnnC.js";import{g as ue,s as pe}from"./setting-Rc-mbMHD.js";const be={auto:"Auto",mobile:"Mobile",desktop:"Desktop"},ve={sharp:"Sharp",balanced:"Balanced",fast:"Fast"},ye={ledges:"Ledges",facets:"Facets",plain:"Plain"},fe={lava:"Lava",classic:"Classic"},ge={off:"Off",thin:"Thin",full:"Full"},Se={auto:"Auto",full:"Full",low:"Low"},me={auto:"Auto",high:"High",low:"Low"},m=["Game","Display","Sound","Advanced"],ke={Game:'<circle cx="8" cy="8" r="2"/><circle cx="14" cy="6" r="2"/><circle cx="12" cy="12" r="2"/><rect x="5" y="17" width="14" height="4" rx="2"/>',Display:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',Sound:'<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',Advanced:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',Controls:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'},i=(e,a,t)=>`<div class="seg" data-a="${e}">${a.map(s=>`<button data-v="${s}">${t[s]}</button>`).join("")}</div>`,p=(e,a)=>`<label class="vol"><span>${a}</span><input type="range" min="0" max="100" data-vol="${e}"></label>`,Le={Game:()=>`
    <h3>Group labels <span class="grp-pic" aria-hidden="true">${S[0]}24 ${S[1]}8</span></h3>
    <div class="row">${k.map(e=>`<label class="check"><input type="checkbox" data-a="labels-${e}"> ${x(e)} ${M[e]}</label>`).join("")}</div>
    <h3>Who's who</h3>
    <div class="seg" data-a="sides"><button data-v="0">Players</button><button data-v="1">${C()}Sides</button></div>
    <p class="hint">Side colours: team matches only. ${R()?"Tap the team strip to switch":"Y switches"} in a match.</p>
    ${v.groundColors?'<label class="check"><input type="checkbox" data-a="ground"> Colour the ground each player holds</label>':""}
    <label class="check mouse-only"><input type="checkbox" data-a="owners"> Names on hover</label>
    <label class="check"><input type="checkbox" data-a="weak"> Show enemy weak spots</label>`,Display:()=>`
    <h3>Interface</h3>
    ${i("mode",B,be)}
    <p class="hint">Mobile mode uses bigger touch buttons and touch instructions. Auto picks it on phones and tablets.</p>
    <h3>Resolution</h3>
    ${i("res",F,ve)}
    <p class="hint">On a high-resolution screen, Balanced and Fast draw battles and the campaign map with fewer pixels. Try them if either stutters.</p>
    <h3>Rock</h3>
    ${i("rock",N,ye)}
    <h3>Rifts</h3>
    ${i("rift",U,fe)}
    ${v.groundColors?`<h3>Battle effects</h3>${i("fx",te,Se)}<p class="hint">Low is lighter on the graphics chip and looks nearly the same. Auto picks it on phones and tablets.</p><h3>Clouds</h3>${i("clouds",se,ge)}`:""}`,Sound:()=>`
    <h3>Volume</h3>
    <div class="vols">
      ${p("master","Master")}${p("sfx","Effects")}${p("ambience","Ambience")}${p("music","Music")}
    </div>
    <h3>Music</h3>
    <label class="vol"><span>Theme</span><select data-a="theme">
      <option value="auto">Varied (one per match)</option>
      ${A.map(e=>`<option value="${e.id}">${e.name}</option>`).join("")}
    </select></label>
    <h3>Audio quality</h3>
    ${i("aq",I,me)}
    <p class="hint">Low uses a lighter reverb and fewer sounds at once. Try it if the sound crackles or stutters. Auto picks Low on phones.</p>`,Advanced:()=>`
    <h3>Recording</h3>
    <label class="check"><input type="checkbox" data-a="rec"> Record my games (stays on this device)</label>
    <div class="row rec-actions">
      <span class="rec-count hint"></span>
      <button class="small" data-a="rec-dl">Download</button>
      <button class="small" data-a="rec-clear">Clear</button>
    </div>
    <p class="hint">Saves your orders, camera and selections to study how people play. Nothing is uploaded; Download gives you a file to share.</p>
    <div class="relay-field"></div>`};function n(e,a,t,s){const o=[...e.querySelectorAll(`[data-a=${a}] button`)],l=()=>o.forEach(r=>r.classList.toggle("on",r.dataset.v===t()));o.forEach(r=>r.addEventListener("click",()=>{s(r.dataset.v),l()})),l()}function h(e,a,t,s){const o=e.querySelector(`[data-a=${a}]`);o.checked=t,o.addEventListener("change",()=>s(o.checked))}const Ee={Game:e=>{for(const a of k)h(e,`labels-${a}`,ue(a),t=>pe(a,t));n(e,"sides",()=>z()?"1":"0",a=>X(a==="1")),v.groundColors&&h(e,"ground",ie(),re),h(e,"owners",O(),J),h(e,"weak",de(),he)},Display:e=>{n(e,"mode",V,a=>P(a)),n(e,"res",H,a=>j(a)),n(e,"rock",K,a=>W(a)),n(e,"rift",Y,a=>Q(a)),v.groundColors&&(n(e,"fx",ce,a=>oe(a)),n(e,"clouds",ne,a=>le(a)))},Sound:(e,a)=>{e.querySelectorAll("[data-vol]").forEach(s=>{const o=s.dataset.vol;s.value=String(Math.round(a.volumes[o]*100)),s.addEventListener("input",()=>a.setVolume(o,Number(s.value)/100))});const t=e.querySelector("[data-a=theme]");t.value=a.themePin,t.addEventListener("change",()=>a.setTheme(t.value)),n(e,"aq",()=>a.quality,s=>a.setQuality(s))},Advanced:e=>{h(e,"rec",T(),G);const a=e.querySelector(".rec-count"),t=e.querySelector("[data-a=rec-dl]"),s=e.querySelector("[data-a=rec-clear]"),o=()=>_().then(l=>{a.textContent=`${l} game${l===1?"":"s"} saved`,t.disabled=s.disabled=l===0});t.addEventListener("click",()=>void q()),s.addEventListener("click",()=>{confirm("Delete every saved recording on this device?")&&D().then(o)}),o(),e.querySelector(".relay-field").replaceWith($e())}};function E(e){const a=t=>{t.key==="Escape"&&(t.preventDefault(),t.stopImmediatePropagation(),e())};return addEventListener("keydown",a,!0),()=>removeEventListener("keydown",a,!0)}function we(e,a,t){const s=e.querySelector(".card"),o=t?[...m,"Controls"]:m,l=b(`<div class="tiles">${o.map(c=>`<button data-page="${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${ke[c]}</svg>${c}</button>`).join("")}</div>`),r=(c,w)=>{const d=b(`
      <div class="page">
        <div class="page-head"><button data-a="page-back" aria-label="Back">‹</button><h2>${c}</h2></div>
        ${c==="Controls"?t():Le[c]()}
      </div>`);c!=="Controls"&&Ee[c](d,a);const u=s.querySelector(":scope > .note");u&&d.querySelector(".page-head").append(u);const $=s.scrollTop,y=()=>{f(),u&&s.querySelector(":scope > h2").after(u),d.remove(),s.classList.remove("paged"),s.scrollTop=$,w.focus({preventScroll:!0})},f=E(y);L(e,f);const g=d.querySelector("[data-a=page-back]");g.addEventListener("click",y),s.classList.add("paged"),s.append(d),s.scrollTop=0,g.focus({preventScroll:!0})};return l.querySelectorAll("button").forEach(c=>c.addEventListener("click",()=>r(c.dataset.page,c))),l}function Te(e,a){const t=b(`
    <div class="screen modal">
      <div class="card">
        <h2>Settings</h2>
        <div class="row end"><button class="primary" data-a="back">Done</button></div>
      </div>
    </div>`);return L(t,E(()=>(t.querySelector("[data-a=page-back]")??t.querySelector("[data-a=back]")).click())),t.querySelector("h2").after(we(t,e)),t.querySelector("[data-a=back]").addEventListener("click",a),t}function $e(){const e=b(`
    <div class="field">
      <label>Multiplayer</label>
      <label class="check"><input type="checkbox" data-a="relay"> Hide my IP from other players (relay only)</label>
      <p class="hint"></p>
    </div>`),a=e.querySelector("[data-a=relay]"),t=e.querySelector(".hint");return a.checked=Z(),a.disabled=!ae,t.textContent="Everything goes through a relay server instead of straight between players: a little more delay. Takes effect the next time you join a room.",a.addEventListener("change",()=>ee(a.checked)),e}export{m as PAGES,Le as PAGE_HTML,E as onEscape,$e as relayField,Te as settingsScreen,we as settingsTiles};
