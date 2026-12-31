import{h as ce,bQ as he,K as Y,e0 as fe,aL as de}from"./index-B6vkmNx_.js";import{P as pe,a as me,S as _e,F as ge,N as ve,G as xe,Q as we,b as ye,d as ke}from"./dye-CLqpUnj1.js";import{d as Me}from"./sight-BId3OeRf.js";import{S as Se,a as Le,G as ee,s as qe,m as Ce,b as Re,H as Ae,E as Ee,F as Fe,d as Ne,c as Pe}from"./ground-Cw0DusJw.js";import{s as Te,l as Ge,C as te}from"./index-BzG7cSQz.js";import{L as He}from"./lives-IvMeCbam.js";import{S as $e,R as De}from"./spill-CYyJ1nJR.js";import"./weaves-D3PR7MGA.js";import"./rockLook-B8gI9YbL.js";const Oe={off:0,thin:.55,full:1},be=a=>Le+(a?pe:me)+`
uniform sampler2D u_spill, u_front, u_glare;
uniform vec2 u_span, u_frontSpan;
uniform vec3 u_star;
uniform float u_rise, u_move, u_day;
float bank(vec2 p){
  ${a?"return pair(p, 0.0).x * 0.665 + pair(p * 2.07 + vec2(u_move * 0.031, 17.0), 0.0).x * 0.335;":`float n = vnoise(p) * 0.56 + vnoise(p * 2.07 + vec2(u_move * 0.031, 17.0)) * 0.28;
  return n + vnoise(p * 4.3 - vec2(5.0, u_move * 0.05)) * 0.16;`}
}
void main(){
  vec2 w = toWorld(v_uv);
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-90.0, 60.0, min(e.x, e.y));
  if (on <= 0.0) { o = vec4(0.0); return; }
  // rolling: the banks slide along, and their edges curl over each other
  vec2 q = w * 0.0052 + u_move * vec2(-0.030, -0.014);
  q += 0.75 * (${a?"pair(q * 1.7 + u_move * 0.021, 0.0)":"vec2(vnoise(q * 1.7 + u_move * 0.021), vnoise(q * 1.7 + vec2(31.0, -u_move * 0.024)))"} - 0.5);
  float n = bank(q);
  // the fight's own smoke, blown about by the same curl
  vec2 at = clamp((w + 2.0 + 26.0 * (n - 0.5)) / u_frontSpan, 0.0, 1.0);
  vec4 front = texture(u_front, at);
  float smoke = smoothstep(0.03, 0.55, front.g);
  float thick = smoothstep(0.44, 0.74, n + 0.10 * smoke) * 0.58 + smoke * smoothstep(0.22, 0.66, n) * 0.62;
  float a = min(0.80, thick) * u_rise * on;
  if (a < 0.004) { o = vec4(0.0); return; }
  vec4 spill = texture(u_spill, clamp((w + 8.0) / u_span, 0.0, 1.0));
  // the side toward the star is lit, the far side falls off
  float side = ${a?"0.0":"clamp((n - bank(q + vec2(-0.11, -0.11))) * 2.6, -0.5, 0.5)"};
  vec3 body = vec3(0.150, 0.160, 0.205) * (1.0 + 0.9 * side) + u_star * u_day * 0.13 * (1.0 + 1.3 * side);
  vec3 glow = spill.rgb * (0.26 + 0.34 * smoke) + mix(vec3(1.0, 0.93, 0.82), spill.rgb, 0.6) * front.r * 0.10;
  vec3 c = body + glow;
${a?`  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb * 0.55;
  c += c * shot + shot * 0.17;
`:""}  o = vec4(c * a, a);
}`;function Ie(a,_){const f=Math.min(1,Math.max(.55,_*1.15)),q=Math.max(0,Math.min(1,Math.log(2/a)/Math.log(2/f)));return q*q*(3-2*q)*Oe[Me()]}class oe{constructor(_,f){this.r=_,this.pass=new Se(_).make(be(f))}pass;draw(_,f,q,h,g){const{r:v}=this,x=v.gl;x.enable(x.BLEND),x.blendFunc(x.ONE,x.ONE_MINUS_SRC_ALPHA),this.pass.draw(_,f,v.width,v.height,h,{...g,u_rise:q})}free(){this.r.gl.deleteProgram(this.pass.prog)}}const Ue=a=>ke(a)+`
uniform sampler2D u_spill, u_shade, u_burnt, u_glare;
uniform vec2 u_span, u_shadeSpan, u_sun;
uniform vec3 u_star;
uniform float u_day, u_move;
`,ze=`
    // a blast: a low rim that takes the light on one side, a dark floor, dust thrown outward
    vec2 pit = (w + 2.0 + 2.5 * (wb - 0.5)) / u_cells;
    float c = texture(u_burnt, pit).g;
    if (c > 0.004) {
      vec2 e = 3.0 / u_cells;
      vec2 up = vec2(texture(u_burnt, pit + vec2(e.x, 0.0)).g - texture(u_burnt, pit - vec2(e.x, 0.0)).g, texture(u_burnt, pit + vec2(0.0, e.y)).g - texture(u_burnt, pit - vec2(0.0, e.y)).g);
      vec2 away = -up / max(length(up), 0.02);
      float on = (1.0 - g_rift) * (1.0 - 0.8 * g_rock);
      float outer = smoothstep(0.06, 0.18, c) * (1.0 - smoothstep(0.22, 0.27, c)), inner = smoothstep(0.23, 0.30, c) * (1.0 - smoothstep(0.38, 0.62, c));
      float lit = dot(away, u_sun) * (outer - inner), crest = smoothstep(0.15, 0.24, c) * (1.0 - smoothstep(0.25, 0.34, c));
      float rays = smoothstep(0.0, 0.10, c) * (1.0 - smoothstep(0.12, 0.24, c)) * smoothstep(0.50, 0.85, vnoise(away * 6.0 + 40.0));
      col *= 1.0 - on * (0.48 * smoothstep(0.24, 0.50, c) + 0.60 * max(-lit, 0.0));
      col += on * (vec3(0.085, 0.078, 0.074) + star * 0.05) * (1.9 * max(lit, 0.0) + 0.55 * crest + 1.0 * rays);
    }
`,Ve=a=>`
  if (inside > 0.5) {
    // the star: rock stands up in it and throws a shadow; at night the floor is as dark as ever
    float shade = texture(u_shade, (w + 2.0) / u_shadeSpan).r * (1.0 - g_rock);
    float sun = u_day * (1.0 - 0.88 * shade);
    vec3 star = u_star * sun, raw = col;
    // (its brightness only: a blue floor would turn cyan light blue)
    vec3 thing = vec3(dot(col, vec3(0.3, 0.45, 0.25)));
    col *= vec3(0.66, 0.72, 0.92) + star * mix(0.75, 1.5, g_rock);
    col += star * vec3(0.042, 0.044, 0.053) * (1.0 - g_rock);
    // (a rift burns by itself, whatever the hour)
    col = mix(col, raw, g_rift);
    `+ye(.03,.36,.16)+`
    vec4 spill = texture(u_spill, (w + 8.0) / u_span);
    // burnt: a hole in the color, with a frayed pale lip
    float ash = texture(u_burnt, at).r * (0.62 + ${a?"0.55 * wa.y + 0.25 * wb.y":"0.55 * vnoise(w * 0.055) + 0.25 * vnoise(w * 0.16)"}) * (1.0 - g_rift);
    float hole = smoothstep(0.26, 0.60, ash) * (1.0 - g_rock);
    float lip = smoothstep(0.17, 0.28, ash) * (1.0 - smoothstep(0.30, 0.48, ash)) * (1.0 - g_rock);
    col = mix(col, vec3(0.012, 0.011, 0.013) + star * 0.016, hole * mix(0.50, 0.42, u_high));
    col += vec3(0.105, 0.088, 0.074) * lip * mix(0.40, 0.7, u_high);
`+ze+`    // the dots' light on the floor round them, and on the ledges that face them
    // in the thick of a crowd the floor stays darker than the dots on it
    spill.rgb *= 1.0 - 0.60 * spill.a * smoothstep(0.35, 1.0, max(spill.r, max(spill.g, spill.b)));
    float reach = mix(1.0, smoothstep(-30.0, -1.0, g_wd) * 1.7, g_rock);
    float dim = 1.0 - 0.95 * smoothstep(0.40, 1.0, u_high);
    col += (thing * 2.4 + 0.045) * spill.rgb * reach * dim * (1.0 - 0.35 * u_day);
    col += (thing * 1.5 + 0.035) * vec3(1.0, 0.86, 0.66) * front.r * 0.6 * reach * dim;
    // haze over a fight: dark by itself, bright with whatever burns in it
    // (and thin banks of it wander over the rest)
    float bank = 0.30 * smoothstep(0.52, 0.86, ${a?"0.15 + 0.7 * pair(w * 0.0062 + u_move * vec2(-0.034, -0.016), 0.0).x":"vnoise(w * 0.0062 + u_move * vec2(-0.034, -0.016)) * 0.7 + 0.3 * vnoise(w * 0.017 + u_move * vec2(-0.06, 0.02))"});
    float dens = front.g * 1.35 + bank;
    if (dens > 0.01) {
      vec2 q = w * 0.017 + u_move * vec2(-0.150, -0.075);
      float n = ${a?"pair(q + 1.3 * pair(q * 0.7 + u_move * 0.09 + 11.0, 0.0).x, 0.0).x":"0.55 * vnoise(q + 1.3 * vnoise(q * 0.7 + u_move * 0.09 + 11.0)) + 0.45 * vnoise(w * 0.052 + u_move * vec2(-0.13, 0.05))"};
      float a = smoothstep(0.05, 0.62, dens * (0.12 + 1.6 * n)) * mix(0.80, 0.30, u_high) * (1.0 - 0.6 * g_rift);
      vec3 lit = vec3(0.056, 0.060, 0.078) + star * 0.085 + spill.rgb * 0.52 + vec3(1.0, 0.84, 0.62) * front.r * 0.07;
      col = mix(col, lit, a);
    }
  }
${a?`  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb;
  col += col * shot + shot * 0.17;
`:""}  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`,se=a=>({head:Ue(a),grid:"mix(0.7, 0.35, u_high)",end:Ve(a),border:!0}),ae=3,Be={full:90,low:45},re={[Y.Dot]:{rate:3,len:.42,wide:1.9},[Y.Swift]:{rate:5,len:.34,wide:1.4}},Ke=[4,4,9],ot=(a,_,f,q)=>{const h=a.renderer,g=a.camera,v=h.gl;let x=new ee(h,se(f==="low"));const ne=qe(h,"shapePass",Ce(v,fe,we)),X=new He,C=new _e(v,_,X),y=new ge(v),F=new $e(v),N=new Re(h),b=new De(v),Z=new ve(v),V=new xe(h);let I=new oe(h,f==="low");const P=new Ae(h,()=>a.state.game?{w:a.state.game.world,alpha:a.state.game.session.alpha}:null,null,ue),k=new Ee(a,{shells:.5,bolts:.75,guns:{rate:t=>re[t]?.rate??1.8,tracer:ae},score:.75,step:8}),j=new Fe(a);k.setOn(q),k.setLevel(f);let R=1,T=0,M=0,B=0,U=!1;const u=[],K=[];function z(t,l,e,o,r){u.length<Be[f]*7&&(R>.6||o>.3)&&u.push(t,l,e*(1+.9*T),o,r.r,r.g,r.b)}function Q(t,l=!1){const e=u.length/7;K.length=0;for(let o=0;o<e;o++){let r=0;for(let s=0;s<e;s++){const n=Math.hypot(u[o*7]-u[s*7],u[o*7+1]-u[s*7+1]);n<34&&(r+=u[s*7+3]*(1-n/34))}K.push(1/(1+.95*r))}for(const o of l?[!1]:[!1,!0]){for(let r=0;r<e;r++){const s=r*7,n=u[s],S=u[s+1],i=u[s+2],d=u[s+3],p=u[s+4],c=u[s+5],H=u[s+6],w=o?.1:.3,m=d*K[r]*t;N.add(n,S,i,i,0,0,[p+(255-p)*w,c+(255-c)*w,H+(255-H)*w],o?m*.17:m)}N.toView(g,o||l,!o&&!l)}}function ie(t,l){const e=4.2/R;for(let o=0;o<t.n;o++)!t.alive[o]||t.wild[o]||N.add(t.px[o]+(t.x[o]-t.px[o])*l,t.py[o]+(t.y[o]-t.py[o])*l,e,e,4,0,de[t.owner[o]],.8*T);N.toView(g,!0)}function le(t,l){f==="full"&&Q(1);const e=Math.min(1,Math.max(0,(2.2-R)/1.2));if(e<=0)return;const o=Pe()/2,r=1.2/R;for(let s=0;s<t.n;s++){if(!t.alive[s]||t.wild[s])continue;const n=o*(t.kind[s]===Y.Tank?1.5:1)+r;N.add(t.px[s]+(t.x[s]-t.px[s])*l,t.py[s]+(t.y[s]-t.py[s])*l,n,n,2,0,Ke,.5*e)}N.toView(g)}function ue(t,l,e,o,r){const s=Math.max(.35,Math.min(1,R/1.4)),n=t>=0?re[r.kind[t]]:void 0;if(!n||U){if(e.a*=s,!U){const A=t<0?400-t:t,$=.5+.5*Math.sin(M*23+A*2.4)*Math.sin(M*13.7+A);z(e.x2,e.y2,17,.35+.5*$,e);const E=(M*1.8+A*.618)%1,G=e.x1+(e.x2-e.x1)*E,D=e.y1+(e.y2-e.y1)*E,O=.09;P.beam(G,D,G+(e.x2-e.x1)*O*(1-E),D+(e.y2-e.y1)*O*(1-E),255,255,255,230*s,e.w*1.5)}return!0}const S=M*n.rate+t*.618,i=S%1,d=(Math.floor(S)+t)%ae===0;if(i>.62)return!1;const p=Math.min(1,i/.4),c=1-(1-p)*(1-p),H=d?.7:n.len,w=Math.max(0,c-H)+(p>=1?(i-.4)/.22*H:0);if(d){const A=e.x2-e.x1,$=e.y2-e.y1,E=Math.sin(Math.floor(S)*127.1+t*311.7)*43758.5,G=E-Math.floor(E),D=1+(2+13*G*G*G)/Math.max(8,Math.hypot(A,$)),O=.16*Math.sin(Math.floor(S)*2.4+t*7.1);e.x2=e.x1+(A-$*O)*D,e.y2=e.y1+($+A*O)*D}const m=e.x2-e.x1,L=e.y2-e.y1,W=Math.max(190,e.a)*s;P.beam(e.x1+m*w,e.y1+L*w,e.x1+m*c,e.y1+L*c,e.r,e.g,e.b,W,e.w*n.wide*(d?1.25:1)),P.beam(e.x1+m*w,e.y1+L*w,e.x1+m*c,e.y1+L*c,e.r,e.g,e.b,W*(d?.42:.22),e.w*(d?7:4.5));const J=(w+c)/2;return P.beam(e.x1+m*J,e.y1+L*J,e.x1+m*c,e.y1+L*c,255,255,255,d?255*s:W*.85,e.w*n.wide*(d?.95:.6)),i<.12?(P.unit(e.x1+m*.12,e.y1+L*.12,3.4*(1-i/.12)+1,255,250,235,210*s,0,M*9+t),z(e.x1,e.y1,d?24:15,(1-i/.12)*.9,e)):d?z(e.x1+m*c,e.y1+L*c,26,p<1?.75:.95*(1-(i-.4)/.22),e):p>=1&&z(e.x2,e.y2,14,.7*(1-(i-.4)/.22),e),!1}return{id:"mix",name:"Glow",blurb:"Colors hold the ground, and grow bolder as you rise. Dots light what they pass, fights raise a haze, blasts leave craters. From high up, battles glow through clouds. You hear only what is near the middle of the view.",reset(){C.reset(),y.reset(),k.reset(),j.reset()},tap(t){y.tap(t),k.tap(t)},draw(t,l,e){const o=a.state.game,r=o.world;R=g.zoom/h.dpr,T=Ie(R,g.fitZoom/h.dpr),M=Te(M,e,o.session.paused),U=ce(),!U&&!o.session.paused&&(B+=e),X.update(r,e);const s=j.update(l),n=Ge(r.tick),S=g.rot(h.rotU),i=f==="low",d=y.update(r,e,o.session.paused)||F.update(r,e,i?.2:.08);C.update(r,l,i?.4:.12,d);const p=b.update(r,n.angle,S,e,!i&&!d);i&&V.fill(()=>Q(1,!0));const c=i?{u_noise:Z.tex,u_glare:V.tex}:{};x.with(g,{u_dye:C.dye.tex,u_who:C.who.tex,u_seam:y.map.tex,u_spill:F.map.tex,u_shade:b.map.tex,u_burnt:C.burnt.tex,...c},{u_cells:[_.cols*te,_.rows*te],u_seamSpan:y.span,u_won:he()?s:0,u_winner:C.winner,u_span:F.span,u_shadeSpan:b.cells,u_sun:[-p[0],-p[1]],u_star:n.star,u_day:n.day,u_move:B},()=>Ne(h,t,{shapes:()=>le(r,o.session.alpha),overlay:()=>{T<.02||(I.draw(g,l,T,{u_spill:F.map.tex,u_front:y.map.tex,...c},{u_span:F.span,u_frontSpan:y.span,u_star:n.star,u_day:n.day,u_move:B}),i||Q(.55*T),ie(r,o.session.alpha))}})),u.length=0,k.update(r,e,l,s,M)},setLevel(t){t!==f&&(x.free(),I.free(),x=new ee(h,se(t==="low")),I=new oe(h,t==="low")),f=t,k.setLevel(t)},setSound:t=>k.setOn(t),stop(){P.stop(),k.stop(),ne(),x.free(),C.free(),I.free();for(const t of[y.map,F.map,b.map,Z,V])t.free()}}};export{ot as default,se as mixGround};
