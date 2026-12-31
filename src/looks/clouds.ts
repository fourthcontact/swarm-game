/**
 * Clouds between you and the map (#456): none near the ground, a first veil at play zoom, and as you rise
 * slow banks roll over it, thickest over the fighting. Never even and never
 * solid. What they cover is seen by its light: the dots' glow and the shots'
 * flashes spread through them.
 */
import { cloudLevel, type CloudLevel } from '../game/clouds';
import type { Camera } from '../render/camera';
import type { Renderer } from '../render/renderer';
import { PAIR_FULL, PAIR_LOW } from './cheap';
import { Screen, SCREEN_HEAD } from './kit';

const AMOUNT: Record<CloudLevel, number> = { off: 0, thin: 0.55, full: 1 };

const fs = (low: boolean) => SCREEN_HEAD + (low ? PAIR_LOW : PAIR_FULL) + `
uniform sampler2D u_spill, u_front, u_glare;
uniform vec2 u_span, u_frontSpan;
uniform vec3 u_star;
uniform float u_rise, u_move, u_day;
float bank(vec2 p){
  ${low ? 'return pair(p, 0.0).x * 0.665 + pair(p * 2.07 + vec2(u_move * 0.031, 17.0), 0.0).x * 0.335;' : `float n = vnoise(p) * 0.56 + vnoise(p * 2.07 + vec2(u_move * 0.031, 17.0)) * 0.28;
  return n + vnoise(p * 4.3 - vec2(5.0, u_move * 0.05)) * 0.16;`}
}
void main(){
  vec2 w = toWorld(v_uv);
  vec2 e = min(w, u_map - w);
  float on = smoothstep(-90.0, 60.0, min(e.x, e.y));
  if (on <= 0.0) { o = vec4(0.0); return; }
  // rolling: the banks slide along, and their edges curl over each other
  vec2 q = w * 0.0052 + u_move * vec2(-0.030, -0.014);
  q += 0.75 * (${low ? 'pair(q * 1.7 + u_move * 0.021, 0.0)' : 'vec2(vnoise(q * 1.7 + u_move * 0.021), vnoise(q * 1.7 + vec2(31.0, -u_move * 0.024)))'} - 0.5);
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
  float side = ${low ? '0.0' : 'clamp((n - bank(q + vec2(-0.11, -0.11))) * 2.6, -0.5, 0.5)'};
  vec3 body = vec3(0.150, 0.160, 0.205) * (1.0 + 0.9 * side) + u_star * u_day * 0.13 * (1.0 + 1.3 * side);
  vec3 glow = spill.rgb * (0.26 + 0.34 * smoke) + mix(vec3(1.0, 0.93, 0.82), spill.rgb, 0.6) * front.r * 0.10;
  vec3 c = body + glow;
${low ? '  vec3 shot = texture(u_glare, gl_FragCoord.xy / u_res).rgb * 0.55;\n  c += c * shot + shot * 0.17;\n' : ''}  o = vec4(c * a, a);
}`;

/** How far up we are for clouds: 0 near the ground, 1 from the whole map. `css`: CSS px a map unit; `fit`: the same, with the whole map in view. */
export function cloudRise(css: number, fit: number): number {
  const top = Math.min(1.0, Math.max(0.55, fit * 1.15)), k = Math.max(0, Math.min(1, Math.log(2 / css) / Math.log(2 / top)));
  return k * k * (3 - 2 * k) * AMOUNT[cloudLevel()];
}

export class Clouds {
  private readonly pass;
  constructor(private readonly r: Renderer, low: boolean) {
    this.pass = new Screen(r).make(fs(low));
  }

  /** Over what is drawn so far. */
  draw(cam: Camera, time: number, rise: number, tex: Record<string, WebGLTexture>, nums: Record<string, number | readonly number[]>): void {
    const { r } = this, gl = r.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.pass.draw(cam, time, r.width, r.height, tex, { ...nums, u_rise: rise });
  }

  free(): void {
    this.r.gl.deleteProgram(this.pass.prog);
  }
}
