import{g as D}from"./clouds-B3cXv99V.js";import{B as L,aK as U,dP as N,dL as G}from"./index-CgRqeVe6.js";import{M as F,G as Y,s as $,m as j,H as B,E as I,F as Q,d as V}from"./ground-BXnkzoCm.js";import{L as q}from"./lives-CQ6U_riK.js";import{C as z}from"./index-BN5c9Gvw.js";const _=8,K=.1,J=20;class W{map;span=[1,1];heat=new Float32Array(1);haze=new Float32Array(1);next=new Float32Array(1);out=new Uint8Array(4);cols=1;rows=1;since=0;fresh=!0;constructor(t){this.map=new F(t)}reset(){this.heat.fill(0),this.haze.fill(0),this.fresh=!0}tap(t){for(let s=0;s<t.deaths.length;s+=4)this.raise(this.haze,t.deaths[s],t.deaths[s+1],26,.09);for(const s of t.fx)(s.type==="nova"||s.type==="barrageHit")&&this.raise(this.haze,s.x,s.y,s.r*1.2,.9)}raise(t,s,l,e,n){const{cols:c,rows:m}=this,u=s/_,d=l/_,i=e/_;for(let w=Math.max(0,Math.ceil(d-i));w<=Math.min(m-1,d+i);w++)for(let y=Math.max(0,Math.ceil(u-i));y<=Math.min(c-1,u+i);y++){const x=((y-u)**2+(w-d)**2)/(i*i),a=w*c+y;x<1&&(t[a]=Math.min(1.4,t[a]+n*(1-x)))}}update(t,s,l){const e=Math.ceil(t.width/_)+1,n=Math.ceil(t.height/_)+1;if((e!==this.cols||n!==this.rows)&&(this.cols=e,this.rows=n,this.heat=new Float32Array(e*n),this.haze=new Float32Array(e*n),this.next=new Float32Array(e*n),this.out=new Uint8Array(e*n*4),this.span[0]=e*_,this.span[1]=n*_,this.fresh=!0),this.fresh){this.fresh=!1;for(let c=0;c<28;c++)this.step(t,.25);this.put();return}l||(this.since+=s,!(this.since<K)&&(this.step(t,this.since),this.since=0,this.put()))}step(t,s){const{heat:l,cols:e,rows:n}=this,c=Math.exp(-s/1.3),m=Math.exp(-s/J);for(let o=0;o<l.length;o++)l[o]*=c;for(let o=0;o<t.beamCount;o++){const r=t.beams[o*2],h=t.beams[o*2+1],v=r<0?t.nests[-r-1].x:t.x[r],g=r<0?t.nests[-r-1].y:t.y[r],b=v+(t.x[h]-v)*.72,S=g+(t.y[h]-g)*.72,R=Math.round(b/_),C=Math.round(S/_);for(let k=-2;k<=2;k++)for(let M=-2;M<=2;M++){const A=R+M,E=C+k;A<0||E<0||A>=e||E>=n||(l[E*e+A]=Math.min(1.4,l[E*e+A]+s*1.1*Math.exp(-(M*M+k*k)*.6)))}this.raise(this.haze,b,S,46,s*.03)}const u=this.haze,d=this.next,i=Math.min(.2,s*1.1),w=i*1.5,y=i*.5,x=i*.75,a=i*1.25,f=1-4*i;for(let o=0;o<n;o++)for(let r=0,h=o*e;r<e;r++,h++)d[h]=m*(u[h]*f+(r?u[h-1]:0)*w+(r<e-1?u[h+1]:0)*y+(o?u[h-e]:0)*x+(o<n-1?u[h+e]:0)*a);this.haze=d,this.next=u}put(){const{heat:t,haze:s,out:l}=this;for(let e=0,n=0;e<t.length;e++,n+=4)l[n]=Math.min(255,t[e]*200),l[n+1]=Math.min(255,s[e]*200);this.map.put(l,this.cols,this.rows)}}const X=[96,94,90];class Z{constructor(t,s,l){this.mem=s,this.lives=l,this.dye=new F(t),this.who=new F(t,!1),this.burnt=new F(t)}dye;who;burnt;winner=[0,0,0];pixels=new Uint8Array(4);whose=new Uint8Array(4);ash=new Uint8Array(4);shown=-1;at=-9;on=!0;reset(){this.shown=-1,this.at=-9}update(t,s,l){const{mem:e,lives:n}=this;if(t.over)for(const a of t.factions)a.active&&a.id<L&&t.teamOf[a.id]===t.winnerTeam&&U[a.id].forEach((f,o)=>this.winner[o]=f/255);if(this.on!==D()&&(this.on=!this.on,this.reset()),this.shown===e.version||s-this.at<l)return;this.shown=e.version,this.at=s;const c=e.dye.length;this.pixels.length!==c*4&&(this.pixels=new Uint8Array(c*4),this.whose=new Uint8Array(c*4),this.ash=new Uint8Array(c*4));const{pixels:m,whose:u,ash:d}=this,i=[0,0,0],w=new Uint8Array(L+1);let y=0;for(const a of t.factions)a.active&&a.id<L&&(w[a.id]=y++%4);const x=U.map((a,f)=>[...n.rgb(f,X,i),.25+.75*(n.life[f]??1)]);for(let a=0,f=0;a<c;a++,f+=4){const o=e.owner[a],r=x[o]??x[0],h=this.on?e.dye[a]/255*r[3]:0;m[f]=r[0]*h,m[f+1]=r[1]*h,m[f+2]=r[2]*h,m[f+3]=h*255,u[f]=w[o],d[f]=e.scorch[a]}this.dye.put(m,e.cols,e.rows),this.who.put(u,e.cols,e.rows),this.burnt.put(d,e.cols,e.rows)}free(){for(const t of[this.dye,this.who,this.burnt])t.free()}}const H=`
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
`,tt="base = mix(vec3(0.002, 0.002, 0.004), vec3(0.021, 0.023, 0.034), inside);",et="col += vec3(0.055, 0.060, 0.085) * neb * (0.45 + 0.6 * n1 + 0.35 * n2);",O=(p=.13,t=.42,s=.8)=>`
    // the slide: rising, rock and grid sink and the colors take the board
    col *= mix(1.0, 0.62, u_high * g_rock);
    // soaks out unevenly, so the map's cells don't show in its edge
    vec2 at = (w + 2.0 + 9.0 * (vec2(vnoise(w * 0.075), vnoise(w * 0.075 + 40.0)) - 0.5) + 5.0 * (vec2(vnoise(w * 0.19 + 8.0), vnoise(w * 0.19 + 71.0)) - 0.5)) / u_cells;
    vec4 d = texture(u_dye, at);
    // never over a rift, and thin over nebula: both have rules, so both must show
    float free = (1.0 - 0.72 * g_rock) * (1.0 - g_rift) * (1.0 - 0.45 * smoothstep(0.1, 0.6, g_neb));
    vec3 own = d.rgb / max(d.a, 0.02);
    // soaked in, uneven at its edge, never glossy: slime can be the shiny one
    float soak = d.a * (0.80 + 0.40 * vnoise(w * 0.075));
    float body = smoothstep(0.05, 0.26, soak) * (0.52 + 0.48 * smoothstep(0.1, 0.75, d.a));
    float rim = smoothstep(0.045, 0.10, soak) * (1.0 - smoothstep(0.10, 0.26, soak));
    float kind = floor(texture(u_who, at).r * 255.0 + 0.5);
    float deep = mix(0.095, ${t.toFixed(3)}, u_high * u_high * u_high);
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
    col = mix(col, vec3(0.96, 0.93, 0.85), hot * mix(${p.toFixed(3)}, ${s.toFixed(3)}, smoothstep(0.35, 0.95, u_high)));
`,st=`
  if (inside > 0.5) {`+O()+`  }
`,P=N.replace("* 0.28 * step(0.0, d);",()=>"* 0.12 * step(0.0, d);"),T={head:H,floor:tt,grid:"mix(0.7, 0.35, u_high)",nebula:et,end:st,border:!1},ot=(p,t,s,l)=>{const e=p.renderer,n=p.camera,c=e.gl,m=new Y(e,T),u=new q,d=new Z(c,t,u),i=new W(c),w=$(e,"shapePass",j(c,G,P));let y=1;const x=new B(e,()=>p.state.game?{w:p.state.game.world,alpha:p.state.game.session.alpha}:null,null,(o,r,h)=>(h.a*=Math.max(.3,Math.min(1,y/1.4)),!0)),a=new I(p,{shells:.9,feet:.4,rustle:1,step:5}),f=new Q(p);return a.setOn(l),a.setLevel(s),{id:"dye",name:"Dye",blurb:"Dots dye the ground they walk, and it fades if nobody comes back. Up close a scuffle in the dark; from above, countries with a white-hot seam.",reset(){d.reset(),i.reset(),a.reset(),f.reset()},tap(o){i.tap(o),a.tap(o)},draw(o,r,h){const v=p.state.game,g=v.world;y=n.zoom/e.dpr,u.update(g,h);const b=f.update(r);i.update(g,h,v.session.paused),d.update(g,r,s==="low"?.4:.12),m.with(n,{u_dye:d.dye.tex,u_who:d.who.tex,u_seam:i.map.tex},{u_cells:[t.cols*z,t.rows*z],u_seamSpan:i.span,u_won:D()?b:0,u_winner:d.winner},()=>V(e,o,{})),a.update(g,h,r,b)},setLevel(o){s=o,a.setLevel(o)},setSound:o=>a.setOn(o),stop(){x.stop(),a.stop(),w(),m.free(),d.free(),i.map.free()}}},lt=Object.freeze(Object.defineProperty({__proto__:null,DYE_GROUND:T,DYE_HEAD:H,PAINT:O,QUIET_FS:P,default:ot},Symbol.toStringTag,{value:"Module"}));export{H as D,W as F,O as P,P as Q,Z as S,lt as d};
