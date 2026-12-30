import{bv as j,D as I,c as _,S as A,b_ as z,W as F,C as B,b$ as P,bx as U,c0 as x,x as Y,bE as D,c1 as H,bw as V,be as W,c2 as G,n as X,c3 as S,F as w,B as Z,d as J,c4 as k,L as M,P as O,bu as K,c5 as q,by as Q,c6 as N,c7 as ee,t as C,c8 as ae,c9 as te,ca as se}from"./index-DHLoYl_j.js";import{a as $}from"./teamColors-B6Tz7YI_.js";function oe(m){return j.map(v=>`<option value="${v}"${v===m?" selected":""}>${I[v]}</option>`).join("")}const T=[...M.map(m=>({name:`1v1 vs ${O[m]}`,seed:`rec-duel-${m}`,size:"small",caves:"off",bots:[m]})),{name:"4-player FFA",seed:"rec-ffa-4",size:"medium",caves:"off",bots:["random","random","random"]},{name:"1v1 on Caves",seed:"rec-caves",size:"small",caves:"full",bots:["random"]},{name:"1v1 on Cave belt",seed:"rec-belt",size:"small",caves:"belt",bots:["random"]},{name:"6 players, large",seed:"rec-ffa-6",size:"large",caves:"off",bots:["random","random","random","random","random"]},{name:"12 players, giant",seed:"rec-ffa-12",size:"giant",caves:"off",bots:Array.from({length:11},()=>"random")},{name:"3-player FFA, domination",seed:"rec-dom-3",size:"medium",caves:"off",bots:["random","random"],domShare:.5}];function le(m){const v=_(`
    <div class="mapfields">
      <div class="field two">
        <div>
          <label>Map size</label>
          <div class="seg" data-a="size">
            ${Object.keys(A).map(s=>`<button data-v="${s}">${A[s]}</button>`).join("")}
          </div>
        </div>
        <div>
          <label>Terrain</label>
          <div class="seg" data-a="terrain">
            ${z.map(s=>`<button data-v="${s}">${s[0].toUpperCase()+s.slice(1)}</button>`).join("")}
          </div>
        </div>
      </div>
      <div class="field">
        <label>Ground <small>open, a ring of caves around the center, or one big cave system</small></label>
        <div class="seg" data-a="caves">
          ${F.map(s=>`<button data-v="${s}">${B[s]}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Map <small>how the nests are spread</small></label>
        <div class="seg wrap" data-a="layout">
          ${["random",...P].map(s=>`<button data-v="${s}">${U[s]}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Events <small>wild swarms, drops, the Colossus</small></label>
        <div class="seg" data-a="events">
          ${x.map(s=>`<button data-v="${s}">${s[0].toUpperCase()+s.slice(1)}</button>`).join("")}
        </div>
      </div>
    </div>`),e=["size","terrain","caves","layout","events"];for(const s of e)v.querySelector(`[data-a=${s}]`).addEventListener("click",o=>{const u=o.target.dataset.v,b=o.target.closest("button");u&&!b?.disabled&&m({[s]:u})});return{el:v,render:(s,o=!1,u={})=>{for(const b of e){const h=u[b]??s[b];v.querySelectorAll(`[data-a=${b}] button`).forEach(c=>{c.classList.toggle("on",c.dataset.v===h),c.disabled=(o||u[b]!==void 0)&&c.dataset.v!==h})}}}}function ie(m,v){const e=Y();let E=C(),s=null;const o=_(`
    <div class="screen modal">
      <div class="card setup">
        <h2>Skirmish</h2>
        ${D()?`<div class="field">
          <label>Recording session <small>fixed matchups on fixed seeds, so games compare</small></label>
          <select data-a="scenario"><option value="">Custom</option>${T.map((t,a)=>`<option value="${a}">${t.name}</option>`).join("")}</select>
        </div>`:""}
        <div class="field">
          <label>Your color</label>
          <div class="swatches"></div>
        </div>
        <div class="field">
          <label>Match type <small class="mode-blurb"></small></label>
          <div class="seg wrap" data-a="matchmode">
            ${H.map(t=>`<button data-v="${t}">${V[t]}</button>`).join("")}
          </div>
        </div>
        <div class="field">
          <label>Rules</label>
          <div class="rules-seg"></div>
        </div>
        <div class="field waves">
          <label>Waves <small>how big and how often; harder holds longer</small></label>
          <div class="seg" data-a="waves">
            ${W.map((t,a)=>`<button data-v="${a}">${t}</button>`).join("")}
          </div>
        </div>
        <div class="field opponents">
          <label>Opponents <small>bots</small></label>
          <div class="bots"></div>
          <div class="row">
            <button class="small" data-a="add">+ Add bot</button>
            <label class="check"><input type="checkbox" data-a="teams"> Teams (you are team A)</label>
          </div>
        </div>
        <div class="mapfields"></div>
        <div class="field">
          <label>Game speed</label>
          <div class="speed"></div>
        </div>
        <div class="field">
          <label>Map seed</label>
          <div class="row"><input class="seed" spellcheck="false"><button class="small icon" data-a="dice" title="Random seed">⟳</button></div>
        </div>
        <p class="problem" hidden></p>
        <div class="row end">
          <button data-a="back">Back</button>
          <button class="primary" data-a="start">Start match</button>
        </div>
      </div>
    </div>`),u=le(t=>{Object.assign(e,t),n()});o.querySelector(".mapfields").replaceWith(u.el),o.querySelector(".speed").replaceWith(G()),o.querySelector(".rules-seg").replaceWith(X(e.rules,t=>e.rules=t).el);const b=o.querySelector(".swatches"),h=o.querySelector(".bots"),c=o.querySelector(".seed"),y=o.querySelector("[data-a=teams]");c.value=E,y.checked=e.teams;const L=()=>new Set([e.color,...e.bots.map(t=>t.faction)]),R=()=>S.find(t=>!L().has(t))??-1,g=o.querySelector("[data-a=scenario]");g?.addEventListener("change",()=>{if(s=T[Number(g.value)]??null,!s)return n();const t=e.bots[0]?.difficulty??1,a=S.filter(l=>l!==e.color);e.size=s.size,e.terrain="standard",e.caves=s.caves,e.layout="random",e.events="normal",e.teams=!1,e.mode="conquest",y.checked=!1,e.bots=s.bots.map((l,i)=>({faction:a[i],difficulty:t,personality:l,team:i+1})),c.value=s.seed,n()}),o.addEventListener("click",t=>{const a=t.target;s&&a.tagName!=="SELECT"&&a.closest(".seg:not([data-a=speed]), .swatches, .bots, [data-a=add], [data-a=dice]")&&(s=null)},{capture:!0}),o.addEventListener("change",t=>{const a=t.target;s&&a!==g&&a.dataset.a!=="diff"&&(s=null,n())}),c.addEventListener("input",()=>s=null);const n=()=>{g&&!s&&(g.value=""),b.innerHTML=w.slice(0,Z).map((d,r)=>`<button class="sw${r===e.color?" on":""}" data-c="${r}" style="--c:${d}" title="${J[r]}"></button>`).join(""),h.innerHTML=e.bots.map((d,r)=>`
        <div class="bot" data-i="${r}">
          <button class="sw small on" data-a="color" style="--c:${w[d.faction]}" title="Change color"></button>
          <select data-a="diff" title="${k[d.difficulty]??""}">${oe(d.difficulty)}</select>
          <select data-a="pers">${["random",...M].map(p=>`<option value="${p}"${p===d.personality?" selected":""}>${O[p]}</option>`).join("")}</select>
          <select data-a="team" ${e.teams?"":"hidden"}>${S.map(p=>`<option value="${p}"${p===d.team?" selected":""}>Team ${K(p)}${p===0?" (ally)":""}</option>`).join("")}</select>
          ${e.mode==="stronghold"?`<button class="small icon crown${r===e.holder?" on":""}" data-a="holder" title="${r===e.holder?"Holds the stronghold":"Hold the stronghold"}">♛</button>`:""}
          <button class="small icon" data-a="del" title="Remove" ${e.bots.length<=1?"disabled":""}>✕</button>
        </div>`).join(""),o.querySelector("[data-a=add]").disabled=e.bots.length>=q-1,e.holder>=e.bots.length&&(e.holder=0),o.querySelectorAll("[data-a=matchmode] button").forEach(d=>d.classList.toggle("on",d.dataset.v===e.mode)),o.querySelectorAll("[data-a=waves] button").forEach(d=>d.classList.toggle("on",Number(d.dataset.v)===e.waves)),o.querySelector(".mode-blurb").textContent=Q[e.mode],o.querySelector(".waves").hidden=e.mode!=="hold",o.querySelector(".opponents").hidden=e.mode==="hold";const t=e.mode==="hold"||e.mode==="stronghold";e.mode==="hold"&&e.events==="off"&&(e.events="calm"),u.render(e,!1,t?{caves:"off"}:{});const a=u.el.querySelector("[data-a=events] button[data-v=off]");e.mode==="hold"&&(a.disabled=!0);const l=N(e),i=ee(e),f=o.querySelector(".problem");f.hidden=!l,f.textContent=i?`${i}, or remove a bot.`:l?`${l}: change the teams, or pick another match type.`:"",o.querySelector("[data-a=start]").disabled=!!l};return o.querySelector("[data-a=matchmode]").addEventListener("click",t=>{const a=t.target.dataset.v;a&&(e.mode=a,n())}),o.querySelector("[data-a=waves]").addEventListener("click",t=>{const a=t.target.dataset.v;a!==void 0&&(e.waves=Number(a),n())}),b.addEventListener("click",t=>{const a=Number(t.target.dataset.c);if(Number.isNaN(a))return;const l=e.bots.find(i=>i.faction===a);l&&(l.faction=e.color),e.color=a,n()}),h.addEventListener("click",t=>{const a=t.target,l=a.closest(".bot");if(!l)return;const i=e.bots[Number(l.dataset.i)];if(a.dataset.a==="del"&&e.bots.length>1){const f=Number(l.dataset.i);e.bots.splice(f,1),e.holder>f&&e.holder--,n()}else if(a.dataset.a==="holder")e.holder=Number(l.dataset.i),n();else if(a.dataset.a==="color"){const f=L();for(let d=1;d<=S.length;d++){const r=(i.faction+d)%S.length;if(!f.has(r)){i.faction=r;break}}n()}}),h.addEventListener("change",t=>{const a=t.target,l=a.closest(".bot"),i=e.bots[Number(l.dataset.i)];a.dataset.a==="diff"&&(i.difficulty=Number(a.value),a.title=k[i.difficulty]??""),a.dataset.a==="pers"&&(i.personality=a.value),a.dataset.a==="team"&&(i.team=Number(a.value),$(e,f=>f===Number(l.dataset.i)),n())}),o.querySelector("[data-a=add]").addEventListener("click",()=>{const t=R();if(t<0||e.bots.length>=q-1)return;const a=e.bots[e.bots.length-1];e.bots.push({faction:t,difficulty:a?.difficulty??1,personality:"random",team:e.bots.length+1}),$(e,l=>l===e.bots.length-1),n()}),y.addEventListener("change",()=>{e.teams=y.checked,e.teams&&e.bots.forEach((t,a)=>t.team=a%2===0?1:0),$(e,()=>!0),n()}),o.querySelector("[data-a=dice]").addEventListener("click",()=>{E=C(),c.value=E}),o.querySelector("[data-a=back]").addEventListener("click",v),o.querySelector("[data-a=start]").addEventListener("click",()=>{if(ae(e),N(e))return n();te(e);const t=se(e,c.value);s?.domShare&&(t.domShare=s.domShare),m(t,s?.name)}),n(),o}export{oe as difficultyOptions,le as mapFields,ie as skirmishSetup};
