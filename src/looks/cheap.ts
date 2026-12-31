/**
 * What makes Low cheap on a phone (#456). On a Pixel 8a the looks' cost was
 * mostly pixels: a dozen layers of worked-out noise each, and lights drawn over
 * each other at full size. Here the noise is a picture read once a layer, and the
 * lights share one small target that the ground reads once.
 */
import type { Renderer } from '../render/renderer';

/** cells across the noise tile */
const N = 256;

/** GLSL `pair(p, o)`: two smooth noises, the same shape as the game's vnoise. `o` keeps the second away from the first. */
export const PAIR_FULL = `
vec2 pair(vec2 p, float o){ return vec2(vnoise(p), vnoise(p + o)); }
`;
export const PAIR_LOW = `
uniform sampler2D u_noise;
vec2 pair(vec2 p, float o){
  vec2 i = floor(p), f = fract(p);
  return textureLod(u_noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${N}.0, 0.0).rg;
}
`;

/** The noise tile: every texel's channels random, blended by the GPU. */
export class Noise {
  readonly tex: WebGLTexture;
  constructor(private readonly gl: WebGL2RenderingContext) {
    const d = new Uint8Array(N * N * 4);
    let s = 0x2545f491;
    for (let k = 0; k < d.length; k++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      d[k] = s >>> 24;
    }
    this.tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT);
  }
  free(): void {
    this.gl.deleteTexture(this.tex);
  }
}

/** The shots' light as the camera sees it, at a quarter of the width and height: soft blobs lose nothing. */
export class Glare {
  readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  private w = 0;
  private h = 0;

  constructor(private readonly r: Renderer) {
    this.tex = r.gl.createTexture()!;
    this.fbo = r.gl.createFramebuffer()!;
  }

  /** Before the frame starts, so a phone's GPU never has to put the screen aside half drawn. */
  fill(draw: () => void): void {
    const { r } = this, gl = r.gl, w = Math.max(1, Math.ceil(r.width / 4)), h = Math.max(1, Math.ceil(r.height / 4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    if (w !== this.w || h !== this.h) {
      this.w = w;
      this.h = h;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    draw();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, r.width, r.height);
  }

  free(): void {
    this.r.gl.deleteFramebuffer(this.fbo);
    this.r.gl.deleteTexture(this.tex);
  }
}
