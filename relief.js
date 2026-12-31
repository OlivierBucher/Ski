/* Skolli – relief : courbes de niveau et vue 3D (WebGL2, sans bibliothèque, sans réseau). */
(function (root) {
'use strict';
/* équidistance selon le zoom (k = pixels écran par point du relief, un point ≈ 26 m) */
const interval = k => k < .9 ? 200 : k < 2.2 ? 100 : k < 5.5 ? 50 : k < 14 ? 20 : 10;

/* ---------- Courbes 2D, calculées par blocs et gardées en mémoire ---------- */
const BL = 128;
class Contours {
  constructor(dem, w, h) { this.dem = dem; this.w = w; this.h = h; this.cache = new Map(); }
  block(bi, bj, iv) {
    const { dem, w, h } = this, st = iv >= 200 ? 4 : iv >= 100 ? 2 : 1, minor = new Path2D(), major = new Path2D(), lab = new Map(), M = iv * 5;
    const x1 = Math.min(w - 1 - st, (bi + 1) * BL - st), y1 = Math.min(h - 1 - st, (bj + 1) * BL - st);
    for (let j = bj * BL; j <= y1; j += st) for (let i = bi * BL; i <= x1; i += st) {
      const a = dem[j * w + i], b = dem[j * w + i + st], c = dem[(j + st) * w + i + st], d = dem[(j + st) * w + i];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d); if (lo < -500 || lo === hi) continue;
      for (let L = Math.ceil(lo / iv) * iv; L <= hi; L += iv) {
        const z = L + .01, p = [], X = i + .5, Y = j + .5;            // +0,01 : évite les niveaux pile sur un point
        if (a < z !== b < z) p.push(X + st * (z - a) / (b - a), Y);
        if (b < z !== c < z) p.push(X + st, Y + st * (z - b) / (c - b));
        if (d < z !== c < z) p.push(X + st * (z - d) / (c - d), Y + st);
        if (a < z !== d < z) p.push(X, Y + st * (z - a) / (d - a));
        const big = L % M === 0, P = big ? major : minor;
        for (let q = 0; q + 3 < p.length; q += 4) { P.moveTo(p[q], p[q + 1]); P.lineTo(p[q + 2], p[q + 3]); }
        if (big && p.length >= 4) { let l = lab.get(L); if (!l) lab.set(L, l = []); l.push(p[0], p[1], p[2], p[3]); }
      }
    }
    const labels = [];
    for (const [L, s] of lab) { const m = (s.length >> 3) * 4; if (s.length > 40) labels.push({ s: String(L), x: s[m], y: s[m + 1], a: Math.atan2(s[m + 3] - s[m + 1], s[m + 2] - s[m]) }); }
    return { minor, major, labels };
  }
  /* blocs visibles ; ready=false s'il en reste à calculer */
  visible(x0, y0, x1, y1, iv, ms) {
    const out = [], t = performance.now(); let ready = true; if (this.cache.size > 500) this.cache.clear();
    for (let j = Math.max(0, Math.floor(y0 / BL)); j <= Math.min((this.h - 1) / BL, y1 / BL); j++) for (let i = Math.max(0, Math.floor(x0 / BL)); i <= Math.min((this.w - 1) / BL, x1 / BL); i++) {
      const k = iv + ':' + i + ':' + j; let b = this.cache.get(k);
      if (!b) { if (performance.now() - t > ms) { ready = false; continue; } this.cache.set(k, b = this.block(i, j, iv)); }
      out.push(b);
    }
    return { blocks: out, ready };
  }
}

/* ---------- Vue 3D ---------- */
const TV = `#version 300 es
in float z; uniform mat4 M; uniform int gw; uniform float st, mz; uniform vec2 dim; uniform vec3 eye; out vec2 uv; out float vz, vd;
void main(){ float x=float(gl_VertexID%gw)*st+.5, y=float(gl_VertexID/gw)*st+.5; uv=vec2(x,y)/dim; vz=z; vec3 p=vec3(x,-y,z*mz); vd=distance(p,eye); gl_Position=M*vec4(p,1.); }`;
const TF = `#version 300 es
precision highp float; in vec2 uv; in float vz, vd; uniform sampler2D tex; uniform float iv, fog; out vec4 o;
float ln(float i,float w){ float q=vz/i, f=fwidth(q); if(f<=0.)return 0.; float d=abs(fract(q-.5)-.5)/f; return (1.-smoothstep(w-.5,w+.5,d))*(1.-smoothstep(.12,.35,f)); }
void main(){ vec3 c=texture(tex,uv).rgb; if(iv>0.){ c=mix(c,vec3(.56,.33,.14),ln(iv,.5)*.38); c=mix(c,vec3(.50,.28,.10),ln(iv*5.,.9)*.6); }
 o=vec4(mix(c,vec3(.80,.87,.94),clamp((vd-fog*.45)/(fog*1.3),0.,.85)),1.); }`;
const LV = `#version 300 es
in vec3 a,b; in vec4 col; in vec2 ex; uniform mat4 M; uniform vec2 res; uniform float w; uniform vec3 eye; uniform vec4 uc; uniform float jt; out vec4 c; out float dl; flat out float dash;
vec4 pr(vec3 p){ vec4 q=M*vec4(p,1.), r=M*vec4(mix(p,eye,.012),1.); if(r.w>0.&&q.w>0.) q.z=r.z/r.w*q.w; return q; }
void main(){ float t=float(gl_VertexID&1), s=float(gl_VertexID>>1)*2.-1.; vec4 A=pr(a),B=pr(b); float n=.5; c=mix(col,vec4(uc.rgb,1.),step(.001,uc.a)); dash=ex.y; dl=ex.x+t*distance(a,b);
 if(A.w<n&&B.w<n){ gl_Position=vec4(2.,2.,2.,1.); return; }
 if(A.w<n) A=mix(A,B,(n-A.w)/(B.w-A.w)); if(B.w<n) B=mix(B,A,(n-B.w)/(A.w-B.w));
 vec2 d=(B.xy/B.w-A.xy/A.w)*res; float l=length(d); d=l>.01?d/l:vec2(1.,0.); vec4 P=t<.5?A:B; vec2 off=(vec2(-d.y,d.x)*s+d*(t*2.-1.)*jt)*w; P.xy+=off/res*P.w; gl_Position=P; }`;
const LF = `#version 300 es
precision mediump float; in vec4 c; in float dl; flat in float dash; uniform float al, dk; out vec4 o; void main(){ if(dash>.5&&fract(dl*dk)>.55) discard; o=vec4(c.rgb,al); }`;
const FOV = Math.tan(22.5 * Math.PI / 180);

class View3D {
  constructor(cv) { this.cv = cv; this.sets = {}; this.start(); }
  start() {
    const g = this.g = this.cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'default' }); if (!g) throw new Error('webgl2');
    const sh = (t, s) => { const o = g.createShader(t); g.shaderSource(o, s); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(o)); return o; };
    const prog = (v, f, at) => { const p = g.createProgram(); g.attachShader(p, sh(g.VERTEX_SHADER, v)); g.attachShader(p, sh(g.FRAGMENT_SHADER, f)); at.forEach((n, i) => g.bindAttribLocation(p, i, n)); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS) && !g.isContextLost()) throw new Error(g.getProgramInfoLog(p)); const u = {}; const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = g.getActiveUniform(p, i); u[a.name] = g.getUniformLocation(p, a.name); } return { p, u }; };
    this.T = prog(TV, TF, ['z']); this.L = prog(LV, LF, ['a', 'b', 'col', 'ex']); this.sets = {}; this.src = null;
  }
  terrain(dem, w, h, shade, mpw) {       // mpw : mètres par point du relief ; altitude à la même échelle (1:1)
    const g = this.g, st = Math.max(1, Math.ceil(Math.max(w, h) / 800)), gw = Math.floor((w - 1) / st) + 1, gh = Math.floor((h - 1) / st) + 1, z = new Float32Array(gw * gh); let lo = 1e9;
    for (let i = 0; i < dem.length; i += 7) if (dem[i] > -500 && dem[i] < lo) lo = dem[i];
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const v = dem[j * st * w + i * st]; z[j * gw + i] = v > -500 ? v : lo; }
    if (this.vao) { g.deleteVertexArray(this.vao); g.deleteBuffer(this.vb); g.deleteBuffer(this.ib); g.deleteTexture(this.tex); }
    Object.assign(this, { z, gw, gh, st, w, h, mz: 1 / mpw });
    this.vao = g.createVertexArray(); g.bindVertexArray(this.vao); this.vb = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, this.vb); g.bufferData(g.ARRAY_BUFFER, z, g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 1, g.FLOAT, false, 0, 0);
    const ix = new Uint32Array((gw - 1) * (gh - 1) * 6), CH = 64; let o = 0; this.chunks = [];
    for (let cj = 0; cj < gh - 1; cj += CH) for (let ci = 0; ci < gw - 1; ci += CH) {
      const s = o, i1 = Math.min(ci + CH, gw - 1), j1 = Math.min(cj + CH, gh - 1); let a = 1e9, b = -1e9;
      for (let j = cj; j < j1; j++) for (let i = ci; i < i1; i++) { const q = j * gw + i, v = z[q]; if (v < a) a = v; if (v > b) b = v; ix[o++] = q; ix[o++] = q + gw; ix[o++] = q + 1; ix[o++] = q + 1; ix[o++] = q + gw; ix[o++] = q + gw + 1; }
      this.chunks.push({ s, n: o - s, x: (ci + i1) / 2 * st, y: -(cj + j1) / 2 * st, z: (a + b) / 2 * this.mz, r: Math.hypot((i1 - ci) * st, (j1 - cj) * st, (b - a) * this.mz) / 2 + st * 2 });
    }
    this.ib = g.createBuffer(); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.ib); g.bufferData(g.ELEMENT_ARRAY_BUFFER, ix, g.STATIC_DRAW); g.bindVertexArray(null);
    this.tex = g.createTexture(); g.bindTexture(g.TEXTURE_2D, this.tex); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, shade); g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    this.src = shade;
  }
  height(x, y) {                          // altitude (m) du maillage affiché
    const u = Math.max(0, Math.min(this.gw - 1.001, (x - .5) / this.st)), v = Math.max(0, Math.min(this.gh - 1.001, (y - .5) / this.st)), i = u | 0, j = v | 0, f = u - i, e = v - j, q = j * this.gw + i, z = this.z;
    const a = z[q], b = z[q + 1], c = z[q + this.gw], d = z[q + this.gw + 1]; return f + e < 1 ? a + (b - a) * f + (c - a) * e : d + (c - d) * (1 - f) + (b - d) * (1 - e);
  }
  /* lines : [{pts:[[x,y,z(m)]…], color:'#rrggbb', dash}] ; z absent = posé sur le sol */
  lines(name, lines) {
    const g = this.g, old = this.sets[name]; if (old) { g.deleteBuffer(old.b); g.deleteVertexArray(old.v); delete this.sets[name]; }
    let n = 0; for (const l of lines) n += Math.max(0, l.pts.length - 1); if (!n) return;
    const f = new Float32Array(n * 9), c = new Uint8Array(f.buffer); let o = 0;
    for (const l of lines) { let len = 0, p = null; const r = parseInt(l.color.slice(1), 16);
      for (const q of l.pts) { const w = [q[0], -q[1], (q[2] == null ? this.height(q[0], q[1]) + 6 : q[2]) * this.mz]; if (p) { f.set(p, o); f.set(w, o + 3); c.set([r >> 16, r >> 8 & 255, r & 255, 255], (o + 6) * 4); f[o + 7] = len; f[o + 8] = l.dash ? 1 : 0; len += Math.hypot(w[0] - p[0], w[1] - p[1], w[2] - p[2]); o += 9; } p = w; } }
    const v = g.createVertexArray(), b = g.createBuffer(); g.bindVertexArray(v); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, f, g.STATIC_DRAW);
    [[3, g.FLOAT, false, 0], [3, g.FLOAT, false, 12], [4, g.UNSIGNED_BYTE, true, 24], [2, g.FLOAT, false, 28]].forEach(([s, t, m, off], i) => { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, s, t, m, 36, off); g.vertexAttribDivisor(i, 1); });
    g.bindVertexArray(null); this.sets[name] = { v, b, n };
  }
  /* v : {x,y,k,yaw,pitch,W,H,cx,cy} ; (x,y) apparaît au pixel (cx,cy) */
  camera(v) {
    const D = v.H / (2 * v.k * FOV), sy = Math.sin(v.yaw), cy = Math.cos(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch), T = [v.x, -v.y, this.height(v.x, v.y) * this.mz];
    const E = [T[0] - D * cp * sy, T[1] - D * cp * cy, T[2] + D * sp], floor = (E[0] > 0 && E[0] < this.w && -E[1] > 0 && -E[1] < this.h ? this.height(E[0], -E[1]) + 45 : 0) * this.mz; if (E[2] < floor) E[2] = floor;
    let F = [T[0] - E[0], T[1] - E[1], T[2] - E[2]]; const fl = Math.hypot(...F); F = F.map(q => q / fl);
    const R = [cy, -sy, 0], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]], as = v.W / v.H, n = Math.max(.6, fl * .03), f = fl * 6 + 2600, A = (f + n) / (n - f), B = 2 * f * n / (n - f);
    const ox = (v.cx - v.W / 2) / (v.W / 2), oy = -(v.cy - v.H / 2) / (v.H / 2), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], X = 1 / (FOV * as), Y = 1 / FOV, row = (a, m) => [a[0] * m, a[1] * m, a[2] * m, -dot(a, E) * m];
    const r = row(R, X), u = row(U, Y), w = row(F, 1), M = [r.map((q, i) => q + ox * w[i]), u.map((q, i) => q + oy * w[i]), w.map((q, i) => -A * q + (i === 3 ? B : 0)), w];
    this.v = v; this.E = E; this.F = F; this.R = R; this.U = U; this.fl = fl; this.rows = M; this.ox = ox; this.oy = oy; this.as = as; this.M = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) this.M[j * 4 + i] = M[i][j];
  }
  /* → [écran x, écran y, échelle px/point] ou null si derrière la caméra */
  project(x, y, up) {
    const m = this.rows, p = [x, -y, (this.height(x, y) + (up || 6)) * this.mz], d = r => r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3], w = d(m[3]); if (w < .5) return null;
    return [(d(m[0]) / w * .5 + .5) * this.v.W, (.5 - d(m[1]) / w * .5) * this.v.H, this.v.H / (2 * w * FOV), p];
  }
  hidden(p) {                             // p : point 3D rendu par project ; caché par la montagne ?
    const E = this.E, m = 12 * this.mz; for (let i = 1; i <= 48; i++) { const t = Math.pow(i / 49, 1.6), x = p[0] + (E[0] - p[0]) * t, y = -(p[1] + (E[1] - p[1]) * t); if (x < 0 || y < 0 || x > this.w || y > this.h) return false; if (this.height(x, y) * this.mz > p[2] + (E[2] - p[2]) * t + m) return true; } return false;
  }
  ground(sx, sy) {                        // pixel → point du sol, ou null (ciel)
    const a = ((sx / this.v.W * 2 - 1) - this.ox) * FOV * this.as, b = ((1 - sy / this.v.H * 2) - this.oy) * FOV, d = [0, 1, 2].map(i => this.F[i] + this.R[i] * a + this.U[i] * b), E = this.E; let t = 0, s = this.fl / 160;
    const under = t => { const x = E[0] + d[0] * t, y = -(E[1] + d[1] * t); return x > 0 && y > 0 && x < this.w && y < this.h && this.height(x, y) * this.mz > E[2] + d[2] * t; };
    for (let i = 0; i < 900; i++) { if (under(t += s)) { let lo = t - s, hi = t; for (let q = 0; q < 14; q++) { const m = (lo + hi) / 2; if (under(m)) hi = m; else lo = m; } return [E[0] + d[0] * hi, -(E[1] + d[1] * hi)]; } s *= 1.006; }
    return null;
  }
  render(passes, iv, dpr) {
    const g = this.g, v = this.v; g.viewport(0, 0, this.cv.width, this.cv.height); g.clearColor(.80, .87, .94, 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); g.depthMask(true); g.disable(g.BLEND);
    let { p, u } = this.T; g.useProgram(p); g.uniformMatrix4fv(u.M, false, this.M); g.uniform1i(u.gw, this.gw); g.uniform1f(u.st, this.st); g.uniform1f(u.mz, this.mz); g.uniform2f(u.dim, this.w, this.h); g.uniform3fv(u.eye, this.E); g.uniform1f(u.iv, iv); g.uniform1f(u.fog, this.fl * 2.2 + 500); g.uniform1i(u.tex, 0); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, this.tex); g.bindVertexArray(this.vao);
    const m = this.rows, pl = [0, 1].flatMap(i => [1, -1].map(s => m[3].map((q, j) => q + s * m[i][j]))).concat([m[3]]).map(q => { const l = Math.hypot(q[0], q[1], q[2]); return q.map(e => e / l); });
    for (const c of this.chunks) if (pl.every(q => q[0] * c.x + q[1] * c.y + q[2] * c.z + q[3] > -c.r)) g.drawElements(g.TRIANGLES, c.n, g.UNSIGNED_INT, c.s * 4);
    ({ p, u } = this.L); g.useProgram(p); g.depthMask(false); g.enable(g.BLEND); g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA); g.uniformMatrix4fv(u.M, false, this.M); g.uniform2f(u.res, v.W * dpr, v.H * dpr); g.uniform3fv(u.eye, this.E); g.uniform1f(u.dk, v.k / 14);
    for (const [name, width, col, al] of passes) { const s = this.sets[name]; if (!s) continue; const r = col ? parseInt(col.slice(1), 16) : 0; g.uniform1f(u.w, width * dpr); g.uniform1f(u.al, al == null ? 1 : al); g.uniform1f(u.jt, al != null && al < 1 ? 0 : .45); g.uniform4f(u.uc, (r >> 16) / 255, (r >> 8 & 255) / 255, (r & 255) / 255, col ? 1 : 0); g.bindVertexArray(s.v); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, s.n); }
    g.bindVertexArray(null);
  }
}
root.Relief = { Contours, View3D, interval };
})(window);
