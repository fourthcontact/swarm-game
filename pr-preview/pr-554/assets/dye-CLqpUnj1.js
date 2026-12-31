import{G as M,aL as P,bQ as L,bO as S,e6 as X,M as H,e7 as W,e8 as F,bU as $,e4 as q,e0 as Y}from"./index-B6vkmNx_.js";import{M as U,G as j,s as Q,m as V,H as J,E as K,F as Z,d as ee}from"./ground-Cw0DusJw.js";import{L as te}from"./lives-IvMeCbam.js";import{C as I}from"./index-BzG7cSQz.js";import{d as se}from"./weaves-D3PR7MGA.js";const R=256,oe=`
vec2 pair(vec2 p, float o){ return vec2(vnoise(p), vnoise(p + o)); }
`,ae=`
uniform sampler2D u_noise;
vec2 pair(vec2 p, float o){
  vec2 i = floor(p), f = fract(p);
  return textureLod(u_noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${R}.0, 0.0).rg;
}
`;class ye{constructor(e){this.gl=e;const o=new Uint8Array(R*R*4);let t=625341585;for(let s=0;s<o.length;s++)t^=t<<13,t^=t>>>17,t^=t<<5,o[s]=t>>>24;this.tex=e.createTexture(),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,this.tex),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,R,R,0,e.RGBA,e.UNSIGNED_BYTE,o);for(const s of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,s,e.LINEAR);for(const s of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,s,e.REPEAT)}tex;free(){this.gl.deleteTexture(this.tex)}}class be{constructor(e){this.r=e,this.tex=e.gl.createTexture(),this.fbo=e.gl.createFramebuffer()}tex;fbo;w=0;h=0;fill(e){const{r:o}=this,t=o.gl,s=Math.max(1,Math.ceil(o.width/4)),a=Math.max(1,Math.ceil(o.height/4));if(t.bindFramebuffer(t.FRAMEBUFFER,this.fbo),s!==this.w||a!==this.h){this.w=s,this.h=a,t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,this.tex),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,s,a,0,t.RGBA,t.UNSIGNED_BYTE,null);for(const i of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_2D,i,t.LINEAR);for(const i of[t.TEXTURE_WRAP_S,t.TEXTURE_WRAP_T])t.texParameteri(t.TEXTURE_2D,i,t.CLAMP_TO_EDGE);t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,this.tex,0)}t.viewport(0,0,s,a),t.clearColor(0,0,0,0),t.clear(t.COLOR_BUFFER_BIT),e(),t.bindFramebuffer(t.FRAMEBUFFER,null),t.viewport(0,0,o.width,o.height)}free(){this.r.gl.deleteFramebuffer(this.fbo),this.r.gl.deleteTexture(this.tex)}}const _=8,ie=.1,re=20;class ne{map;span=[1,1];heat=new Float32Array(1);haze=new Float32Array(1);next=new Float32Array(1);out=new Uint8Array(4);cols=1;rows=1;since=0;fresh=!0;constructor(e){this.map=new U(e)}reset(){this.heat.fill(0),this.haze.fill(0),this.fresh=!0}tap(e){for(let o=0;o<e.deaths.length;o+=4)this.raise(this.haze,e.deaths[o],e.deaths[o+1],26,.09);for(const o of e.fx)(o.type==="nova"||o.type==="barrageHit")&&this.raise(this.haze,o.x,o.y,o.r*1.2,.9)}raise(e,o,t,s,a){const{cols:i,rows:p}=this,h=o/_,l=t/_,c=s/_;for(let d=Math.max(0,Math.ceil(l-c));d<=Math.min(p-1,l+c);d++)for(let x=Math.max(0,Math.ceil(h-c));x<=Math.min(i-1,h+c);x++){const m=((x-h)**2+(d-l)**2)/(c*c),n=d*i+x;m<1&&(e[n]=Math.min(1.4,e[n]+a*(1-m)))}}update(e,o,t){const s=Math.ceil(e.width/_)+1,a=Math.ceil(e.height/_)+1;if((s!==this.cols||a!==this.rows)&&(this.cols=s,this.rows=a,this.heat=new Float32Array(s*a),this.haze=new Float32Array(s*a),this.next=new Float32Array(s*a),this.out=new Uint8Array(s*a*4),this.span[0]=s*_,this.span[1]=a*_,this.fresh=!0),this.fresh){this.fresh=!1;for(let i=0;i<28;i++)this.step(e,.25);return this.put(),!0}return t||(this.since+=o,this.since<ie)?!1:(this.step(e,this.since),this.since=0,this.put(),!0)}step(e,o){const{heat:t,cols:s,rows:a}=this,i=Math.exp(-o/1.3),p=Math.exp(-o/re);for(let r=0;r<t.length;r++)t[r]*=i;for(let r=0;r<e.beamCount;r++){const f=e.beams[r*2],w=e.beams[r*2+1],y=f<0?e.nests[-f-1].x:e.x[f],T=f<0?e.nests[-f-1].y:e.y[f],b=y+(e.x[w]-y)*.72,D=T+(e.y[w]-T)*.72,z=Math.round(b/_),C=Math.round(D/_);for(let v=-2;v<=2;v++)for(let g=-2;g<=2;g++){const A=z+g,k=C+v;A<0||k<0||A>=s||k>=a||(t[k*s+A]=Math.min(1.4,t[k*s+A]+o*1.1*Math.exp(-(g*g+v*v)*.6)))}this.raise(this.haze,b,D,46,o*.03)}const h=this.haze,l=this.next,c=Math.min(.2,o*1.1),d=c*1.5,x=c*.5,m=c*.75,n=c*1.25,E=1-4*c;for(let r=0;r<a;r++)for(let f=0,w=r*s;f<s;f++,w++)l[w]=p*(h[w]*E+(f?h[w-1]:0)*d+(f<s-1?h[w+1]:0)*x+(r?h[w-s]:0)*m+(r<a-1?h[w+s]:0)*n);this.haze=l,this.next=h}put(){const{heat:e,haze:o,out:t}=this;for(let s=0,a=0;s<e.length;s++,a+=4)t[a]=Math.min(255,e[s]*200),t[a+1]=Math.min(255,o[s]*200);this.map.put(t,this.cols,this.rows)}}const he=5,ce=[96,94,90];function le(u,e){const o=new Uint8Array(M+1);if(!e)return o;const t=u.factions.filter(i=>i.active&&i.id<M).map(i=>i.id),s=t.map(i=>H[i]),a=W?s.map(i=>[F.you,F.ally,F.enemy].indexOf(i)):se(s,$());return t.forEach((i,p)=>o[i]=1+a[p]),o}class fe{constructor(e,o,t){this.mem=o,this.lives=t,this.dye=new U(e),this.who=new U(e,!1),this.burnt=new U(e)}dye;who;burnt;winner=[0,0,0];pixels=new Uint8Array(4);whose=new Uint8Array(4);ash=new Uint8Array(4);shown=-1;at=-9;row=0;on=!0;patterns=!1;palette=-1;seen=null;weave=new Uint8Array(M+1);reset(){this.shown=-1,this.at=-9}update(e,o,t,s=!1){const{mem:a}=this;if(e.over)for(const d of e.factions)d.active&&d.id<M&&e.teamOf[d.id]===e.winnerTeam&&P[d.id].forEach((x,m)=>this.winner[m]=x/255);(this.on!==L()||this.patterns!==S()||this.palette!==X||this.seen!==e)&&(this.seen=e,this.on=L(),this.patterns=S(),this.palette=X,this.reset());const i=this.shown<0;if(i)this.row=0,this.weave=le(e,this.patterns);else{if(s)return;if(this.row>=a.rows){if(this.shown===a.version||o-this.at<t)return;this.row=0}}this.row===0&&(this.shown=a.version,this.at=o);const p=a.dye.length;this.pixels.length!==p*4&&(this.pixels=new Uint8Array(p*4),this.whose=new Uint8Array(p*4),this.ash=new Uint8Array(p*4));const h=this.row,l=i?a.rows:Math.min(a.rows-h,Math.ceil(a.rows/he)),c=this.band(e,h*a.cols,(h+l)*a.cols);if(this.row=h+l,i){this.dye.put(this.pixels,a.cols,a.rows),this.who.put(this.whose,a.cols,a.rows),this.burnt.put(this.ash,a.cols,a.rows);return}this.dye.rows(this.pixels,h,l),c.whose&&this.who.rows(this.whose,h,l),c.ash&&this.burnt.rows(this.ash,h,l)}band(e,o,t){const{mem:s,lives:a,pixels:i,whose:p,ash:h}=this,l=[0,0,0],c=this.weave,d={whose:!1,ash:!1},x=P.map((m,n)=>[...a.rgb(n,ce,l),.25+.75*(a.life[n]??1)]);for(let m=o,n=o*4;m<t;m++,n+=4){const E=s.owner[m],r=x[E]??x[0],f=this.on?s.dye[m]/255*r[3]:0;i[n]=r[0]*f,i[n+1]=r[1]*f,i[n+2]=r[2]*f,i[n+3]=f*255,p[n]!==c[E]&&(p[n]=c[E],d.whose=!0),h[n]!==s.scorch[m]&&(h[n]=s.scorch[m],d.ash=!0),h[n+1]!==s.crater[m]&&(h[n+1]=s.crater[m],d.ash=!0)}return d}free(){for(const e of[this.dye,this.who,this.burnt])e.free()}}const N=(u=!1)=>`${u?ae:oe}
uniform sampler2D u_dye, u_who, u_seam;
uniform vec2 u_cells, u_seamSpan;
uniform float u_won;
uniform vec3 u_winner;
// six weaves, a setting: whose ground it is, not resting on color. As big on the
// screen at any height, so they show at play zoom and on small maps too, and gone
// from close up. 0 is no weave; src/ui/menu/colorsPage.ts draws the same six.
float weave(vec2 w, float kind){
  if (kind < 1.5) return 1.0;
  vec2 p = w / exp2(floor(log2(9.0 / u_css) + 0.5)), q = abs(fract(p) - 0.5);
  float d = kind < 2.5 ? smoothstep(0.18, 0.32, abs(fract((p.x + p.y) * 0.5) - 0.5))
    : kind < 3.5 ? smoothstep(0.20, 0.34, length(q))
    : kind < 4.5 ? smoothstep(0.18, 0.32, abs(fract((p.x - p.y) * 0.36) - 0.5))
    : kind < 5.5 ? smoothstep(0.08, 0.20, min(q.x, q.y))
    : smoothstep(-0.06, 0.06, (fract(p.x * 0.5) - 0.5) * (fract(p.y * 0.5) - 0.5) * 8.0);
  return mix(1.0, 0.40 + 0.60 * d, smoothstep(2.8, 2.0, u_css));
}
`,ue="base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);",de="col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);",G=(u=.13,e=.42,o=.8)=>`
    // the slide: rising, rock and grid sink and the colors take the board
    col *= mix(1.0, 0.62, u_high * g_rock);
    // soaks out unevenly, so the map's cells don't show in its edge
    vec2 wa = pair(w * 0.075, 40.0), wb = pair(w * 0.19 + 8.0, 63.0);
    vec2 at = (w + 2.0 + 9.0 * (wa - 0.5) + 5.0 * (wb - 0.5)) / u_cells;
    vec4 d = texture(u_dye, at);
    // never over a rift, and thin over nebula: both have rules, so both must show
    float free = (1.0 - 0.72 * g_rock) * (1.0 - g_rift) * (1.0 - 0.45 * smoothstep(0.1, 0.6, g_neb));
    vec3 own = d.rgb / max(d.a, 0.02);
    // soaked in, uneven at its edge, never glossy: slime can be the shiny one
    float soak = d.a * (0.80 + 0.40 * wa.x);
    float body = smoothstep(0.05, 0.26, soak) * (0.52 + 0.48 * smoothstep(0.1, 0.75, d.a));
    float rim = smoothstep(0.045, 0.10, soak) * (1.0 - smoothstep(0.10, 0.26, soak));
    float kind = floor(texture(u_who, at).r * 255.0 + 0.5);
    float deep = mix(0.095, ${e.toFixed(3)}, u_high * u_high * u_high);
    // (a weave needs more color under it to show at play zoom)
    if (kind > 0.5) deep = max(deep, 0.20 * smoothstep(2.8, 2.0, u_css));
    vec3 paint = own * weave(w, kind);
    // the last color standing floods what is left
    float flood = u_won * smoothstep(1.0, 0.0, length((w - u_map * 0.5) / u_map) - u_won * 1.15 + 0.55);
    paint = mix(paint, u_winner, flood);
    body = mix(body, 0.85, flood);
    col = mix(col, col * 0.5 + paint * deep, body * free);
    col += paint * rim * deep * 0.55 * free * (1.0 - flood);
    // the seam: bone white where two colors are killing each other
    vec4 front = texture(u_seam, (at * u_cells + 2.0) / u_seamSpan);
    float s = front.r;
    float hot = smoothstep(0.10, 0.62, s * mix(0.72 + 0.56 * vnoise(w * 0.3), 1.0, u_high));
    col = mix(col, vec3(0.96, 0.93, 0.85), hot * mix(${u.toFixed(3)}, ${o.toFixed(3)}, smoothstep(0.35, 0.95, u_high)));
`,me=`
  if (inside > 0.5) {`+G()+`  }
`,O=q.replace("* 0.28 * step(0.0, d);",()=>"* 0.12 * step(0.0, d);"),B={head:N(),floor:ue,grid:"mix(0.7, 0.35, u_high)",nebula:de,end:me,border:!1},pe=(u,e,o,t)=>{const s=u.renderer,a=u.camera,i=s.gl,p=new j(s,B),h=new te,l=new fe(i,e,h),c=new ne(i),d=Q(s,"shapePass",V(i,Y,O));let x=1;const m=new J(s,()=>u.state.game?{w:u.state.game.world,alpha:u.state.game.session.alpha}:null,null,(r,f,w)=>(w.a*=Math.max(.3,Math.min(1,x/1.4)),!0)),n=new K(u,{shells:.9,feet:.4,rustle:1,step:5}),E=new Z(u);return n.setOn(t),n.setLevel(o),{id:"dye",name:"Dye",blurb:"Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.",reset(){l.reset(),c.reset(),n.reset(),E.reset()},tap(r){c.tap(r),n.tap(r)},draw(r,f,w){const y=u.state.game,T=y.world;x=a.zoom/s.dpr,h.update(T,w);const b=E.update(f);c.update(T,w,y.session.paused),l.update(T,f,o==="low"?.4:.12),p.with(a,{u_dye:l.dye.tex,u_who:l.who.tex,u_seam:c.map.tex},{u_cells:[e.cols*I,e.rows*I],u_seamSpan:c.span,u_won:L()?b:0,u_winner:l.winner},()=>ee(s,r,{})),n.update(T,w,f,b)},setLevel(r){o=r,n.setLevel(r)},setSound:r=>n.setOn(r),stop(){m.stop(),n.stop(),d(),p.free(),l.free(),c.map.free()}}},ve=Object.freeze(Object.defineProperty({__proto__:null,DYE_GROUND:B,PAINT:G,QUIET_FS:O,default:pe,dyeHead:N},Symbol.toStringTag,{value:"Module"}));export{ne as F,be as G,ye as N,ae as P,O as Q,fe as S,oe as a,G as b,ve as c,N as d};
