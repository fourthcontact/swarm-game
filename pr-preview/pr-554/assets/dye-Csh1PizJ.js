import{g as P}from"./battleEffects-BBY08TYh.js";import{B as M,aK as L,dP as O,dL as z}from"./index-B2_nzsH5.js";import{M as k,G as C,s as H,m as $,H as W,E as Y,F as j,d as Q}from"./ground-BcVPy87o.js";import{L as V}from"./lives-DAkzZFOM.js";import{C as D}from"./index-D9ufFHBc.js";const g=256,q=`
vec2 pair(vec2 p, float o){ return vec2(vnoise(p), vnoise(p + o)); }
`,K=`
uniform sampler2D u_noise;
vec2 pair(vec2 p, float o){
  vec2 i = floor(p), f = fract(p);
  return textureLod(u_noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${g}.0, 0.0).rg;
}
`;class de{constructor(e){this.gl=e;const o=new Uint8Array(g*g*4);let t=625341585;for(let s=0;s<o.length;s++)t^=t<<13,t^=t>>>17,t^=t<<5,o[s]=t>>>24;this.tex=e.createTexture(),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,this.tex),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,g,g,0,e.RGBA,e.UNSIGNED_BYTE,o);for(const s of[e.TEXTURE_MIN_FILTER,e.TEXTURE_MAG_FILTER])e.texParameteri(e.TEXTURE_2D,s,e.LINEAR);for(const s of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,s,e.REPEAT)}tex;free(){this.gl.deleteTexture(this.tex)}}class we{constructor(e){this.r=e,this.tex=e.gl.createTexture(),this.fbo=e.gl.createFramebuffer()}tex;fbo;w=0;h=0;fill(e){const{r:o}=this,t=o.gl,s=Math.max(1,Math.ceil(o.width/4)),a=Math.max(1,Math.ceil(o.height/4));if(t.bindFramebuffer(t.FRAMEBUFFER,this.fbo),s!==this.w||a!==this.h){this.w=s,this.h=a,t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,this.tex),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,s,a,0,t.RGBA,t.UNSIGNED_BYTE,null);for(const h of[t.TEXTURE_MIN_FILTER,t.TEXTURE_MAG_FILTER])t.texParameteri(t.TEXTURE_2D,h,t.LINEAR);for(const h of[t.TEXTURE_WRAP_S,t.TEXTURE_WRAP_T])t.texParameteri(t.TEXTURE_2D,h,t.CLAMP_TO_EDGE);t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,this.tex,0)}t.viewport(0,0,s,a),t.clearColor(0,0,0,0),t.clear(t.COLOR_BUFFER_BIT),e(),t.bindFramebuffer(t.FRAMEBUFFER,null),t.viewport(0,0,o.width,o.height)}free(){this.r.gl.deleteFramebuffer(this.fbo),this.r.gl.deleteTexture(this.tex)}}const E=8,J=.1,Z=20;class ee{map;span=[1,1];heat=new Float32Array(1);haze=new Float32Array(1);next=new Float32Array(1);out=new Uint8Array(4);cols=1;rows=1;since=0;fresh=!0;constructor(e){this.map=new k(e)}reset(){this.heat.fill(0),this.haze.fill(0),this.fresh=!0}tap(e){for(let o=0;o<e.deaths.length;o+=4)this.raise(this.haze,e.deaths[o],e.deaths[o+1],26,.09);for(const o of e.fx)(o.type==="nova"||o.type==="barrageHit")&&this.raise(this.haze,o.x,o.y,o.r*1.2,.9)}raise(e,o,t,s,a){const{cols:h,rows:p}=this,c=o/E,l=t/E,r=s/E;for(let d=Math.max(0,Math.ceil(l-r));d<=Math.min(p-1,l+r);d++)for(let _=Math.max(0,Math.ceil(c-r));_<=Math.min(h-1,c+r);_++){const x=((_-c)**2+(d-l)**2)/(r*r),n=d*h+_;x<1&&(e[n]=Math.min(1.4,e[n]+a*(1-x)))}}update(e,o,t){const s=Math.ceil(e.width/E)+1,a=Math.ceil(e.height/E)+1;if((s!==this.cols||a!==this.rows)&&(this.cols=s,this.rows=a,this.heat=new Float32Array(s*a),this.haze=new Float32Array(s*a),this.next=new Float32Array(s*a),this.out=new Uint8Array(s*a*4),this.span[0]=s*E,this.span[1]=a*E,this.fresh=!0),this.fresh){this.fresh=!1;for(let h=0;h<28;h++)this.step(e,.25);return this.put(),!0}return t||(this.since+=o,this.since<J)?!1:(this.step(e,this.since),this.since=0,this.put(),!0)}step(e,o){const{heat:t,cols:s,rows:a}=this,h=Math.exp(-o/1.3),p=Math.exp(-o/Z);for(let i=0;i<t.length;i++)t[i]*=h;for(let i=0;i<e.beamCount;i++){const f=e.beams[i*2],u=e.beams[i*2+1],y=f<0?e.nests[-f-1].x:e.x[f],T=f<0?e.nests[-f-1].y:e.y[f],b=y+(e.x[u]-y)*.72,F=T+(e.y[u]-T)*.72,G=Math.round(b/E),B=Math.round(F/E);for(let v=-2;v<=2;v++)for(let R=-2;R<=2;R++){const A=G+R,U=B+v;A<0||U<0||A>=s||U>=a||(t[U*s+A]=Math.min(1.4,t[U*s+A]+o*1.1*Math.exp(-(R*R+v*v)*.6)))}this.raise(this.haze,b,F,46,o*.03)}const c=this.haze,l=this.next,r=Math.min(.2,o*1.1),d=r*1.5,_=r*.5,x=r*.75,n=r*1.25,w=1-4*r;for(let i=0;i<a;i++)for(let f=0,u=i*s;f<s;f++,u++)l[u]=p*(c[u]*w+(f?c[u-1]:0)*d+(f<s-1?c[u+1]:0)*_+(i?c[u-s]:0)*x+(i<a-1?c[u+s]:0)*n);this.haze=l,this.next=c}put(){const{heat:e,haze:o,out:t}=this;for(let s=0,a=0;s<e.length;s++,a+=4)t[a]=Math.min(255,e[s]*200),t[a+1]=Math.min(255,o[s]*200);this.map.put(t,this.cols,this.rows)}}const te=5,se=[96,94,90];class oe{constructor(e,o,t){this.mem=o,this.lives=t,this.dye=new k(e),this.who=new k(e,!1),this.burnt=new k(e)}dye;who;burnt;winner=[0,0,0];pixels=new Uint8Array(4);whose=new Uint8Array(4);ash=new Uint8Array(4);shown=-1;at=-9;row=0;on=!0;reset(){this.shown=-1,this.at=-9}update(e,o,t,s=!1){const{mem:a}=this;if(e.over)for(const d of e.factions)d.active&&d.id<M&&e.teamOf[d.id]===e.winnerTeam&&L[d.id].forEach((_,x)=>this.winner[x]=_/255);this.on!==P()&&(this.on=!this.on,this.reset());const h=this.shown<0;if(h)this.row=0;else{if(s)return;if(this.row>=a.rows){if(this.shown===a.version||o-this.at<t)return;this.row=0}}this.row===0&&(this.shown=a.version,this.at=o);const p=a.dye.length;this.pixels.length!==p*4&&(this.pixels=new Uint8Array(p*4),this.whose=new Uint8Array(p*4),this.ash=new Uint8Array(p*4));const c=this.row,l=h?a.rows:Math.min(a.rows-c,Math.ceil(a.rows/te)),r=this.band(e,c*a.cols,(c+l)*a.cols);if(this.row=c+l,h){this.dye.put(this.pixels,a.cols,a.rows),this.who.put(this.whose,a.cols,a.rows),this.burnt.put(this.ash,a.cols,a.rows);return}this.dye.rows(this.pixels,c,l),r.whose&&this.who.rows(this.whose,c,l),r.ash&&this.burnt.rows(this.ash,c,l)}band(e,o,t){const{mem:s,lives:a,pixels:h,whose:p,ash:c}=this,l=[0,0,0],r={whose:!1,ash:!1},d=new Uint8Array(M+1);let _=0;for(const n of e.factions)n.active&&n.id<M&&(d[n.id]=_++%4);const x=L.map((n,w)=>[...a.rgb(w,se,l),.25+.75*(a.life[w]??1)]);for(let n=o,w=o*4;n<t;n++,w+=4){const i=s.owner[n],f=x[i]??x[0],u=this.on?s.dye[n]/255*f[3]:0;h[w]=f[0]*u,h[w+1]=f[1]*u,h[w+2]=f[2]*u,h[w+3]=u*255,p[w]!==d[i]&&(p[w]=d[i],r.whose=!0),c[w]!==s.scorch[n]&&(c[w]=s.scorch[n],r.ash=!0)}return r}free(){for(const e of[this.dye,this.who,this.burnt])e.free()}}const N=(m=!1)=>`${m?K:q}
uniform sampler2D u_dye, u_who, u_seam;
uniform vec2 u_cells, u_seamSpan;
uniform float u_won;
uniform vec3 u_winner;
// four weaves, seen only from high up: ownership that does not rest on color
float weave(vec2 w, float kind){
  float step = exp2(floor(log2(7.0 / u_css) + 0.5));
  vec2 p = w / step;
  float on = smoothstep(1.05, 0.72, u_css);
  float d = kind < 0.5 ? 1.0 : kind < 1.5 ? smoothstep(0.18, 0.32, abs(fract((p.x + p.y) * 0.5) - 0.5)) : kind > 2.5 ? smoothstep(0.18, 0.32, abs(fract((p.x - p.y) * 0.36) - 0.5)) : smoothstep(0.20, 0.34, length(fract(p) - 0.5));
  return mix(1.0, 0.60 + 0.40 * d, on);
}
`,ae="base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);",ie="col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);",S=(m=.13,e=.42,o=.8)=>`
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
    col = mix(col, vec3(0.96, 0.93, 0.85), hot * mix(${m.toFixed(3)}, ${o.toFixed(3)}, smoothstep(0.35, 0.95, u_high)));
`,re=`
  if (inside > 0.5) {`+S()+`  }
`,X=O.replace("* 0.28 * step(0.0, d);",()=>"* 0.12 * step(0.0, d);"),I={head:N(),floor:ae,grid:"mix(0.7, 0.35, u_high)",nebula:ie,end:re,border:!1},ne=(m,e,o,t)=>{const s=m.renderer,a=m.camera,h=s.gl,p=new C(s,I),c=new V,l=new oe(h,e,c),r=new ee(h),d=H(s,"shapePass",$(h,z,X));let _=1;const x=new W(s,()=>m.state.game?{w:m.state.game.world,alpha:m.state.game.session.alpha}:null,null,(i,f,u)=>(u.a*=Math.max(.3,Math.min(1,_/1.4)),!0)),n=new Y(m,{shells:.9,feet:.4,rustle:1,step:5}),w=new j(m);return n.setOn(t),n.setLevel(o),{id:"dye",name:"Dye",blurb:"Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.",reset(){l.reset(),r.reset(),n.reset(),w.reset()},tap(i){r.tap(i),n.tap(i)},draw(i,f,u){const y=m.state.game,T=y.world;_=a.zoom/s.dpr,c.update(T,u);const b=w.update(f);r.update(T,u,y.session.paused),l.update(T,f,o==="low"?.4:.12),p.with(a,{u_dye:l.dye.tex,u_who:l.who.tex,u_seam:r.map.tex},{u_cells:[e.cols*D,e.rows*D],u_seamSpan:r.span,u_won:P()?b:0,u_winner:l.winner},()=>Q(s,i,{})),n.update(T,u,f,b)},setLevel(i){o=i,n.setLevel(i)},setSound:i=>n.setOn(i),stop(){x.stop(),n.stop(),d(),p.free(),l.free(),r.map.free()}}},me=Object.freeze(Object.defineProperty({__proto__:null,DYE_GROUND:I,PAINT:S,QUIET_FS:X,default:ne,dyeHead:N},Symbol.toStringTag,{value:"Module"}));export{ee as F,we as G,de as N,K as P,X as Q,oe as S,q as a,S as b,me as c,N as d};
