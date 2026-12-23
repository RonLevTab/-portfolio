import {
  ACESFilmicToneMapping, Box3, BufferGeometry, Color, FrontSide, Group, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial,
  SRGBColorSpace, Texture, TextureLoader, Vector2, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import Lenis from "lenis";

window.__kimiReady = true;

/* ============================================================
   Constants every module below reads
   ============================================================ */
const ASSET_BASE_URL = PROFILE.assetBase;
/** A profile path is relative to the profile's asset base unless it is already a URL. */
const asset = (path) => (/^(https?:|data:|\.{0,2}\/)/.test(path) ? path : `${ASSET_BASE_URL}/${path}`);
const DRACO_PATH = "https://cdn.jsdelivr.net/npm/three@0.185.0/examples/jsm/libs/draco/gltf/";
/** Rejects with the URL itself, so a failed load can be named on the page. */
const named = (url, promise) => promise.catch(() => { throw new Error(url); });

const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const COARSE = matchMedia("(hover: none) and (pointer: coarse)").matches;
const q = (sel, root = document) => root.querySelector(sel);
const qa = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const px = (v) => `${((v / 1440) * 100).toFixed(4)}cqw`;
const easeInOutSine = (x) => -(Math.cos(Math.PI * x) - 1) / 2;
const easeOutCubic = (x) => 1 - (1 - x) ** 3;
const easeOutQuad = (x) => 1 - (1 - x) * (1 - x);

/* ============================================================
   A failed asset load is said on the page
   ============================================================ */
const failed = new Set();
function banner(url) {
  if (failed.has(url)) return;
  failed.add(url);
  let el = q(".banner");
  if (!el) {
    el = document.createElement("div");
    el.className = "banner";
    el.setAttribute("role", "alert");
    el.innerHTML = "<strong>An asset failed to load</strong>";
    document.body.append(el);
  }
  const code = document.createElement("code");
  code.textContent = url;
  el.append(code);
}
document.addEventListener("error", (event) => {
  const t = event.target;
  if (t instanceof HTMLImageElement) banner(t.currentSrc || t.src);
}, true);
for (const img of qa("img")) if (img.complete && img.naturalWidth === 0) banner(img.currentSrc || img.src);
for (const path of [PROFILE.veil.mask, PROFILE.brand.footerMask]) {
  const probe = new Image();
  probe.onerror = () => banner(asset(path));
  probe.src = asset(path);
}

/* ============================================================
   Quoted modules: the season's vector data, the circuit, the dots,
   the plate shape, the scene tier and the scene itself
   ============================================================ */
/*@DATA@*/

/*@SCENE@*/

/* ============================================================
   The shared ticker — one rAF loop, reference counted
   ============================================================ */
const subscribers = new Set();
let rafId = 0;
const loop = (time) => {
  for (const s of Array.from(subscribers)) {
    if (!subscribers.has(s)) continue;
    if (time - s.last > s.fr()) {
      s.last = time;
      s.cb(time);
    }
  }
  rafId = subscribers.size ? requestAnimationFrame(loop) : 0;
};
function subscribe(cb, fr = () => 0) {
  const s = { cb, fr, last: -Infinity };
  subscribers.add(s);
  if (!rafId) rafId = requestAnimationFrame(loop);
  return () => subscribers.delete(s);
}

// Lenis runs from this loop, registered first, so every reader sees this frame's scrollY.
let lenis = null;
if (!REDUCED) {
  lenis = new Lenis({ smoothWheel: true });
  subscribe((time) => lenis.raf(time), () => 0);
}

/* ============================================================
   The spring — react-spring's damped solver, 1ms substeps
   ============================================================ */
class Spring {
  constructor(value = 0, config = { tension: 170, friction: 26 }, precision = 0.001) {
    this.value = value;
    this.target = value;
    this.from = value;
    this.velocity = 0;
    this.config = config;
    this.precision = precision;
    this.listeners = new Set();
    this.unsub = null;
    this.timer = 0;
  }
  on(fn) { this.listeners.add(fn); fn(this.value); return this; }
  emit() { for (const fn of this.listeners) fn(this.value); }
  set(value) { this.value = this.target = value; this.velocity = 0; this.halt(); this.emit(); }
  to(target, config, onRest) {
    if (config) this.config = config;
    this.onRest = onRest || null;
    this.target = target;
    this.from = this.value;
    this.elapsed = 0;
    if (!this.unsub) {
      this.last = null;
      this.unsub = subscribe((time) => this.tick(time));
    }
  }
  halt() { if (this.unsub) { this.unsub(); this.unsub = null; } }
  tick(time) {
    const dt = this.last === null ? 1000 / 60 : Math.min(64, time - this.last);
    this.last = time;
    const c = this.config;
    if (c.duration != null) {
      this.elapsed += dt;
      const u = Math.min(1, this.elapsed / Math.max(1, c.duration));
      this.value = this.from + (this.target - this.from) * (c.easing ? c.easing(u) : u);
      if (u >= 1) return this.rest();
      return this.emit();
    }
    const steps = Math.max(1, Math.round(dt));
    for (let i = 0; i < steps; i += 1) {
      const spring = -c.tension * 0.000001 * (this.value - this.target);
      const damping = -c.friction * 0.001 * this.velocity;
      this.velocity += spring + damping; // mass 1, 1ms step
      this.value += this.velocity;
    }
    if (Math.abs(this.velocity) < this.precision / 10 && Math.abs(this.target - this.value) < this.precision) return this.rest();
    this.emit();
  }
  rest() {
    this.value = this.target;
    this.velocity = 0;
    this.halt();
    this.emit();
    const done = this.onRest;
    this.onRest = null;
    done?.();
  }
}
/** Runs `fn` after a delay, cancelling whatever was pending on the same spring. */
const after = (spring, delay, fn) => {
  clearTimeout(spring.timer);
  if (delay > 0) spring.timer = setTimeout(fn, delay);
  else fn();
};

const C = {
  REVEAL: { tension: 90, friction: 26 }, ROW: { tension: 170, friction: 24 }, ITEM: { tension: 170, friction: 24 },
  SHEET: { tension: 190, friction: 26 }, FIGURE: { tension: 200, friction: 24 }, TYPE: { tension: 210, friction: 24 },
  YEAR: { tension: 190, friction: 24 }, COPY: { tension: 110, friction: 26 }, COPY_WORDS: { tension: 150, friction: 24 },
  NAME: { tension: 190, friction: 24 }, VEIL: { tension: 70, friction: 24 }, CLEAR: { tension: 140, friction: 26 },
  LABEL: { tension: 110, friction: 26 }, WAITING: { tension: 10, friction: 30 }, READY: { tension: 170, friction: 26 },
  YEAR_SETTLE: { tension: 32, friction: 26 }, TRIGGER: { tension: 140, friction: 30 },
};

/** A 0→1 spring mapped onto an element; `play` goes in, `reset` goes back. */
function motion(apply, config) {
  const s = new Spring(0).on(apply);
  return {
    spring: s,
    play(delay = 0, done) { after(s, delay, () => s.to(1, config, done)); },
    reset() { clearTimeout(s.timer); s.to(0, config); },
  };
}
const rise = (el, rem) => (p) => {
  el.style.opacity = p;
  el.style.transform = `translateY(${((1 - p) * rem).toFixed(4)}rem)`;
};
const fade = (el) => (p) => { el.style.opacity = p; };

/* ============================================================
   The text engine — words or letters, one spring per unit
   ============================================================ */
const mk = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
};
function splitInto(box, text, by) {
  const units = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (by === "words") {
      const u = mk("span", "u", word);
      box.append(u);
      units.push(u);
    } else {
      const w = mk("span", "w");
      for (const ch of word) {
        const u = mk("span", "u", ch);
        w.append(u);
        units.push(u);
      }
      box.append(w);
    }
  }
  return units;
}
/** Replaces the element's content with a hidden plain copy and the animated units. */
function split(el, gap) {
  const text = el.dataset.text ?? el.textContent.trim();
  const by = el.dataset.split || "words";
  el.textContent = "";
  const box = mk("span", "tx");
  box.setAttribute("aria-hidden", "true");
  if (gap != null) box.style.columnGap = gap;
  const units = splitInto(box, text, by);
  el.append(mk("span", "sr-only", text), box);
  return { units, by };
}
/** One spring per unit; unit i starts at delay + i * stagger. */
function unitMotion({ units, by }, stagger, config) {
  const off = by === "words" ? 0.35 : 0.3;
  const springs = units.map((u) => new Spring(0).on((p) => {
    u.style.opacity = p;
    u.style.transform = `translateY(${((1 - p) * off).toFixed(4)}em)`;
  }));
  return {
    count: units.length,
    play(delay = 0) { springs.forEach((s, i) => after(s, delay + i * stagger, () => s.to(1, config))); },
    reset() { springs.forEach((s) => { clearTimeout(s.timer); s.to(0, config); }); },
  };
}
/** A masthead: authored lines, each its own word reveal, then the full stop. */
function heading(h2) {
  const lines = h2.dataset.heading.split("|");
  h2.textContent = "";
  h2.append(mk("span", "sr-only", `${lines.join(" ")}.`));
  const reveals = lines.map((line, i) => {
    const row = mk("span", "hl");
    row.setAttribute("aria-hidden", "true");
    const box = mk("span", "tx");
    row.append(box);
    h2.append(row);
    const reveal = unitMotion({ units: splitInto(box, line, "words"), by: "words" }, 110, C.REVEAL);
    if (i === lines.length - 1) {
      const stop = mk("span", `stop stop--${h2.dataset.stop}`, ".");
      row.append(stop);
      reveal.stop = motion(fade(stop), C.REVEAL);
    }
    return reveal;
  });
  const stop = reveals[reveals.length - 1].stop;
  return {
    play() { reveals.forEach((r, i) => r.play(i * 130)); stop.play(130 + 110); },
    reset() { reveals.forEach((r) => r.reset()); stop.reset(); },
  };
}

/* ============================================================
   In-view gates, the "loop in view" rule and scroll triggers
   ============================================================ */
/** once: in for good. forward: in when on screen, held once it has left over the top. always: follows. */
function gate(el, { mode = "forward", rootMargin = "0px" } = {}, onChange) {
  let on = false;
  const io = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      if (!on) { on = true; onChange(true); }
      if (mode === "once") io.disconnect();
    } else if (on && (mode === "always" || (mode === "forward" && entry.boundingClientRect.top > 0))) {
      on = false;
      onChange(false);
    }
  }, { rootMargin });
  io.observe(el);
}
/** Runs `cb` on the ticker while `el` is in view, plus ten more frames after it leaves. */
function inViewLoop(el, framerate, cb) {
  let unsub = null;
  let tail = 0;
  let inView = false;
  const run = (time) => {
    if (!inView && (tail -= 1) < 0) { unsub?.(); unsub = null; return; }
    cb(time);
  };
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) {
      tail = 10;
      if (!unsub) unsub = subscribe(run, () => framerate);
    }
  }).observe(el);
}
function progressOf(el, start, end) {
  const bb = el.getBoundingClientRect();
  const vh = innerHeight;
  const poses = {
    top_top: bb.top, center_top: bb.top + bb.height / 2, bottom_top: bb.bottom,
    top_bottom: bb.top - vh, center_bottom: bb.top + bb.height / 2 - vh, bottom_bottom: bb.bottom - vh,
    top_center: bb.top - vh / 2, center_center: bb.top + bb.height / 2 - vh / 2, bottom_center: bb.bottom - vh / 2,
  };
  const scrollStart = poses[start];
  const scrollEnd = poses[end];
  const length = Math.abs(scrollStart - scrollEnd) || 1;
  return Math.min(Math.max(0, 1 - (scrollStart + length) / length), 1);
}
/** A scrub trigger: progress applied at once, or through a smoothing spring. */
function scrub(el, start, end, onProgress, smooth) {
  const s = start.replace(" ", "_");
  const e = end.replace(" ", "_");
  const spring = smooth ? new Spring(0, smooth).on(onProgress) : null;
  let lastP = -1;
  const update = () => {
    const p = progressOf(el, s, e);
    if (spring) {
      if (Math.abs(p - spring.target) > 1e-5 || spring.unsub) spring.to(p, smooth);
    } else if (p !== lastP) {
      lastP = p;
      onProgress(p);
    }
  };
  inViewLoop(el, 10, update);
  addEventListener("resize", () => { lastP = -1; update(); });
  const p0 = progressOf(el, s, e);
  if (spring) spring.set(p0); else { lastP = p0; onProgress(p0); }
}

/* ============================================================
   Root font size above 1920
   ============================================================ */
const fitRoot = () => {
  document.documentElement.style.fontSize = innerWidth > 1920 ? `${(16 * innerWidth) / 1920}px` : "";
};
fitRoot();
addEventListener("resize", fitRoot);

/* ============================================================
   The sticky stack — the covered layer recedes
   ============================================================ */
(() => {
  const RECEDE_SCALE = 0.9;
  const RECEDE_SHADE = 0.55;
  const phone = matchMedia("(max-width: 639px)");
  const layers = qa("[data-stack] > .layer");
  const pinned = qa("[data-pin]").map((layer) => ({
    inner: q("[data-pin-inner]", layer),
    shade: q("[data-pin-shade]", layer),
    next: layers[layers.indexOf(layer) + 1],
  }));
  const apply = () => {
    const view = window.innerHeight || 1;
    const shrink = phone.matches ? 0 : 1 - RECEDE_SCALE;
    for (const { inner, shade, next } of pinned) {
      const p = Math.min(1, Math.max(0, 1 - next.getBoundingClientRect().top / view));
      inner.style.transform = p > 0 && shrink > 0 ? `scale(${1 - shrink * p})` : "";
      inner.style.willChange = p > 0 && shrink > 0 ? "transform" : "";
      shade.style.opacity = `${RECEDE_SHADE * p}`;
      inner.style.visibility = p >= 1 ? "hidden" : "visible";
    }
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  };
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule);
  apply();
})();

/* ============================================================
   The chequered dissolve
   ============================================================ */
function dissolve(host) {
  const canvas = document.createElement("canvas");
  canvas.className = `dissolve${host.hasAttribute("data-over") ? " dissolve--over" : ""}`;
  canvas.setAttribute("aria-hidden", "true");
  const carry = host.dataset.dissolve;
  host.replaceWith(canvas);
  const context = canvas.getContext("2d");
  const surface = carry === "light" ? "#f7fafb" : "#090a0b";
  const accent = "#02d2e3";
  const SOLID_UNTIL = 0.16;
  const LIFT = 2;
  const ACCENT_SHARE = 0.06;
  const noise = (x, y) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  let progress = 0;
  const render = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const cell = parseFloat(getComputedStyle(canvas).getPropertyValue("--flag-cell")) || 24;
    const columns = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    const lift = progress * LIFT;
    for (let y = 0; y < rows; y += 1) {
      const depth = y / Math.max(1, rows - 1) + lift;
      if (depth > 1) break;
      const solid = depth <= SOLID_UNTIL;
      const fadeOut = clamp01(1 - (depth - SOLID_UNTIL) / (1 - SOLID_UNTIL));
      if (!solid && fadeOut <= 0) break;
      for (let x = 0; x < columns; x += 1) {
        if (!solid) {
          if ((x + y) % 2 !== 0) continue;
          if (noise(x, y) > fadeOut) continue;
        }
        context.fillStyle = !solid && noise(x + 101, y + 57) < ACCENT_SHARE ? accent : surface;
        context.fillRect(x * cell, y * cell, cell, cell);
      }
    }
  };
  new ResizeObserver(render).observe(canvas);
  scrub(canvas, "top bottom", "top top", (p) => { progress = p; render(); }, C.TRIGGER);
}

/* ============================================================
   Contour backdrop — the hero's field by marching squares
   ============================================================ */
function contours(canvas) {
  const context = canvas.getContext("2d");
  const colour = readToken(canvas.dataset.contours);
  const LINE_SCALE = 3.8, LINE_COUNT = 2.5, WAVE_AMOUNT = 0.37, WAVE_SPEED = 1.66, LINE_OPACITY = 0.85;
  const CELLS = 96;
  const field = (x, y, t) => {
    let f = Math.sin(x * 1.0 + t * 0.6) * 0.5;
    f += Math.sin(y * 0.85 - t * 0.45) * 0.45;
    f += Math.sin((x + y) * 0.65 + t * 0.35) * 0.35;
    f += Math.sin((x - y) * 0.95 - t * 0.55) * 0.25;
    return f * 0.5 + 0.5;
  };
  const start = performance.now();
  let width = 0;
  let height = 0;
  const size = () => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw(performance.now());
  };
  const draw = (now) => {
    if (!width || !height) return;
    const t = ((now - start) / 1000) * WAVE_SPEED;
    context.clearRect(0, 0, width, height);
    const cols = width >= height ? CELLS : Math.max(8, Math.round((CELLS * width) / height));
    const rows = Math.max(8, Math.round((cols * height) / width));
    const stepX = width / cols, stepY = height / rows, aspect = width / height;
    const values = new Float32Array((cols + 1) * (rows + 1));
    for (let j = 0; j <= rows; j += 1) for (let i = 0; i <= cols; i += 1) {
      const nx = ((i / cols) * 2 - 1) * aspect * LINE_SCALE;
      const ny = ((j / rows) * 2 - 1) * LINE_SCALE;
      const qx = nx + Math.sin(ny * 0.8 + t * 0.7) * WAVE_AMOUNT;
      const qy = ny + Math.cos(nx * 0.7 - t * 0.6) * WAVE_AMOUNT;
      values[j * (cols + 1) + i] = field(qx, qy, t) * LINE_COUNT;
    }
    context.strokeStyle = colour;
    context.lineWidth = 1;
    context.globalAlpha = LINE_OPACITY;
    context.beginPath();
    const segment = (p, qq) => { context.moveTo(p[0], p[1]); context.lineTo(qq[0], qq[1]); };
    for (let level = 0.5; level < LINE_COUNT; level += 1)
      for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) {
        const a = values[j * (cols + 1) + i], b = values[j * (cols + 1) + i + 1];
        const c = values[(j + 1) * (cols + 1) + i + 1], d = values[(j + 1) * (cols + 1) + i];
        const index = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
        if (index === 0 || index === 15) continue;
        const x0 = i * stepX, y0 = j * stepY;
        const top = [x0 + stepX * ((level - a) / (b - a)), y0];
        const right = [x0 + stepX, y0 + stepY * ((level - b) / (c - b))];
        const bottom = [x0 + stepX * ((level - d) / (c - d)), y0 + stepY];
        const left = [x0, y0 + stepY * ((level - a) / (d - a))];
        switch (index) {
          case 1: case 14: segment(left, bottom); break;
          case 2: case 13: segment(bottom, right); break;
          case 3: case 12: segment(left, right); break;
          case 4: case 11: segment(top, right); break;
          case 6: case 9: segment(top, bottom); break;
          case 7: case 8: segment(left, top); break;
          case 5: segment(left, top); segment(bottom, right); break;
          case 10: segment(left, bottom); segment(top, right); break;
        }
      }
    context.stroke();
    context.globalAlpha = 1;
  };
  new ResizeObserver(size).observe(canvas);
  if (!REDUCED) inViewLoop(canvas, 24, draw);
}

/* ============================================================
   Shared marks
   ============================================================ */
/** One corner path drawn four ways, each offset outward by --bracket-spread. */
function brackets({ left, right, top, bottom, size, stretch = "0px", spread = "var(--bracket-spread, 0px)" }) {
  const corner = (x, y, deg) =>
    `<svg class="bk" viewBox="0 0 10.5 10.5" style="width:${size};height:${size};left:${x};top:${y};transform:rotate(${deg}deg)" aria-hidden="true"><path d="M0 0.5H10V10.5"/></svg>`;
  const lo = `calc(${left} - ${spread})`;
  const hi = `calc(${right} - ${size} + ${spread})`;
  const tp = `calc(${top} - ${spread})`;
  const bt = `calc(${bottom} - ${size} + ${spread} + ${stretch})`;
  return corner(lo, tp, 270) + corner(hi, tp, 0) + corner(hi, bt, 90) + corner(lo, bt, 180);
}

/* ============================================================
   1 — The hero: masthead, menu sheet, entrance, veil, scene
   ============================================================ */
function heroEntrance() {
  const mast = motion(rise(q(".mast"), 1.25), C.REVEAL);
  const id = motion(fade(q("[data-hero-id]")), C.REVEAL);
  const name = unitMotion(split(q(".ident h1")), 110, C.REVEAL);
  const meta = qa("[data-meta] li").map((li) => motion(rise(li, 0.75), C.REVEAL));
  const panels = motion(rise(q("[data-hero-panels]"), 1.25), C.REVEAL);
  const figures = qa("[data-hero-stats] dd").map((dd) => unitMotion(split(dd), 26, C.FIGURE));
  const actions = motion(rise(q("[data-actions]"), 1.25), C.REVEAL);
  return () => {
    mast.play(0);
    id.play(180);
    name.play(180);
    meta.forEach((m, i) => m.play(180 + 260 + i * 130));
    panels.play(900);
    figures.forEach((f, i) => f.play(900 + i * 90));
    actions.play(1500);
  };
}

function menuSheet() {
  const burger = q("[data-burger]");
  const wide = matchMedia("(min-width: 1280px)");
  const links = [...PROFILE.nav, PROFILE.navCta].map((l) => [l.label, l.href]);
  let sheet = null;
  let fadeIn = null;
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const open = () => {
    if (sheet) return;
    sheet = mk("div", "sheet");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "Menu");
    sheet.innerHTML = `<div class="sheet__top"><a href="${PROFILE.brand.href || "/"}" aria-label="${PROFILE.brand.label}" data-close><img src="${asset(PROFILE.brand.logo)}" alt=""></a><button class="sheet__close" type="button" aria-label="Close menu" data-close><i></i><i></i></button></div>
      <nav aria-label="Menu"><ul>${links.map(([label, href]) => `<li><a class="link" href="${href}">${label}</a></li>`).join("")}</ul></nav>`;
    qa("nav a", sheet).forEach((a) => a.addEventListener("click", close));
    document.body.append(sheet);
    fadeIn = motion(fade(sheet), C.SHEET);
    fadeIn.play(0);
    qa("li", sheet).forEach((li, i) => {
      const item = new Spring(0).on((p) => { li.style.opacity = p; li.style.transform = `translateY(${(1 - p) * 0.75}rem)`; });
      after(item, 120 + i * 55, () => item.to(1, C.ITEM));
    });
    qa("[data-close]", sheet).forEach((el) => el.addEventListener("click", close));
    lenis?.stop();
    document.documentElement.classList.add("is-locked");
    addEventListener("keydown", onKey);
    q(".sheet__close", sheet).focus();
    burger.setAttribute("aria-expanded", "true");
  };
  const close = () => {
    if (!sheet) return;
    const leaving = sheet;
    sheet = null;
    removeEventListener("keydown", onKey);
    fadeIn.spring.to(0, C.SHEET, () => leaving.remove());
    document.documentElement.classList.remove("is-locked");
    lenis?.start();
    burger.setAttribute("aria-expanded", "false");
    burger.focus();
  };
  burger.addEventListener("click", open);
  wide.addEventListener("change", (e) => { if (e.matches) close(); });
}

function veil(onHandover) {
  const el = q("[data-veil]");
  const content = q("[data-veil-content]");
  const meter = q("[data-veil-meter]");
  const fill = q("[data-veil-fill]");
  const bar = q("[data-veil-bar]");
  // Progress is not measured: it creeps to 0.7 and completes on ready.
  const progress = new Spring(0, C.WAITING).on((p) => {
    fill.style.transform = `scaleY(${p})`;
    bar.style.transform = `scaleX(${p})`;
  });
  progress.to(0.7, C.WAITING);
  const n = q("[data-veil-name]");
  const name = new Spring(0).on((p) => {
    n.style.opacity = p;
    n.style.transform = `translateY(${(1 - p) * 0.6}rem)`;
  });
  after(name, 260, () => name.to(1, C.LABEL));
  let done = false;
  return () => {
    if (done) return;
    done = true;
    progress.to(1, C.READY);
    el.style.pointerEvents = "none";
    el.setAttribute("aria-label", "Loaded");
    new Spring(0).on((c) => {
      content.style.opacity = 1 - c;
      content.style.transform = `translateY(${-0.75 * c}rem)`;
      meter.style.opacity = 1 - c;
    }).to(1, C.CLEAR);
    setTimeout(() => {
      new Spring(0).on((l) => { el.style.opacity = 1 - l; }).to(1, C.VEIL);
      onHandover();
      // Removed on its rendered opacity, never on a timer — the timer is only the backstop.
      const remove = () => { stop(); clearTimeout(backstop); el.remove(); };
      const stop = subscribe(() => { if (parseFloat(getComputedStyle(el).opacity) <= 0.004) remove(); });
      const backstop = setTimeout(remove, 3000);
    }, 430 + 240);
  };
}

/**
 * The cursor glitch for a hero without a 3D scene: around the cursor the cut-out drops
 * into a pixelated, accent-tinted copy of itself (shifted rows, scanlines, a glowing
 * blocky edge) that heals as the cursor moves on. On load the whole figure starts as
 * that copy and resolves from the top; on touch screens that opening reveal is all there
 * is. Everything is drawn on a canvas one cell per block, scaled up unsmoothed, and
 * only by compositing, so a page opened from disk (a tainted canvas) works the same.
 */
function glitchSweep(section, canvas, subject) {
  const GW = 72;
  const GH = Math.round((GW * subject.height) / subject.width);
  canvas.width = GW;
  canvas.height = GH;
  const context = canvas.getContext("2d");
  const plate = Object.assign(document.createElement("canvas"), { width: GW, height: GH });
  const edge = Object.assign(document.createElement("canvas"), { width: GW, height: GH });
  const mask = Object.assign(document.createElement("canvas"), { width: GW, height: GH });
  const maskData = mask.getContext("2d").createImageData(GW, GH);
  const edgeData = edge.getContext("2d").createImageData(GW, GH);
  const trail = new Float32Array(GW * GH);
  const accent = readToken("--accent");
  const [ar, ag, ab] = (accent.match(/\d+/g) || [2, 210, 227]).map(Number);
  const RADIUS = 0.16 * GW, HOLD = 1500, RESOLVE = 1700, FADE = 0.9;

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  // The tinted copy: the portrait averaged down to one pixel per block, greyed, coloured
  // with the accent's hue at the portrait's own lightness, and cut back to its silhouette.
  let ready = false;
  const source = new Image();
  source.onload = () => {
    const p = plate.getContext("2d");
    p.filter = "grayscale(1) contrast(1.35) brightness(1.05)";
    p.drawImage(source, 0, 0, GW, GH);
    p.filter = "none";
    p.globalCompositeOperation = "color";
    p.fillStyle = accent;
    p.fillRect(0, 0, GW, GH);
    // Lift the blacks to a deep teal, so a dark shirt still reads as glitched.
    p.globalCompositeOperation = "screen";
    p.fillStyle = "rgb(0 72 84)";
    p.fillRect(0, 0, GW, GH);
    p.globalCompositeOperation = "source-over";
    p.fillStyle = "rgb(0 0 0 / 0.22)";
    for (let j = 0; j < GH; j += 2) p.fillRect(0, j, GW, 1);
    p.globalCompositeOperation = "destination-in";
    p.drawImage(source, 0, 0, GW, GH);
    ready = true;
  };
  source.src = asset(subject.src);

  let started = null;
  let pointer = null;
  let last = 0;
  let blank = false;
  let shifts = new Int8Array(GH);
  let shiftedAt = 0;
  section.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const r = canvas.getBoundingClientRect();
    pointer = [((e.clientX - r.left) / r.width) * GW, ((e.clientY - r.top) / r.height) * GH];
  });
  section.addEventListener("pointerleave", () => { pointer = null; });

  const frame = (now) => {
    if (!ready) return;
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now;
    const t = now / 1000;
    const since = started === null ? 0 : now - started - HOLD;
    const resolved = since >= RESOLVE;
    const line = since <= 0 ? -1 : -0.08 + 1.16 * easeInOutSine(Math.min(1, since / RESOLVE));
    // Touch screens have no cursor: they get the opening reveal only, then the figure stays clean.
    const spot = COARSE ? null : pointer;

    const keep = Math.exp(-dt / FADE);
    let any = !resolved;
    for (let j = 0; j < GH; j += 1) {
      for (let i = 0; i < GW; i += 1) {
        const k = j * GW + i;
        let tr = trail[k] * keep;
        if (spot) {
          const d = Math.hypot(i - spot[0], (j - spot[1]) * 1.1) / RADIUS;
          if (d < 1) tr = Math.max(tr, (1 - d * d) * 1.4);
        }
        trail[k] = tr;
        if (tr > 0.01) any = true;
        const n = noise(i * 0.45, j * 0.45 - t * 1.6) - 0.5;
        const intro = resolved ? 0 : clamp01((j / GH + n * 0.08 - line) / 0.03 + 0.5);
        const e = Math.max(intro, tr) + n * 0.5 * Math.min(1, tr * 2);
        const p = k * 4;
        maskData.data[p + 3] = e > 0.5 ? 255 : 0;
        edgeData.data[p] = ar; edgeData.data[p + 1] = ag; edgeData.data[p + 2] = ab;
        edgeData.data[p + 3] = e > 0.02 && Math.abs(e - 0.5) < 0.07 ? 255 : 0;
      }
    }
    if (!any) {
      if (!blank) { context.clearRect(0, 0, GW, GH); blank = true; }
      return;
    }
    blank = false;
    // A few bands of rows slip sideways, re-rolled ten times a second.
    if (now - shiftedAt > 100) {
      shiftedAt = now;
      shifts = new Int8Array(GH);
      for (let b = 0; b < 3; b += 1) {
        const y = Math.floor(Math.random() * GH), h = 1 + Math.floor(Math.random() * 3);
        const dx = Math.round((Math.random() - 0.5) * 6);
        for (let j = y; j < Math.min(GH, y + h); j += 1) shifts[j] = dx;
      }
    }
    mask.getContext("2d").putImageData(maskData, 0, 0);
    const ec = edge.getContext("2d");
    ec.globalCompositeOperation = "source-over";
    ec.putImageData(edgeData, 0, 0);
    ec.globalCompositeOperation = "destination-in";
    ec.drawImage(plate, 0, 0);

    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, GW, GH);
    for (let j = 0; j < GH; j += 1) context.drawImage(plate, 0, j, GW, 1, shifts[j], j, GW, 1);
    context.globalCompositeOperation = "destination-in";
    context.drawImage(mask, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.drawImage(edge, 0, 0);
  };
  inViewLoop(section, 0, frame);
  return { start: () => { if (started === null) started = performance.now(); } };
}

function heroScene(ready) {
  const section = q("[data-hero]");
  const container = q("[data-scene]");
  const canvas = q("canvas", container);
  const box = q("[data-fit]");

  const fallback = () => {
    const f = PROFILE.hero.fallback || {};
    container.innerHTML = `<div class="hero__fallback" style="background-image:url('${asset(f.backdrop || "hero/ui/backdrop-lines.svg")}')"><img src="${asset(f.portrait || "hero/scene/person-diffuse.webp")}" alt="" crossorigin="anonymous"></div>`;
    ready();
    return { beginRise() {} };
  };

  // A profile without a 3D scene: the cut-out stands on the hero's own contour field.
  if (!PROFILE.hero.scene) {
    const subject = PROFILE.hero.subject;
    const glitch = !REDUCED && PROFILE.hero.glitch;
    container.innerHTML = `<canvas class="contours" data-contours="--surface-soft" aria-hidden="true"></canvas>
      <div class="hero__cutout">
        <img class="hero__subject" src="${asset(subject.src)}" width="${subject.width}" height="${subject.height}" alt="${subject.alt}">
        ${glitch ? `<canvas class="hero__glitch" aria-hidden="true"></canvas>` : ""}
      </div>`;
    contours(q("canvas", container));
    const figure = q(".hero__cutout", container);
    const img = q("img", container);
    const fx = glitch ? glitchSweep(section, q(".hero__glitch", container), subject) : null;
    const lift = new Spring(0).on((u) => { figure.style.translate = `0 ${((1 - u) * 200).toFixed(2)}px`; });
    const show = () => ready();
    if (img.complete && img.naturalWidth) show();
    else { img.addEventListener("load", show, { once: true }); img.addEventListener("error", show, { once: true }); }
    return {
      beginRise: () => {
        lift.to(1, { duration: REDUCED ? 1 : 2000, easing: easeOutQuad });
        fx?.start();
      },
    };
  }

  let scene;
  try {
    scene = new HeroScene(canvas);
  } catch (error) {
    console.warn("WebGL unavailable, drawing the static hero", error);
    return fallback();
  }
  let dead = false;
  scene.onError = (error) => {
    banner(error.message || String(error));
    dead = true;
    scene.dispose();
    fallback();
  };
  scene.onReady = () => ready();

  const applyFit = () => {
    const s = section.getBoundingClientRect();
    const fitted = box.offsetParent !== null;
    const b = box.getBoundingClientRect();
    scene.setParams({
      ...DEFAULT_PARAMS,
      ...(fitted ? fitSubjectToBox(DEFAULT_PARAMS, { top: b.top - s.top, height: b.height }, container.clientHeight) : null),
      ...(matchMedia("(max-width: 1023px)").matches ? { bgRevealOpacity: 0 } : null),
      ...(matchMedia("(hover: none)").matches ? { autoSweepAmount: 0.76 } : null),
      ...(matchMedia("(max-width: 639px)").matches ? { sweepRadius: 0.95, sweepWarp: 0.18, autoSweepAmount: 0.55 } : null),
      ...(scene.tier.reveal ? null : { autoSweepAmount: 0 }),
    });
  };

  const onMove = (e) => scene.setPointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  let bound = false;
  const bindPointer = (on) => {
    if (on && !bound) addEventListener("pointermove", onMove, { passive: true });
    if (!on && bound) removeEventListener("pointermove", onMove);
    bound = on;
  };
  bindPointer(scene.tier.pointerEnabled);

  let lastWidth = -1;
  const coarseQuery = matchMedia("(hover: none) and (pointer: coarse)");
  const resize = (force = false) => {
    if (dead) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    // The iOS URL bar only changes the height: ignored on a coarse pointer.
    if (!force && w === lastWidth && scene.tier.coarsePointer) return;
    if (lastWidth !== -1 && (w !== lastWidth || force)) bindPointer(scene.retune().pointerEnabled);
    lastWidth = w;
    scene.resize(w, h);
    applyFit();
  };
  let queued = false;
  new ResizeObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; resize(); });
  }).observe(container);
  coarseQuery.addEventListener("change", () => resize(true));
  resize(true);

  let tail = 0;
  subscribe((time) => {
    if (dead || !scene.ready) return;
    const on = !document.hidden && scrollY <= innerHeight * 1.15;
    if (on) tail = 10;
    else if ((tail -= 1) < 0) return;
    scene.update(time);
  }, () => scene.tier.frameInterval);

  return { beginRise: () => scene.beginRise() };
}

/* ============================================================
   2 — The season so far
   ============================================================ */
const ACCENT_RGB = [2, 210, 227];
const WHITE_RGB = [255, 255, 255];
const BRIGHT_RGB = [141, 243, 250];
const DOT_RGB = [122, 122, 122];
const mixRgb = (a, b, t) => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

/**
 * The path the lap runs: the circuit, or a profile's own network of nodes
 * (season.map = {type: "network", nodes: [{x, y, label, side, hub}]}, artboard units).
 * A network is straight runs between nodes, densified to the circuit's 3-unit step, so
 * the lap's corner braking slows the pulse at every node it passes.
 */
function routeFor(spec) {
  if (!spec || spec.type !== "network") return { path: CIRCUIT_PATH, markers: CIRCUIT_MARKERS, network: null };
  // closed: the run goes on from the last node back to the first, one full cycle
  const nodes = spec.closed ? [...spec.nodes, spec.nodes[0]] : spec.nodes;
  const path = [[nodes[0].x, nodes[0].y]];
  const markers = [];
  let d = 0;
  for (let i = 1; i < nodes.length; i += 1) {
    const a = nodes[i - 1];
    const b = nodes[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(length / 3));
    for (let k = 1; k <= steps; k += 1) path.push([a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps]);
    d += length;
    markers.push({ x: b.x, y: b.y, d });
  }
  return { path, markers, network: spec };
}

/** A network in the map's own units: the base line, its lap-masked accent copy, the nodes and labels. */
function networkSvg(network) {
  const pts = network.nodes.map((n) => artboardToMap(n.x, n.y));
  const run = network.closed ? [...pts, pts[0]] : pts;
  const d = `M${run.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}`;
  let length = 0;
  for (let i = 1; i < run.length; i += 1) length += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
  // Each label comes twice: one line at 24 units for wide screens, and for phones (where the
  // map is scaled to under half) twice the size with a two-word label broken over two lines.
  // fit() shows one set through svg[data-compact].
  const label = (n, x, y, size, lines, cls) => {
    const k = size / 24;
    const lh = size * 1.1;
    const side = n.side || "top";
    const gap = 14 + 20 * k; // half a node plus air
    const ox = side === "left" ? -gap : side === "right" ? gap : 0;
    const first = side === "top" ? -(14 + 26 * k) - (lines.length - 1) * lh
      : side === "bottom" ? 14 + 44 * k
      : 8 * k - ((lines.length - 1) * lh) / 2;
    const anchor = side === "left" ? "end" : side === "right" ? "start" : "middle";
    const spans = lines.map((t, j) => `<tspan x="${x + ox}" y="${(y + first + j * lh).toFixed(1)}">${t.toUpperCase()}</tspan>`).join("");
    return `<text class="${cls}" text-anchor="${anchor}" style="fill:var(${n.hub ? "--accent" : "--foreground-on-dark-muted"});font-family:var(--font-sans);font-weight:500" font-size="${size}" letter-spacing="${(1.5 * k).toFixed(2)}">${spans}</text>`;
  };
  // two lines, broken at the space that leaves the longest line shortest
  const twoLines = (text) => {
    const words = text.split(" ");
    if (words.length < 2) return [text];
    let best = null;
    for (let i = 1; i < words.length; i += 1) {
      const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      if (!best || Math.max(...pair.map((s) => s.length)) < Math.max(...best.map((s) => s.length))) best = pair;
    }
    return best;
  };
  const nodes = network.nodes.map((n, i) => {
    const [x, y] = pts[i];
    const size = n.hub ? 44 : 28;
    return `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" style="fill:var(--surface-black);stroke:var(${n.hub ? "--accent" : "--foreground-on-dark"})" stroke-width="3"/>
      ${n.hub ? `<rect x="${x - 8}" y="${y - 8}" width="16" height="16" style="fill:var(--accent)"/>` : ""}
      ${label(n, x, y, 24, [n.label], "lbl lbl--wide")}
      ${label(n, x, y, 46, twoLines(n.label), "lbl lbl--compact")}`;
  }).join("");
  return {
    length,
    mask: `<path data-lap d="${d}" fill="none" stroke="#fff" stroke-width="${LAP_MASK_WIDTH}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${length + 60}" stroke-dashoffset="${60 + length}"/>`,
    body: `<g data-net>
      <path d="${d}" fill="none" style="stroke:var(--foreground-on-dark)" stroke-opacity="0.85" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${d}" fill="none" style="stroke:var(--accent)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" mask="url(#lapMask)"/>
      ${nodes}
    </g>`,
  };
}

function buildMap(svg, route) {
  const net = route.network ? networkSvg(route.network) : null;
  const grid = [];
  for (const x of GRID_AXES_X)
    grid.push(`<line x1="${x}" y1="-4000" x2="${x}" y2="${1440 + 4000}"/>`);
  grid.push(`<line x1="-4000" y1="${GRID_AXIS_Y}" x2="${2560 + 4000}" y2="${GRID_AXIS_Y}"/>`);
  const rings = RINGS.map((r) =>
    `<circle cx="${HUB.x}" cy="${HUB.y}" r="${r.r}" style="fill:none;stroke:var(${r.ghost ? "--map-grid-ghost" : "--map-grid"})" stroke-width="${r.width}"/>`).join("");
  const marks = CORNER_MARKS.map(([x, y]) =>
    `<rect x="${x - CORNER_MARK_SIZE / 2}" y="${y - CORNER_MARK_SIZE / 2}" width="${CORNER_MARK_SIZE}" height="${CORNER_MARK_SIZE}" style="fill:var(--map-mark)"/>`).join("");
  const turns = TURNS.map((t) =>
    `<polygon points="${TURN_POINTS}" transform="translate(${t.x} ${t.y}) rotate(${t.angle})" style="fill:var(--accent)"/>`).join("");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <mask id="flagCut" maskUnits="userSpaceOnUse" x="-5000" y="-5000" width="12560" height="11440">
        <rect x="-5000" y="-5000" width="12560" height="11440" fill="#fff"/>
        <rect x="${-FLAG_CUT.along / 2}" y="${-FLAG_CUT.across / 2}" width="${FLAG_CUT.along}" height="${FLAG_CUT.across}" fill="#000" transform="translate(${FLAG_CUT.x} ${FLAG_CUT.y}) rotate(${FLAG_CUT.angle})"/>
      </mask>
      <mask id="lapMask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="2760" height="1640">
        ${net ? net.mask : `<path data-lap d="${LAP_CENTRELINE}" fill="none" stroke="#fff" stroke-width="${LAP_MASK_WIDTH}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${LAP_LENGTH + 60}" stroke-dashoffset="${60 + LAP_LENGTH}"/>`}
      </mask>
    </defs>
    <g id="grid">
      <g data-grid style="stroke:var(--map-grid)" stroke-width="${GRID_STROKE}" stroke-dasharray="${GRID_DASH}">${grid.join("")}</g>
      ${rings}
      <circle data-ping cx="${HUB.x}" cy="${HUB.y}" r="${HUB.r}" style="fill:none;stroke:var(--accent)" stroke-width="2.13" opacity="0"/>
      ${marks}
      <circle cx="${HUB.x}" cy="${HUB.y}" r="${HUB.r}" style="fill:var(--map-mark)"/>
    </g>
    ${net ? net.body : `<g mask="url(#flagCut)">
      <path d="${TRACK_RIBBON}" style="fill:var(--foreground-on-dark)"/>
      <path d="${TRACK_RIBBON}" style="fill:var(--accent)" mask="url(#lapMask)"/>
    </g>
    <g id="markers">${turns}<path d="${FLAG_DIAMONDS}" style="fill:var(--map-mark)"/></g>`}`;
  return { svg, net: q("[data-net]", svg), grid: q("[data-grid]", svg), ping: q("[data-ping]", svg), lap: q("[data-lap]", svg), lapLength: net ? net.length : LAP_LENGTH };
}

/** The lap: one 6-second pass, paced by the path's own curvature. */
function lapTrace(canvas, lapMaskPath, route, lapLength, minRatio = 1) {
  const CIRCUIT = route.path;
  const MARKERS = route.markers;
  // minRatio: a canvas the track zooms into is drawn finer than the screen needs at rest
  const ratio = COARSE ? 1 : Math.min(Math.max(devicePixelRatio || 1, minRatio), 2);
  canvas.width = 1440 * ratio;
  canvas.height = 800 * ratio;
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const palette = { accent: ACCENT_RGB, white: WHITE_RGB, bright: BRIGHT_RGB };

  // let: the track (setScale) thickens the line where its stage is drawn small
  let LINE_WIDTH = 5.9;
  let GLOW_WIDTH = 15;
  const HEAD_UNITS = 210;
  const MARKER_POP_UNITS = 90;
  const CORNER_BRAKE = 9;
  const CUT_CENTRE = mapToArtboard(FLAG_CUT.x, FLAG_CUT.y);
  const CUT_SCALE = 1438.43 / 2560;
  const CUT_ALONG = FLAG_CUT.along * CUT_SCALE;
  const CUT_ACROSS = FLAG_CUT.across * CUT_SCALE;

  const CUMULATIVE = CIRCUIT.reduce((acc, point, index) => {
    if (index === 0) return [0];
    const previous = CIRCUIT[index - 1];
    acc.push(acc[index - 1] + Math.hypot(point[0] - previous[0], point[1] - previous[1]));
    return acc;
  }, []);
  const TOTAL = CUMULATIVE[CUMULATIVE.length - 1];

  const TIME_AT = (() => {
    const count = CIRCUIT.length;
    const turn = new Array(count).fill(0);
    for (let i = 1; i < count - 1; i += 1) {
      const [ax, ay] = CIRCUIT[i - 1]; const [bx, by] = CIRCUIT[i]; const [cx, cy] = CIRCUIT[i + 1];
      const ux = bx - ax, uy = by - ay, vx = cx - bx, vy = cy - by;
      const lengths = (Math.hypot(ux, uy) || 1) * (Math.hypot(vx, vy) || 1);
      turn[i] = Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy) / lengths)));
    }
    const span = 6;
    const smoothed = turn.map((_, i) => {
      let sum = 0, n = 0;
      for (let j = Math.max(0, i - span); j <= Math.min(count - 1, i + span); j += 1) { sum += turn[j]; n += 1; }
      return sum / n;
    });
    const accumulated = [0];
    for (let i = 1; i < count; i += 1) {
      const length = CUMULATIVE[i] - CUMULATIVE[i - 1];
      const speed = 1 / (1 + CORNER_BRAKE * smoothed[i]);
      accumulated.push(accumulated[i - 1] + length / speed);
    }
    const total = accumulated[count - 1] || 1;
    return accumulated.map((value) => value / total);
  })();

  const distanceAtTime = (time) => {
    if (time <= 0) return 0;
    if (time >= 1) return TOTAL;
    let low = 0, high = TIME_AT.length - 1;
    while (low < high - 1) { const mid = (low + high) >> 1; if (TIME_AT[mid] <= time) low = mid; else high = mid; }
    const span = TIME_AT[high] - TIME_AT[low] || 1;
    const ratioT = (time - TIME_AT[low]) / span;
    return CUMULATIVE[low] + (CUMULATIVE[high] - CUMULATIVE[low]) * ratioT;
  };
  const rgba = ([r, g, b], alpha) => `rgb(${r} ${g} ${b} / ${alpha})`;
  const trailUpTo = (distance) => {
    const out = [];
    for (let i = 0; i < CIRCUIT.length; i += 1) {
      if (CUMULATIVE[i] <= distance) { out.push(CIRCUIT[i]); continue; }
      const a = CIRCUIT[i - 1], b = CIRCUIT[i];
      const r = (distance - CUMULATIVE[i - 1]) / (CUMULATIVE[i] - CUMULATIVE[i - 1]);
      out.push([a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]);
      break;
    }
    return out;
  };
  const stroke = (points, scale, from = 0) => {
    context.beginPath();
    context.moveTo(points[from][0] * scale, points[from][1] * scale);
    for (let i = from + 1; i < points.length; i += 1) context.lineTo(points[i][0] * scale, points[i][1] * scale);
    context.stroke();
  };
  const drawTrail = (points, scale, minWidth, glow, heat) => {
    if (points.length < 2) return;
    const width = Math.max(minWidth, LINE_WIDTH * scale);
    context.lineCap = "round";
    context.lineJoin = "round";
    if (glow) {
      context.save();
      context.globalCompositeOperation = "lighter";
      context.strokeStyle = rgba(palette.accent, 0.05); context.lineWidth = GLOW_WIDTH * scale; stroke(points, scale);
      context.strokeStyle = rgba(palette.accent, 0.1); context.lineWidth = GLOW_WIDTH * 0.45 * scale; stroke(points, scale);
      context.restore();
    }
    const head = Math.max(2, Math.round(HEAD_UNITS / CIRCUIT_STEP));
    const from = Math.max(0, points.length - head);
    const tip = points[points.length - 1];
    const hot = context.createLinearGradient(points[from][0] * scale, points[from][1] * scale, tip[0] * scale, tip[1] * scale);
    hot.addColorStop(0, rgba(palette.accent, 0));
    hot.addColorStop(0.45, rgba(palette.accent, 0.9));
    hot.addColorStop(1, rgba(mixRgb(palette.accent, palette.bright, heat), 1));
    context.strokeStyle = hot; context.lineWidth = width; stroke(points, scale, from);
    const coreFrom = Math.max(0, points.length - Math.round(head * 0.42));
    if (points.length - coreFrom > 1) {
      const core = context.createLinearGradient(points[coreFrom][0] * scale, points[coreFrom][1] * scale, tip[0] * scale, tip[1] * scale);
      core.addColorStop(0, rgba(palette.bright, 0));
      core.addColorStop(1, rgba(palette.white, 0.95 * heat));
      context.strokeStyle = core; context.lineWidth = Math.max(minWidth * 0.6, width * 0.38); stroke(points, scale, coreFrom);
    }
  };

  let heat = 1;
  let lap = 0;
  let fixed = null; // a distance set directly (the track's scroll), in place of the timed lap
  const render = () => {
    const distance = fixed ?? distanceAtTime(lap);
    const points = trailUpTo(distance);
    // the track's head (a distance set directly) leads: the lit ribbon stops just behind its glow
    const lead = fixed !== null;
    const litTo = lead ? Math.max(0, distance - LINE_WIDTH) : distance;
    lapMaskPath.setAttribute("stroke-dashoffset", `${60 + (1 - litTo / TOTAL) * lapLength}`);
    context.clearRect(0, 0, 1440, 800);
    if (points.length > 1) {
      drawTrail(points, 1, 0.6, true, heat);
      const [tx, ty] = points[points.length - 1];
      // on the track the head keeps its glow while it holds, a little larger, on the tip
      const glow = lead ? Math.max(heat, 0.75) : heat;
      const reach = LINE_WIDTH * (lead ? 3.4 : 2.6);
      context.save(); context.globalCompositeOperation = "lighter";
      const spark = context.createRadialGradient(tx, ty, 0, tx, ty, reach);
      spark.addColorStop(0, rgba(palette.white, 0.85 * glow));
      spark.addColorStop(0.35, rgba(palette.bright, 0.4 * glow));
      spark.addColorStop(1, rgba(palette.accent, 0));
      context.fillStyle = spark; context.beginPath(); context.arc(tx, ty, reach, 0, Math.PI * 2); context.fill();
      context.restore();
    }
    // Punch the finish out of everything just drawn, so the glow stops at the flag like the ribbon.
    if (!route.network) {
      context.save(); context.translate(CUT_CENTRE[0], CUT_CENTRE[1]); context.rotate((FLAG_CUT.angle * Math.PI) / 180);
      context.clearRect(-CUT_ALONG / 2, -CUT_ACROSS / 2, CUT_ALONG, CUT_ACROSS); context.restore();
    }
    for (const marker of MARKERS) {
      if (distance < marker.d) continue;
      const age = Math.min(1, (distance - marker.d) / MARKER_POP_UNITS);
      const radius = 12 + (1 - age) * 14;
      const glow = context.createRadialGradient(marker.x, marker.y, 0, marker.x, marker.y, radius);
      glow.addColorStop(0, rgba(palette.bright, 0.5 + 0.45 * (1 - age)));
      glow.addColorStop(0.45, rgba(palette.accent, 0.32));
      glow.addColorStop(1, rgba(palette.accent, 0));
      context.save(); context.globalCompositeOperation = "lighter"; context.fillStyle = glow;
      context.beginPath(); context.arc(marker.x, marker.y, radius, 0, Math.PI * 2); context.fill(); context.restore();
      if (age < 1) {
        context.strokeStyle = rgba(palette.bright, (1 - age) * 0.6); context.lineWidth = 1;
        context.beginPath(); context.arc(marker.x, marker.y, 9 + age * 20, 0, Math.PI * 2); context.stroke();
      }
    }
  };
  render();
  return {
    total: TOTAL,
    setLap(v) { lap = v; render(); },
    setHeat(v) { heat = v; render(); },
    setDistance(v) { fixed = v; render(); },
    setScale(k) { LINE_WIDTH = 5.9 * k; GLOW_WIDTH = 15 * k; render(); },
  };
}

/** A dot field that depicts nothing: every lattice cell in a wide ellipse, kept by a hash that thins toward the rim. */
function fieldDots() {
  const xs = [], cols = [], rws = [];
  const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const columns = Math.floor((MAP_VIEW.width - DOT_LATTICE.originX) / DOT_LATTICE.pitchX);
  const rows = Math.floor((MAP_VIEW.height - DOT_LATTICE.originY) / DOT_LATTICE.pitchY);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const x = DOT_LATTICE.originX + i * DOT_LATTICE.pitchX;
      const y = DOT_LATTICE.originY + j * DOT_LATTICE.pitchY;
      const d = Math.hypot((x - MAP_VIEW.width / 2) / (MAP_VIEW.width * 0.42), (y - MAP_VIEW.height / 2) / (MAP_VIEW.height * 0.44));
      const keep = 0.62 * (1 - easeInOutSine(Math.min(1, Math.max(0, (d - 0.35) / 0.65))));
      if (hash(i, j) < keep) { xs.push(x, y); cols.push(i); rws.push(j); }
    }
  }
  return { points: Float32Array.from(xs), columns: Int16Array.from(cols), rows: Int16Array.from(rws), count: cols.length };
}

/** The halftone: 8,004 dots baked once, the lit ones squared up into a chequer. */
function halftone(canvas, section, field = PROFILE.season?.map?.dots === "field", minRatio = 1) {
  // season.map.dots "field" (and the track): the same lattice, but an abstract field that thins out to the edges
  const D = field ? fieldDots() : DOTS;
  const MAX_RATIO = COARSE ? 1 : 2;
  const MIN_LEVEL = 0.02;
  const WAVE_ANGLE = (-20 * Math.PI) / 180;
  const POINTER_HEAT = 0.95;
  const RETICLE_OPEN = 420;
  const RETICLE_SETTLE = 900;
  const SPREAD_OPEN = 0.38;
  const SPREAD_SHUT = 0.09;
  const RETICLE_ARM = 0.82;
  const RETICLE_CORE = 54;
  const POINTER_TRAIL = 0.07;
  const POINTER_RISE = 0.14;
  const POINTER_FALL = 0.3;
  const CHEQUER_FILL = 1;
  const CHEQUER_SEED = 0.7;
  const approach = (from, to, dt, tau) => from + (to - from) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
  const falloff = (t) => { if (t >= 1) return 0; const u = 1 - t; return u * u; };
  const css = ([r, g, b]) => `rgb(${r} ${g} ${b})`;

  const params = { threshold: 0.34, radius: 170, waveSpeed: 0.16, fade: 0.9, source: "none" };
  const level = new Float32Array(D.count);
  const active = new Int32Array(D.count);
  const inList = new Uint8Array(D.count);
  let activeCount = 0;
  let dirty = true;
  let baked = null;
  let last = 0;
  let spread = 0;
  let phase = 0;
  let armed = false;
  const pointer = { x: 0, y: 0, heat: 0 };
  const target = { x: 0, y: 0, on: false };

  const index = (() => {
    const { columns, rows, points, count } = D;
    let minI = Infinity, maxI = -Infinity, minJ = Infinity, maxJ = -Infinity;
    for (let i = 0; i < count; i += 1) {
      if (columns[i] < minI) minI = columns[i];
      if (columns[i] > maxI) maxI = columns[i];
      if (rows[i] < minJ) minJ = rows[i];
      if (rows[i] > maxJ) maxJ = rows[i];
    }
    const w = maxI - minI + 1;
    const h = maxJ - minJ + 1;
    const cell = new Int32Array(w * h).fill(-1);
    for (let i = 0; i < count; i += 1) cell[(rows[i] - minJ) * w + (columns[i] - minI)] = i;
    const dx = Math.cos(WAVE_ANGLE);
    const dy = Math.sin(WAVE_ANGLE);
    const projection = new Float32Array(count);
    for (let i = 0; i < count; i += 1) projection[i] = points[i * 2] * dx + points[i * 2 + 1] * dy;
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => projection[a] - projection[b]);
    const sortedProjection = Float32Array.from(order, (i) => projection[i]);
    return { cell, w, h, minI, minJ, sorted: new Int32Array(order), sortedProjection, projectionMin: sortedProjection[0], projectionMax: sortedProjection[count - 1] };
  })();

  const draw = () => {
    if (!baked || !canvas.width) return;
    const context = canvas.getContext("2d");
    const scale = canvas.width / MAP_VIEW.width;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, MAP_VIEW.width, MAP_VIEW.height);
    context.drawImage(baked, 0, 0, MAP_VIEW.width, MAP_VIEW.height);
    const { points, columns, rows } = D;
    const box = DOT_RADIUS * 2 + 1;
    const span = 1 - params.threshold || 1;
    let drew = 0;
    for (let k = 0; k < activeCount; k += 1) {
      const idx = active[k];
      if (level[idx] < params.threshold) continue;
      context.clearRect(points[idx * 2] - DOT_RADIUS - 0.5, points[idx * 2 + 1] - DOT_RADIUS - 0.5, box, box);
      drew += 1;
    }
    if (!drew) return;
    for (let k = 0; k < activeCount; k += 1) {
      const idx = active[k];
      const value = level[idx];
      if (value < params.threshold) continue;
      if ((columns[idx] + rows[idx]) & 1) continue;
      const t = Math.min(1, (value - params.threshold) / span);
      const side = DOT_LATTICE.pitchX * (CHEQUER_SEED + (CHEQUER_FILL - CHEQUER_SEED) * t);
      context.fillStyle = css(value > 0.8 ? WHITE_RGB : value > 0.5 ? BRIGHT_RGB : mixRgb(ACCENT_RGB, BRIGHT_RGB, value));
      context.fillRect(points[idx * 2] - side / 2, points[idx * 2 + 1] - side / 2, side, side);
    }
  };

  const bake = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(Math.max(devicePixelRatio || 1, minRatio), MAX_RATIO);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    baked = baked ?? document.createElement("canvas");
    baked.width = w;
    baked.height = h;
    const context = baked.getContext("2d");
    const scale = w / MAP_VIEW.width;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, MAP_VIEW.width, MAP_VIEW.height);
    const { points, count } = D;
    context.fillStyle = css(DOT_RGB);
    context.beginPath();
    for (let i = 0; i < count; i += 1) {
      const x = points[i * 2];
      const y = points[i * 2 + 1];
      context.moveTo(x + DOT_RADIUS, y);
      context.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
    }
    context.fill();
    dirty = true;
    draw();
  };

  const light = (dt) => {
    const { points } = D;
    const radius = Math.max(1, params.radius);
    const add = (i, value) => {
      if (value <= MIN_LEVEL) return;
      if (value > level[i]) level[i] = value;
      if (!inList[i]) { inList[i] = 1; active[activeCount] = i; activeCount += 1; }
    };
    const addPoint = (source, reach) => {
      if (source.heat <= 0.01) return;
      const { cell, w, h, minI, minJ } = index;
      const i0 = Math.floor((source.x - reach - DOT_LATTICE.originX) / DOT_LATTICE.pitchX);
      const i1 = Math.ceil((source.x + reach - DOT_LATTICE.originX) / DOT_LATTICE.pitchX);
      const j0 = Math.floor((source.y - reach - DOT_LATTICE.originY) / DOT_LATTICE.pitchY);
      const j1 = Math.ceil((source.y + reach - DOT_LATTICE.originY) / DOT_LATTICE.pitchY);
      for (let j = Math.max(minJ, j0); j <= Math.min(minJ + h - 1, j1); j += 1) {
        const row = (j - minJ) * w;
        for (let i = Math.max(minI, i0); i <= Math.min(minI + w - 1, i1); i += 1) {
          const idx = cell[row + (i - minI)];
          if (idx < 0) continue;
          const d = Math.hypot(points[idx * 2] - source.x, points[idx * 2 + 1] - source.y);
          add(idx, falloff(d / reach) * source.heat);
        }
      }
    };
    const addReticle = (source) => {
      if (source.heat <= 0.01) return;
      const { cell, w, h, minI, minJ } = index;
      const ci = Math.round((source.x - DOT_LATTICE.originX) / DOT_LATTICE.pitchX);
      const cj = Math.round((source.y - DOT_LATTICE.originY) / DOT_LATTICE.pitchY);
      const arm = RETICLE_ARM * source.heat;
      const reach = RETICLE_OPEN * spread;
      if (reach > 1 && cj >= minJ && cj < minJ + h) {
        const row = (cj - minJ) * w;
        const s = Math.ceil(reach / DOT_LATTICE.pitchX);
        for (let i = Math.max(minI, ci - s); i <= Math.min(minI + w - 1, ci + s); i += 1) {
          const idx = cell[row + (i - minI)];
          if (idx < 0) continue;
          add(idx, (1 - Math.abs(points[idx * 2] - source.x) / reach) * arm);
        }
      }
      if (reach > 1 && ci >= minI && ci < minI + w) {
        const s = Math.ceil(reach / DOT_LATTICE.pitchY);
        for (let j = Math.max(minJ, cj - s); j <= Math.min(minJ + h - 1, cj + s); j += 1) {
          const idx = cell[(j - minJ) * w + (ci - minI)];
          if (idx < 0) continue;
          add(idx, (1 - Math.abs(points[idx * 2 + 1] - source.y) / reach) * arm);
        }
      }
      addPoint(source, RETICLE_CORE);
    };
    addReticle(pointer);
    if (params.source === "none") return;
    // (The shipped source is "none"; the wave is kept for parity.)
    phase = (phase + dt * params.waveSpeed) % 1;
    const { sorted, sortedProjection, projectionMin, projectionMax } = index;
    const span = projectionMax - projectionMin + radius * 2;
    const centre = projectionMin - radius + phase * span;
    const lo = centre - radius;
    const hi = centre + radius;
    let a = 0, b = sortedProjection.length;
    while (a < b) { const m = (a + b) >> 1; if (sortedProjection[m] < lo) a = m + 1; else b = m; }
    for (let k = a; k < sortedProjection.length; k += 1) {
      if (sortedProjection[k] > hi) break;
      add(sorted[k], falloff(Math.abs(sortedProjection[k] - centre) / radius));
    }
  };

  const frame = () => {
    const now = performance.now();
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    const wanted = target.on ? POINTER_HEAT : 0;
    if (pointer.heat <= 0.001 && wanted > 0) {
      pointer.x = target.x;
      pointer.y = target.y;
    } else if (dt > 0) {
      const px0 = pointer.x;
      const py0 = pointer.y;
      pointer.x = approach(px0, target.x, dt, POINTER_TRAIL);
      pointer.y = approach(py0, target.y, dt, POINTER_TRAIL);
      const speed = Math.hypot(pointer.x - px0, pointer.y - py0) / dt;
      const wantedSpread = Math.max(0, 1 - speed / RETICLE_SETTLE);
      spread = approach(spread, wantedSpread, dt, wantedSpread > spread ? SPREAD_OPEN : SPREAD_SHUT);
    }
    pointer.heat = approach(pointer.heat, wanted, dt, wanted > pointer.heat ? POINTER_RISE : POINTER_FALL);
    if (pointer.heat < 0.005) { pointer.heat = 0; spread = 0; }

    const decay = Math.exp(-dt / Math.max(0.05, params.fade / 3));
    let write = 0;
    for (let k = 0; k < activeCount; k += 1) {
      const idx = active[k];
      const value = level[idx] * decay;
      if (value > MIN_LEVEL) { level[idx] = value; active[write] = idx; write += 1; }
      else { level[idx] = 0; inList[idx] = 0; }
    }
    const before = activeCount;
    activeCount = write;
    light(dt);
    if (activeCount === 0 && before === 0 && !dirty) return;
    dirty = false;
    draw();
  };

  new ResizeObserver(bake).observe(canvas);
  if (!REDUCED && !matchMedia("(hover: none)").matches) {
    addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || !armed) { target.on = false; return; }
      const s = section.getBoundingClientRect();
      const r = canvas.getBoundingClientRect();
      target.x = ((e.clientX - r.left) / r.width) * MAP_VIEW.width;
      target.y = ((e.clientY - r.top) / r.height) * MAP_VIEW.height;
      target.on = e.clientX >= s.left && e.clientX <= s.right && e.clientY >= s.top && e.clientY <= s.bottom;
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { target.on = false; });
    addEventListener("blur", () => { target.on = false; });
  }
  return { frame, arm() { armed = true; } };
}

function season() {
  const section = q("[data-season]");
  const frameEl = q("[data-stage-frame]");
  const stage = q("[data-stage]");
  const route = routeFor(PROFILE.season.map);
  const map = buildMap(q("[data-map]"), route);
  const dots = halftone(q("[data-dots]"), section);
  const trace = lapTrace(q("[data-trace]"), map.lap, route, map.lapLength);

  // Fit: cover from 1024; below it the track box fills the width.
  const box = (x0, y0, x1, y1) => ({ x: x0 - 46, y: y0 - 46, width: x1 - x0 + 92, height: y1 - y0 + 92 });
  const PATH_BOX = (() => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of route.path) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return box(x0, y0, x1, y1);
  })();
  // a network's labels sit outside its nodes: measure the drawn nodes and labels (map units)
  // so filling the width keeps every label on screen, whichever label set is showing
  const MAP_TO_STAGE = 1438.43 / 2560;
  const trackBox = () => {
    if (!map.net) return PATH_BOX;
    const b = map.net.getBBox();
    return box(b.x * MAP_TO_STAGE, b.y * MAP_TO_STAGE - 4.5571, (b.x + b.width) * MAP_TO_STAGE, (b.y + b.height) * MAP_TO_STAGE - 4.5571);
  };
  const phone = matchMedia("(max-width: 639px)");
  const fit = () => {
    const w = frameEl.clientWidth;
    const h = frameEl.clientHeight;
    map.svg.toggleAttribute("data-compact", phone.matches);
    const TRACK_BOX = trackBox();
    let s, tx, ty;
    if (matchMedia("(min-width: 1024px)").matches) {
      s = Math.max(w / 1440, h / 800);
      tx = (w - 1440 * s) / 2;
      ty = (h - 800 * s) / 2;
    } else {
      s = w / TRACK_BOX.width;
      tx = w / 2 - (TRACK_BOX.x + TRACK_BOX.width / 2) * s;
      // a network sits low, under the copy at the top of the block
      ty = h * (route.network ? (phone.matches ? 0.6 : 0.62) : 0.5) - (TRACK_BOX.y + TRACK_BOX.height / 2) * s;
    }
    stage.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  };
  new ResizeObserver(fit).observe(frameEl);
  document.fonts?.ready.then(fit); // the labels' width depends on the loaded face

  // The lap, once, when the block arrives — never re-run, never reversed.
  const lap = new Spring(0).on((v) => trace.setLap(v));
  const heat = new Spring(1).on((v) => trace.setHeat(v));
  const lapIo = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    lapIo.disconnect();
    lap.to(1, { duration: 6000, easing: easeInOutSine }, () =>
      heat.to(0, { duration: 800, easing: easeOutCubic }, () => dots.arm()));
  }, { threshold: 0.35 });
  lapIo.observe(frameEl);

  // The map's own loops, paused off screen: the crawling grid, the ping, the globe.
  const meridian = q("[data-meridian]");
  let clock = 0;
  let prev = 0;
  inViewLoop(section, 0, (time) => {
    const dt = prev ? Math.min(100, time - prev) : 0;
    prev = time;
    if (!REDUCED) clock += dt;
    map.grid.setAttribute("stroke-dashoffset", `${((clock % 7000) / 7000) * 20.5}`);
    const v = easeOutQuad((clock % 4200) / 4200);
    map.ping.setAttribute("r", `${HUB.r + v * 86}`);
    map.ping.setAttribute("opacity", `${0.4 * (1 - v) ** 2}`);
    const turn = ((clock % 10000) / 10000) * Math.PI * 2;
    meridian.setAttribute("rx", `${Math.max(0.5, Math.abs(Math.cos(turn)) * 18)}`);
    dots.frame();
  });
  setInterval(() => { prev = 0; }, 1000); // a resumed loop never jumps a whole absence

  // The copy.
  const h2 = heading(q("h2", section));
  const rule = motion((p) => {
    const el = q("[data-season-rule]");
    el.style.opacity = p;
    el.style.transform = `scaleX(${p})`;
  }, C.REVEAL);
  const intro = unitMotion(split(q(".season__intro"), "0.22em"), 34, C.COPY_WORDS);
  gate(q(".season__copy > div"), { mode: "forward" }, (on) => {
    if (on) { h2.play(); rule.play(2 * 130); intro.play(2 * 130 + 90); }
    else { h2.reset(); rule.reset(); intro.reset(); }
  });

  const plateEl = q("[data-splate]");
  const plate = motion(rise(plateEl, 0.75), C.REVEAL);
  const word = qa(".splate__word [data-split]", plateEl).map((el) => unitMotion(split(el), 22, C.TYPE));
  const rows = qa(".splate__stats > div", plateEl).map((row) => ({
    figure: unitMotion(split(q("dt", row)), 22, C.TYPE),
    words: unitMotion(split(q("dd", row), "0.25em"), 22, C.TYPE),
  }));
  const lineEl = q(".splate__line", plateEl);
  const line = lineEl ? unitMotion(split(lineEl, "0.25em"), 40, C.TYPE) : null;
  gate(plateEl, { mode: "forward" }, (on) => {
    if (on) {
      plate.play(260);
      word[0].play(430);
      word[1].play(490);
      rows.forEach((r, i) => { r.figure.play(430 + i * 110); r.words.play(430 + i * 110 + 70); });
      line?.play(500);
    } else {
      plate.reset();
      word.forEach((w) => w.reset());
      rows.forEach((r) => { r.figure.reset(); r.words.reset(); });
      line?.reset();
    }
  });
}

/* ============================================================
   2 — The lap: every project a checkpoint on one circuit
   ============================================================ */
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// A checkpoint's pictogram (track.checkpoints[].icon): Lucide icons (ISC licence), 24 x 24, stroked.
const TRACK_ICONS = {
  "messages-square": '<path d="M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><path d="M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1"/>',
  sprout: '<path d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3"/><path d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4"/><path d="M5 21h14"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  "file-search": '<path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M4.268 21a2 2 0 0 0 1.727 1H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v3"/><path d="m9 18-1.5-1.5"/><circle cx="5" cy="14" r="3"/>',
  scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
  camera: '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/><circle cx="12" cy="13" r="3"/>',
  "file-pen-line": '<path d="m18 5-2.414-2.414A2 2 0 0 0 14.172 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2"/><path d="M21.378 12.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/><path d="M8 18h1"/>',
  "map-pin": '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  "calendar-check": '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
  mail: '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/><rect x="2" y="4" width="20" height="16" rx="2"/>',
  gavel: '<path d="m14 13-8.381 8.38a1 1 0 0 1-3.001-3l8.384-8.381"/><path d="m16 16 6-6"/><path d="m21.5 10.5-8-8"/><path d="m8 8 6-6"/><path d="m8.5 7.5 8 8"/>',
  "git-compare": '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/>',
  truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
};
const trackIcon = (name) => (TRACK_ICONS[name] ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRACK_ICONS[name]}</svg>` : "");

function track() {
  const T = PROFILE.track;
  const N = T.checkpoints.length;
  const section = q("[data-track]");
  const pin = q(".trk__pin", section);
  const region = q("[data-track-map]", section);
  const stage = q("[data-track-stage]", section);
  const cpsEl = q("[data-track-cps]", section);

  // The lap runs the season's circuit (stage units, a point every 3 units) from its start line.
  const path = CIRCUIT_PATH;
  const cum = [0];
  for (let i = 1; i < path.length; i += 1) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const TOTAL = cum[cum.length - 1];
  const pointAt = (dd) => {
    let lo = 0, hi = cum.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= dd) lo = mid; else hi = mid; }
    const r = (dd - cum[lo]) / (cum[hi] - cum[lo] || 1);
    return [path[lo][0] + (path[hi][0] - path[lo][0]) * r, path[lo][1] + (path[hi][1] - path[lo][1]) * r];
  };

  // The checkpoints, evenly along the lap; the last one leaves a short run to the flag.
  const dist = T.checkpoints.map((_, i) => (TOTAL * (i + 1)) / (N + 1));
  const markers = dist.map((dd) => { const [x, y] = pointAt(dd); return { x, y, d: dd }; });
  // the finish line pops like a checkpoint when the lap crosses it
  if (T.outro) { const [fx, fy] = pointAt(TOTAL); markers.push({ x: fx, y: fy, d: TOTAL - 0.5 }); }

  // Drawn as the season draws it: the ribbon and its lit copy under the lap mask, the flag, the
  // turn marks, the grid and rings, and the dot map; the lap canvas pops each checkpoint it passes.
  const route = { path, markers, network: null };
  const map = buildMap(q("[data-track-mapsvg]", section), route);
  qa("#grid rect", map.svg).forEach((el) => el.remove()); // the frame's corner marks: this frame is fitted, not full bleed
  // The lit ribbon ends exactly at the head: its mask runs the lap's own polyline (in map
  // units) with a flat end, where the season's timed lap used a separate centreline and a round
  // cap, which ran visibly ahead of a head that stops at each checkpoint.
  map.lap.setAttribute("d", `M${path.map(([x, y]) => artboardToMap(x, y).map((v) => v.toFixed(2)).join(" ")).join("L")}`);
  const lapLength = map.lap.getTotalLength();
  map.lap.setAttribute("stroke-linecap", "butt");
  map.lap.setAttribute("stroke-dasharray", `${lapLength + 60}`);
  map.lap.setAttribute("stroke-dashoffset", `${lapLength + 60}`);
  const trace = lapTrace(q("[data-track-trace]", section), map.lap, route, lapLength, 2);
  const dots = halftone(q("[data-track-dots]", section), pin, false, 2);
  dots.arm();

  // The checkpoint buttons, in stage units over the drawing.
  cpsEl.innerHTML = T.checkpoints.map((c, i) => `<li style="left:${markers[i].x.toFixed(1)}px;top:${markers[i].y.toFixed(1)}px"><button class="trk__cp" type="button" aria-label="${attr(c.lead.replace(/\.$/, ""))}">${trackIcon(c.icon)}</button></li>`).join("");
  const cpButtons = qa(".trk__cp", cpsEl);

  // The camera: zoomed in on the head from the start line on, following it, so only the stretch
  // around the current project shows. After the flag it pulls back to the whole circuit
  // (contained in the map region, with room for the checkpoints).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of path) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const FOLLOW_SPAN = 340; // stage units across the region's shorter side while following
  const cam = { w: 0, h: 0, full: 1, follow: 1, zoom: 1, at: pointAt(0) };
  let lastK = 0;
  const place = () => {
    const { w, h, zoom } = cam;
    if (!w || !h) return;
    const s = cam.full + (cam.follow - cam.full) * zoom;
    const cx = (x0 + x1) / 2 + (cam.at[0] - (x0 + x1) / 2) * zoom;
    const cy = (y0 + y1) / 2 + (cam.at[1] - (y0 + y1) / 2) * zoom;
    stage.style.transform = `translate(${(w / 2 - cx * s).toFixed(2)}px, ${(h / 2 - cy * s).toFixed(2)}px) scale(${s.toFixed(5)})`;
    stage.style.setProperty("--inv", (1 / s).toFixed(4));
    // drawn small, the lap's head keeps at least 2.6 screen px
    const k = Math.round(Math.max(1, 2.6 / (5.9 * s)) * 20) / 20;
    if (k !== lastK) { lastK = k; trace.setScale(k); }
  };
  const fit = () => {
    cam.w = region.clientWidth;
    cam.h = region.clientHeight;
    if (!cam.w || !cam.h) return;
    const mx = cam.w < 640 ? 24 : 40;
    const my = 22;
    // 0.84: the whole circuit sits inside the clear middle of the region's fading edge
    cam.full = 0.84 * Math.min((cam.w - 2 * mx) / (x1 - x0), (cam.h - 2 * my) / (y1 - y0));
    cam.follow = Math.max(cam.full, Math.min(cam.w, cam.h) / FOLLOW_SPAN);
    place();
  };
  new ResizeObserver(fit).observe(region);
  document.fonts?.ready.then(fit);

  // The grid's crawl, the hub's ping and the dot map, paused off screen.
  let clock = 0;
  let prev = 0;
  inViewLoop(section, 0, (time) => {
    const dt = prev ? Math.min(100, time - prev) : 0;
    prev = time;
    if (!REDUCED) clock += dt;
    map.grid.setAttribute("stroke-dashoffset", `${((clock % 7000) / 7000) * 20.5}`);
    const v = easeOutQuad((clock % 4200) / 4200);
    map.ping.setAttribute("r", `${HUB.r + v * 86}`);
    map.ping.setAttribute("opacity", `${0.4 * (1 - v) ** 2}`);
    dots.frame();
  });
  setInterval(() => { prev = 0; }, 1000);

  // The cards: the one at the current checkpoint shows; its loop plays while the block is on screen.
  if (REDUCED) qa("video", section).forEach((v) => {
    const img = mk("img");
    img.src = v.poster; img.alt = v.getAttribute("aria-label") || ""; img.width = 1420; img.height = 1016;
    v.replaceWith(img);
  });
  if (REDUCED) qa("[data-sound]", section).forEach((b) => b.remove());
  // A film with sound plays muted until its speaker is pressed; leaving the project mutes it again.
  const sounds = qa("[data-sound]", section).map((button) => {
    const video = q("video", button.closest(".trk__frame"));
    const set = (on) => {
      video.muted = !on;
      button.setAttribute("aria-pressed", String(on));
      button.setAttribute("aria-label", on ? "Turn the sound off" : "Turn the sound on");
    };
    button.addEventListener("click", () => {
      set(video.muted);
      if (!video.muted && video.paused) video.play().catch(() => {});
    });
    return set;
  });
  const cards = new Map(qa("[data-card]", section).map((c) => [Number(c.dataset.card), c]));
  let current = -1;
  let inView = false;
  const playCurrent = () => {
    for (const [i, c] of cards) {
      const v = q("video", c);
      if (!v) continue;
      if (i === current && inView) v.play().catch(() => {});
      else v.pause();
    }
  };
  const show = (k) => {
    current = k;
    sounds.forEach((set) => set(false));
    for (const [i, c] of cards) {
      c.classList.toggle("is-on", i === k);
      c.inert = i !== k;
    }
    const nextCard = cards.get(k + 1);
    const next = nextCard && q("video", nextCard);
    if (next) next.preload = "auto";
    const done = k === -2 ? N : k; // -2: between the last project and the finish, every one passed
    cpButtons.forEach((b, i) => {
      b.classList.toggle("is-passed", i < done);
      b.classList.toggle("is-current", i === k);
      if (i === k) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    playCurrent();
  };
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; playCurrent(); }).observe(section);

  // The scroll runs the lap: each project gets one step; the first part of a step drives to its
  // checkpoint, the rest holds there. Half a step at the end runs on to the flag.
  const TRAVEL = 0.45;
  // After the last project the lap runs on to the flag. With a finish card (track.outro) that run
  // is a whole step: the first half drives to the line, then the card holds over the whole circuit.
  const OUTRO = Boolean(T.outro);
  const TAIL = OUTRO ? 1 : 0.5; // matches --tail in .trk's height
  const UNITS = N + TAIL;
  const at = (p) => {
    const t = clamp01(p) * UNITS;
    if (t >= N) {
      const u = clamp01((t - N) / (OUTRO ? 0.5 : TAIL));
      // the last project clears as the lap leaves it; the finish card arrives at the line
      return { dd: dist[N - 1] + (TOTAL - dist[N - 1]) * easeInOutSine(u), on: !OUTRO ? N - 1 : u >= 0.9 ? N : u > 0.15 ? -2 : N - 1 };
    }
    const k = Math.floor(t);
    const m = clamp01((t - k) / TRAVEL);
    const from = k ? dist[k - 1] : 0;
    return { dd: from + (dist[k] - from) * easeInOutSine(m), on: m >= 0.9 ? k : k - 1 };
  };
  // the head runs hot while it moves and cools while it holds at a checkpoint
  const heat = new Spring(1).on((v) => trace.setHeat(v));
  let cooling = 0;
  let lastD = -1;
  // zoomed in all the way round, back out to the whole circuit on the run to the flag
  const zoomAt = (p) => 1 - easeInOutSine(clamp01((clamp01(p) * UNITS - N) / (OUTRO ? 0.6 : TAIL)));
  const drive = (p) => {
    const { dd, on } = at(p);
    cam.zoom = zoomAt(p);
    cam.at = pointAt(dd);
    place();
    if (Math.abs(dd - lastD) > 0.05) {
      lastD = dd;
      trace.setDistance(dd);
      if (heat.target !== 1) heat.to(1, C.TYPE);
      clearTimeout(cooling);
      cooling = setTimeout(() => heat.to(0.3, C.LABEL), 200);
    }
    if (on !== current) show(on);
  };
  scrub(section, "top top", "bottom bottom", drive, C.TRIGGER);

  // A checkpoint press drives the page to that project's hold.
  const goTo = (i) => {
    const top = section.getBoundingClientRect().top + scrollY;
    const y = top + ((i + (1 + TRAVEL) / 2) / UNITS) * (section.offsetHeight - innerHeight);
    if (lenis) lenis.scrollTo(y, { duration: 1.2 });
    else scrollTo({ top: y, behavior: REDUCED ? "auto" : "smooth" });
  };
  cpButtons.forEach((b, i) => b.addEventListener("click", () => goTo(i)));

  const h2 = heading(q("h2", section));
  gate(q("h2", section), { mode: "forward" }, (on) => (on ? h2.play() : h2.reset()));
}

/* ============================================================
   3 — From karts to F1
   ============================================================ */
const ENTRIES = PROFILE.timeline?.entries || [];
const PARALLAX = { plate: { side: 60, centre: 20 }, copy: 110 };

function timeline() {
  const section = q("[data-timeline]");
  q("#plateClipPath").setAttribute("d", PLATE_CLIP);
  const rowsEl = q("[data-rows]");
  rowsEl.classList.toggle("tl-rows--beside", Boolean(PROFILE.timeline.copyBeside));
  rowsEl.classList.toggle("tl-rows--rect", PROFILE.timeline.frame === "rect");
  // A plate shows a silent loop (its image is the poster), an image, or a typeset plate.
  const media = (e) => {
    const fit = `style="object-position:${e.position || "50% 50%"}"`;
    if (e.video && !REDUCED) return `<div class="tl-slot"><video src="${asset(e.video)}" poster="${asset(e.image)}" width="1420" height="1016" muted loop playsinline disableremoteplayback x-webkit-airplay="deny" preload="none" aria-label="${e.alt}" ${fit}></video></div>`;
    if (e.image) return `<div class="tl-slot"><img src="${asset(e.image)}" width="1420" height="1016" alt="${e.alt}" ${fit}></div>`;
    return `<div class="tl-type" role="img" aria-label="${e.alt}"><span>${e.plate}</span>${e.plateSub ? `<small>${e.plateSub}</small>` : ""}</div>`;
  };
  const link = (e) => (e.links || (e.link ? [e.link] : [])).map((l) => ` <a class="tl-link" href="${l.href}" target="_blank" rel="noopener">${l.label}<svg class="arrow" viewBox="0 0 13.7071 10.7071" fill="none" aria-hidden="true"><path d="M0 5.35H13M8 10.35L13 5.35L8 0.35" stroke="currentColor"/></svg></a>`).join("");
  const rect = PROFILE.timeline.frame === "rect";
  rowsEl.innerHTML = ENTRIES.map((e) => `
    <div class="tl-row tl-row--${e.frame}${e.align ? ` tl-row--${e.align}` : ""}">
      <div class="tl-layer" data-par="plate">
        <div class="tl-plate">
          <div class="tl-fill">${media(e)}</div>
          ${rect ? "" : `<svg class="tl-outline" viewBox="0 0 ${PLATE_VIEW.width} ${PLATE_VIEW.height}" preserveAspectRatio="none" aria-hidden="true"><path d="${PLATE_OUTLINE}" style="fill:none;stroke:var(--timeline-outline)" vector-effect="non-scaling-stroke"/></svg>`}
        </div>
      </div>
      ${e.year ? `<div class="tl-layer tl-layer--year" data-par="plate"><p class="tl-year" data-split="letters" data-text="${e.year}"></p></div>` : ""}
      ${e.copy ? `<div class="tl-layer" data-par="copy"><p class="tl-copy" style="--cw:${px(e.width)}"><b>${e.lead}</b> ${e.copy}${link(e)}</p></div>` : ""}
    </div>`).join("");

  // Loops play only while their plate is on screen.
  const playing = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) {
      if (isIntersecting) target.play().catch(() => {});
      else target.pause();
    }
  }, { threshold: 0.2 });
  qa(".tl-slot video", rowsEl).forEach((v) => playing.observe(v));

  // The spotlight: the project at the middle of the screen keeps its colour, the others go grey
  // and their copy fades. A project under the mouse or holding keyboard focus takes the spotlight
  // while it does. Nothing greys out until the first project has reached the middle.
  const rowEls = qa(".tl-row", rowsEl);
  let inView = null;
  let pointed = null;
  const spotlight = () => {
    const lit = pointed || inView;
    rowsEl.classList.toggle("has-spot", Boolean(lit));
    for (const row of rowEls) row.classList.toggle("is-spot", row === lit);
  };
  // a thin band across the middle of the screen: the row crossing it is the one being read
  const band = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) if (isIntersecting) inView = target;
    spotlight();
  }, { rootMargin: "-45% 0px -45% 0px" });
  for (const row of rowEls) {
    band.observe(row);
    const plate = q(".tl-plate", row);
    plate.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { pointed = row; spotlight(); } });
    plate.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && pointed === row) { pointed = null; spotlight(); } });
    row.addEventListener("focusin", () => { pointed = row; spotlight(); });
    row.addEventListener("focusout", () => { if (pointed === row) { pointed = null; spotlight(); } });
  }

  qa(".tl-row", rowsEl).forEach((row, index) => {
    const entry = ENTRIES[index];
    const plateTravel = PARALLAX.plate[entry.frame];
    const layers = qa("[data-par]", row).map((el) => ({ el, travel: el.dataset.par === "copy" ? PARALLAX.copy : plateTravel }));
    // Centred on the design position: +travel at the start, -travel at the end.
    scrub(row, "top bottom", "bottom top", (p) => {
      for (const { el, travel } of layers) el.style.setProperty("--py", px(travel * (1 - 2 * p)));
    });
    const plate = q(".tl-plate", row);
    const slot = q(".tl-slot", row);
    if (slot) scrub(plate, "top bottom", "top center", (p) => slot.style.setProperty("--slot", `${(-10 + 10 * p).toFixed(3)}%`));

    const yearEl = q(".tl-year", row);
    const year = yearEl ? unitMotion(split(yearEl), 26, C.YEAR) : null;
    const settle = yearEl ? new Spring(1).on((v) => { yearEl.style.opacity = v; }) : null;
    const copyEl = q(".tl-copy", row);
    const copy = copyEl ? motion(rise(copyEl, 0.75), C.COPY) : null;
    gate(row, { mode: "once", rootMargin: "0% 0% -25% 0%" }, () => {
      year?.play(0);
      copy?.play(year ? 220 : 0);
      if (year && entry.frame === "centre") setTimeout(() => settle.to(0.4, C.YEAR_SETTLE), (year.count - 1) * 26 + 500 + 2200);
    });
  });

  const h2 = heading(q("h2", section));
  gate(q("h2", section), { mode: "forward" }, (on) => (on ? h2.play() : h2.reset()));

  // The rail: a white thread and a square marker that turns five times on its way to the last entry.
  const rail = q("[data-rail]");
  let run = null;
  let mark = null;
  let rest = 2387;
  const drawRail = () => {
    const unit = section.clientWidth / 1440 || 1;
    const viewH = rail.clientHeight / unit || 1;
    const narrow = innerWidth < 1024;
    // The thread rests on the last entry: its middle, 50 above, measured from the rail's own top.
    // each row's height in design px, measured, so any plate shape keeps the rail's resting point
    const heights = qa(".tl-row", rowsEl).map((row) => row.offsetHeight / unit);
    const restAt = 169 + heights.slice(0, -1).reduce((t, h) => t + h, 0) + heights[heights.length - 1] / 2 - 50;
    rest = narrow ? restAt - 169 : restAt;
    const size = narrow ? 20 : 9;
    rail.innerHTML = `<svg viewBox="0 0 16 ${viewH.toFixed(2)}" preserveAspectRatio="xMidYMin meet">
      <line x1="8" y1="0" x2="8" y2="98" style="stroke:var(--timeline-rail)" stroke-width="1" vector-effect="non-scaling-stroke"/>
      <line x1="8" y1="102" x2="8" y2="${rest}" style="stroke:var(--timeline-rail)" stroke-width="1" stroke-dasharray="6 6"/>
      <rect data-run x="7.5" y="0" width="1" height="0" style="fill:var(--foreground-on-dark)"/>
      <rect data-mark x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" style="fill:var(--foreground-on-dark)"/>
    </svg>`;
    run = q("[data-run]", rail);
    mark = q("[data-mark]", rail);
  };
  let lastP = 0;
  const paint = (p) => {
    lastP = p;
    if (!run) return;
    const r = p * rest;
    run.setAttribute("height", `${r}`);
    mark.setAttribute("transform", `translate(8 ${r}) rotate(${(r / rest) * 1800})`);
  };
  new ResizeObserver(() => { drawRail(); paint(lastP); }).observe(section);
  drawRail();
  scrub(rail, "top center", "bottom bottom", paint, C.TRIGGER);
}

/* ============================================================
   4 — From the paddock
   ============================================================ */
const ROUNDS = PROFILE.paddock.rounds;
const LINKS = [{ x: 416, w: 126 }, { x: 580, w: 128 }, { x: 743, w: 136 }, { x: 914, w: 124 }];
const STAT_ROWS = PROFILE.paddock.stats;

function paddock() {
  const section = q("[data-paddock]");
  const U = (n) => `calc(var(--U) * ${n})`;

  // The portrait drifts up only, 48 design px over the crossing.
  const fig = q("[data-paddock-fig]");
  scrub(section, "top bottom", "bottom top", (p) => fig.style.setProperty("--py", `${(-3.3333 * p).toFixed(4)}cqw`));

  const h2el = q("h2", section);
  const h2 = heading(h2el);
  gate(h2el, { mode: "forward" }, (on) => (on ? h2.play() : h2.reset()));
  const report = unitMotion(split(q(".paddock__report"), "0.22em"), 30, C.COPY_WORDS);
  const cta = motion(rise(q("[data-paddock-cta]"), 0.75), C.REVEAL);
  gate(q(".paddock__intro"), { mode: "forward" }, (on) => {
    if (on) { report.play(2 * 130 + 90); cta.play(2 * 130 + 260); }
    else { report.reset(); cta.reset(); }
  });

  // The two right-hand panels, framed in black brackets.
  const panel = q("[data-ppanel]");
  const FRAME_RIGHT = "calc(100% - 2.2222cqw)";
  const FRAME_LEFT = `calc(100% - 2.2222cqw - ${U(193)} - ${U(25)})`;
  panel.innerHTML = `
    <div class="bkset" data-meet-frame>${brackets({ left: `var(--meet-frame-left, ${FRAME_LEFT})`, right: `var(--meet-frame-right, ${FRAME_RIGHT})`, top: `var(--meet-frame-top, ${U(32)})`, bottom: `var(--meet-frame-bottom, ${U(105)})`, size: U(10) })}</div>
    <div class="meet" data-meet><b>${PROFILE.paddock.meet[0]}</b>${PROFILE.paddock.meet.slice(1).map((m) => `<span>${m}</span>`).join("")}</div>
    <div class="bkset" data-stats-frame>${brackets({ left: `var(--stats-frame-left, ${FRAME_LEFT})`, right: `var(--stats-frame-right, ${FRAME_RIGHT})`, top: `calc(${U(137)} + var(--stats-drop, 0px) + var(--stats-frame-drop, 0px))`, bottom: `calc(${U(535)} + var(--stats-drop, 0px))`, size: U(10), stretch: "var(--stats-stretch, 0px)" })}</div>
    <div class="pstats">${STAT_ROWS.map((r, i) => `${i ? '<div class="prule"></div>' : ""}<div class="prow"><img src="${asset(r.icon)}" alt=""><span><small>${r.label}</small><strong data-split="letters" data-text="${r.value}"></strong></span></div>`).join("")}</div>`;
  const meetFrame = motion(fade(q("[data-meet-frame]", panel)), C.REVEAL);
  const meet = motion(rise(q("[data-meet]", panel), 0.75), C.REVEAL);
  const statsFrame = motion(fade(q("[data-stats-frame]", panel)), C.REVEAL);
  const rules = qa(".prule", panel).map((el) => motion((p) => { el.style.transform = `scaleX(${p})`; }, C.ROW));
  const rows = qa(".prow", panel).map((el) => ({ row: motion(rise(el, 0.75), C.ROW), figure: unitMotion(split(q("strong", el)), 24, C.FIGURE) }));
  gate(section, { mode: "forward", rootMargin: "0% 0% -20% 0%" }, (on) => {
    if (on) {
      meetFrame.play(320);
      meet.play(410);
      statsFrame.play(460);
      rows.forEach((r, i) => {
        const at = 460 + i * 90;
        if (i) rules[i - 1].play(at);
        r.row.play(at + 40);
        r.figure.play(at + 120);
      });
    } else {
      [meetFrame, meet, statsFrame, ...rules].forEach((m) => m.reset());
      rows.forEach((r) => { r.row.reset(); r.figure.reset(); });
    }
  });

  // The calendar strip.
  const cal = q("[data-cal]");
  const spread = (x) => `calc(50% + ${px(x - 720)} * var(--cal-spread, 1))`;
  const live = ROUNDS.findIndex((r) => r.mark === "live");
  const marker = (r) => r.mark === "live"
    ? `<svg viewBox="0 0 11 11" aria-hidden="true"><circle data-pulse cx="5.5" cy="5.5" r="5.5" style="fill:none;stroke:var(--accent)" vector-effect="non-scaling-stroke" opacity="0"/><circle cx="5.5" cy="5.5" r="5.5" style="fill:var(--accent)"/></svg><span class="sr-only">live</span>`
    : r.mark === "ring"
      ? `<svg viewBox="0 0 11 11" aria-hidden="true"><circle cx="5.5" cy="5.5" r="5" style="fill:none;stroke:var(--foreground-on-dark)" vector-effect="non-scaling-stroke"/></svg>`
      : `<b>${r.mark}</b>`;
  cal.innerHTML = `
    ${LINKS.map((l) => `<span class="cal__link" style="left:${spread(l.x)};width:calc(${px(l.w)} * var(--cal-spread, 1))"></span>`).join("")}
    ${ROUNDS.map((r, i) => `<div class="cal__card${i === live ? " cal__card--live" : ""}${i < 2 ? " cal__card--early" : ""}" style="left:calc(${spread(r.x + r.w / 2)} - ${px(r.w / 2)});width:var(--cal-card-w, ${px(r.w)})">
        <span class="cal__round">${r.round}</span><span class="cal__name">${r.name}</span><span class="cal__date">${r.date}</span></div>`).join("")}
    ${ROUNDS.map((r) => `<span class="cal__mark" style="left:${spread(r.x + r.w / 2)}">${marker(r)}</span>`).join("")}
    <div class="cal__live" data-live>${brackets({ left: spread(ROUNDS[live].x - 6), right: spread(ROUNDS[live].x + ROUNDS[live].w + 6), top: `calc(${px(32)} + var(--bracket-drop, 0px))`, bottom: `calc(${px(113)} + var(--bracket-drop, 0px) + var(--bracket-stretch, 0px))`, size: px(10) })}</div>`;
  const links = qa(".cal__link", cal);
  const cards = qa(".cal__card", cal);
  const marks = qa(".cal__mark", cal);
  const pulse = q("[data-pulse]", cal);
  cards[live].addEventListener("pointerenter", () => cal.classList.add("cal--open"));
  cards[live].addEventListener("pointerleave", () => cal.classList.remove("cal--open"));
  cards[live].style.pointerEvents = "auto";

  const linkIn = links.map((el) => motion((p) => { el.style.transform = `scaleX(${p})`; }, C.ROW));
  const cardIn = cards.map((el) => motion(rise(el, 0.5), C.ROW));
  const nameIn = cards.map((el) => {
    const n = q(".cal__name", el);
    return motion((p) => { n.style.opacity = p; n.style.transform = `translateY(${(1 - p) * 0.3}em)`; }, C.NAME);
  });
  const markIn = marks.map((el) => motion((p) => { el.style.opacity = p; }, C.ROW));
  const liveIn = motion(fade(q("[data-live]", cal)), C.ROW);
  gate(cal, { mode: "once", rootMargin: "0% 0% -20% 0%" }, () => {
    linkIn.forEach((m, i) => m.play(560 + i * 90));
    cardIn.forEach((m, i) => m.play(560 + i * 90));
    nameIn.forEach((m, i) => m.play(560 + i * 90 + 110));
    markIn.forEach((m, i) => m.play(560 + i * 90 + 60));
    liveIn.play(560 + 5 * 90);
  });

  // The connectors crawl toward the live round; the live marker pulses.
  let clock = 0;
  let prev = 0;
  const dashPeriod = 11.45 / 14.4; // px(11.45) in cqw
  inViewLoop(cal, 0, (time) => {
    const dt = prev ? Math.min(100, time - prev) : 0;
    prev = time;
    if (REDUCED) return;
    clock += dt;
    const c = (clock % 5200) / 5200;
    links.forEach((el, i) => {
      const dir = i < live ? 1 : -1;
      el.style.backgroundPositionX = `${(dir * c * dashPeriod).toFixed(4)}cqw`;
    });
    const v = easeOutQuad((clock % 3200) / 3200);
    pulse.setAttribute("r", `${5.5 + v * 5.5 * 3.4}`);
    pulse.setAttribute("opacity", `${0.5 * (1 - v) ** 2}`);
  });
  setInterval(() => { prev = 0; }, 1000);
}

/* ============================================================
   5 — Keep pushing forward
   ============================================================ */
function footer() {
  const section = q("[data-foot]");
  // Rides back into place as the page bottoms out: the resting frame is exact.
  const fig = q("[data-foot-fig]");
  if (fig) scrub(section, "top bottom", "bottom bottom", (p) => fig.style.setProperty("--py", px(60 * (1 - p))));

  const logo = motion(fade(q("[data-foot-logo]")), C.REVEAL);
  const h2 = heading(q("h2", section));
  const nav = qa(".foot__nav [data-split]").map((el) => unitMotion(split(el, "0.2em"), 22, C.ROW));
  const row = qa("[data-foot-row]", section).map((el) => motion(rise(el, 0.75), C.REVEAL));
  gate(section, { mode: "forward", rootMargin: "0% 0% -20% 0%" }, (on) => {
    if (on) {
      logo.play(120);
      h2.play();
      nav.forEach((n, i) => n.play(260 + i * 80));
      row.forEach((r, i) => r.play(640 + i * 80));
    } else {
      logo.reset(); h2.reset();
      nav.forEach((n) => n.reset());
      row.forEach((r) => r.reset());
    }
  });
}

/* ============================================================
   The pitch — a local deck the hero trailer opens over the page
   ============================================================ */
function deckPopup() {
  const link = q("[data-deck]");
  const dialog = q("[data-deck-dialog]");
  if (!link || !dialog || typeof dialog.showModal !== "function") return;
  const frame = q("iframe", dialog);
  const close = () => dialog.open && dialog.close();
  link.addEventListener("click", (e) => {
    e.preventDefault();
    // loaded on first open only, then kept, so a second open lands where the visitor left off
    if (!frame.src) frame.src = `${link.getAttribute("href")}?embed`;
    dialog.showModal();
    lenis?.stop();
    frame.addEventListener("load", () => frame.contentWindow?.focus(), { once: true });
    frame.contentWindow?.focus();
  });
  dialog.addEventListener("close", () => { lenis?.start(); link.focus(); });
  // "go back" and Escape inside the deck
  addEventListener("message", (e) => { if (e.source === frame.contentWindow && e.data?.type === "pitch:close") close(); });
}

/* ============================================================
   Get in touch — a pop-up with the email and the profile links.
   Every contact action on the page opens it (the mailto links and
   the links to #contact), since a mailto does nothing on a phone
   with no mail app set up.
   ============================================================ */
function reachPopup() {
  const dialog = q("[data-reach]");
  if (!dialog || typeof dialog.showModal !== "function") return;
  const value = q("[data-reach-email]", dialog);
  const copy = q("[data-reach-copy]", dialog);
  const copyLabel = copy.textContent;
  let opener = null;
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="mailto:"], a[href="#contact"]');
    if (!a || dialog.contains(a)) return;
    e.preventDefault();
    opener = a;
    // a frame later, so a menu sheet the link sat in has closed (and restarted the scroll) first
    requestAnimationFrame(() => {
      if (dialog.open) return;
      dialog.showModal();
      lenis?.stop();
    });
  }, true);
  // a tap on the dimmed page around the box closes it, as do the close button and Escape
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  q("[data-reach-close]", dialog).addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    lenis?.start();
    copy.textContent = copyLabel;
    if (opener?.isConnected) opener.focus();
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(value.textContent.trim());
      copy.textContent = "copied";
    } catch {
      // no clipboard access: select the address so it can be copied by hand
      const range = document.createRange();
      range.selectNodeContents(value);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      copy.textContent = "selected";
    }
  });
}

/* ============================================================
   Boot
   ============================================================ */
qa("[data-dissolve]").forEach(dissolve);
qa("[data-contours]").forEach(contours);
menuSheet();
deckPopup();
reachPopup();
const entrance = heroEntrance();
let sceneHandle = null;
const ready = veil(() => {
  entrance();
  sceneHandle?.beginRise();
});
sceneHandle = heroScene(ready);
if (PROFILE.season) season();
if (PROFILE.track) track();
if (PROFILE.timeline) timeline();
paddock();
footer();
