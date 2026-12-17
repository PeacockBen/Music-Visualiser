// WebGL2 renderer.
//   1. field    (low resolution): all the expensive warp / morph maths
//   2. scene    (full resolution): cheap image sampling and blending
//   3. feedback (only when trails are on)
//   4. grade    (full resolution): colour drift, glow, grain, vignette -> screen
import { FULLSCREEN_VS, FIELD_FS, SCENE_FS, FEEDBACK_FS, GRADE_FS } from './shaders.js';

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(s));
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  const loc = {};
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    loc[info.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(p, info.name), type: info.type };
  }
  return { p, loc };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: false, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance', desynchronized: true,
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.floatField = !!gl.getExtension('EXT_color_buffer_float');
    this.enc = this.floatField ? [1, 0] : [2, 0.5];
    this.fieldProg = program(gl, FULLSCREEN_VS, FIELD_FS);
    this.scene = program(gl, FULLSCREEN_VS, SCENE_FS);
    this.feedback = program(gl, FULLSCREEN_VS, FEEDBACK_FS);
    this.grade = program(gl, FULLSCREEN_VS, GRADE_FS);
    this.vao = gl.createVertexArray();
    this.w = 0;
    this.h = 0;
    this.fbIndex = 0;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    this.software = /swiftshader|llvmpipe|software|basic render/i.test(this.gpuName || '');
  }

  setUniforms(prog, u) {
    const gl = this.gl;
    for (const k in u) {
      const e = prog.loc[k];
      if (!e) continue;
      const v = u[k];
      switch (e.type) {
        case gl.FLOAT: gl.uniform1f(e.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(e.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(e.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(e.loc, v); break;
        case gl.INT: case gl.SAMPLER_2D: case gl.BOOL: gl.uniform1i(e.loc, v); break;
        default: break;
      }
    }
  }

  makeTex(w, h, internal, levels) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  makeTarget(w, h, internal = this.gl.RGBA8, mips = true, count = 1) {
    const gl = this.gl;
    const levels = mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    const texs = Array.from({ length: count }, () => this.makeTex(w, h, internal, levels));
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    texs.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(texs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: texs[0], texs, fbo, w, h };
  }

  freeTarget(t) {
    if (!t) return;
    t.texs.forEach((x) => this.gl.deleteTexture(x));
    this.gl.deleteFramebuffer(t.fbo);
  }

  // scale: fraction of the screen's CSS pixels to render (pixel density is capped at 1,
  // which is invisible for soft, dreamy imagery and saves a lot on high-DPI laptops).
  resize(scale) {
    const w = Math.max(64, Math.round(window.innerWidth * scale));
    const h = Math.max(64, Math.round(window.innerHeight * scale));
    if (w === this.w && h === this.h) return;
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    this.w = w;
    this.h = h;
    [this.sceneT, this.fieldT, this.glowT, ...(this.fb || [])].forEach((t) => this.freeTarget(t));
    const fw = Math.min(480, Math.max(160, Math.round(w / 4)));
    const fh = Math.max(90, Math.round(fw * h / w));
    this.fieldT = this.makeTarget(fw, fh, this.floatField ? gl.RGBA16F : gl.RGBA8, false, 2);
    this.sceneT = this.makeTarget(w, h, gl.RGBA8, false);
    this.fb = [this.makeTarget(w, h, gl.RGBA8, false), this.makeTarget(w, h, gl.RGBA8, false)];
    // Quarter-size copy for the glow, so blurring it costs almost nothing.
    this.glowT = this.makeTarget(Math.ceil(w / 4), Math.ceil(h / 4));
  }

  texture(source, mip = true) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mip) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  deleteTexture(t) { if (t) this.gl.deleteTexture(t); }

  bind(list) {
    const gl = this.gl;
    list.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
  }

  draw(f) {
    const gl = this.gl;
    const { w, h } = this;
    const aspect = w / h;
    const A = f.A, B = f.B || f.A;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const common = { uTime: f.time, uAspect: aspect, uCam: f.cam, uEnc: this.enc };

    // 1. Field (low resolution)
    const F = this.fieldT;
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.fbo);
    gl.viewport(0, 0, F.w, F.h);
    gl.useProgram(this.fieldProg.p);
    this.bind([A.tex, B.tex]);
    this.setUniforms(this.fieldProg, {
      ...common, uTexA: 0, uTexB: 1,
      uBoost: f.boost, uBreath: f.breath, uFlow: f.flow, uFlowOct: f.flowOct, uAnchor: f.anchor, uCrawl: f.crawl,
      uHalfA: f.halfA, uHalfB: f.halfB, uHasB: f.B ? 1 : 0, uM: f.m, uBell: f.bell, uStyle: f.style,
      uShape: f.shape, uMorphWarp: f.morphWarp, uFx: f.fx, uFxSpeed: f.fxSpeed,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Scene (full resolution)
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneT.fbo);
    gl.useProgram(this.scene.p);
    this.bind([F.texs[0], F.texs[1], A.tex, B.tex, A.bg, B.bg]);
    this.setUniforms(this.scene, {
      ...common, uField: 0, uAux: 1, uTexA: 2, uTexB: 3, uBgA: 4, uBgB: 5,
      uHalfA: f.halfA, uHalfB: f.halfB, uAspA: A.aspect, uAspB: B.aspect,
      uHasB: f.B ? 1 : 0, uM: f.m, uBgMode: f.bgMode, uFringe: f.fringe, uFeather: f.feather, uBgDim: f.bgDim, uSpread: f.spread, uHarm: f.harm,
      uMeanA: A.mean, uStdA: A.std, uMeanB: B.mean, uStdB: B.std,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3. Feedback (trails), only when used
    let src = this.sceneT;
    if (f.fb > 0.001 || f.aura) {
      const prev = this.fb[this.fbIndex];
      const cur = this.fb[1 - this.fbIndex];
      gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fbo);
      gl.useProgram(this.feedback.p);
      this.bind([this.sceneT.tex, prev.tex, F.texs[0]]);
      this.setUniforms(this.feedback, { uScene: 0, uPrev: 1, uField: 2, uFb: f.fb, uFbXf: f.fbXf, uAspect: aspect, uAura: f.aura ? 1 : 0, uDt: f.dt, uEnc: this.enc });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.fbIndex = 1 - this.fbIndex;
      src = cur;
    }

    // 4. Grade to screen
    if (f.glow > 0) {
      const G = this.glowT;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, G.fbo);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, G.w, G.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, G.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.grade.p);
    this.bind([src.tex, F.texs[1], this.glowT.tex]);
    this.setUniforms(this.grade, {
      uSrc: 0, uAux: 1, uGlowTex: 2, uTime: f.time, uSat: f.sat, uGlow: f.glow, uGrain: f.grain, uVig: f.vignette, uDrift: f.drift, uPulse: f.pulse, uNight: f.night,
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
