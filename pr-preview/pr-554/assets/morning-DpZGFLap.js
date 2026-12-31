import{g as F,aK as D,cC as G,B as T}from"./index-B2_nzsH5.js";import{G as B,S as I,b as z,M as P,H as W,E as K,F as V,d as j,a as J,c as Q}from"./ground-BcVPy87o.js";import{L as X}from"./lives-DAkzZFOM.js";import{S as Y,R as Z}from"./spill-B-EPb5RC.js";import"./index-D9ufFHBc.js";import"./battleEffects-BBY08TYh.js";import"./rockLook-CgdduFaI.js";const $=`
uniform sampler2D u_spill, u_shade, u_scar;
uniform vec2 u_span, u_cells, u_sun; // u_sun: which way shadows fall
uniform float u_rise, u_full;
// how deep in the shadow of a leaf, blurred: 0..1
float leaf(vec2 p, vec2 c, float a, float len){
  p -= c;
  p = vec2(cos(a) * p.x + sin(a) * p.y, -sin(a) * p.x + cos(a) * p.y);
  float d = len * 0.52, r = sqrt(len * len * 0.25 + d * d);
  float edge = length(vec2(p.x, abs(p.y) + d)) - r;
  return 1.0 - smoothstep(-len * 0.08, len * 0.09, edge);
}
float twig(vec2 w){
  float s = sin(u_time * 0.23) + 0.5 * sin(u_time * 0.41 + 1.0);
  vec2 m = u_map * vec2(0.42 + 0.20 * sin(u_time * 0.031), 0.40 + 0.16 * cos(u_time * 0.026)) + vec2(16.0, 9.0) * s;
  float L = max(u_map.x, u_map.y) * 0.62;
  return max(leaf(w, m, 0.55 + 0.03 * s, L), max(leaf(w, m + vec2(0.62, -0.16) * L, -0.35 + 0.05 * s, L * 0.72), leaf(w, m + vec2(-0.50, 0.44) * L, 1.35 - 0.04 * s, L * 0.6)));
}
float box(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
`,e0="base = vec3(0.112, 0.118, 0.138);",s0="col = mix(col, vec3(0.215, 0.225, 0.265) * (0.8 + 0.35 * n1 + 0.2 * n2), 0.55 * smoothstep(0.28, 0.80, neb + 0.50 * (n2 - 0.5) + 0.25 * (vnoise(w * 0.07) - 0.5)));",a0=`
  vec3 sunny = vec3(1.34, 1.08, 0.74), dusk = vec3(0.70, 0.78, 1.0);
  float day = mix(0.34, 1.0, u_rise);
  float leafy = u_full * twig(w);
  if (inside > 0.5) {
    float shade = texture(u_shade, (w + 2.0) / u_cells).r;
    float sun = (1.0 - 0.90 * shade * (1.0 - g_rock)) * (1.0 - 0.46 * leafy * u_rise);
    vec3 light = dusk * mix(0.40, 0.44, u_rise) + sunny * day * sun * 0.74;
    vec4 spill = texture(u_spill, (w + 8.0) / u_span);
    vec4 scar = texture(u_scar, (w + 2.0) / u_cells);
    // the dead leave their color in the floor: flat, dull, darker than the ground
    float stain = smoothstep(0.02, 0.55, scar.a * (0.55 + 0.9 * vnoise(w * 0.24))) * (1.0 - g_rock);
    col = mix(col, mix(vec3(dot(scar.rgb, vec3(0.33))), scar.rgb, 0.6) * 0.15 + 0.012, stain * 0.42);
    vec3 thing = col * mix(vec3(1.0), vec3(2.25, 2.05, 1.72), g_rock);
    col = thing * light;
    // their light: on the floor round them, and on the ledges that face them
    float glow = mix(1.05, 0.72, u_rise);
    float reach = mix(1.0, smoothstep(-30.0, -1.0, g_wd) * 1.7, g_rock);
    col += (thing * 1.5 + 0.022) * spill.rgb * glow * reach;
    // the stone's own edge
    float chip = 3.0 + 3.5 * vnoise(w * 0.09) + 2.0 * vnoise(w * 0.33);
    col += vec3(0.16, 0.15, 0.125) * day * (1.0 - smoothstep(0.0, 2.0, abs(db - chip))) * 0.8;
    col = mix(col, vec3(0.055, 0.060, 0.075) * (0.6 + day), 1.0 - smoothstep(chip - 1.5, chip, db));
  } else {
    // beyond: a garden, never sharp enough to name
    vec2 mid = u_map * 0.5, g = w * 0.0016;
    float a = vnoise(g + 3.0), b = vnoise(g * 2.3 + vec2(9.0, 1.0)), c = vnoise(g * 4.1 + vec2(2.0, 7.0));
    vec3 far = mix(vec3(0.075, 0.105, 0.085), vec3(0.175, 0.185, 0.115), a * 0.7 + 0.3 * b);
    far = mix(far, vec3(0.265, 0.235, 0.150), smoothstep(0.55, 0.95, b) * 0.6);
    far *= 0.72 + 0.5 * c;
    far *= mix(0.42, 1.0, u_rise) * (1.0 - 0.25 * leafy);
    // the slab's side and its shadow on whatever it lies on
    float drop = box(w - mid - u_sun * 60.0, mid);
    far *= 1.0 - 0.72 * (1.0 - smoothstep(-40.0, 95.0, drop));
    float side = box(w - mid - u_sun * 17.0, mid);
    vec3 cut = vec3(0.060, 0.064, 0.078) * (0.55 + 0.75 * day) * (0.75 + 0.5 * vnoise(vec2((w.x + w.y) * 0.16, (w.x - w.y) * 0.02)));
    col = mix(cut, far, smoothstep(-1.0, 1.0, side));
  }
  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`,t0=J+`
uniform sampler2D u_spill;
uniform vec2 u_span;
uniform float u_rise, u_move;
void main(){
  vec2 w = toWorld(v_uv);
  float t = u_move;
  float f = fbm(w * 0.0021 + vec2(t * 0.012, t * 0.005) + 0.5 * vnoise(w * 0.0012 - t * 0.008));
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-160.0, 120.0, min(e.x, e.y));
  float live = texture(u_spill, clamp((w + 8.0) / u_span, 0.0, 1.0)).a * on;
  float a = smoothstep(0.50, 0.74, f) * 0.30 * u_rise * u_rise * (1.0 - 0.9 * smoothstep(0.02, 0.55, live));
  o = vec4(vec3(0.60, 0.64, 0.70) * a, a);
}`,o0={head:$,floor:e0,grid:"0.0",nebula:s0,end:a0,swaps:[["vec3(0.28, 0.40, 0.72) * exp","vec3(0.045, 0.048, 0.055) * exp"]]},m0=(c,m,f,U)=>{const l=c.renderer,w=c.camera,u=l.gl,E=new B(l,o0),H=new I(l).make(t0),g=new z(l),h=new Y(u),y=new Z(u),k=new P(u),S=new X,R=new W(l,()=>c.state.game?{w:c.state.game.world,alpha:c.state.game.session.alpha}:null,null,(s,r,a)=>{if(_<=0)return!0;const o=1-.86*_;return a.x1=a.x2+(a.x1-a.x2)*o,a.y1=a.y2+(a.y1-a.y2)*o,a.a*=1-.35*_,R.unit(a.x2,a.y2,(1.6+1.2*_)/v,255,236,205,130*_,0,0),!0}),d=new K(c,{species:.75,shells:.8,feet:.8,garden:1,step:10}),N=new V(c);d.setOn(U),d.setLevel(f);let v=1,_=0,A=0,M=-1,i=[.7,.7],O=0,p=new Uint8Array(4);function q(){if(M===m.version)return;M=m.version;const s=m.dead.length,r=[0,0,0],a=D.map((o,e)=>[...S.rgb(e,[120,118,114],r)]);p.length!==s*4&&(p=new Uint8Array(s*4));for(let o=0,e=0;o<s;o++,e+=4){const t=a[m.whose[o]]??r;p[e]=t[0],p[e+1]=t[1],p[e+2]=t[2],p[e+3]=m.dead[o]}k.put(p,m.cols,m.rows)}function C(s,r){const a=[6,8,14];for(const e of s.nests){const t=e.r*(1+.1*(e.level-1))*G.nest;g.add(e.x+i[0]*t*.55,e.y+i[1]*t*.55,t*1.45,t*1.12,0,Math.atan2(i[1],i[0]),a,.75),g.add(e.x,e.y,t*1.02,t*1.02,2,0,[21,25,36],.94),e.owner>=0&&e.owner!==T&&g.add(e.x,e.y,t*.95,t*.95,0,0,D[e.owner],.42*Math.max(.15,e.control))}const o=Q();if(o*v>2.4&&f==="full"){const e=Math.atan2(i[1],i[0]),t=Math.min(1,(o*v-2.4)/3);for(let n=0;n<s.n;n++){if(!s.alive[n])continue;const x=s.px[n]+(s.x[n]-s.px[n])*r,L=s.py[n]+(s.y[n]-s.py[n])*r,b=o*(s.kind[n]===1?1.5:1);g.add(x+i[0]*b*.55,L+i[1]*b*.55,b*1.05,b*.6,0,e,a,.8*t)}}g.toView(w)}return{id:"morning",name:"Someone Else's Morning",blurb:"On the ground it is dusk, lit only by the colors. Rise, and it has been morning all along: a stone in a garden, mist, a leaf passing over.",reset(){M=-1,d.reset(),N.reset()},tap:s=>d.tap(s),draw(s,r,a){const o=c.state.game,e=o.world,t=F();v=w.zoom/l.dpr;const n=Math.log(v/3.4)/Math.log(.72/3.4),x=Math.max(0,Math.min(1,n))**1.15;_=Math.max(0,Math.min(1,(2.4-v)/1.5)),t||(A+=a),O+=a,i=y.update(e,Math.PI/4+.35*Math.sin(O*.006),w.rot(l.rotU),a,f==="full"),S.update(e,a);const L=N.update(r);h.update(e,a,f==="low"?.2:.08),q(),E.with(w,{u_spill:h.map.tex,u_shade:y.map.tex,u_scar:k.tex},{u_span:h.span,u_cells:y.cells,u_sun:i,u_rise:x,u_full:f==="full"?1:0},()=>j(l,s,{shapes:()=>C(e,o.session.alpha),overlay:()=>{f==="low"||x<.05||(u.enable(u.BLEND),u.blendFunc(u.ONE,u.ONE_MINUS_SRC_ALPHA),H.draw(w,r,l.width,l.height,{u_spill:h.map.tex},{u_span:h.span,u_rise:x,u_move:A}))}})),d.update(e,a,r,L)},setLevel(s){f=s,d.setLevel(s)},setSound:s=>d.setOn(s),stop(){R.stop(),d.stop(),E.free();for(const s of[h.map,y.map,k])s.free()}}};export{o0 as MORNING_GROUND,m0 as default};
