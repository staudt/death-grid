/**
 * Presents the low-res software framebuffer via WebGL2 with cheap modern post-processing:
 * nearest-neighbour upscale, bright-pass bloom, vignette, damage/heal tints, optional scanlines
 * and chromatic aberration. Falls back to a 2D canvas when WebGL2 isn't available.
 */
export interface PostParams {
  damage: number; // 0..1 red pulse
  heal: number; // 0..1 green pulse
  flash: number; // 0..1 white flash
  aberration: number; // 0..1
  bloom: number; // 0..1 strength
  scanlines: number; // 0..1
  time: number;
}

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision mediump float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uSrc;      // source resolution
uniform vec2 uDst;      // output resolution
uniform float uDamage, uHeal, uFlash, uAberr, uBloom, uScan, uTime;

vec3 src(vec2 uv) { return texture(uTex, uv).rgb; }

void main() {
  vec2 uv = vUv;
  vec2 px = 1.0 / uSrc;
  vec3 col;
  if (uAberr > 0.001) {
    vec2 d = (uv - 0.5) * uAberr * 0.012;
    col = vec3(src(uv + d).r, src(uv).g, src(uv - d).b);
  } else {
    col = src(uv);
  }

  // Bright-pass bloom: sparse ring taps in source-pixel space.
  if (uBloom > 0.001) {
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    for (int r = 1; r <= 3; r++) {
      float rad = float(r) * 2.5;
      for (int a = 0; a < 8; a++) {
        float ang = float(a) * 0.785398 + float(r) * 0.4;
        vec3 s = src(uv + vec2(cos(ang), sin(ang)) * px * rad);
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        float w = 1.0 / float(r);
        acc += s * smoothstep(0.55, 0.95, lum) * w;
        wsum += w;
      }
    }
    col += acc / wsum * uBloom * 1.6;
  }

  // Vignette + damage / heal edges
  vec2 c = uv - 0.5;
  float edge = dot(c, c) * 2.2;
  col *= 1.0 - edge * 0.55;
  col = mix(col, vec3(0.75, 0.02, 0.02), clamp(uDamage * (0.25 + edge * 1.6), 0.0, 0.85));
  col = mix(col, vec3(0.2, 0.8, 0.3), clamp(uHeal * edge * 1.2, 0.0, 0.5));
  col += vec3(uFlash);

  if (uScan > 0.001) {
    float line = mod(gl_FragCoord.y, 3.0) < 1.0 ? 1.0 - 0.35 * uScan : 1.0;
    col *= line;
  }
  // Subtle film grain to break up banding
  float n = fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * 0.025;
  outColor = vec4(col, 1.0);
}`;

export class Presenter {
  private gl: WebGL2RenderingContext | null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private tex: WebGLTexture | null = null;
  private prog: WebGLProgram | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private srcW = 0;
  private srcH = 0;
  private scratch: HTMLCanvasElement | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (this.gl) this.initGl(this.gl);
    else this.ctx2d = canvas.getContext('2d');
  }

  private initGl(gl: WebGL2RenderingContext) {
    const compile = (type: number, srcText: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, srcText);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.prog = p;
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uTex', 'uSrc', 'uDst', 'uDamage', 'uHeal', 'uFlash', 'uAberr', 'uBloom', 'uScan', 'uTime'])
      this.u[n] = gl.getUniformLocation(p, n);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  present(buf: Uint32Array, w: number, h: number, p: PostParams) {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const gl = this.gl;
    if (gl) {
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.prog);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, w * h * 4);
      if (w !== this.srcW || h !== this.srcH) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        this.srcW = w;
        this.srcH = h;
      } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.uniform1i(this.u.uTex, 0);
      gl.uniform2f(this.u.uSrc, w, h);
      gl.uniform2f(this.u.uDst, cw, ch);
      gl.uniform1f(this.u.uDamage, p.damage);
      gl.uniform1f(this.u.uHeal, p.heal);
      gl.uniform1f(this.u.uFlash, p.flash);
      gl.uniform1f(this.u.uAberr, p.aberration);
      gl.uniform1f(this.u.uBloom, p.bloom);
      gl.uniform1f(this.u.uScan, p.scanlines);
      gl.uniform1f(this.u.uTime, p.time % 100);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }
    // 2D fallback: no effects except the upscale.
    const ctx = this.ctx2d!;
    if (!this.scratch || this.scratch.width !== w || this.scratch.height !== h) {
      this.scratch = document.createElement('canvas');
      this.scratch.width = w;
      this.scratch.height = h;
    }
    const sctx = this.scratch.getContext('2d')!;
    sctx.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer as ArrayBuffer, buf.byteOffset, w * h * 4), w, h), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.scratch, 0, 0, cw, ch);
  }
}
