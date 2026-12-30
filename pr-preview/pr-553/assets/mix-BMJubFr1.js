import{g as ne,K as Q,dL as re,aK as le}from"./index-C5VHBjDi.js";import{c as ie,g as ue}from"./clouds-CBHKeX4Q.js";import{P as he,D as ce,S as fe,F as de,Q as me}from"./dye-CmxWaheN.js";import{S as pe,a as _e,G as ge,s as ve,m as we,b as xe,H as ye,E as ke,F as Me,d as Se,c as Ee}from"./ground-BdBBqjkW.js";import{L as Le}from"./lives-CvkILrKX.js";import{l as De,C as $}from"./index-3w1HFyaa.js";import{S as qe,R as Ae}from"./spill-Cx8AqKTH.js";import"./rockLook-CjMRwmEM.js";const Re={off:0,thin:.55,full:1},Ce=_e+`
uniform sampler2D u_spill, u_front;
uniform vec2 u_span, u_frontSpan;
uniform vec3 u_star;
uniform float u_rise, u_move, u_full, u_day;
float bank(vec2 p){
  float n = vnoise(p) * 0.56 + vnoise(p * 2.07 + vec2(u_move * 0.031, 17.0)) * 0.28;
  return u_full > 0.5 ? n + vnoise(p * 4.3 - vec2(5.0, u_move * 0.05)) * 0.16 : n * 1.19;
}
void main(){
  vec2 w = toWorld(v_uv);
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-90.0, 60.0, min(e.x, e.y));
  if (on <= 0.0) { o = vec4(0.0); return; }
  // rolling: the banks slide along, and their edges curl over each other
  vec2 q = w * 0.0052 + u_move * vec2(-0.030, -0.014);
  q += 0.75 * (vec2(vnoise(q * 1.7 + u_move * 0.021), vnoise(q * 1.7 + vec2(31.0, -u_move * 0.024))) - 0.5);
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
  float side = u_full > 0.5 ? clamp((n - bank(q + vec2(-0.11, -0.11))) * 2.6, -0.5, 0.5) : 0.0;
  vec3 body = vec3(0.150, 0.160, 0.205) * (1.0 + 0.9 * side) + u_star * u_day * 0.13 * (1.0 + 1.3 * side);
  vec3 glow = spill.rgb * (0.26 + 0.34 * smoke) + mix(vec3(1.0, 0.93, 0.82), spill.rgb, 0.6) * front.r * 0.10;
  o = vec4((body + glow) * a, a);
}`;function Fe(c,d){const i=Math.min(1,Math.max(.55,d*1.15)),M=Math.max(0,Math.min(1,Math.log(2/c)/Math.log(2/i)));return M*M*(3-2*M)*Re[ie()]}class He{constructor(d){this.r=d,this.pass=new pe(d).make(Ce)}pass;draw(d,i,M,u,m){const{r:_}=this,g=_.gl;g.enable(g.BLEND),g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA),this.pass.draw(d,i,_.width,_.height,u,{...m,u_rise:M})}free(){this.r.gl.deleteProgram(this.pass.prog)}}const Ne=ce+`
uniform sampler2D u_spill, u_shade, u_burnt;
uniform vec2 u_span, u_shadeSpan;
uniform vec3 u_star;
uniform float u_day, u_move, u_full;
`,Te=`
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
    `+he(.03,.36,.16)+`
    vec4 spill = texture(u_spill, (w + 8.0) / u_span);
    // burnt: a hole in the color, with a frayed pale lip
    float ash = texture(u_burnt, at).r * (0.62 + 0.55 * vnoise(w * 0.055) + 0.25 * vnoise(w * 0.16)) * (1.0 - g_rift);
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
    float bank = u_full * 0.30 * smoothstep(0.52, 0.86, vnoise(w * 0.0062 + u_move * vec2(-0.034, -0.016)) * 0.7 + 0.3 * vnoise(w * 0.017 + u_move * vec2(-0.06, 0.02)));
    float dens = front.g * 1.35 + bank;
    if (dens > 0.01) {
      vec2 q = w * 0.017 + u_move * vec2(-0.150, -0.075);
      float n = vnoise(q + 1.3 * vnoise(q * 0.7 + u_move * 0.09 + 11.0));
      n = mix(n, 0.55 * n + 0.45 * vnoise(w * 0.052 + u_move * vec2(-0.13, 0.05)), u_full);
      float a = smoothstep(0.05, 0.62, dens * (0.12 + 1.6 * n)) * mix(0.80, 0.30, u_high) * (1.0 - 0.6 * g_rift);
      vec3 lit = vec3(0.056, 0.060, 0.078) + star * 0.085 + spill.rgb * 0.52 + vec3(1.0, 0.84, 0.62) * front.r * 0.07;
      col = mix(col, lit, a);
    }
  }
  // dark, slow gradients would band
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
`,Oe={head:Ne,grid:"mix(0.7, 0.35, u_high)",end:Te,border:!0},b=3,Pe={full:90,low:30},ee={[Q.Dot]:{rate:3,len:.42,wide:1.9},[Q.Swift]:{rate:5,len:.34,wide:1.4}},Ge=[4,4,9],Xe=(c,d,i,M)=>{const u=c.renderer,m=c.camera,_=u.gl,g=new ge(u,Oe),te=ve(u,"shapePass",we(_,re,me)),X=new Le,S=new fe(_,d,X),v=new de(_),q=new qe(_),A=new xe(u),U=new Ae(_),W=new He(u),R=new ye(u,()=>c.state.game?{w:c.state.game.world,alpha:c.state.game.session.alpha}:null,null,se),w=new ke(c,{shells:.5,bolts:.75,guns:{rate:t=>ee[t]?.rate??1.8,tracer:b},score:.75,step:8}),Z=new Me(c);w.setOn(M),w.setLevel(i);let E=1,C=0,F=0,V=0,z=!1;const p=[],B=[];function K(t,n,e,o,a){p.length<Pe[i]*7&&(E>.6||o>.3)&&p.push(t,n,e*(1+.9*C),o,a.r,a.g,a.b)}function j(t){const n=p.length/7;B.length=0;for(let e=0;e<n;e++){let o=0;for(let a=0;a<n;a++){const s=Math.hypot(p[e*7]-p[a*7],p[e*7+1]-p[a*7+1]);s<34&&(o+=p[a*7+3]*(1-s/34))}B.push(1/(1+.95*o))}for(const e of[!1,!0]){for(let o=0;o<n;o++){const[a,s,r,H,f,h,x]=p.slice(o*7,o*7+7),l=e?.1:.3,T=H*B[o]*t;A.add(a,s,r,r,0,0,[f+(255-f)*l,h+(255-h)*l,x+(255-x)*l],e?T*.17:T)}A.toView(m,e,!e)}}function oe(t,n){const e=4.2/E;for(let o=0;o<t.n;o++)!t.alive[o]||t.wild[o]||A.add(t.px[o]+(t.x[o]-t.px[o])*n,t.py[o]+(t.y[o]-t.py[o])*n,e,e,4,0,le[t.owner[o]],.8*C);A.toView(m,!0)}function ae(t,n){j(1);const e=Math.min(1,Math.max(0,(2.2-E)/1.2));if(e<=0)return;const o=Ee()/2,a=1.2/E;for(let s=0;s<t.n;s++){if(!t.alive[s]||t.wild[s])continue;const r=o*(t.kind[s]===Q.Tank?1.5:1)+a;A.add(t.px[s]+(t.x[s]-t.px[s])*n,t.py[s]+(t.y[s]-t.py[s])*n,r,r,2,0,Ge,.5*e)}A.toView(m)}function se(t,n,e,o,a){const s=Math.max(.35,Math.min(1,E/1.4)),r=t>=0?ee[a.kind[t]]:void 0;if(!r||z){if(e.a*=s,!z){const L=t<0?400-t:t,P=.5+.5*Math.sin(F*23+L*2.4)*Math.sin(F*13.7+L);K(e.x2,e.y2,17,.35+.5*P,e);const D=(F*1.8+L*.618)%1,N=e.x1+(e.x2-e.x1)*D,G=e.y1+(e.y2-e.y1)*D,I=.09;R.beam(N,G,N+(e.x2-e.x1)*I*(1-D),G+(e.y2-e.y1)*I*(1-D),255,255,255,230*s,e.w*1.5)}return!0}const H=F*r.rate+t*.618,f=H%1,h=(Math.floor(H)+t)%b===0;if(f>.62)return!1;const x=Math.min(1,f/.4),l=1-(1-x)*(1-x),T=h?.7:r.len,O=Math.max(0,l-T)+(x>=1?(f-.4)/.22*T:0);if(h){const L=e.x2-e.x1,P=e.y2-e.y1,D=Math.sin(Math.floor(H)*127.1+t*311.7)*43758.5,N=D-Math.floor(D),G=1+(2+13*N*N*N)/Math.max(8,Math.hypot(L,P)),I=.16*Math.sin(Math.floor(H)*2.4+t*7.1);e.x2=e.x1+(L-P*I)*G,e.y2=e.y1+(P+L*I)*G}const y=e.x2-e.x1,k=e.y2-e.y1,Y=Math.max(190,e.a)*s;R.beam(e.x1+y*O,e.y1+k*O,e.x1+y*l,e.y1+k*l,e.r,e.g,e.b,Y,e.w*r.wide*(h?1.25:1)),R.beam(e.x1+y*O,e.y1+k*O,e.x1+y*l,e.y1+k*l,e.r,e.g,e.b,Y*(h?.42:.22),e.w*(h?7:4.5));const J=(O+l)/2;return R.beam(e.x1+y*J,e.y1+k*J,e.x1+y*l,e.y1+k*l,255,255,255,h?255*s:Y*.85,e.w*r.wide*(h?.95:.6)),f<.12?(R.unit(e.x1+y*.12,e.y1+k*.12,3.4*(1-f/.12)+1,255,250,235,210*s,0,F*9+t),K(e.x1,e.y1,h?24:15,(1-f/.12)*.9,e)):h?K(e.x1+y*l,e.y1+k*l,26,x<1?.75:.95*(1-(f-.4)/.22),e):x>=1&&K(e.x2,e.y2,14,.7*(1-(f-.4)/.22),e),!1}return{id:"mix",name:"Glow",blurb:"Colors hold the ground, and grow bolder as you rise. Dots light what they pass, fights raise a haze, blasts leave burnt holes. From high up, battles glow through clouds. You hear only what is near the middle of the view.",reset(){S.reset(),v.reset(),w.reset(),Z.reset()},tap(t){v.tap(t),w.tap(t)},draw(t,n,e){const o=c.state.game,a=o.world;E=m.zoom/u.dpr,C=Fe(E,m.fitZoom/u.dpr),F=n,z=ne(),!z&&!o.session.paused&&(V+=e),X.update(a,e);const s=Z.update(n),r=De(a.tick);v.update(a,e,o.session.paused),S.update(a,n,i==="low"?.4:.12),q.update(a,e,i==="low"?.2:.08),U.update(a,r.angle,m.rot(u.rotU),e,i==="full"),g.with(m,{u_dye:S.dye.tex,u_who:S.who.tex,u_seam:v.map.tex,u_spill:q.map.tex,u_shade:U.map.tex,u_burnt:S.burnt.tex},{u_cells:[d.cols*$,d.rows*$],u_seamSpan:v.span,u_won:ue()?s:0,u_winner:S.winner,u_span:q.span,u_shadeSpan:U.cells,u_star:r.star,u_day:r.day,u_move:V,u_full:i==="full"?1:0},()=>Se(u,t,{shapes:()=>ae(a,o.session.alpha),overlay:()=>{C<.02||(W.draw(m,n,C,{u_spill:q.map.tex,u_front:v.map.tex},{u_span:q.span,u_frontSpan:v.span,u_star:r.star,u_day:r.day,u_move:V,u_full:i==="full"?1:0}),j(.55*C),oe(a,o.session.alpha))}})),p.length=0,w.update(a,e,n,s)},setLevel(t){i=t,w.setLevel(t)},setSound:t=>w.setOn(t),stop(){R.stop(),w.stop(),te(),g.free(),S.free(),W.free();for(const t of[v.map,q.map,U.map])t.free()}}};export{Oe as MIX_GROUND,Xe as default};
