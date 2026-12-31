import{G as F,aL as P,bR as L,bM as S,e5 as X,e6 as H,e7 as U,M as $,e3 as q,d$ as W}from"./index-BtC56MFc.js";import{M,G as Y,s as j,m as V,H as Q,E as J,F as K,d as Z}from"./ground-BEwacBBV.js";import{L as ee}from"./lives-DyHs0rsw.js";import{C as I}from"./index-DINwlg57.js";const g=256,te=`
vec2 pair(vec2 p, float o){ return vec2(vnoise(p), vnoise(p + o)); }
`,se=`
uniform sampler2D u_noise;
vec2 pair(vec2 p, float o){
  vec2 i = floor(p), f = fract(p);
  return textureLod(u_noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${g}.0, 0.0).rg;
}
`;class xe{constructor(e){this.gl=e;const o=new Uint8Array(g*g*4);let t=625341585;for(let s=0;s<o.length;s++)t^=t<<13,t^=t>>>17,t^=t<<5,o[s]=t>>>24;this.tex=e.createTexture(),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,this.tex),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,g,g,0,e.RGBA,e.UNSIGNED_BYTE,o);for(const s of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,s,e.LINEAR);for(const s of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,s,e.REPEAT)}tex;free(){this.gl.deleteTexture(this.tex)}}class Ee{constructor(e){this.r=e,this.tex=e.gl.createTexture(),this.fbo=e.gl.createFramebuffer()}tex;fbo;w=0;h=0;fill(e){const{r:o}=this,t=o.gl,s=Math.max(1,Math.ceil(o.width/4)),a=Math.max(1,Math.ceil(o.height/4));if(t.bindFramebuffer(t.FRAMEBUFFER,this.fbo),s!==this.w||a!==this.h){this.w=s,this.h=a,t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,this.tex),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,s,a,0,t.RGBA,t.UNSIGNED_BYTE,null);for(const h of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_2D,h,t.LINEAR);for(const h of[t.TEXTURE_WRAP_S,t.TEXTURE_WRAP_T])t.texParameteri(t.TEXTURE_2D,h,t.CLAMP_TO_EDGE);t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,this.tex,0)}t.viewport(0,0,s,a),t.clearColor(0,0,0,0),t.clear(t.COLOR_BUFFER_BIT),e(),t.bindFramebuffer(t.FRAMEBUFFER,null),t.viewport(0,0,o.width,o.height)}free(){this.r.gl.deleteFramebuffer(this.fbo),this.r.gl.deleteTexture(this.tex)}}const x=8,oe=.1,ae=20;class ie{map;span=[1,1];heat=new Float32Array(1);haze=new Float32Array(1);next=new Float32Array(1);out=new Uint8Array(4);cols=1;rows=1;since=0;fresh=!0;constructor(e){this.map=new M(e)}reset(){this.heat.fill(0),this.haze.fill(0),this.fresh=!0}tap(e){for(let o=0;o<e.deaths.length;o+=4)this.raise(this.haze,e.deaths[o],e.deaths[o+1],26,.09);for(const o of e.fx)(o.type==="nova"||o.type==="barrageHit")&&this.raise(this.haze,o.x,o.y,o.r*1.2,.9)}raise(e,o,t,s,a){const{cols:h,rows:m}=this,c=o/x,l=t/x,r=s/x;for(let d=Math.max(0,Math.ceil(l-r));d<=Math.min(m-1,l+r);d++)for(let _=Math.max(0,Math.ceil(c-r));_<=Math.min(h-1,c+r);_++){const w=((_-c)**2+(d-l)**2)/(r*r),n=d*h+_;w<1&&(e[n]=Math.min(1.4,e[n]+a*(1-w)))}}update(e,o,t){const s=Math.ceil(e.width/x)+1,a=Math.ceil(e.height/x)+1;if((s!==this.cols||a!==this.rows)&&(this.cols=s,this.rows=a,this.heat=new Float32Array(s*a),this.haze=new Float32Array(s*a),this.next=new Float32Array(s*a),this.out=new Uint8Array(s*a*4),this.span[0]=s*x,this.span[1]=a*x,this.fresh=!0),this.fresh){this.fresh=!1;for(let h=0;h<28;h++)this.step(e,.25);return this.put(),!0}return t||(this.since+=o,this.since<oe)?!1:(this.step(e,this.since),this.since=0,this.put(),!0)}step(e,o){const{heat:t,cols:s,rows:a}=this,h=Math.exp(-o/1.3),m=Math.exp(-o/ae);for(let i=0;i<t.length;i++)t[i]*=h;for(let i=0;i<e.beamCount;i++){const f=e.beams[i*2],p=e.beams[i*2+1],y=f<0?e.nests[-f-1].x:e.x[f],T=f<0?e.nests[-f-1].y:e.y[f],b=y+(e.x[p]-y)*.72,D=T+(e.y[p]-T)*.72,z=Math.round(b/x),C=Math.round(D/x);for(let v=-2;v<=2;v++)for(let R=-2;R<=2;R++){const A=z+R,k=C+v;A<0||k<0||A>=s||k>=a||(t[k*s+A]=Math.min(1.4,t[k*s+A]+o*1.1*Math.exp(-(R*R+v*v)*.6)))}this.raise(this.haze,b,D,46,o*.03)}const c=this.haze,l=this.next,r=Math.min(.2,o*1.1),d=r*1.5,_=r*.5,w=r*.75,n=r*1.25,E=1-4*r;for(let i=0;i<a;i++)for(let f=0,p=i*s;f<s;f++,p++)l[p]=m*(c[p]*E+(f?c[p-1]:0)*d+(f<s-1?c[p+1]:0)*_+(i?c[p-s]:0)*w+(i<a-1?c[p+s]:0)*n);this.haze=l,this.next=c}put(){const{heat:e,haze:o,out:t}=this;for(let s=0,a=0;s<e.length;s++,a+=4)t[a]=Math.min(255,e[s]*200),t[a+1]=Math.min(255,o[s]*200);this.map.put(t,this.cols,this.rows)}}const re=5,ne=[96,94,90];function he(u,e){const o=new Uint8Array(F+1);let t=0;if(e)for(const s of u.factions)s.active&&s.id<F&&(o[s.id]=1+(H?[U.you,U.ally,U.enemy].indexOf($[s.id]):t++%6));return o}class ce{constructor(e,o,t){this.mem=o,this.lives=t,this.dye=new M(e),this.who=new M(e,!1),this.burnt=new M(e)}dye;who;burnt;winner=[0,0,0];pixels=new Uint8Array(4);whose=new Uint8Array(4);ash=new Uint8Array(4);shown=-1;at=-9;row=0;on=!0;patterns=!1;palette=-1;reset(){this.shown=-1,this.at=-9}update(e,o,t,s=!1){const{mem:a}=this;if(e.over)for(const d of e.factions)d.active&&d.id<F&&e.teamOf[d.id]===e.winnerTeam&&P[d.id].forEach((_,w)=>this.winner[w]=_/255);(this.on!==L()||this.patterns!==S()||this.palette!==X)&&(this.on=L(),this.patterns=S(),this.palette=X,this.reset());const h=this.shown<0;if(h)this.row=0;else{if(s)return;if(this.row>=a.rows){if(this.shown===a.version||o-this.at<t)return;this.row=0}}this.row===0&&(this.shown=a.version,this.at=o);const m=a.dye.length;this.pixels.length!==m*4&&(this.pixels=new Uint8Array(m*4),this.whose=new Uint8Array(m*4),this.ash=new Uint8Array(m*4));const c=this.row,l=h?a.rows:Math.min(a.rows-c,Math.ceil(a.rows/re)),r=this.band(e,c*a.cols,(c+l)*a.cols);if(this.row=c+l,h){this.dye.put(this.pixels,a.cols,a.rows),this.who.put(this.whose,a.cols,a.rows),this.burnt.put(this.ash,a.cols,a.rows);return}this.dye.rows(this.pixels,c,l),r.whose&&this.who.rows(this.whose,c,l),r.ash&&this.burnt.rows(this.ash,c,l)}band(e,o,t){const{mem:s,lives:a,pixels:h,whose:m,ash:c}=this,l=[0,0,0],r={whose:!1,ash:!1},d=he(e,this.patterns),_=P.map((w,n)=>[...a.rgb(n,ne,l),.25+.75*(a.life[n]??1)]);for(let w=o,n=o*4;w<t;w++,n+=4){const E=s.owner[w],i=_[E]??_[0],f=this.on?s.dye[w]/255*i[3]:0;h[n]=i[0]*f,h[n+1]=i[1]*f,h[n+2]=i[2]*f,h[n+3]=f*255,m[n]!==d[E]&&(m[n]=d[E],r.whose=!0),c[n]!==s.scorch[w]&&(c[n]=s.scorch[w],r.ash=!0)}return r}free(){for(const e of[this.dye,this.who,this.burnt])e.free()}}const N=(u=!1)=>`${u?se:te}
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
`,le="base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);",fe="col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);",G=(u=.13,e=.42,o=.8)=>`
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
`,ue=`
  if (inside > 0.5) {`+G()+`  }
`,O=q.replace("* 0.28 * step(0.0, d);",()=>"* 0.12 * step(0.0, d);"),B={head:N(),floor:le,grid:"mix(0.7, 0.35, u_high)",nebula:fe,end:ue,border:!1},de=(u,e,o,t)=>{const s=u.renderer,a=u.camera,h=s.gl,m=new Y(s,B),c=new ee,l=new ce(h,e,c),r=new ie(h),d=j(s,"shapePass",V(h,W,O));let _=1;const w=new Q(s,()=>u.state.game?{w:u.state.game.world,alpha:u.state.game.session.alpha}:null,null,(i,f,p)=>(p.a*=Math.max(.3,Math.min(1,_/1.4)),!0)),n=new J(u,{shells:.9,feet:.4,rustle:1,step:5}),E=new K(u);return n.setOn(t),n.setLevel(o),{id:"dye",name:"Dye",blurb:"Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.",reset(){l.reset(),r.reset(),n.reset(),E.reset()},tap(i){r.tap(i),n.tap(i)},draw(i,f,p){const y=u.state.game,T=y.world;_=a.zoom/s.dpr,c.update(T,p);const b=E.update(f);r.update(T,p,y.session.paused),l.update(T,f,o==="low"?.4:.12),m.with(a,{u_dye:l.dye.tex,u_who:l.who.tex,u_seam:r.map.tex},{u_cells:[e.cols*I,e.rows*I],u_seamSpan:r.span,u_won:L()?b:0,u_winner:l.winner},()=>Z(s,i,{})),n.update(T,p,f,b)},setLevel(i){o=i,n.setLevel(i)},setSound:i=>n.setOn(i),stop(){w.stop(),n.stop(),d(),m.free(),l.free(),r.map.free()}}},Te=Object.freeze(Object.defineProperty({__proto__:null,DYE_GROUND:B,PAINT:G,QUIET_FS:O,default:de,dyeHead:N},Symbol.toStringTag,{value:"Module"}));export{ie as F,Ee as G,xe as N,se as P,O as Q,ce as S,te as a,G as b,Te as c,N as d};
