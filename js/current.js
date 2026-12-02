'use strict';
// Current: a live power grid, drawn as light. Each source of the grid's electricity is a stream of particles with
// its own motion; how many particles a source gets is its share of the live generation mix. The sky warms with the
// share that is burned (gas, coal, biomass). Data: GB's Carbon Intensity API (half-hourly) or CAISO's Today's
// Outlook (5-minutely). No API keys. When the grid stops answering, the last mix stays on screen, faded, and the
// caption says since when: the field never shows a mix it did not receive.
(() => {
const q = new URLSearchParams(location.search);
const still = q.has('still');                    // renders: simulate `steps` frames, draw once, title 'ready'
const FX = q.get('fx');                           // fixture folder (renders); live URLs otherwise
const FXLIVE = q.has('fxlive');                   // renders: the fixtures stand for the live feed at `now` (midnight re-dating)
const T0 = q.has('now') ? Date.parse(q.get('now')) : null;
const clock = () => (T0 !== null ? T0 + (still ? 0 : performance.now()) : Date.now());
const num = (k, d) => (q.has(k) && isFinite(+q.get(k)) ? +q.get(k) : d);

// ---------- seeded randomness ----------
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const rand = mulberry32(num('seed', still ? 7 : (Date.now() & 0xffffff)));
// ---------- the sources, each a voice ----------
// Current Flows (the Silk look, 2026-11-13). Every thread flows along one slow field (flowAngle); what tells a source
// apart is its colour and its rhythm. Each source is a voice: its level is sqrt(share) x its envelope (env), and a
// thread's speed is 28 + 90 x level px/s on a 720 px short side. The data sets these parameters; the motion never waits
// on it. Envelopes: nuclear the kick on every beat, gas and coal the offbeat, solar sixteenths, batteries eighths, wind
// slow gusts, hydro a swell, the rest steady.
const KINDS = {
  wind:       { label: 'Wind',       col: [0.50, 0.88, 1.00], env: 'gust' },
  solar:      { label: 'Solar',      col: [1.00, 0.80, 0.38], env: 'sixteenth' },
  hydro:      { label: 'Hydro',      col: [0.30, 0.55, 1.00], env: 'swell' },
  nuclear:    { label: 'Nuclear',    col: [0.62, 0.53, 1.00], env: 'kick' },
  gas:        { label: 'Gas',        col: [1.00, 0.47, 0.20], env: 'offbeat' },
  coal:       { label: 'Coal',       col: [0.82, 0.25, 0.15], env: 'offbeat' },
  biomass:    { label: 'Biomass',    col: [0.70, 0.84, 0.36], env: 'steady' },
  geothermal: { label: 'Geothermal', col: [1.00, 0.42, 0.55], env: 'steady' },
  batteries:  { label: 'Batteries',  col: [1.00, 0.38, 0.86], env: 'eighth' },
  imports:    { label: 'Imports',    col: [0.88, 0.90, 1.00], env: 'steady' },
  other:      { label: 'Other',      col: [0.62, 0.62, 0.68], env: 'steady' },
  // Flows out of the mix, not sources: drawn, never counted in the shares.
  charging:   { label: 'Into batteries', col: [1.00, 0.38, 0.86], env: 'eighth' },
  exports:    { label: 'Exports',    col: [0.60, 1.00, 0.84], env: 'steady' },
  // Before the first answer: a faint dust on the same field, so the screen is never black.
  dust:       { label: '',           col: [0.55, 0.60, 0.68], env: 'steady' },
};
const KEYS = Object.keys(KINDS);
const SOURCES = ['nuclear', 'hydro', 'wind', 'solar', 'geothermal', 'biomass', 'batteries', 'imports', 'other', 'gas', 'coal'];
const BURNED = ['gas', 'coal', 'biomass'];
KEYS.forEach((k, i) => { KINDS[k].id = i; });
// The rhythm envelopes (the mock's env()), b = beats elapsed, tm = seconds, i = the kind's index.
function env(name, b, tm, i) {
  switch (name) {
    case 'kick': return 0.25 + 0.75 * Math.exp(-(b % 1) * 5);
    case 'offbeat': return 0.2 + 0.8 * Math.exp(-((b + 0.5) % 1) * 7);
    case 'sixteenth': return 0.3 + 0.7 * Math.exp(-((b * 4) % 1) * 9);
    case 'eighth': return 0.2 + 0.8 * Math.exp(-((b * 2 + 0.25) % 1) * 6);
    case 'gust': return 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(tm * 0.7 + 2 * Math.sin(tm * 0.23)));
    case 'swell': return 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(tm * 0.45));
    default: return 0.75 + 0.25 * Math.sin(tm * 0.37 + i);
  }
}
// The slow field every thread follows (the mock's, in its 1280 x 720 coordinates: x and y here are px / U).
const flowAngle = (x, y, tm) => Math.sin(x * 0.0021 + tm * 0.07) * 2.2 + Math.cos(y * 0.0027 - tm * 0.05) * 2.2
  + Math.sin((x + y) * 0.0011 + tm * 0.03) * 1.4;
// Equal light per segment: each segment's alpha x drawn area is one constant (LIGHT, times its life envelope), so the
// light a source puts on screen follows its thread count, which is its share, whatever its speed or rhythm. Rhythm and
// level show as speed (a beat lengthens a voice's streaks), never as a source's brightness: a brightness that rose
// with level, as the mock had, gave a large source's threads several times a small one's light (dev/light-check.sh
// raw=1 is that law, and must fail).
// Its overall brightness is the mock's (2026-11-13: "barely visible" was about total light). Total drawn
// light per frame at 2560x1440, this law at 2.6 against the mock's law: CA noon 32648 vs 23963, GB 24365 vs 28685; the
// geometric mean of the two ratios is 0.93, so 2.6 x 0.93.
const LIGHT = 2.42;
const css = (c, a = 1) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;

// ---------- palettes ----------
// A palette changes a kind's hue, never its light: each colour has today's colour's linear luma (Rec. 709) for that
// kind, times one factor per palette, so the kinds keep their brightness beside each other. The hues and the reason
// for each family: dev/palette-design.py, which solved these triples. The page reports each kind's luma ratio to the
// original palette (light-check.sh, "luma"), and the check fails if a palette's ratios spread more than 2%.
// charging is drawn in the batteries colour; dust is untinted in every palette. The sky: clean and burned, as SKY.
const PALETTES = {
  original: {
    cols: Object.fromEntries(KEYS.map((k) => [k, KINDS[k].col])),
    clean: { top: [0.008, 0.018, 0.036], bot: [0.018, 0.058, 0.088], glow: [0.015, 0.06, 0.08] },
    burned: { top: [0.030, 0.016, 0.012], bot: [0.105, 0.048, 0.022], glow: [0.11, 0.045, 0.018] },
  },
  ember: {   // dusk: clean sources at the violet end of one warm arc, the burned at its ember end
    cols: { wind: [0.644, 0.591, 0.979], hydro: [0.240, 0.416, 0.892], nuclear: [0.668, 0.358, 0.788],
      solar: [0.976, 0.575, 0.206], geothermal: [0.961, 0.279, 0.376], biomass: [0.603, 0.640, 0.264],
      gas: [0.989, 0.310, 0.103], coal: [0.774, 0.156, 0.109], batteries: [0.931, 0.259, 0.595],
      imports: [0.808, 0.684, 0.598], other: [0.540, 0.467, 0.530], exports: [0.509, 0.739, 0.941] },
    clean: { top: [0.014, 0.009, 0.030], bot: [0.050, 0.026, 0.066], glow: [0.060, 0.026, 0.058] },
    burned: { top: [0.030, 0.011, 0.012], bot: [0.112, 0.038, 0.022], glow: [0.125, 0.038, 0.014] },
  },
  deepsea: {   // blues and sea-greens of deep water; the burned are its one warmth, coral and rust
    cols: { wind: [0.284, 0.731, 0.879], hydro: [0.173, 0.446, 0.936], nuclear: [0.460, 0.418, 0.965],
      solar: [0.284, 0.767, 0.567], geothermal: [0.550, 0.437, 0.181], biomass: [0.432, 0.707, 0.316],
      gas: [0.967, 0.327, 0.158], coal: [0.718, 0.178, 0.157], batteries: [0.801, 0.309, 0.632],
      imports: [0.631, 0.742, 0.803], other: [0.461, 0.507, 0.542], exports: [0.465, 0.793, 0.786] },
    clean: { top: [0.002, 0.012, 0.024], bot: [0.006, 0.046, 0.064], glow: [0.004, 0.052, 0.062] },
    burned: { top: [0.016, 0.015, 0.012], bot: [0.060, 0.048, 0.026], glow: [0.072, 0.050, 0.020] },
  },
  nocturne: {   // monochrome with one accent: every clean source a cool silver, only the burned in amber
    cols: { wind: [0.462, 0.744, 0.781], hydro: [0.265, 0.481, 0.685], nuclear: [0.416, 0.489, 0.793],
      solar: [0.731, 0.697, 0.501], geothermal: [0.648, 0.413, 0.509], biomass: [0.942, 0.613, 0.288],
      gas: [0.988, 0.366, 0.099], coal: [0.736, 0.203, 0.111], batteries: [0.544, 0.413, 0.737],
      imports: [0.710, 0.780, 0.818], other: [0.531, 0.531, 0.531], exports: [0.584, 0.821, 0.781] },
    clean: { top: [0.007, 0.009, 0.014], bot: [0.026, 0.032, 0.044], glow: [0.026, 0.032, 0.042] },
    burned: { top: [0.022, 0.015, 0.010], bot: [0.074, 0.048, 0.024], glow: [0.085, 0.048, 0.018] },
  },
};
const lumaOf = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
let pal = PALETTES.deepsea;
// The colour a kind is drawn in under the current palette (charging as batteries; dust always as it is).
const colOf = (k) => (k === 'dust' ? KINDS.dust.col : pal.cols[k === 'charging' ? 'batteries' : k]);
const KCOL = new Array(KEYS.length);   // per kind id, refreshed when the palette changes
function usePalette(name) {
  pal = PALETTES[name] || PALETTES.original;
  KEYS.forEach((k, i) => { KCOL[i] = colOf(k).slice(); });
  // Custom colours are drawn exactly as picked (2026-11-17: the held-luma version drew a dark purple Wind pick as light pink).
  // The light rule's luma arm covers the palettes only; with custom colours on, each source's brightness is the user's choice.
  if (set.custom) {
    for (const k of SOURCES) if (set.pick[k]) KCOL[KINDS[k].id] = set.pick[k].slice();
    KCOL[KINDS.charging.id] = KCOL[KINDS.batteries.id].slice();   // charging is drawn in the batteries colour
  }
  // The check's control (renders only): pdim=<kind> darkens one kind, which the luma check must fail.
  if (q.has('still') && q.has('pdim') && KINDS[q.get('pdim')]) KCOL[KINDS[q.get('pdim')].id] = KCOL[KINDS[q.get('pdim')].id].map((v) => v * 0.7);
}

// ---------- settings (Wallpaper Engine properties; query parameters for renders) ----------
const set = {
  grid: q.get('grid') || 'gb', density: num('density', 100) / 100, trail: num('trail', 50) / 100,
  brightness: num('brightness', 100) / 100, showText: q.get('text') !== '0', legend: q.get('legend') !== '0',
  palette: q.get('palette') || 'deepsea',   // the default palette, 2026-11-13
  bg: q.get('bg') || 'haze',
  width: num('width', 100) / 100,           // x 1.6 px on a 720 px short side
  echo: num('echo', 50) / 100,              // 0 = off
  tempo: num('tempo', 84),                  // bpm
  showSource: q.get('source') !== '0',      // the credit line (the data source), alone
  custom: q.get('custom') === '1',          // "Custom source colours": off, the palette rules and the picks are ignored
  pick: {},                                 // source kind -> [r, g, b] 0-1 as picked
};
// col=<kind>:<hex>[,<kind>:<hex>] (renders only; kind `all` sets every source): the picks, as the page gets them from WE.
if (q.has('col')) for (const part of q.get('col').split(',')) {
  const [kn, hex] = part.split(':'), m = /^[0-9a-f]{6}$/i.exec(hex || '');
  if (m) for (const k of kn === 'all' ? SOURCES : [kn]) if (SOURCES.includes(k)) set.pick[k] = [0, 2, 4].map((i) => parseInt(hex.substr(i, 2), 16) / 255);
}
usePalette(set.palette);
const fps = num('fps', 30);

// ---------- WebGL ----------
const cv = document.getElementById('field');
const gl = cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: still });
if (!gl) { document.getElementById('note').textContent = 'This wallpaper needs WebGL 2.'; return; }
const floatOK = !!gl.getExtension('EXT_color_buffer_float');
const glRenderer = (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; })();
gl.getExtension('OES_texture_float_linear');
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
  return { p, u };
}
// A segment from the particle's last place to its new one, as a quad with a soft profile across it.
const segProg = program(`#version 300 es
layout(location=0) in vec2 corner;
layout(location=1) in vec4 seg;
layout(location=2) in vec4 col;
layout(location=3) in float width;
uniform vec2 res;
out vec4 vCol; out float vAcross;
void main() {
  vec2 a = seg.xy, b = seg.zw, d = b - a; float L = length(d);
  vec2 dir = L > 1e-4 ? d / L : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
  float hw = width * 0.5 + 0.6;
  vec2 p = mix(a, b, corner.x) + n * corner.y * hw;   // no end caps: a stream's segments meet end to end
  vCol = col; vAcross = corner.y;
  vec2 c = p / res * 2.0 - 1.0; gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`, `#version 300 es
precision highp float;
in vec4 vCol; in float vAcross; out vec4 o;
void main() { float f = 1.0 - vAcross * vAcross; o = vec4(vCol.rgb * (vCol.a * f * f), 1.0); }`);
const fullVS = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
// The echo's step, from one echo target into the other: e moves k of the way toward the trail's toned luminance here
// (k = 1 - exp(-dt / tau)); under 1e-4 it is 0, so a drained echo reads exactly 0. hold = 1: it never falls (the
// nodecay=echo control).
const echoAvgProg = program(fullVS, `#version 300 es
precision highp float; uniform sampler2D src, trail; uniform float k, exposure, hold; out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float e = texelFetch(src, p, 0).r, v = 1.0 - exp(-dot(texelFetch(trail, p, 0).rgb, vec3(0.2126, 0.7152, 0.0722)) * exposure);
  float n = e + (v - e) * k; if (hold > 0.5) n = max(n, e); if (n < 1e-4) n = 0.0;
  o = vec4(n, 0.0, 0.0, 1.0);
}`);
const fadeProg = program(fullVS, `#version 300 es
precision highp float; uniform float k; out vec4 o; void main() { o = vec4(k); }`);
const compProg = program(fullVS, `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D T, haze, specks, echoT; uniform vec2 res; uniform vec3 skyTop, skyBot, skyGlow, speckCol, echoCol;
uniform float exposure, glowK, seed, tm, echoG; uniform int bg;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec3 tr = texture(T, uv).rgb;
  vec3 gw = textureLod(T, uv, 2.0).rgb * 0.55 + textureLod(T, uv, 4.0).rgb * 0.5 + textureLod(T, uv, 6.0).rgb * 0.45;
  vec3 x = tr * exposure + gw * glowK;
  vec3 light = 1.0 - exp(-x);
  float s = 1.0 - uv.y;                                   // 0 at the top
  vec2 v = (uv - 0.5) * vec2(res.x / res.y, 1.0);
  vec3 sky;
  if (bg == 1) {   // horizon: a deeper zenith, a band of light low on the screen, a heavier vignette
    sky = mix(skyTop * 0.45, skyBot * 0.8, smoothstep(0.0, 1.0, s));
    sky += (skyBot * 1.1 + skyGlow * 0.5) * exp(-pow((s - 0.8) / 0.17, 2.0));
    sky *= 1.0 - 0.55 * smoothstep(0.25, 1.0, length(v));
  } else {
    sky = mix(skyTop, skyBot, smoothstep(0.0, 1.0, s));
    sky += skyGlow * exp(-pow((1.0 - s) * 2.6, 2.0));     // a low glow along the bottom edge
    if (bg >= 2) {   // haze: two layers of slow cloud; on screen the far one drifts at 2/5 of the near one's pace
      float h1 = texture(haze, v * 0.21 + vec2(0.31, 0.17) + tm * vec2(0.00042, 0.00006)).r;
      float h2 = texture(haze, v * 0.47 + vec2(0.73, 0.52) + tm * vec2(0.00235, -0.0002)).r;
      float h = smoothstep(0.38, 0.9, 0.62 * h1 + 0.38 * h2);
      sky = sky * (0.55 + 0.7 * h) + (skyBot + skyGlow) * 0.9 * h * h;
    }
    sky *= 1.0 - (bg >= 2 ? 0.5 : 0.35) * smoothstep(0.35, 1.05, length(v));
  }
  if (bg == 3) {   // far dust: two layers of faint specks, the nearer one larger and faster (parallax)
    vec2 f = gl_FragCoord.xy;
    float d = texture(specks, (f + tm * vec2(0.6, 0.1)) / 512.0).r * 0.5
      + texture(specks, (f * 0.7 + tm * vec2(1.1, 0.2) + 211.0) / 512.0).r;
    sky += speckCol * d * 0.05;
  }
  sky += echoCol * min(echoG * texture(echoT, uv).r, 1.0);   // the grey echo of where the flow goes, under the light
  vec3 c = sky + light * (1.0 - sky);
  c = pow(c, vec3(1.0 / 1.08));
  c += (hash(gl_FragCoord.xy) - 0.5) * (2.0 / 255.0);     // dither: no bands in the dark gradient
  o = vec4(c, 1.0);
}`);

// The background's textures, made once from their own seeded randomness (never the field's: a render stays the same).
// haze: 256 x 256 tileable soft noise (white noise, three wrapped box blurs, stretched to 0-1); specks: 512 x 512, a
// few hundred faint soft dots. Each is one bilinear fetch per layer per pixel in composite().
function bgTexture(n, data) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return t;
}
const hazeTex = (() => {
  const n = 256, r = mulberry32(91);
  let a = new Float32Array(n * n).map(() => r());
  for (let pass = 0; pass < 6; pass++) {   // three blurs, each along x then y, radius 9, wrapping
    const b = new Float32Array(n * n), horiz = pass % 2 === 0, R = 9;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let sum = 0;
      for (let d = -R; d <= R; d++) sum += horiz ? a[y * n + ((x + d + n) % n)] : a[((y + d + n) % n) * n + x];
      b[y * n + x] = sum / (2 * R + 1);
    }
    a = b;
  }
  let lo = 1, hi = 0; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return bgTexture(n, Uint8Array.from(a, (v) => Math.round((v - lo) / (hi - lo) * 255)));
})();
const speckTex = (() => {
  const n = 512, r = mulberry32(57), a = new Float32Array(n * n);
  for (let i = 0; i < 700; i++) {
    const cx = r() * n, cy = r() * n, b = 0.25 + 0.75 * Math.pow(r(), 2), rad = 0.6 + 0.9 * r();
    for (let y = Math.floor(cy - 3); y <= cy + 3; y++) for (let x = Math.floor(cx - 3); x <= cx + 3; x++) {
      const j = ((y + n) % n) * n + ((x + n) % n);
      a[j] = Math.min(1, a[j] + b * Math.exp(-((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (2 * rad * rad)));
    }
  }
  return bgTexture(n, Uint8Array.from(a, (v) => Math.round(v * 255)));
})();
const BGS = { plain: 0, horizon: 1, haze: 2, depths: 3 };

const quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
const inst = gl.createBuffer();
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, inst);
const STRIDE = 9;
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 0); gl.vertexAttribDivisor(1, 1);
gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, STRIDE * 4, 16); gl.vertexAttribDivisor(2, 1);
gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STRIDE * 4, 32); gl.vertexAttribDivisor(3, 1);
gl.bindVertexArray(null);
const emptyVAO = gl.createVertexArray();

let W = 0, H = 0, S = 1, tex = null, fbo = null;
// The echo ("grey traces ... an echo of where the flow goes", 2026-11-13): the trail's time-average. Each frame
// every pixel moves toward the trail's toned luminance with time constant tau (the Echo length setting), on a float
// target (R32F). Its level is the trail's local average whatever tau is, so the setting changes how long the echo
// remembers, never how bright it is; bounded by the trail, it cannot wash the screen; float, it cannot round to dead.
// (Re-posed 2026-11-14 after three rounds of a stroke-and-decay echo whose level fell as the length rose.)
const ECHO_FMT = gl.R32F;
let echo = [], ec = 0;   // two targets; ec is the live one
const echoTex = () => echo[ec].tx;
function clearEcho() {
  for (const e of echo) { gl.bindFramebuffer(gl.FRAMEBUFFER, e.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
function makeTarget() {
  for (const e of echo) { gl.deleteTexture(e.tx); gl.deleteFramebuffer(e.fb); }
  echo = [0, 1].map(() => {
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texStorage2D(gl.TEXTURE_2D, 1, floatOK ? ECHO_FMT : gl.RGBA8, W, H);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
    return { tx, fb };
  });
  ec = 0; clearEcho();
  if (tex) { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); }
  tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const levels = 1 + Math.floor(Math.log2(Math.max(W, H)));
  gl.texStorage2D(gl.TEXTURE_2D, levels, floatOK ? gl.RGBA16F : gl.RGBA8, W, H);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// ---------- threads ----------
let N = 0, CAP = 0, U = 1;   // U: px per mock px (720 px short side)
let px, py, ox, oy, age, life, kind, seedA, buf;
const count = new Int32Array(KEYS.length + 1);   // the last slot counts idle threads
const target = new Float32Array(KEYS.length);
const IDLE = KEYS.length;
function alloc() {
  N = Math.round(3000 * Math.pow((W * H) / (1280 * 720), 0.7) * set.density);
  CAP = Math.round(N * 2.2);
  px = new Float32Array(CAP); py = new Float32Array(CAP); ox = new Float32Array(CAP); oy = new Float32Array(CAP);
  age = new Float32Array(CAP); life = new Float32Array(CAP);
  kind = new Uint8Array(CAP).fill(IDLE); seedA = new Float32Array(CAP); buf = new Float32Array(CAP * STRIDE);
  gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
  count.fill(0); count[IDLE] = CAP;
  for (let i = 0; i < CAP; i++) { life[i] = rand() * 0.5; age[i] = 0; }
  retarget();
}

// A thread is given to the source furthest below its target count, so each source's count tracks its share.
function pickKind() {
  let best = IDLE, gap = 0.5;
  for (let k = 0; k < KEYS.length; k++) { const g = target[k] - count[k]; if (g > gap) { gap = g; best = k; } }
  return best;
}
function spawn(i) {
  count[kind[i]]--;
  const k = pickKind(); kind[i] = k; count[k]++;
  age[i] = 0; seedA[i] = rand();
  life[i] = k === IDLE ? 0.2 + rand() * 0.4 : 6 + 4 * rand();   // the mock's 6-10 s
  px[i] = ox[i] = rand() * W; py[i] = oy[i] = rand() * H;
}

// Each voice's level this frame: sqrt(its share, or a flow's ratio) x its envelope.
const level = new Float32Array(KEYS.length);
function voices(tm) {
  const b = tm * set.tempo / 60;
  for (let i = 0; i < KEYS.length; i++) {
    const k = KEYS[i], sh = k === 'dust' ? 0.04 : expected(k);
    level[i] = Math.sqrt(Math.max(sh, 0)) * env(KINDS[k].env, b, tm, i);
  }
}

function step(t, dt) {
  const sec = dt / 30;
  voices(t);
  for (let i = 0; i < CAP; i++) {
    age[i] += sec;
    let x = px[i], y = py[i];
    if (age[i] > life[i] || x < -30 || x > W + 30 || y < -30 || y > H + 30) { spawn(i); continue; }
    ox[i] = x; oy[i] = y;
    const k = kind[i]; if (k === IDLE) continue;
    const th = flowAngle(x / U, y / U, t), sp = (28 + 90 * level[k]) * sec * U;
    px[i] = x + Math.cos(th) * sp; py[i] = y + Math.sin(th) * sp;
  }
}

let stale = 0, staleTarget = 0;
// Light as drawn: a segment's quad is its true length by 2 x hw (hw = width/2 + 0.6 px, segProg), with the profile
// (1 - y^2)^2 across, whose integral is 16/15 of hw. So one segment puts alpha x length x hw x 16/15 on screen.
const lightOf = new Float64Array(KEYS.length);   // this frame's light per kind, as drawn
const PROFILE = 16 / 15;
const RAW = still && q.has('raw');
// lightx=<kind>:<f> (renders only): that kind is DRAWN f times as bright but the model does not count it, so calibrate() cannot
// compensate: the control the pixel arm must fail (dev/light-check.sh).
// bstep=F:T (renders only): from T seconds of sim time every thread is drawn F times as bright, counted or not: the RED control
// for the drift arm of the check (a step in the level that nothing in calibrate() undoes).
const BSTEP = still && q.has('bstep') ? q.get('bstep').split(':').map(Number) : null;
const LIGHTX = {}; if (still && q.has('lightx')) { const [kn, f] = q.get('lightx').split(':'); if (KINDS[kn] && isFinite(+f)) LIGHTX[KINDS[kn].id] = +f; }
// A flow out of the mix (into batteries, exported) is drawn at its MW over the total supplied, the same scale as a
// share; the probe holds it to that ratio.
const FLOWS = ['charging', 'exports'];
function expected(k) {
  if (!data) return 0;
  if (!FLOWS.includes(k)) return data.shares[k] || 0;
  if (!data.extras || !(data.extras.total > 0)) return 0;
  return (k === 'charging' ? data.extras.charging : data.extras.exports) / data.extras.total;
}
// What the fixed constants leave over (threads that leave the screen mid-life, short segments) is closed by measurement:
// each frame a kind's linear light fraction is compared with its share and its correction moves 5% of the way. It steers
// RATIOS between kinds, so the common level would walk (GB default: share-weighted mean of corr 1.09 at 36000 frames, 1.29
// at 108000, total light up 20%): it is anchored, the share-weighted mean of corr over the sources is 1, and total
// brightness is the constant LIGHT sets. (A second loop on toned light, 2026-11-16, was deleted: the per-kind-alone probe it
// chased overstated compression; light-check now attributes the composite, and the linear loop passes it.)
const corr = new Float32Array(KEYS.length).fill(1);
const pinned = new Uint8Array(KEYS.length);             // 1: corr is at its clamp (after the anchor), so the kind is uncalibrated
const CORR_LO = 0.25, CORR_HI = 4;
function calibrate() {
  if (!data) return;
  let tot = 0; for (const k of SOURCES) tot += lightOf[KINDS[k].id];
  if (tot <= 0) return;
  const steer = (k, want, f) => {
    const id = KINDS[k].id; if (want < 0.003 || f <= 0) return;
    corr[id] = Math.min(Math.max(corr[id] * Math.pow(want / f, 0.05), CORR_LO), CORR_HI);
  };
  for (const k of SOURCES) steer(k, data.shares[k] || 0, lightOf[KINDS[k].id] / tot);
  for (const k of FLOWS) steer(k, expected(k), lightOf[KINDS[k].id] / tot);   // a flow against the sources' light, at its drawn ratio
  let wm = 0, zs = 0; for (const k of SOURCES) { wm += (data.shares[k] || 0) * corr[KINDS[k].id]; zs += data.shares[k] || 0; }
  if (zs > 0 && wm > 0) { const a = zs / wm; for (const k of SOURCES.concat(FLOWS)) { const id = KINDS[k].id; corr[id] = Math.min(Math.max(corr[id] * a, CORR_LO), CORR_HI); } }
  for (const k of SOURCES.concat(FLOWS)) { const id = KINDS[k].id; pinned[id] = corr[id] <= CORR_LO || corr[id] >= CORR_HI ? 1 : 0; }   // after the anchor
}
// only: draw this kind alone, in white, touching no state (the pixel probe); otherwise the frame as shown.
function fill(only = -1) {
  const probe = only >= 0;
  let n = 0; if (!probe) { lightOf.fill(0); }
  const b = set.brightness * (BSTEP && simT >= BSTEP[1] ? BSTEP[0] : 1), wd = set.width * 1.6 * U;
  for (let i = 0; i < CAP; i++) {
    const k = kind[i]; if (k === IDLE || age[i] === 0 || (probe && k !== only)) continue;
    const u = age[i] / life[i];
    let fade = Math.sin(Math.PI * Math.min(u, 1)); fade = Math.pow(fade, 0.8);   // a thread's birth and death
    const w = wd * (0.85 + 0.3 * seedA[i]), hw = w * 0.5 + 0.6;
    const L = Math.hypot(px[i] - ox[i], py[i] - oy[i]), area = Math.max(L, 0.6 * S) * hw * PROFILE;
    // A segment shorter than the floor is drawn at its true length, so it delivers less than LIGHT; it is counted as
    // drawn (L, not the floor), and calibrate() sees the shortfall.
    const a = RAW ? (0.38 + 0.42 * Math.min(level[k], 1)) * fade * b   // the control: the mock's law, which must fail
      : (k === KINDS.dust.id ? 0.12 * hw * PROFILE : LIGHT * S * S * corr[k] / set.density) * fade * b / area;
    let [r, g, bl] = probe ? [1, 1, 1] : KCOL[k];
    if (!probe && stale > 0.001) {
      const l = 0.3 * r + 0.55 * g + 0.15 * bl, m = 0.85 * stale, d = 1 - 0.35 * stale;
      r = (r + (l - r) * m) * d; g = (g + (l - g) * m) * d; bl = (bl + (l - bl) * m) * d;
    }
    const o = n * STRIDE;
    buf[o] = ox[i]; buf[o + 1] = oy[i]; buf[o + 2] = px[i]; buf[o + 3] = py[i];
    buf[o + 4] = r; buf[o + 5] = g; buf[o + 6] = bl; buf[o + 7] = a * (LIGHTX[k] || 1);   // LIGHTX: the control, drawn but not counted
    buf[o + 8] = w;
    if (!probe) lightOf[k] += a * L * hw * PROFILE;
    n++;
  }
  if (probe) return n;
  calibrate();
  return n;
}

// ---------- sky ----------
// Each palette holds its own clean and burned sky (PALETTES); with no mix, the sky is untinted in every palette.
const SKY = {
  none: { top: [0.010, 0.012, 0.016], bot: [0.032, 0.036, 0.042], glow: [0.02, 0.022, 0.026] },
};
let burned = 0.3, burnedShown = 0.3;
const EXPOSURE = 1.45, GLOWK = 0.9;
// The echo's display gain on the trail's time-average (echoGain), and its time constant: 10 s at Echo length 50, x2 at
// 100, /2 at 0+ (5 s). 3600 frames is 6 time constants at the longest, so the light check sees it settled; a 4000-frame
// drain at the default takes it 13 time constants down, under the 1e-4 floor from any start below 1.
// The echo's display gain is 1 unless the echo would be too bright: it follows the trail's own level (Brightness, Trail),
// and at the high end it veiled the dense kinds' paths enough to break the light rule through the background (bg arm:
// hydro -8.4% at Brightness 160, Trail 100, Threads 200) and washed the screen. The echo gain step reads the trail's
// toned mean (the echo is its time-average) and cuts the gain so the echo's mean stays under ECHO_MEAN_CAP (levels of
// 1/255, 30: the default sits at 17.5, so the default is never touched), floor 0.2. Never above 1, so a dim setting is not amplified.
const ECHO_MEAN_CAP = 30;
let echoGain = 1;
const echoTau = () => 10 * Math.pow(2, (set.echo - 0.5) * 2) * 30;   // in frame-times at 30 fps
// Controls (renders only). nodecay=echo or nodecay=trail: that layer never decays (dev/drain-check.sh must fail).
// echog=<x>: the echo's display gain times x (0: a dead echo, 30: a washed one; dev/light-check.sh's echo arm must fail).
const NODECAY_ECHO = still && q.get('nodecay') === 'echo';
const NODECAY_TRAIL = still && q.get('nodecay') === 'trail';
const ECHO_G = still ? num('echog', 1) : 1;
const mixv = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function render(t, dt) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.viewport(0, 0, W, H);
  gl.enable(gl.BLEND);
  // Fade what is there: dst *= decay (exact on a float target; an 8-bit one also loses 1/255 a frame, so no residue).
  const decay = NODECAY_TRAIL ? 1 : Math.pow(0.86 + 0.12 * set.trail, dt);
  gl.useProgram(fadeProg.p); gl.bindVertexArray(emptyVAO);
  gl.blendColor(decay, decay, decay, decay); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
  gl.uniform1f(fadeProg.u.k, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (!floatOK) {
    gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT); gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(fadeProg.u.k, 1 / 255); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendEquation(gl.FUNC_ADD);
  }
  const n = fill();
  gl.useProgram(segProg.p); gl.uniform2f(segProg.u.res, W, H);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, inst);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * STRIDE);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  gl.disable(gl.BLEND);
  if (set.echo > 0 && floatOK) {   // the echo steps toward this frame's trail (echoAvgProg); dt-exact, so frame rate is moot
    gl.bindFramebuffer(gl.FRAMEBUFFER, echo[1 - ec].fb);
    gl.useProgram(echoAvgProg.p); gl.bindVertexArray(emptyVAO);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, echo[ec].tx); gl.uniform1i(echoAvgProg.u.src, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(echoAvgProg.u.trail, 1);
    gl.uniform1f(echoAvgProg.u.k, 1 - Math.exp(-dt / echoTau())); gl.uniform1f(echoAvgProg.u.exposure, EXPOSURE);
    gl.uniform1f(echoAvgProg.u.hold, NODECAY_ECHO ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ec = 1 - ec;
    gl.activeTexture(gl.TEXTURE0);
  }
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D);
}
// The echo over the screen as displayed (gain applied, capped at 1), in levels of 1/255: [mean, p50, p90, max] (renders
// only).
function echoRead() {
  const a = new Float32Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, echo[ec].fb);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const g = echoGain * ECHO_G, v = new Float32Array(W * H); for (let j = 0; j < v.length; j++) v[j] = Math.min(a[j * 4] * g, 1) * 255;
  return v;
}
function echoStats() {
  if (!floatOK) return null;
  const v = echoRead(), n = v.length; let sum = 0, mx = 0;
  for (let j = 0; j < n; j++) { sum += v[j]; if (v[j] > mx) mx = v[j]; }
  const sorted = v.slice().sort();
  return [+(sum / n).toFixed(2), +sorted[Math.floor(0.5 * (n - 1))].toFixed(2), +sorted[Math.floor(0.9 * (n - 1))].toFixed(2), +mx.toFixed(2)];
}
// The field trail's brightest value (renders only: the ready report).
function fieldMax() {
  if (!floatOK) return null;
  const a = new Float32Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let m = 0; for (let j = 0; j < a.length; j += 4) m = Math.max(m, a[j], a[j + 1], a[j + 2]);
  return m;
}
// The trail's toned luminance (what the echo averages), mean over the screen in levels of 1/255 (renders only: the ready
// report). The echo is its exponential time-average, so at the running state their means agree whatever Brightness,
// Trail, palette or Echo length is set: light-check judges the echo by that ratio, not by a fixed band.
function trailToneMean() {
  if (!floatOK) return null;
  const a = new Float32Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let sum = 0;
  for (let j = 0; j < a.length; j += 4) sum += 1 - Math.exp(-(0.2126 * a[j] + 0.7152 * a[j + 1] + 0.0722 * a[j + 2]) * EXPOSURE);
  return +(sum / (W * H) * 255).toFixed(2);
}
// The echo's brightest pixel, in levels of 1/255 (renders only: the ready report).
function echoMax() {
  if (!floatOK) return null;
  const v = echoRead(); let m = 0; for (let j = 0; j < v.length; j++) if (v[j] > m) m = v[j];
  return m;
}
function composite(field = tex) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.useProgram(compProg.p); gl.bindVertexArray(emptyVAO);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, hazeTex); gl.uniform1i(compProg.u.haze, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, speckTex); gl.uniform1i(compProg.u.specks, 2);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, echoTex()); gl.uniform1i(compProg.u.echoT, 3);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, field); gl.uniform1i(compProg.u.T, 0);
  gl.uniform1i(compProg.u.bg, BGS[set.bg] !== undefined ? BGS[set.bg] : BGS.haze);
  gl.uniform1f(compProg.u.tm, simT);
  const s = Math.min(Math.max((burnedShown - 0.05) / 0.6, 0), 1), e = s * s * (3 - 2 * s);
  const sk = data ? { top: mixv(pal.clean.top, pal.burned.top, e), bot: mixv(pal.clean.bot, pal.burned.bot, e),
    glow: mixv(pal.clean.glow, pal.burned.glow, e) } : SKY.none;
  // skyx: the check's control (renders only), a brighter background that light-check's bg column must fail.
  const dim = (1 - 0.3 * stale) * (still ? num('skyx', 1) : 1);
  gl.uniform3fv(compProg.u.skyTop, sk.top.map((v) => v * dim)); gl.uniform3fv(compProg.u.skyBot, sk.bot.map((v) => v * dim));
  gl.uniform3fv(compProg.u.skyGlow, sk.glow.map((v) => v * dim));
  // The specks take the sky's own hue, lifted toward white; untinted before the first answer.
  const sl = Math.max(...sk.glow, 1e-4);
  gl.uniform3fv(compProg.u.speckCol, sk.glow.map((v) => (0.45 + 0.55 * v / sl) * dim * (data ? 1 : 0.8)));
  // The mock's echo grey (150, 162, 180), dimmed as the sky is; off at echo 0.
  gl.uniform3fv(compProg.u.echoCol, [150, 162, 180].map((v) => v / 255 * dim * (set.echo > 0 ? 1 : 0)));
  gl.uniform1f(compProg.u.echoG, echoGain * ECHO_G);
  gl.uniform2f(compProg.u.res, W, H);
  gl.uniform1f(compProg.u.exposure, EXPOSURE); gl.uniform1f(compProg.u.glowK, GLOWK);
  gl.uniform1f(compProg.u.seed, (performance.now() % 1000) / 1000);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---------- data ----------
const TZ = { gb: 'Europe/London', caiso: 'America/Los_Angeles' };
const NAME = { gb: 'Great Britain', caiso: 'California' };
const CREDIT = {
  // CC BY 4.0 (the API's licence) by name; the link is in the Workshop description, where it can be clicked.
  gb: 'Data: Carbon Intensity API, National Energy System Operator · CC BY 4.0 · carbonintensity.org.uk',
  caiso: 'Data: California ISO, Today’s Outlook · caiso.com',
};
const STALE_MS = { gb: 75 * 60e3, caiso: 30 * 60e3 };
function fmtParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {}; for (const p of f.formatToParts(new Date(ms))) o[p.type] = +p.value;
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}
function zonedToUtc(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = (ms) => { const p = fmtParts(ms, tz); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000; };
  let t = guess - off(guess); const o2 = off(t); if (guess - o2 !== t) t = guess - o2;
  return t;
}
const hhmm = (ms, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const ymd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.toISOString().slice(0, 10).replace(/-/g, ''); };

// Every request the page makes goes through here: counted (renders report it), and given up after 60 s, so a hung
// request can never hold the next poll back.
let fetches = 0;
async function getText(url) {
  fetches++;
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60e3);
  try {
    const r = await fetch(url, { cache: 'no-store', signal: ac.signal });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}
function normalise(mw) {
  let tot = 0; for (const k of SOURCES) tot += Math.max(mw[k] || 0, 0);
  const s = {}; for (const k of SOURCES) s[k] = tot > 0 ? Math.max(mw[k] || 0, 0) / tot : 0;
  return { s, tot };
}

// A half-hour is used only whole: a start before its end, and every entry a fuel name with a finite, non-negative
// number. One bad value skips the row, so an older half-hour shows, or the load fails with "gb: no rows": a value it did
// not receive is never counted as 0 (until 2026-11-18 `NaN || 0` did). A fuel outside the 11 sources counts as other, so
// a renamed or new fuel still shows as the light it was, and the mix is never redistributed over the rest.
// The entries must also add up to 100 within GB_SUM_TOL: a missing entry, a units slip or a partial mix would otherwise be
// renormalised into a mix the grid never sent.
// GB_SUM_TOL: 14 days of real answers (2026-11-04 to 11-18, 673 half-hours, dev/fixtures/2026-11-18-gb-14d/) sum to
// 99.7-100.2 (sd 0.08); nine entries rounded to 0.1 can drift at most 0.45. 1 point is twice that bound, and a missing
// entry of 1% or more fails it (a smaller one moves no legend figure by a whole percent).
const GB_SUM_TOL = 1;
function gbRow(r) {
  const t0 = Date.parse(r && r.from), t1 = Date.parse(r && r.to), mix = r && r.generationmix;
  if (!(t1 > t0) || !Array.isArray(mix) || !mix.length) return null;
  const mw = {}; let sum = 0;
  for (const f of mix) {
    if (!f || typeof f.fuel !== 'string' || !f.fuel || typeof f.perc !== 'number' || !isFinite(f.perc) || f.perc < 0) return null;
    const k = SOURCES.includes(f.fuel) ? f.fuel : 'other'; mw[k] = (mw[k] || 0) + f.perc; sum += f.perc;
  }
  if (!(Math.abs(sum - 100) <= GB_SUM_TOL)) return null;
  const n = normalise(mw);
  return n.tot > 0 ? { t0, t1, s: n.s } : null;
}
async function loadGB(now, fx) {
  const iso = new Date(now).toISOString().slice(0, 16) + 'Z';
  const base = 'https://api.carbonintensity.org.uk';
  const [g, i, inow] = await Promise.all([
    getText(fx ? fx + 'gb-generation-24h.json' : `${base}/generation/${iso}/pt24h`).then(JSON.parse),
    getText(fx ? fx + 'gb-intensity-24h.json' : `${base}/intensity/${iso}/pt24h`).then(JSON.parse).catch(() => null),
    getText(fx ? fx + 'gb-intensity-now.json' : `${base}/intensity`).then(JSON.parse).catch(() => null),
  ]);
  const rows = (Array.isArray(g && g.data) ? g.data : []).map(gbRow).filter((r) => r && r.t0 <= now).sort((a, b) => a.t0 - b.t0);
  if (!rows.length) throw new Error('gb: no rows');
  const last = rows[rows.length - 1];
  let intensity = null;
  // The latest half-hour's actual often reaches /intensity before the 24 h series; either one, matched by its start.
  // Either answer may be malformed: a `data` that is not an array, or a null element in it, is skipped, never thrown on
  // (one null used to sink a good generation load).
  const dataOf = (x) => (x && Array.isArray(x.data) ? x.data : []);
  const rowsI = dataOf(inow).concat(dataOf(i)).filter((r) => r && Date.parse(r.from) === last.t0);
  // Only a finite number at or above 0 is shown; anything else leaves the figure out.
  const okI = (v) => typeof v === 'number' && isFinite(v) && v >= 0;
  const ia = rowsI.find((r) => r.intensity && okI(r.intensity.actual)), ifc = rowsI.find((r) => r.intensity && okI(r.intensity.forecast));
  if (ia) intensity = { v: ia.intensity.actual, est: false }; else if (ifc) intensity = { v: ifc.intensity.forecast, est: true };
  // A half-hour still in progress ends in the future; its age is measured from now, not from its end.
  return { grid: 'gb', t0: last.t0, t1: last.t1, at: Math.min(last.t1, now), shares: last.s, intensity, extras: null };
}

function parseCAISO(text, y, m, d) {
  const lines = text.trim().split(/\r?\n/); const head = lines.shift().split(',');
  const col = (n) => head.indexOf(n);
  const ix = { solar: col('Solar'), wind: col('Wind'), geo: col('Geothermal'), bio: col('Biomass'), biog: col('Biogas'),
    sh: col('Small hydro'), coal: col('Coal'), nuc: col('Nuclear'), gas: col('Natural Gas'), lh: col('Large Hydro'),
    bat: col('Batteries'), imp: col('Imports'), oth: col('Other') };
  // A column it does not know counts as other (as GB's unknown fuel), so its light is never spread over the rest; a value
  // there that is not a number at or above 0 skips the row.
  const KNOWN = ['Time', 'Solar', 'Wind', 'Geothermal', 'Biomass', 'Biogas', 'Small hydro', 'Coal', 'Nuclear', 'Natural Gas', 'Large Hydro', 'Batteries', 'Imports', 'Other'];
  const extra = head.map((h, j) => (j > 0 && h.trim() && !KNOWN.includes(h.trim()) ? j : -1)).filter((j) => j > 0);
  const out = [];
  for (const ln of lines) {
    const c = ln.split(','); const [hh, mm] = (c[0] || '').split(':').map(Number);
    // A number, or the row is skipped (a blank or space-only cell is not 0: `+' '` would be).
    const v = (j) => (j >= 0 && /^\s*-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(c[j] || '') ? +c[j] : NaN);
    const vals = Object.fromEntries(Object.entries(ix).map(([k, j]) => [k, v(j)]));
    if (!isFinite(hh) || Object.values(vals).some((x) => !isFinite(x))) continue;   // a row still being written
    const ex = extra.map(v); if (ex.some((x) => !(x >= 0))) continue;
    const mw = { solar: Math.max(vals.solar, 0), wind: vals.wind, geothermal: vals.geo, biomass: vals.bio + vals.biog,
      hydro: vals.sh + vals.lh, coal: vals.coal, nuclear: vals.nuc, gas: vals.gas, batteries: Math.max(vals.bat, 0),
      imports: Math.max(vals.imp, 0), other: Math.max(vals.oth, 0) + ex.reduce((a, b) => a + b, 0) };
    let t = zonedToUtc(y, m, d, hh, mm, TZ.caiso);
    // On the fall-back night 01:00-01:55 comes twice; the second pass is an hour later.
    if (hh === 1 && out.length && t <= out[out.length - 1].t) t += 3600e3;
    out.push({ t, mw, charging: Math.max(-vals.bat, 0), exports: Math.max(-vals.imp, 0) });
  }
  return out;
}
let prevDay = { key: '', rows: [], at: 0, ok: false };
async function loadCAISO(now, fx) {
  let p = fmtParts(now, TZ.caiso);
  const cur = await getText(fx ? fx + 'caiso-fuelsource.csv' : 'https://www.caiso.com/outlook/current/fuelsource.csv');
  let rows = parseCAISO(cur, p.y, p.m, p.d);
  // Just after midnight the "current" file can still be yesterday's: its rows would land in the future.
  if ((!fx || FXLIVE) && rows.length && rows[rows.length - 1].t > now + 10 * 60e3) {
    const yd = new Date(Date.UTC(p.y, p.m - 1, p.d - 1)); p = { y: yd.getUTCFullYear(), m: yd.getUTCMonth() + 1, d: yd.getUTCDate() };
    rows = parseCAISO(cur, p.y, p.m, p.d);
  }
  const yd = new Date(Date.UTC(p.y, p.m - 1, p.d - 1));
  const yy = yd.getUTCFullYear(), ym = yd.getUTCMonth() + 1, ydd = yd.getUTCDate(), tag = ymd(yy, ym, ydd);
  // Yesterday's file is final: fetched once per day (again an hour after a failure), not on every poll. Only its rows
  // within 24 h are used, and only while today's file has none newer.
  const key = (fx || '') + tag;
  if (prevDay.key !== key || (!prevDay.ok && now - prevDay.at > 3600e3)) {
    let rows2 = [], got = false;
    try {
      rows2 = parseCAISO(await getText(fx ? fx + `caiso-fuelsource-${tag}.csv` : `https://www.caiso.com/outlook/history/${tag}/fuelsource.csv`), yy, ym, ydd);
      got = true;
    } catch (e) { /* today's rows alone */ }
    prevDay = { key, rows: rows2, at: now, ok: got };
  }
  const prev = prevDay.rows;
  const all = prev.concat(rows).filter((r) => r.t <= now && r.t > now - 24 * 3600e3);
  if (!all.length) throw new Error('caiso: no rows');
  const last = all[all.length - 1], n = normalise(last.mw);
  if (!(n.tot > 0)) throw new Error('caiso: an empty mix');
  return { grid: 'caiso', t0: last.t, t1: last.t, at: last.t, shares: n.s, intensity: null,
    extras: { total: n.tot, charging: last.charging, exports: last.exports } };
}

let data = null, waiting = true, loadSeq = 0, failedAt = 0, fails = 0;
// Resolves 'ok', 'fail' or 'superseded' (a later load started meanwhile; this one's answer is dropped).
async function load(fx = FX) {
  const seq = ++loadSeq, grid = set.grid;
  let res = 'ok';
  try {
    const d = await (grid === 'caiso' ? loadCAISO : loadGB)(clock(), fx);
    if (seq !== loadSeq) return 'superseded';
    // An edge-cached older answer never replaces a newer one.
    const firstForGrid = !data || data.grid !== d.grid;
    if (!(data && data.grid === d.grid && d.at < data.at)) data = d;
    waiting = false; failedAt = 0; fails = 0;
    if (firstForGrid) { retarget(); burnedShown = burned; }   // the sky starts at this grid's burned share, not eased from another's
  } catch (e) {
    if (seq !== loadSeq) return 'superseded';
    if (!data || data.grid !== grid) { data = null; waiting = true; failedAt = clock(); }
    fails++; res = 'fail';
    console.warn('current: load failed', e && e.message);
  }
  retarget(); caption();
  return res;
}

// ---------- polling ----------
// Polite at Workshop scale: every install asks the provider itself, so it asks when an answer can be new, and the
// installs spread out: each has its own offset, so the provider sees an even rate, not a wave at the mark. GB publishes
// each half-hour: one poll 3-23 min after it (the offset), and one more 10 min later if the half-hour that just ended is
// not in the answer. CAISO is 5-minutely: every 5 min, at the install's offset within the 5 min. After
// a failure: 5, 10, 20, then every 30 min, each +-25%. Nothing is fetched while the wallpaper is paused or hidden; a poll
// that fell due meanwhile runs on resume. Yesterday's CAISO file: once per day (loadCAISO).
const MIN = 60e3, POLL_OFF = Math.random();   // Math.random, never rand(): a render's particles stay seeded
let pollTimer = 0, pollDue = false, retried = false;
const pollLog = [];
function nextPoll(res, now) {
  if (res === 'fail') return Math.min(30 * MIN, 5 * MIN * 2 ** Math.min(Math.max(fails, 1) - 1, 3)) * (0.75 + 0.5 * Math.random());
  const ca = set.grid === 'caiso', p = (ca ? 5 : 30) * MIN, off = ca ? POLL_OFF * 5 * MIN : 3 * MIN + POLL_OFF * 20 * MIN;
  if (!ca && !retried && data && data.grid === 'gb' && data.t1 < Math.floor(now / p) * p) { retried = true; return 10 * MIN; }
  retried = false;
  return (Math.floor((now - off) / p) + 1) * p + off - now;
}
let polled = false;
async function poll() {
  clearTimeout(pollTimer); pollDue = false; polled = true;
  let res = 'fail';
  try {
    res = await load();
    if (q.has('polllog')) { pollLog.push([clock(), res, fetches]); document.title = 'polls ' + JSON.stringify(pollLog); }
  } finally {   // one throw never ends the polling
    if (res !== 'superseded') pollTimer = setTimeout(() => { if (paused) pollDue = true; else poll(); }, nextPoll(res, clock()));
  }
}
function setPausedState(p) {
  paused = p; last = 0;
  if (!p && pollDue) poll();
}

function retarget() {
  target.fill(0);
  if (!N) return;
  if (!data) { target[KINDS.dust.id] = N * 0.22; staleTarget = 0; return; }
  for (const k of SOURCES) target[KINDS[k].id] = N * (data.shares[k] || 0);
  if (data.extras && data.extras.total > 0) {
    // Uncapped: a flow is drawn at its full ratio to the supply, as the caption prints it. CAP leaves room for both.
    target[KINDS.charging.id] = N * data.extras.charging / data.extras.total;
    target[KINDS.exports.id] = N * data.extras.exports / data.extras.total;
  }
  burned = BURNED.reduce((a, k) => a + (data.shares[k] || 0), 0);
  staleTarget = clock() - data.at > STALE_MS[data.grid] ? 1 : 0;
}

// The state the feed puts on screen: waiting (before the first answer), no-answer (a fetch failed, nothing to keep),
// mix, or stale (the last mix past the stale limit). Renders report it with the shares received (dev/feed-check.mjs).
const feedState = () => (!data ? (failedAt ? 'no-answer' : 'waiting') : staleTarget ? 'stale' : 'mix');
const feedReport = () => ({ state: feedState(), drawn: SOURCES.concat(FLOWS).reduce((a, k) => a + count[KINDS[k].id], 0), grid: data && data.grid, shares: data && data.shares, extras: data && data.extras,
  at: data && data.at, t0: data && data.t0, t1: data && data.t1, loads: loadSeq, fetches });

// ---------- caption ----------
const $ = (id) => document.getElementById(id);
const pct = (s) => (s >= 0.995 ? '100' : s < 0.005 ? '0' : String(Math.round(s * 100)));
const gw = (mw) => (mw >= 1000 ? (mw / 1000).toFixed(1) + ' GW' : Math.round(mw) + ' MW');
function caption() {
  $('caption').classList.toggle('hidden', !set.showText);
  $('credit').classList.toggle('hidden', !set.showText || !set.showSource);   // caption off hides all three; the source line also has its own switch
  $('grid').textContent = NAME[set.grid] + ' · live grid';
  $('credit').textContent = CREDIT[set.grid];
  const note = $('note');
  $('caption').classList.toggle('empty', !data);   // no scrim over an empty sky
  if (!data) {
    $('lead').textContent = ''; $('meta').textContent = ''; $('mix').innerHTML = '';
    note.className = failedAt ? 'warn' : '';
    note.textContent = failedAt ? `No answer from the grid yet (last tried ${hhmm(failedAt, undefined)}).`
      : 'Waiting for the grid’s first answer.';
    return;
  }
  const tz = TZ[data.grid];
  const order = SOURCES.filter((k) => data.shares[k] >= 0.005).sort((a, b) => data.shares[b] - data.shares[a]);
  const top = order[0];
  $('lead').innerHTML = `<span class="pct">${pct(data.shares[top])}%</span> <span class="fuel">${KINDS[top].label.toLowerCase()}</span>`;
  const when = data.grid === 'gb' ? `${hhmm(data.t0, tz)}–${hhmm(data.t1, tz)} London time` : `${hhmm(data.t1, tz)} Pacific time`;
  let meta;
  if (data.intensity) meta = null;   // set below as text: the figure is the feed's, never markup
  else if (data.extras) {
    meta = `<b>${gw(data.extras.total)}</b> supplied · ${when}`;
    if (data.extras.charging >= 1) meta += `<br>${gw(data.extras.charging)} into batteries`;
    if (data.extras.exports >= 1) meta += `${data.extras.charging >= 1 ? ' · ' : '<br>'}${gw(data.extras.exports)} exported`;
  } else meta = when;
  if (meta !== null) $('meta').innerHTML = meta;
  else {
    const b = document.createElement('b'); b.textContent = String(data.intensity.v);
    $('meta').replaceChildren(b, ` g CO₂/kWh${data.intensity.est ? ' (forecast)' : ''} · ${when}`);
  }
  $('mix').style.display = set.legend ? '' : 'none';
  $('mix').innerHTML = order.map((k) => `<div><i style="color:${css(KCOL[KINDS[k].id])};background:${css(KCOL[KINDS[k].id])}"></i>`
    + `${KINDS[k].label}<span class="v">${pct(data.shares[k])}%</span></div>`).join('');
  if (staleTarget) {
    note.className = 'warn';
    note.textContent = `No newer answer from the grid since ${hhmm(data.t1, tz)}. Showing that mix, faded.`;
  } else { note.className = ''; note.textContent = ''; }
}

function layout() {
  W = Math.max(1, innerWidth); H = Math.max(1, innerHeight);
  S = Math.min(W, H) / 1080;
  cv.width = W; cv.height = H;
  document.documentElement.style.setProperty('--u', S + 'px');
  // Wallpaper Engine pages see the taskbar's edge at screen.availHeight (LESSONS, "His two screens").
  // A headless or odd screen reports a height unrelated to the window; only a taskbar-sized gap is taken.
  const ah = screen.availHeight, bottom = ah > H - 140 && ah <= H ? ah : H;
  // The credit sits where it sat under the old ribbon (0.8 m + 10 px above the taskbar's edge, less its line); the
  // caption ends 24 px above it.
  const m = 72 * S, base = bottom - m * 0.8;
  U = Math.min(W, H) / 720;
  const cap = $('caption');
  cap.style.left = m + 'px';
  cap.style.bottom = (innerHeight - base + 24 * S) + 'px';
  const cr = $('credit');
  cr.style.right = m + 'px'; cr.style.top = (base + 10 * S) + 'px';
  makeTarget(); alloc();
}

function clearField() {
  if (!CAP) return;
  kind.fill(IDLE); count.fill(0); count[IDLE] = CAP; corr.fill(1); pinned.fill(0); echoGain = 1; echoSince = 0; clearEcho();
  for (let i = 0; i < CAP; i++) { age[i] = 0; life[i] = rand() * 0.5; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

// The pixel probe (renders only, ?probe=1). Over the last PROBE_FRAMES frames of a still render, each source is also
// drawn alone, in white, into its own float trail target with the field's decay: the same trail it leaves in the field.
// Read back, each kind's linear value at a pixel is v_k = trail x exposure + its own mip glow (the glow is linear, so the
// kinds' values add up to the composite's). THE LIGHT THE EYE GETS FROM A KIND is its proportional share of each
// composite pixel's toned light: T = 1 - exp(-sum v), kind k gets v_k / sum v of it, times the background veil (1 - sky),
// summed over the screen. It adds up to the screen's total, so it is the faithful reading of "a source's light follows its
// share". (Until 2026-11-16 each kind was tonemapped ALONE, which charged the shoulder's compression to that kind alone
// and read a "+10-14% small-kind skew" that the screen does not have: kinds share pixels, so compression falls on all of
// them. Leave-one-out is printed as a diagnostic.) Read PHASES times, PHASEGAP frames apart, so one run judges the worst
// phase of the rhythm and gust envelopes.
const PROBE_FRAMES = num('probeframes', Math.ceil(6 / -Math.log(0.86 + 0.12 * set.trail)));
let probeT = null;
function probeStep(t, dt) {
  if (!floatOK || !data) return;
  if (!probeT) {
    probeT = {};
    for (const k of SOURCES.concat(FLOWS)) {
      if (!(expected(k) >= 0.005)) continue;
      const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      probeT[k] = { tx, fb };
    }
  }
  const decay = Math.pow(0.86 + 0.12 * set.trail, dt);
  gl.viewport(0, 0, W, H); gl.enable(gl.BLEND);
  for (const k in probeT) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, probeT[k].fb);
    gl.useProgram(fadeProg.p); gl.bindVertexArray(emptyVAO);
    gl.blendColor(decay, decay, decay, decay); gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
    gl.uniform1f(fadeProg.u.k, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const n = fill(KINDS[k].id);
    gl.useProgram(segProg.p); gl.uniform2f(segProg.u.res, W, H); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * STRIDE);
    gl.blendFunc(gl.ONE, gl.ONE); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
  gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
// The glow as composite() builds it: mip levels 2, 4 and 6 (block means of 4, 16 and 64 px), weighted 0.55, 0.5, 0.45,
// times GLOWK, added to the trail x EXPOSURE before the tonemap. Nearest-block lookup stands in for the shader's
// trilinear filter.
function blockMean(src, w, h, f) {
  const bw = Math.ceil(w / f), bh = Math.ceil(h / f), out = new Float32Array(bw * bh), cnt = new Float32Array(bw * bh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = ((y / f) | 0) * bw + ((x / f) | 0); out[b] += src[y * w + x]; cnt[b]++; }
  for (let i = 0; i < out.length; i++) out[i] /= cnt[i];
  return { out, bw };
}
// The background under the field: composite() over an empty field, read back as shown, the gamma undone. The field's
// light reaches the eye as light x (1 - sky) (composite's screen blend), so a kind that lives where the sky is bright
// loses more of its light. Each kind's mean of (1 - sky), weighted by its own toned light, is reported beside the
// others' as "bg": the skew the background puts on the share (light-check.sh fails past 5%).
function skyRead() {
  const z = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, z);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  composite(z);
  const px8 = new Uint8Array(W * H * 4), out = new Float32Array(W * H);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px8);
  const lin = (v) => Math.pow(v / 255, 1.08);
  for (let j = 0; j < out.length; j++) out[j] = lumaOf([lin(px8[j * 4]), lin(px8[j * 4 + 1]), lin(px8[j * 4 + 2])]);
  gl.deleteTexture(z); composite();
  return out;
}
function probeRead() {
  if (!probeT) return null;
  const pix = new Float32Array(W * H * 4), lum = new Float32Array(W * H), VK = {}, linS = {};
  const sky = skyRead();
  let skyMax = 0, skyMean = 0; for (const v of sky) { skyMax = Math.max(skyMax, v); skyMean += v / sky.length; }
  const skyStats = { max: +skyMax.toFixed(4), mean: +skyMean.toFixed(4) };
  const ks = Object.keys(probeT); let tl = 0, shareIn = 0;
  for (const k of ks) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, probeT[k].fb);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, pix);
    let lin = 0; for (let j = 0; j < lum.length; j += 1) { lum[j] = pix[j * 4]; lin += lum[j]; }
    const m2 = blockMean(lum, W, H, 4), m4 = blockMean(lum, W, H, 16), m6 = blockMean(lum, W, H, 64), v = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const j = y * W + x;
      const g = 0.55 * m2.out[((y / 4) | 0) * m2.bw + ((x / 4) | 0)] + 0.5 * m4.out[((y / 16) | 0) * m4.bw + ((x / 16) | 0)]
        + 0.45 * m6.out[((y / 64) | 0) * m6.bw + ((x / 64) | 0)];
      v[j] = lum[j] * EXPOSURE + g * GLOWK;
    }
    VK[k] = v; linS[k] = lin;
    if (!FLOWS.includes(k)) { tl += lin; shareIn += data.shares[k]; }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const at = {}, se = {}, lo = {}; for (const k of ks) { at[k] = 0; se[k] = 0; lo[k] = 0; }
  for (let j = 0; j < W * H; j++) {
    let sv = 0; for (const k of ks) sv += VK[k][j];
    if (!(sv > 0)) continue;
    const T = 1 - Math.exp(-sv), f = T / sv, veil = 1 - sky[j];
    for (const k of ks) { const a = VK[k][j] * f; at[k] += a; se[k] += a * veil; lo[k] += T - (1 - Math.exp(-(sv - VK[k][j]))); }
  }
  // Kinds under 0.5% are not probed, so each fraction is scaled to the probed sources' summed share. A flow's fraction is of
  // the sources' light, like its ratio.
  let st = 0, su = 0, sl = 0; for (const k of ks) if (!FLOWS.includes(k)) { st += se[k]; su += at[k]; sl += lo[k]; }
  const out = {}, attU = {}, loo = {};
  for (const k of ks) {
    out[k] = [+(linS[k] / tl * shareIn).toFixed(3), +(se[k] / st * shareIn).toFixed(4)];
    attU[k] = +(at[k] / su * shareIn).toFixed(4); loo[k] = +(lo[k] / sl * shareIn).toFixed(4);
  }
  // Each kind's background loss against the mean loss over all probed kinds, weighted by their attributed light.
  let am = 0, aw = 0; const att = {}; for (const k of ks) { att[k] = se[k] / at[k]; am += att[k] * out[k][1]; aw += out[k][1]; }
  const bgSkew = {}; for (const k of ks) bgSkew[k] = +(att[k] / (am / aw) - 1).toFixed(4);
  return { pixels: out, attU, loo, bgSkew, sky: skyStats, lightNorm: +(lightOf.reduce((x, y) => x + y, 0)).toFixed(1) };
}

// ---------- the echo's gain ----------
// Every 30 frames the trail's toned mean is read from a coarse mip of the trail (8 px blocks, a few hundred KB) and the echo's
// display gain follows: see ECHO_MEAN_CAP.
let echoSince = 0;
const gainFB = gl.createFramebuffer();
function echoGainStep(dt) {
  if (!floatOK || !(set.echo > 0)) return;
  echoSince += dt; if (echoSince < 30) return; echoSince = 0;
  const lv = 3, w = Math.max(1, W >> lv), h = Math.max(1, H >> lv), a = new Float32Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gainFB); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, lv);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, a); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  let sum = 0; for (let j = 0; j < a.length; j += 4) sum += 1 - Math.exp(-(0.2126 * a[j] + 0.7152 * a[j + 1] + 0.0722 * a[j + 2]) * EXPOSURE);
  const mean = sum / (w * h) * 255;
  if (mean > 0) echoGain += (Math.min(1, Math.max(0.2, ECHO_MEAN_CAP / mean)) - echoGain) * 0.3;
}

// ---------- loop ----------
let last = 0, paused = false, simT = 0;
function frame(dt) {
  simT += dt / 30;
  stale += (staleTarget - stale) * Math.min(1, dt / 90);
  burnedShown += (burned - burnedShown) * Math.min(1, dt / 300);
  step(simT, dt);
  render(simT, dt);
  echoGainStep(dt);
  composite();
}
function tick(t) {
  requestAnimationFrame(tick);
  if (paused || t - last < 1000 / fps - 2) return;
  const dt = last ? Math.min((t - last) / (1000 / 30), 3) : 1;
  last = t;
  frame(dt);
}

const prop = (props, k) => (props[k] && props[k].value !== undefined ? props[k].value : undefined);
window.wallpaperPropertyListener = window.wallpaperPropertyListener || {};
window.wallpaperPropertyListener.applyUserProperties = (props) => {
  if (prop(props, 'grid') !== undefined && String(prop(props, 'grid')) !== set.grid) {
    // A new grid starts from nothing: the old grid's particles and trails go at once, never drawn under the new name.
    set.grid = String(prop(props, 'grid')); data = null; waiting = true; failedAt = 0;
    fails = 0; retried = false; clearField(); retarget(); caption(); poll();
  }
  if (prop(props, 'density') !== undefined) {
    const d = Number(prop(props, 'density')) / 100;
    if (d !== set.density) { set.density = d; alloc(); }
  }
  if (prop(props, 'trail') !== undefined) set.trail = Number(prop(props, 'trail')) / 100;
  if (prop(props, 'brightness') !== undefined) set.brightness = Number(prop(props, 'brightness')) / 100;
  if (prop(props, 'showtext') !== undefined) { set.showText = !!prop(props, 'showtext'); caption(); }
  // Wallpaper Engine sends a colour as the string "r g b", floats 0-1.
  let recolour = false;
  if (prop(props, 'custom') !== undefined) { set.custom = !!prop(props, 'custom'); recolour = true; }
  for (const k of SOURCES) {
    const v = prop(props, 'col_' + k); if (v === undefined) continue;
    const c = String(v).trim().split(/\s+/).map(Number);
    if (c.length === 3 && c.every((x) => isFinite(x) && x >= 0 && x <= 1)) { set.pick[k] = c; recolour = true; }
  }
  if (recolour) { usePalette(set.palette); caption(); }
  if (prop(props, 'source') !== undefined) { set.showSource = !!prop(props, 'source'); caption(); }
  if (prop(props, 'legend') !== undefined) { set.legend = !!prop(props, 'legend'); caption(); }
  if (prop(props, 'width') !== undefined) set.width = Number(prop(props, 'width')) / 100;
  if (prop(props, 'echo') !== undefined) { set.echo = Number(prop(props, 'echo')) / 100; if (!(set.echo > 0)) clearEcho(); }
  if (prop(props, 'tempo') !== undefined) set.tempo = Number(prop(props, 'tempo'));
  // A palette or background changes colour only: the trails already drawn fade out in the old colours.
  if (prop(props, 'palette') !== undefined && String(prop(props, 'palette')) !== set.palette) {
    set.palette = String(prop(props, 'palette')); usePalette(set.palette); caption();
  }
  if (prop(props, 'background') !== undefined) set.bg = String(prop(props, 'background'));
};
window.wallpaperPropertyListener.setPaused = (p) => setPausedState(!!p);
document.addEventListener('visibilitychange', () => setPausedState(document.hidden));
// A lost GPU context (driver reset, sleep) takes every buffer with it; the page starts over once it is back.
cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); paused = true; });
cv.addEventListener('webglcontextrestored', () => location.reload());
// A still render is laid out once (its screenshot may grow the viewport after ready; a re-layout would move the text and reallocate the targets).
addEventListener('resize', () => { if (still) return; layout(); caption(); });

// fxseq=<folder>,<folder>+<folder> (renders only): loads in turn, one per folder; '+' starts loads together. Empty: no load.
async function loadSeqOf(s) { for (const step of s.split(',').filter(Boolean)) await Promise.all(step.split('+').map((f) => load(f))); }

layout();
caption();
// Live: the first poll waits up to 1.5 s for Wallpaper Engine's properties, so a California install does not fetch GB
// first (the grid's default); a property that switches the grid polls at once.
const first = still ? (q.has('fxseq') ? loadSeqOf(q.get('fxseq')) : load()) : new Promise((ok) => setTimeout(() => { if (!polled) poll(); ok(); }, 1500));
if (still) {
  first.then(() => document.fonts.ready).then(async () => {
    stale = staleTarget; burnedShown = burned;
    const steps = num('steps', 180), probing = q.has('probe');
    // echostats=K (renders only): the echo's mean, p50, p90 and max over the screen (0-255) every K frames, to see
    // where it settles.
    const every = num('echostats', 0), echoTrace = [];
    // phases=N, phasegap=G (renders only): the probe is read N times, G frames apart, from `steps` on (the trail targets keep
    // accumulating), so one run judges the worst phase. light-check reads 24 times 77 frames apart from frame 2700 (to 4471): the slow swing over minutes, the gust cycle (27 s) and the swell (14 s); 77 is coprime with the 15-frame beat.
    const nph = probing ? Math.max(1, num('phases', 1)) : 1, gap = num('phasegap', 77), phaseOut = [];
    for (let i = 0; i < steps + (nph - 1) * gap; i++) {
      frame(1); if (probing && i >= steps - PROBE_FRAMES) probeStep(simT, 1);
      if (probing && i >= steps - 1 && (i - (steps - 1)) % gap === 0 && phaseOut.length < nph) phaseOut.push(probeRead());
      if (every && (i + 1) % every === 0) echoTrace.push([i + 1].concat(echoStats()));
    }
    // drain=K (renders only): every thread goes idle, then K more frames with nothing drawn. His bug (PLAN 2c6ef23) was
    // a pattern that never faded: after the drain the echo must read 0 and the trail below 1e-5 (a half-float floor;
    // dev/drain-check.sh).
    const drain = num('drain', 0);
    const before = drain ? { echoMax: echoMax(), fieldMax: fieldMax() } : null;   // there must be something to drain
    if (drain) { target.fill(0); kind.fill(IDLE); count.fill(0); count[IDLE] = CAP; for (let i = 0; i < drain; i++) frame(1); }
    caption();
    // The check behind "how much you see is the share": each source's fraction of the sources' light, beside its share.
    let tot = 0; for (const k of SOURCES) tot += lightOf[KINDS[k].id];
    const light = {}; for (const k of SOURCES.concat(FLOWS)) if (expected(k) >= 0.005)
      light[k] = [+expected(k).toFixed(3), +(lightOf[KINDS[k].id] / tot).toFixed(3)];
    const lastPh = phaseOut.length ? phaseOut[phaseOut.length - 1] : null, pixels = lastPh ? lastPh.pixels : undefined, bgSkew = lastPh ? lastPh.bgSkew : null, skyStats = lastPh ? lastPh.sky : null;
    // Each kind's luma as drawn, over its luma in the original palette: one value per palette, or the palette moved light.
    const luma = {}; for (const k of SOURCES.concat(FLOWS)) luma[k] = +(lumaOf(KCOL[KINDS[k].id]) / lumaOf(PALETTES.original.cols[k])).toFixed(4);
    const cols = {}; for (const k of SOURCES.concat(FLOWS)) cols[k] = KCOL[KINDS[k].id].map((v) => +v.toFixed(3));
    // rec=N (dev/capture.mjs only): N more frames, each read back and POSTed raw (RGBA, bottom row first) to /rec; then
    // the field is hidden and the page left transparent, so the screenshot that follows holds the text alone.
    const rec = num('rec', 0);
    if (rec) {
      const px = new Uint8Array(W * H * 4);
      for (let i = 0; i < rec; i++) {
        frame(1); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
        await fetch('/rec', { method: 'POST', body: px });
      }
      cv.style.visibility = 'hidden'; document.documentElement.style.background = document.body.style.background = 'transparent';
    }
    // pin=1 (renders.sh, type-contrast.sh, caption-check.sh, capture.mjs): the caption held where it is laid out. It is placed by
    // `bottom`, and Chrome's screenshot grows the viewport 87 px past the layout (the scripts crop it back), which would
    // drop the caption 87 px and cut the portrait legend's last row (every sheet until 2026-11-18).
    if (q.has('pin')) { const c = $('caption'), r = c.getBoundingClientRect(); c.style.top = r.top + 'px'; c.style.bottom = 'auto'; }
    const readyTitle = 'ready ' + JSON.stringify({ W, H, N, CAP, floatOK, gl: glRenderer, grid: set.grid, palette: set.palette, custom: set.custom, picks: set.custom ? set.pick : null, bg: set.bg, echo: set.echo,
      burned: +burned.toFixed(3), stale: staleTarget, feed: feedReport(), light, pixels, luma, cols, bgSkew, sky: skyStats,
      corr: Array.from(corr, (v) => +v.toFixed(3)), keys: KEYS, pinned: Array.from(pinned), echoGain: +echoGain.toFixed(3), probeFrames: PROBE_FRAMES, phases: phaseOut,
      echoMax: echoMax(), echoStats: echoStats(), trailMean: trailToneMean(), echoTrace, fieldMax: fieldMax(), drained: drain, before, lightTotal: +lightOf.reduce((x, y) => x + y, 0).toFixed(1),
      type: { credit: (() => { const r = $('credit').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })() },
      // The caption's box as laid out, and the legend's last row (caption-check.sh finds their ink in the screenshot).
      layout: (() => { const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
        const rows = $('mix').children; return { caption: box($('caption')), lastRow: rows.length && set.legend ? box(rows[rows.length - 1]) : null }; })() });
    // shot=1 (renders only): headless Chrome on the GPU path screenshots a blank WebGL canvas (2026-11-15). The final frame
    // is read back and laid under the page as an <img>, and the page is ready once that has decoded.
    if (q.get('shot') === '1') {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const w = cv.width, h = cv.height, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const c2 = document.createElement('canvas'); c2.width = w; c2.height = h; const x2 = c2.getContext('2d'), im = x2.createImageData(w, h);
      for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      x2.putImageData(im, 0, 0);
      const img = new Image(), url = c2.toDataURL('image/png');
      img.style.cssText = 'position:fixed;left:0;top:0;width:' + w + 'px;height:' + h + 'px;display:block';
      cv.style.visibility = 'hidden'; cv.parentNode.insertBefore(img, cv); img.src = url;
      img.onload = () => { document.title = readyTitle; };
    } else document.title = readyTitle;
  });
} else {
  requestAnimationFrame(tick);
  setInterval(() => { retarget(); caption(); }, 60e3);
  // pausesim=<from>-<to> (minutes; the polling check only): the wallpaper is paused over that span, as Wallpaper Engine does.
  // propsim=<ms>:<grid>[,...] (the polling check only): Wallpaper Engine's properties arriving after load, as in Wallpaper Engine.
  if (q.has('propsim')) for (const it of q.get('propsim').split(',')) { const [ms, g] = it.split(':'); setTimeout(() => window.wallpaperPropertyListener.applyUserProperties({ grid: { value: g } }), +ms); }
  if (q.has('pausesim')) { const [a, b] = q.get('pausesim').split('-').map(Number); setTimeout(() => setPausedState(true), a * MIN); setTimeout(() => setPausedState(false), b * MIN); }
}
})();
