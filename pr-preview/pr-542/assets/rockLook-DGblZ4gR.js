import{cG as T}from"./index-DAE6xO8O.js";const y=`vec2 hash2(vec2 p){
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// How far p is from the crack between its plate and the next (0: in it), and the plate's random pair.
float plates(vec2 p, float t, out vec2 id){
  vec2 c = floor(p), f = p - c;
  float d1 = 9.0, d2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j), h = hash2(c + g);
    vec2 to = g + 0.5 + 0.38 * sin(t * (0.6 + 0.8 * h.yx) + 6.2832 * h) - f;
    float d = dot(to, to);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
`,R=`    rd += ((vnoise(w * 0.13 + 7.0) - 0.5) * 3.0 + (vnoise(w * 0.4) - 0.5) * 1.6 * near) * (1.0 - smoothstep(5.0, 11.0, abs(rd)));
`,k=`    if (rin > 0.0) {
      float heat = smoothstep(2.0, 24.0, depth);
      vec2 wob = vec2(vnoise(w * 0.09), vnoise(w * 0.09 + 40.0));
      // heat comes up in the core and runs out to the rim
      float beat = 0.5 + 0.5 * sin(u_time * 0.55 + depth * 0.16 + 5.0 * vnoise(w * 0.006 + vec2(u_time * 0.035, -u_time * 0.025)) + 2.0 * wob.x);
      float seen = 1.0 - smoothstep(1.8, 4.5, px);
      vec2 id;
      float gap = plates(w / 15.0 + wob * 0.55, u_time * 0.2, id);
      float open = 0.05 + 0.05 * heat + 0.07 * beat * heat;
      float crack = 1.0 - smoothstep(open * 0.35, open + px / 15.0, gap);
      float under = exp(-gap / (0.10 + 0.12 * beat));
      // each plate melts through once in a while, from its edges in
      float melt = smoothstep(0.90, 1.0, sin(u_time * (0.11 + 0.08 * id.y) + 6.2832 * id.x)) * smoothstep(5.0, 14.0, depth);
      float pool = melt * smoothstep(0.75, 0.05, gap - 0.75 * melt);
      crack = mix(0.30, crack, seen);
      under = mix(0.25, under, seen);
      pool = mix(0.06, pool, seen);
      vec3 crust = vec3(0.105, 0.022, 0.026) * (0.60 + 0.5 * id.y * seen + 0.8 * dt.b * near) * (1.0 - 0.35 * dt.g * near);
      vec3 fire = mix(vec3(0.80, 0.09, 0.05), vec3(1.0, 0.44, 0.12), clamp(0.15 + 0.45 * heat * beat + 0.45 * pool, 0.0, 1.0));
      shield = crust + fire * (crack * (0.28 + 0.34 * heat + 0.30 * beat) + under * (0.10 + 0.22 * beat * heat) + pool * 0.42)
        + vec3(1.0, 0.20, 0.13) * rimGlow * (0.10 + 0.08 * beat);
    }
    // heat haze licking off the rim
    col += vec3(0.55, 0.09, 0.05) * exp(-max(rd, 0.0) / 5.0) * (1.0 - rin) * smoothstep(0.35, 0.9, vnoise(w * 0.10 + vec2(u_time * 0.175, -u_time * 0.275))) * 0.45;
`,M="    col += mix(1.0, 0.6, near) * vec3(1.0, 0.30, 0.24) * exp",d=512,A=64;function x(r,o,t){let e=Math.imul(r+1,668265261)^Math.imul(o+1,374761393)^Math.imul(t+1,2654435761);return e=Math.imul(e^e>>>15,2246822507),e^=e>>>13,(e>>>0)/4294967296}const u=(r,o)=>(r%o+o)%o;function m(r,o,t,e){const a=Math.floor(r),n=Math.floor(o);let c=r-a,i=o-n;c=c*c*(3-2*c),i=i*i*(3-2*i);const s=(l,p)=>x(u(a+l,t),u(n+p,t),e);return(s(0,0)*(1-c)+s(1,0)*c)*(1-i)+(s(0,1)*(1-c)+s(1,1)*c)*i}function E(r,o,t,e,a){const n=Math.floor(r),c=Math.floor(o);a.d1=a.d2=9;for(let i=-1;i<=1;i++)for(let s=-1;s<=1;s++){const l=u(n+s,t),p=u(c+i,t),h=Math.hypot(n+s+x(l,p,e)-r,c+i+x(l,p,e+1)-o);h<a.d1?(a.d2=a.d1,a.d1=h,a.x=l,a.y=p):h<a.d2&&(a.d2=h)}}function b(r,o){const t={d1:0,d2:0,x:0,y:0},e=22,a=5,n=9,c=s=>Math.max(0,Math.min(255,Math.round(s))),i=s=>c(134+150*(x(t.x,t.y,s)-.5)-80*Math.max(0,1-(t.d2-t.d1)/.09));for(let s=0;s<d;s++){const l=s/d,p=o/d,h=(o*d+s)*4,v=(m(l*16,p*16,16,20)-.5)*.35,w=(m(l*16,p*16,16,21)-.5)*.35;E(l*e+v,p*e+w,e,1,t),r[h]=i(5),E(l*a+v,p*a+w,a,7,t);const g=Math.max(0,Math.min(1,(m(l*6,p*6,6,22)-.42)*4));r[h+1]=c(255*Math.max(0,1-(t.d2-t.d1)/.08)*g),E(l*n+v,p*n+w,n,9,t),r[h+2]=i(11),r[h+3]=c(128+150*(m(l*128,p*128,128,30)-.5)+60*(m(l*32,p*32,32,31)-.5))}}function F(){const r=new Uint8Array(d*d*4);for(let o=0;o<d;o++)b(r,o);return r}const f={helpers:"void main(){",outline:"    float neb = ",rift:"    float rin = ",burn:"    col = mix(col, col * 0.45 + shield, rin);",rim:"    col += vec3(1.0, 0.30, 0.24) * exp",rock:"    col = mix(col, rock, win);",edge:"    col += vec3(0.28, 0.40, 0.72) * exp"},I=`uniform float u_dpr;
uniform sampler2D u_detail;
// The tile at two sizes, turned against each other so its repeat doesn't show.
vec4 fine(vec2 w){ return texture(u_detail, w / ${A}.0); }
vec4 wide(vec2 w){ return texture(u_detail, vec2(0.819 * w.x + 0.574 * w.y, -0.574 * w.x + 0.819 * w.y) / 125.0); }
`,U=`    vec4 dt = fine(w), dw = wide(w);
    // no detail left at this zoom: 0 far out, 1 close in
    float near = 1.0 - smoothstep(0.45, 1.6, px * u_dpr);
`,L=`    wd += (vnoise(w * 0.16) * 1.6 + vnoise(w * 0.45) * 1.2 * near) * (1.0 - smoothstep(4.0, 9.0, abs(wd)));
`,_=`    vec2 e = u_texel.xy * 5.0, at = w * u_texel.xy + u_texel.zw;
    vec2 slope = vec2(texture(u_ter, at + vec2(e.x, 0.0)).r - texture(u_ter, at - vec2(e.x, 0.0)).r,
                      texture(u_ter, at + vec2(0.0, e.y)).r - texture(u_ter, at - vec2(0.0, e.y)).r);
    vec2 lit = vec2(-0.707 * u_rot.x - 0.707 * u_rot.y, 0.707 * u_rot.y - 0.707 * u_rot.x);
    float face = clamp(dot(slope * 6.4, lit), -1.0, 1.0);
`,G=`${_}    float broken = (dt.b - 0.5) * 0.65 * near + (dw.b - 0.5) * 1.1;
    float bank = smoothstep(-22.0, -1.0, wd);
    vec3 stone = vec3(0.074, 0.084, 0.118) + vec3(0.135, 0.156, 0.210) * (0.70 * face * bank + broken * 0.95 + 0.12 * bank);
    stone *= 1.0 + (dt.a - 0.5) * 0.7 * near;
    stone *= 1.0 - 0.5 * dt.g * near;
    rock = max(stone, vec3(0.006, 0.007, 0.012));
`,S=`${_}    float up = -wd + (vnoise(w * 0.05) - 0.5) * 8.0 + (dw.b - 0.5) * 3.0 + (dt.b - 0.5) * 2.5 * near;
    float level = 0.0, lip = 0.0;
    for (int k = 0; k < 3; k++) {
      float to = up - (3.5 + 6.5 * float(k));
      level += smoothstep(-px, px, to);
      // the riser: just outside the ledge's edge
      lip = max(lip, smoothstep(-2.6 - px, -px, to) * (1.0 - smoothstep(-px, px, to)));
    }
    vec3 stone = vec3(0.040, 0.047, 0.072) + vec3(0.030, 0.035, 0.047) * level;
    stone += vec3(0.20, 0.23, 0.31) * max(face, 0.0) * lip;
    stone *= 1.0 - 0.75 * max(0.25 - face, 0.0) * lip;
    float hill = vnoise(w * 0.019 + 31.0) * 0.62 + vnoise(w * 0.047) * 0.30 + (dw.b - 0.5) * 0.06;
    // its slope on the screen, where the light comes from the top left
    vec2 fall = vec2(dFdx(hill), dFdy(hill));
    float steep = max(length(fall), 1e-5);
    float sun = dot(fall / steep, vec2(0.707, -0.707));
    float top = smoothstep(17.0, 23.0, -wd), tier = 0.0, brow = 0.0;
    for (int k = 0; k < 4; k++) {
      // how far (px) inside this terrace's edge
      float to = (hill - (0.27 + 0.13 * float(k))) / steep * px;
      tier += smoothstep(-px, px, to);
      brow = max(brow, smoothstep(-2.4 - px, -px, to) * (1.0 - smoothstep(-px, px, to)));
    }
    stone *= 1.0 + top * (tier - 2.6) * 0.14;
    stone += top * brow * vec3(0.10, 0.116, 0.155) * max(sun, 0.0);
    stone *= 1.0 - top * brow * 0.6 * max(0.2 - sun, 0.0);
    stone *= 1.0 - top * 0.18 * dt.g * near;
    stone *= 1.0 + (dw.b - 0.5) * 0.30 + ((dt.r - 0.5) * 0.22 + (dt.a - 0.5) * 0.45) * near;
    rock = max(stone, vec3(0.006, 0.007, 0.012));
`,D=`    float rim = mix(0.8, 0.42, near);
`;function N(r,o){const t=(c,i,s)=>{if(c.split(i).length!==2)throw new Error(`rock style: BG_FS has no single "${i.trim()}"`);return c.replace(i,()=>s+i)},e=o==="lava",a=r!=="plain";let n=t(T,f.helpers,I+(e?y:""));return n=t(n,f.outline,U+(a?L:"")),e&&(n=t(n,f.rift,R),n=t(n,f.burn,k),n=t(n,f.rim,"").replace(f.rim,M)),a?(n=t(n,f.rock,r==="facets"?G:S),t(n,f.edge,D).replace(f.edge,"    col += rim * vec3(0.28, 0.40, 0.72) * exp")):n}async function X(r){const o=new Uint8Array(d*d*4);for(let t=0;t<d;){for(const e=performance.now()+5;t<d&&performance.now()<e;t++)b(o,t);await new Promise(e=>setTimeout(e))}return new P(r,o)}class P{constructor(o,t){this.r=o;const e=o.gl;this.plain=o.bg,e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,e.createTexture()),e.pixelStorei(e.UNPACK_ALIGNMENT,1),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,d,d,0,e.RGBA,e.UNSIGNED_BYTE,t),e.generateMipmap(e.TEXTURE_2D),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR_MIPMAP_LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.activeTexture(e.TEXTURE0)}plain;made=new Map;show(o,t){if(o==="plain"&&t==="classic"){this.r.bg=this.plain;return}const e=`${o} ${t}`;let a=this.made.get(e);if(!a){const n=this.r.gl;a=this.r.makeBg(N(o,t)),n.useProgram(a.prog),n.uniform1i(n.getUniformLocation(a.prog,"u_detail"),1),this.made.set(e,a)}this.r.bg=a}}export{f as ANCHORS,P as Rock,F as detailTile,X as makeRock,N as rockShader};
