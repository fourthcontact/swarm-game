import{G as h,M as m,aO as p,d as v,bq as $,e as y,br as g}from"./index-CV5DKLKr.js";function M(t,a,o,r,i){const e=n=>y(i?.names[n]??$(n)),l=t.factions.filter(n=>n.active&&n.id!==h).map(n=>`<tr class="${n.id===a?"me":""}${n.eliminated?" dead":""}">
        <td><i style="background:${m[n.id]}"></i>${e(n.id)}${n.id===a&&!g()?" (you)":""}</td>
        <td>${n.stats.spawned}</td><td>${n.stats.kills}</td><td>${n.stats.lost}</td><td>${n.stats.captured}</td><td>${n.stats.peak}</td>
        <td>${n.eliminated?p(n.eliminatedTick)+(n.resigned?" (resigned)":""):"—"}</td></tr>`).join(""),d=v(`
    <div class="screen modal dim">
      <div class="card wide end ${o?"win":"lose"}">
        <h1 class="result">${o?"Victory":"Defeat"}</h1>
        <p class="sub">${w(t,a)} · match time ${p(t.tick)}</p>
        <canvas class="chart"></canvas>
        <table class="stats">
          <thead><tr><th></th><th>Spawned</th><th>Kills</th><th>Lost</th><th>Captures</th><th>Peak</th><th>Out at</th></tr></thead>
          <tbody>${l}</tbody>
        </table>
        <div class="row end">
          <button data-a="quit">Menu</button>
          <button data-a="newmap">New map</button>
          <button class="primary" data-a="rematch">Rematch</button>
        </div>
      </div>
    </div>`);return i?k(d,i):(d.querySelector("[data-a=rematch]").addEventListener("click",r.rematch),d.querySelector("[data-a=newmap]").addEventListener("click",r.newMap),d.querySelector("[data-a=quit]").addEventListener("click",r.quit)),requestAnimationFrame(()=>R(d.querySelector(".chart"),t)),d}function k(t,a){const o=t.querySelector(".row.end");o.innerHTML=a.note?`<span class="hint${a.wait?" wait":""}">${a.wait?'<i class="spin small" aria-hidden="true"></i>':""}${a.note}</span>`:"";for(const r of a.buttons){const i=document.createElement("button");i.textContent=r.label,r.primary&&(i.className="primary"),i.addEventListener("click",r.on),o.appendChild(i)}}const T=t=>t.factions.filter(a=>a.active&&a.id!==h&&a.team!==t.winnerTeam&&a.eliminated).sort((a,o)=>o.eliminatedTick-a.eliminatedTick)[0];function w(t,a){if(t.winReason==="fallen"){const e=t.siege?.defenders??[];return e.length<=1?"The line broke: <b>your capital fell</b>":`The line broke: <b>${e.every(l=>l.lostAt>=0)?"every capital fell":"a capital fell"}</b>`}if(t.factions[a]?.resigned)return"You <b>resigned</b>";if(t.winnerTeam<0||!t.winReason)return t.factions[a]?.eliminated?"You were eliminated":"Match over";const o=t.winnerTeam===t.teamOf[a],r=t.factions.find(e=>e.active&&e.id!==h&&e.team===t.winnerTeam&&!e.eliminated)??t.factions.find(e=>e.team===t.winnerTeam),i=o?t.factions.filter(e=>e.active&&e.team===t.winnerTeam).length>1?"Your team":"You":r?$(r.id):"A rival";return t.winReason==="heart"?`${i} destroyed <b>the Bloom's heart</b>`:t.winReason==="citadel"?`${i} took <b>the citadel</b>`:t.winReason==="held"?`${i} <b>held the line</b>`:t.winReason==="resign"?`${i} won when the last player <b>resigned</b>`:t.winReason==="elimination"&&T(t)?.resigned?`${i} won when the last rival <b>resigned</b>`:`${i} won by <b>${t.winReason}</b>`}function R(t,a){const o=Math.min(2,window.devicePixelRatio||1),r=t.clientWidth,i=t.clientHeight;t.width=r*o,t.height=i*o;const e=t.getContext("2d");if(!e)return;e.scale(o,o);const l=a.factions.filter(s=>s.active&&s.id!==h).map(s=>({f:s.id,h:a.history[s.id]}));let d=2,n=10;for(const s of l){d=Math.max(d,s.h.length);for(const c of s.h)n=Math.max(n,c)}e.strokeStyle="rgba(120,140,200,0.15)",e.lineWidth=1;for(let s=1;s<4;s++){const c=i*s/4;e.beginPath(),e.moveTo(0,c),e.lineTo(r,c),e.stroke()}for(const s of l)e.strokeStyle=m[s.f],e.lineWidth=2,e.shadowColor=m[s.f],e.shadowBlur=8,e.beginPath(),s.h.forEach((c,u)=>{const b=u/(d-1)*r,f=i-c/n*(i-6)-3;u===0?e.moveTo(b,f):e.lineTo(b,f)}),e.stroke()}export{k as endButtons,M as endScreen,w as how};
