import{B as M,bO as B,D as P,c as R,S as w,bb as U,V as Y,C as H,bd as x,bQ as D,bc as V,x as W,bX as X,ba as G,bP as Z,be as K,bY as Q,n as J,bZ as L,F as _,d as ee,b_ as C,L as I,P as j,bN as ae,b$ as N,bR as te,c0 as q,c1 as se,t as k,c2 as oe,c3 as le,c4 as ne}from"./index-C-yMAvxV.js";const T={2:[[0,4,2,6,10,8],[1,5,3,9,11,7]],3:[[0,4,6,10],[1,5,9,11],[2,3,8,7]],4:[[0,6,10],[1,4,9],[2,8,7],[3,5,11]],6:[[0,10],[4,6],[1,9],[5,11],[2,8],[3,7]]};function de(n){return n<2||n>6?null:T[n]??T[n===5?6:4]}function re(n,c,e,p){const t=c.map(d=>n.filter(r=>r.team===d).length);let o=[],v=-1;const m=[],b=new Array(e.length).fill(!1),l=d=>{if(d===c.length){let r=0;c.forEach(($,g)=>{const u=e[m[g]],s=u.filter(a=>p.has(a)).length;r+=Math.min(t[g],s)*1e3;for(const a of n)a.team===$&&u.includes(a.color)&&(r+=a.pinned?1e6:1)}),r>v&&(v=r,o=m.slice());return}for(let r=0;r<e.length;r++)b[r]||(b[r]=!0,m[d]=r,l(d+1),b[r]=!1)};return l(0),new Map(c.map((d,r)=>[d,e[o[r]]]))}function ce(n,c){const e=n.map(l=>l.color),p=[...new Set(n.map(l=>l.team))].sort((l,d)=>l-d),t=de(p.length);if(!t)return e;const o=new Set(c),v=re(n,p,t,o),m=new Set,b=n.map(()=>!1);return n.forEach((l,d)=>l.pinned&&(m.add(l.color),b[d]=!0)),n.forEach((l,d)=>{b[d]||m.has(l.color)||!o.has(l.color)||!v.get(l.team).includes(l.color)||(m.add(l.color),b[d]=!0)}),n.forEach((l,d)=>{if(b[d])return;const r=g=>o.has(g)&&!m.has(g),$=v.get(l.team).find(r)??(r(l.color)?l.color:c.find(r));$!==void 0&&(e[d]=$,m.add($))}),e}const ie=Array.from({length:M},(n,c)=>c);function A(n,c){if(!n.teams)return;const e=ce([{team:0,color:n.color,pinned:!0},...n.bots.map((p,t)=>({team:p.team,color:p.faction,pinned:!c(t)}))],ie);n.bots.forEach((p,t)=>p.faction=e[t+1])}function F(n){return B.map(c=>`<option value="${c}"${c===n?" selected":""}>${P[c]}</option>`).join("")}const O=[...I.map(n=>({name:`1v1 vs ${j[n]}`,seed:`rec-duel-${n}`,size:"small",caves:"off",bots:[n]})),{name:"4-player FFA",seed:"rec-ffa-4",size:"medium",caves:"off",bots:["random","random","random"]},{name:"1v1 on Caves",seed:"rec-caves",size:"small",caves:"full",bots:["random"]},{name:"1v1 on Cave belt",seed:"rec-belt",size:"small",caves:"belt",bots:["random"]},{name:"6 players, large",seed:"rec-ffa-6",size:"large",caves:"off",bots:["random","random","random","random","random"]},{name:"12 players, giant",seed:"rec-ffa-12",size:"giant",caves:"off",bots:Array.from({length:11},()=>"random")},{name:"3-player FFA, domination",seed:"rec-dom-3",size:"medium",caves:"off",bots:["random","random"],domShare:.5}];function z(n){const c=R(`
    <div class="mapfields">
      <div class="field two">
        <div>
          <label>Map size</label>
          <div class="seg" data-a="size">
            ${Object.keys(w).map(t=>`<button data-v="${t}">${w[t]}</button>`).join("")}
          </div>
        </div>
        <div>
          <label>Terrain</label>
          <div class="seg" data-a="terrain">
            ${U.map(t=>`<button data-v="${t}">${t[0].toUpperCase()+t.slice(1)}</button>`).join("")}
          </div>
        </div>
      </div>
      <div class="field">
        <label>Ground <small>open, a ring of caves around the center, or one big cave system</small></label>
        <div class="seg" data-a="caves">
          ${Y.map(t=>`<button data-v="${t}">${H[t]}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Map <small>how the nests are spread</small></label>
        <div class="seg wrap" data-a="layout">
          ${["random",...x].map(t=>`<button data-v="${t}">${D[t]}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Events <small>wild swarms, drops, the Colossus</small></label>
        <div class="seg" data-a="events">
          ${V.map(t=>`<button data-v="${t}">${t[0].toUpperCase()+t.slice(1)}</button>`).join("")}
        </div>
      </div>
    </div>`),e=["size","terrain","caves","layout","events"];for(const t of e)c.querySelector(`[data-a=${t}]`).addEventListener("click",o=>{const v=o.target.dataset.v,m=o.target.closest("button");v&&!m?.disabled&&n({[t]:v})});return{el:c,render:(t,o=!1,v={})=>{for(const m of e){const b=v[m]??t[m];c.querySelectorAll(`[data-a=${m}] button`).forEach(l=>{l.classList.toggle("on",l.dataset.v===b),l.disabled=(o||v[m]!==void 0)&&l.dataset.v!==b})}}}}function me(n,c){const e=W();let p=k(),t=null;const o=R(`
    <div class="screen modal">
      <div class="card setup">
        <h2>Skirmish</h2>
        ${X()?`<div class="field">
          <label>Recording session <small>fixed matchups on fixed seeds, so games compare</small></label>
          <select data-a="scenario"><option value="">Custom</option>${O.map((s,a)=>`<option value="${a}">${s.name}</option>`).join("")}</select>
        </div>`:""}
        <div class="field">
          <label>Your color</label>
          <div class="swatches"></div>
        </div>
        <div class="field">
          <label>Match type <small class="mode-blurb"></small></label>
          <div class="seg wrap" data-a="matchmode">
            ${G.map(s=>`<button data-v="${s}">${Z[s]}</button>`).join("")}
          </div>
        </div>
        <div class="field">
          <label>Rules</label>
          <div class="rules-seg"></div>
        </div>
        <div class="field waves">
          <label>Waves <small>how big and how often; harder holds longer</small></label>
          <div class="seg" data-a="waves">
            ${K.map((s,a)=>`<button data-v="${a}">${s}</button>`).join("")}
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
    </div>`),v=z(s=>{Object.assign(e,s),u()});o.querySelector(".mapfields").replaceWith(v.el),o.querySelector(".speed").replaceWith(Q()),o.querySelector(".rules-seg").replaceWith(J(e.rules,s=>e.rules=s).el);const m=o.querySelector(".swatches"),b=o.querySelector(".bots"),l=o.querySelector(".seed"),d=o.querySelector("[data-a=teams]");l.value=p,d.checked=e.teams;const r=()=>new Set([e.color,...e.bots.map(s=>s.faction)]),$=()=>L.find(s=>!r().has(s))??-1,g=o.querySelector("[data-a=scenario]");g?.addEventListener("change",()=>{if(t=O[Number(g.value)]??null,!t)return u();const s=e.bots[0]?.difficulty??1,a=L.filter(i=>i!==e.color);e.size=t.size,e.terrain="standard",e.caves=t.caves,e.layout="random",e.events="normal",e.teams=!1,e.mode="conquest",d.checked=!1,e.bots=t.bots.map((i,h)=>({faction:a[h],difficulty:s,personality:i,team:h+1})),l.value=t.seed,u()}),o.addEventListener("click",s=>{const a=s.target;t&&a.tagName!=="SELECT"&&a.closest(".seg:not([data-a=speed]), .swatches, .bots, [data-a=add], [data-a=dice]")&&(t=null)},{capture:!0}),o.addEventListener("change",s=>{const a=s.target;t&&a!==g&&a.dataset.a!=="diff"&&(t=null,u())}),l.addEventListener("input",()=>t=null);const u=()=>{g&&!t&&(g.value=""),m.innerHTML=_.slice(0,M).map((f,S)=>`<button class="sw${S===e.color?" on":""}" data-c="${S}" style="--c:${f}" title="${ee[S]}"></button>`).join(""),b.innerHTML=e.bots.map((f,S)=>`
        <div class="bot" data-i="${S}">
          <button class="sw small on" data-a="color" style="--c:${_[f.faction]}" title="Change color"></button>
          <select data-a="diff" title="${C[f.difficulty]??""}">${F(f.difficulty)}</select>
          <select data-a="pers">${["random",...I].map(y=>`<option value="${y}"${y===f.personality?" selected":""}>${j[y]}</option>`).join("")}</select>
          <select data-a="team" ${e.teams?"":"hidden"}>${L.map(y=>`<option value="${y}"${y===f.team?" selected":""}>Team ${ae(y)}${y===0?" (ally)":""}</option>`).join("")}</select>
          ${e.mode==="stronghold"?`<button class="small icon crown${S===e.holder?" on":""}" data-a="holder" title="${S===e.holder?"Holds the stronghold":"Hold the stronghold"}">♛</button>`:""}
          <button class="small icon" data-a="del" title="Remove" ${e.bots.length<=1?"disabled":""}>✕</button>
        </div>`).join(""),o.querySelector("[data-a=add]").disabled=e.bots.length>=N-1,e.holder>=e.bots.length&&(e.holder=0),o.querySelectorAll("[data-a=matchmode] button").forEach(f=>f.classList.toggle("on",f.dataset.v===e.mode)),o.querySelectorAll("[data-a=waves] button").forEach(f=>f.classList.toggle("on",Number(f.dataset.v)===e.waves)),o.querySelector(".mode-blurb").textContent=te[e.mode],o.querySelector(".waves").hidden=e.mode!=="hold",o.querySelector(".opponents").hidden=e.mode==="hold";const s=e.mode==="hold"||e.mode==="stronghold";e.mode==="hold"&&e.events==="off"&&(e.events="calm"),v.render(e,!1,s?{caves:"off"}:{});const a=v.el.querySelector("[data-a=events] button[data-v=off]");e.mode==="hold"&&(a.disabled=!0);const i=q(e),h=se(e),E=o.querySelector(".problem");E.hidden=!i,E.textContent=h?`${h}, or remove a bot.`:i?`${i}: change the teams, or pick another match type.`:"",o.querySelector("[data-a=start]").disabled=!!i};return o.querySelector("[data-a=matchmode]").addEventListener("click",s=>{const a=s.target.dataset.v;a&&(e.mode=a,u())}),o.querySelector("[data-a=waves]").addEventListener("click",s=>{const a=s.target.dataset.v;a!==void 0&&(e.waves=Number(a),u())}),m.addEventListener("click",s=>{const a=Number(s.target.dataset.c);if(Number.isNaN(a))return;const i=e.bots.find(h=>h.faction===a);i&&(i.faction=e.color),e.color=a,u()}),b.addEventListener("click",s=>{const a=s.target,i=a.closest(".bot");if(!i)return;const h=e.bots[Number(i.dataset.i)];if(a.dataset.a==="del"&&e.bots.length>1){const E=Number(i.dataset.i);e.bots.splice(E,1),e.holder>E&&e.holder--,u()}else if(a.dataset.a==="holder")e.holder=Number(i.dataset.i),u();else if(a.dataset.a==="color"){const E=r();for(let f=1;f<=L.length;f++){const S=(h.faction+f)%L.length;if(!E.has(S)){h.faction=S;break}}u()}}),b.addEventListener("change",s=>{const a=s.target,i=a.closest(".bot"),h=e.bots[Number(i.dataset.i)];a.dataset.a==="diff"&&(h.difficulty=Number(a.value),a.title=C[h.difficulty]??""),a.dataset.a==="pers"&&(h.personality=a.value),a.dataset.a==="team"&&(h.team=Number(a.value),A(e,E=>E===Number(i.dataset.i)),u())}),o.querySelector("[data-a=add]").addEventListener("click",()=>{const s=$();if(s<0||e.bots.length>=N-1)return;const a=e.bots[e.bots.length-1];e.bots.push({faction:s,difficulty:a?.difficulty??1,personality:"random",team:e.bots.length+1}),A(e,i=>i===e.bots.length-1),u()}),d.addEventListener("change",()=>{e.teams=d.checked,e.teams&&e.bots.forEach((s,a)=>s.team=a%2===0?1:0),A(e,()=>!0),u()}),o.querySelector("[data-a=dice]").addEventListener("click",()=>{p=k(),l.value=p}),o.querySelector("[data-a=back]").addEventListener("click",c),o.querySelector("[data-a=start]").addEventListener("click",()=>{if(oe(e),q(e))return u();le(e);const s=ne(e,l.value);t?.domShare&&(s.domShare=t.domShare),n(s,t?.name)}),u(),o}const fe=Object.freeze(Object.defineProperty({__proto__:null,difficultyOptions:F,mapFields:z,skirmishSetup:me},Symbol.toStringTag,{value:"Module"}));export{ce as d,z as m,fe as s};
