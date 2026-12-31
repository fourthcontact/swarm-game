import{h as he,bQ as ce,K as X,e0 as fe,aL as de}from"./index-De17hdOk.js";import{P as me,a as pe,S as _e,F as ge,N as ve,G as xe,Q as we,b as ye,d as ke}from"./dye-tWI9ASue.js";import{d as Me}from"./sight-B4v3PAYY.js";import{S as Se,a as Le,G as ee,s as qe,m as Ce,b as Ae,H as Ee,E as Re,F as Fe,d as Ne,c as Pe}from"./ground-CP6Ju8TK.js";import{s as Ge,l as He,C as te}from"./index-Cco5cLgP.js";import{L as Te}from"./lives-EUuV9nFw.js";import{S as $e,R as De}from"./spill-jV4Y9Jb6.js";import"./weaves-DoDicyUp.js";import"./rockLook-Dtc08jdL.js";const Oe={off:0,thin:.55,full:1},Ie=s=>Le+(s?me:pe)+`
uniform sampler2D u_spill, u_front, u_glare;
uniform vec2 u_span, u_frontSpan;
uniform vec3 u_star;
uniform float u_rise, u_move, u_day;
float bank(vec2 p){
  ${s?"return pair(p, 0.0).x * 0.665 + pair(p * 2.07 + vec2(u_move * 0.031, 17.0), 0.0).x * 0.335;":`float n = vnoise(p) * 0.56 + vnoise(p * 2.07 + vec2(u_move * 0.031, 17.0)) * 0.28;
  return n + vnoise(p * 4.3 - vec2(5.0, u_move * 0.05)) * 0.16;`}
}
void main(){
  vec2 w = toWorld(v_uv);
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-90.0, 60.0, min(e.x, e.y));
  if (on <= 0.0) { o = vec4(0.0); return; }
  // rolling: the banks slide along, and their edges curl over each other
  vec2 q = w * 0.0052 + u_move * vec2(-0.030, -0.014);
  q += 0.75 * (${s?"pair(q * 1.7 + u_move * 0.021, 0.0)":"vec2(vnoise(q * 1.7 + u_move * 0.021), vnoise(q * 1.7 + vec2(31.0, -u_move * 0.024)))"} - 0.5);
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
  float side = ${s?"0.0":"clamp((n - bank(q + vec2(-0.11, -0.11))) * 2.6, -0.5, 0.5)"};
  vec3 body = vec3(0.150, 0.160, 0.205) * (1.0 + 0.9 * side) + u_star * u_day * 0.13 * (1.0 + 1.3 * side);
  vec3 glow = spill.rgb * (0.26 + 0.34 * smoke) + mix(vec3(1.0, 0.93, 0.82), spill.rgb, 0.6) * front.r * 0.10;
  vec3 c = body + glow;
${s?`  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb * 0.55;
  c += c * shot + shot * 0.17;
`:""}  o = vec4(c * a, a);
}`;function Ue(s,_){const h=Math.min(1,Math.max(.55,_*1.15)),q=Math.max(0,Math.min(1,Math.log(2/s)/Math.log(2/h)));return q*q*(3-2*q)*Oe[Me()]}class oe{constructor(_,h){this.r=_,this.pass=new Se(_).make(Ie(h))}pass;draw(_,h,q,u,g){const{r:v}=this,x=v.gl;x.enable(x.BLEND),x.blendFunc(x.ONE,x.ONE_MINUS_SRC_ALPHA),this.pass.draw(_,h,v.width,v.height,u,{...g,u_rise:q})}free(){this.r.gl.deleteProgram(this.pass.prog)}}const ze=s=>ke(s)+`
uniform sampler2D u_spill, u_shade, u_burnt, u_glare;
uniform vec2 u_span, u_shadeSpan;
uniform vec3 u_star;
uniform float u_day, u_move;
`,Ve=s=>`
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
    float ash = texture(u_burnt, at).r * (0.62 + ${s?"0.55 * wa.y + 0.25 * wb.y":"0.55 * vnoise(w * 0.055) + 0.25 * vnoise(w * 0.16)"}) * (1.0 - g_rift);
    float hole = smoothstep(0.26, 0.60, ash) * (1.0 - g_rock);
    float lip = smoothstep(0.17, 0.28, ash) * (1.0 - smoothstep(0.30, 0.48, ash)) * (1.0 - g_rock);
    col = mix(col, vec3(0.012, 0.011, 0.013) + star * 0.016, hole * mix(0.50, 0.42, u_high));
    col += vec3(0.105, 0.088, 0.074) * lip * mix(0.40, 0.7, u_high);
    // the dots' light on the floor round them, and on the ledges that face them
    // in the thick of a crowd the floor stays darker than the dots on it
    spill.rgb *= 1.0 - 0.60 * spill.a * smoothstep(0.35, 1.0, max(spill.r, max(spill.g, spill.b)));
    float reach = mix(1.0, smoothstep(-30.0, -1.0, g_wd) * 1.7, g_rock);
    float dim = 1.0 - 0.95 * smoothstep(0.40, 1.0, u_high);
    col += (thing * 2.4 + 0.045) * spill.rgb * reach * dim * (1.0 - 0.35 * u_day);
    col += (thing * 1.5 + 0.035) * vec3(1.0, 0.86, 0.66) * front.r * 0.6 * reach * dim;
    // haze over a fight: dark by itself, bright with whatever burns in it
    // (and thin banks of it wander over the rest)
    float bank = 0.30 * smoothstep(0.52, 0.86, ${s?"0.15 + 0.7 * pair(w * 0.0062 + u_move * vec2(-0.034, -0.016), 0.0).x":"vnoise(w * 0.0062 + u_move * vec2(-0.034, -0.016)) * 0.7 + 0.3 * vnoise(w * 0.017 + u_move * vec2(-0.06, 0.02))"});
    float dens = front.g * 1.35 + bank;
    if (dens > 0.01) {
      vec2 q = w * 0.017 + u_move * vec2(-0.150, -0.075);
      float n = ${s?"pair(q + 1.3 * pair(q * 0.7 + u_move * 0.09 + 11.0, 0.0).x, 0.0).x":"0.55 * vnoise(q + 1.3 * vnoise(q * 0.7 + u_move * 0.09 + 11.0)) + 0.45 * vnoise(w * 0.052 + u_move * vec2(-0.13, 0.05))"};
      float a = smoothstep(0.05, 0.62, dens * (0.12 + 1.6 * n)) * mix(0.80, 0.30, u_high) * (1.0 - 0.6 * g_rift);
      vec3 lit = vec3(0.056, 0.060, 0.078) + star * 0.085 + spill.rgb * 0.52 + vec3(1.0, 0.84, 0.62) * front.r * 0.07;
      col = mix(col, lit, a);
    }
  }
${s?`  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb;
  col += col * shot + shot * 0.17;
`:""}  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`,ae=s=>({head:ze(s),grid:"mix(0.7, 0.35, u_high)",end:Ve(s),border:!0}),se=3,Be={full:90,low:45},re={[X.Dot]:{rate:3,len:.42,wide:1.9},[X.Swift]:{rate:5,len:.34,wide:1.4}},Ke=[4,4,9],tt=(s,_,h,q)=>{const u=s.renderer,g=s.camera,v=u.gl;let x=new ee(u,ae(h==="low"));const ne=qe(u,"shapePass",Ce(v,fe,we)),Z=new Te,C=new _e(v,_,Z),y=new ge(v),F=new $e(v),N=new Ae(u),I=new De(v),b=new ve(v),B=new xe(u);let U=new oe(u,h==="low");const P=new Ee(u,()=>s.state.game?{w:s.state.game.world,alpha:s.state.game.session.alpha}:null,null,ue),k=new Re(s,{shells:.5,bolts:.75,guns:{rate:t=>re[t]?.rate??1.8,tracer:se},score:.75,step:8}),j=new Fe(s);k.setOn(q),k.setLevel(h);let A=1,G=0,M=0,K=0,z=!1;const l=[],Q=[];function V(t,i,e,o,r){l.length<Be[h]*7&&(A>.6||o>.3)&&l.push(t,i,e*(1+.9*G),o,r.r,r.g,r.b)}function W(t,i=!1){const e=l.length/7;Q.length=0;for(let o=0;o<e;o++){let r=0;for(let a=0;a<e;a++){const n=Math.hypot(l[o*7]-l[a*7],l[o*7+1]-l[a*7+1]);n<34&&(r+=l[a*7+3]*(1-n/34))}Q.push(1/(1+.95*r))}for(const o of i?[!1]:[!1,!0]){for(let r=0;r<e;r++){const a=r*7,n=l[a],d=l[a+1],c=l[a+2],f=l[a+3],S=l[a+4],m=l[a+5],T=l[a+6],w=o?.1:.3,p=f*Q[r]*t;N.add(n,d,c,c,0,0,[S+(255-S)*w,m+(255-m)*w,T+(255-T)*w],o?p*.17:p)}N.toView(g,o||i,!o&&!i)}}function ie(t,i){const e=4.2/A;for(let o=0;o<t.n;o++)!t.alive[o]||t.wild[o]||N.add(t.px[o]+(t.x[o]-t.px[o])*i,t.py[o]+(t.y[o]-t.py[o])*i,e,e,4,0,de[t.owner[o]],.8*G);N.toView(g,!0)}function le(t,i){h==="full"&&W(1);const e=Math.min(1,Math.max(0,(2.2-A)/1.2));if(e<=0)return;const o=Pe()/2,r=1.2/A;for(let a=0;a<t.n;a++){if(!t.alive[a]||t.wild[a])continue;const n=o*(t.kind[a]===X.Tank?1.5:1)+r;N.add(t.px[a]+(t.x[a]-t.px[a])*i,t.py[a]+(t.y[a]-t.py[a])*i,n,n,2,0,Ke,.5*e)}N.toView(g)}function ue(t,i,e,o,r){const a=Math.max(.35,Math.min(1,A/1.4)),n=t>=0?re[r.kind[t]]:void 0;if(!n||z){if(e.a*=a,!z){const E=t<0?400-t:t,$=.5+.5*Math.sin(M*23+E*2.4)*Math.sin(M*13.7+E);V(e.x2,e.y2,17,.35+.5*$,e);const R=(M*1.8+E*.618)%1,H=e.x1+(e.x2-e.x1)*R,D=e.y1+(e.y2-e.y1)*R,O=.09;P.beam(H,D,H+(e.x2-e.x1)*O*(1-R),D+(e.y2-e.y1)*O*(1-R),255,255,255,230*a,e.w*1.5)}return!0}const d=M*n.rate+t*.618,c=d%1,f=(Math.floor(d)+t)%se===0;if(c>.62)return!1;const S=Math.min(1,c/.4),m=1-(1-S)*(1-S),T=f?.7:n.len,w=Math.max(0,m-T)+(S>=1?(c-.4)/.22*T:0);if(f){const E=e.x2-e.x1,$=e.y2-e.y1,R=Math.sin(Math.floor(d)*127.1+t*311.7)*43758.5,H=R-Math.floor(R),D=1+(2+13*H*H*H)/Math.max(8,Math.hypot(E,$)),O=.16*Math.sin(Math.floor(d)*2.4+t*7.1);e.x2=e.x1+(E-$*O)*D,e.y2=e.y1+($+E*O)*D}const p=e.x2-e.x1,L=e.y2-e.y1,Y=Math.max(190,e.a)*a;P.beam(e.x1+p*w,e.y1+L*w,e.x1+p*m,e.y1+L*m,e.r,e.g,e.b,Y,e.w*n.wide*(f?1.25:1)),P.beam(e.x1+p*w,e.y1+L*w,e.x1+p*m,e.y1+L*m,e.r,e.g,e.b,Y*(f?.42:.22),e.w*(f?7:4.5));const J=(w+m)/2;return P.beam(e.x1+p*J,e.y1+L*J,e.x1+p*m,e.y1+L*m,255,255,255,f?255*a:Y*.85,e.w*n.wide*(f?.95:.6)),c<.12?(P.unit(e.x1+p*.12,e.y1+L*.12,3.4*(1-c/.12)+1,255,250,235,210*a,0,M*9+t),V(e.x1,e.y1,f?24:15,(1-c/.12)*.9,e)):f?V(e.x1+p*m,e.y1+L*m,26,S<1?.75:.95*(1-(c-.4)/.22),e):S>=1&&V(e.x2,e.y2,14,.7*(1-(c-.4)/.22),e),!1}return{id:"mix",name:"Glow",blurb:"Colors hold the ground, and grow bolder as you rise. Dots light what they pass, fights raise a haze, blasts leave burnt holes. From high up, battles glow through clouds. You hear only what is near the middle of the view.",reset(){C.reset(),y.reset(),k.reset(),j.reset()},tap(t){y.tap(t),k.tap(t)},draw(t,i,e){const o=s.state.game,r=o.world;A=g.zoom/u.dpr,G=Ue(A,g.fitZoom/u.dpr),M=Ge(M,e,o.session.paused),z=he(),!z&&!o.session.paused&&(K+=e),Z.update(r,e);const a=j.update(i),n=He(r.tick),d=h==="low",c=y.update(r,e,o.session.paused)||F.update(r,e,d?.2:.08);C.update(r,i,d?.4:.12,c),I.update(r,n.angle,g.rot(u.rotU),e,!d&&!c),d&&B.fill(()=>W(1,!0));const f=d?{u_noise:b.tex,u_glare:B.tex}:{};x.with(g,{u_dye:C.dye.tex,u_who:C.who.tex,u_seam:y.map.tex,u_spill:F.map.tex,u_shade:I.map.tex,u_burnt:C.burnt.tex,...f},{u_cells:[_.cols*te,_.rows*te],u_seamSpan:y.span,u_won:ce()?a:0,u_winner:C.winner,u_span:F.span,u_shadeSpan:I.cells,u_star:n.star,u_day:n.day,u_move:K},()=>Ne(u,t,{shapes:()=>le(r,o.session.alpha),overlay:()=>{G<.02||(U.draw(g,i,G,{u_spill:F.map.tex,u_front:y.map.tex,...f},{u_span:F.span,u_frontSpan:y.span,u_star:n.star,u_day:n.day,u_move:K}),d||W(.55*G),ie(r,o.session.alpha))}})),l.length=0,k.update(r,e,i,a,M)},setLevel(t){t!==h&&(x.free(),U.free(),x=new ee(u,ae(t==="low")),U=new oe(u,t==="low")),h=t,k.setLevel(t)},setSound:t=>k.setOn(t),stop(){P.stop(),k.stop(),ne(),x.free(),C.free(),U.free();for(const t of[y.map,F.map,I.map,b,B])t.free()}}};export{tt as default,ae as mixGround};
