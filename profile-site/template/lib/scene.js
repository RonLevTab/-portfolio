const CAP_60 = 1e3 / 60 - 2;
const isEnergySaver = () => {
  const nav = navigator;
  return Boolean(nav.connection?.saveData) || (nav.deviceMemory ?? 8) <= 2;
};
const getSceneTier = () => {
  const coarse = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  const width = window.innerWidth;
  const name = width < 768 || coarse && width < 1024 ? "mobile" : coarse || width < 1280 ? "tablet" : "desktop";
  const mobile = name === "mobile";
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;
  const saver = isEnergySaver();
  return {
    name,
    mobile,
    coarsePointer: coarse,
    reducedMotion,
    // 1 → 1.25 → 1.5. Held at 1 on a phone rather than the skill's 0.85: this
    // scene draws hairline backdrop contours, and sub-1.0 aliases them
    // visibly (§6's hard-edged-geometry exception). Not above 1.5 anywhere —
    // a 3× phone at its native ratio would draw nine times the fragments of
    // this for no difference a reader can see.
    maxDpr: mobile ? 1 : name === "tablet" ? 1.25 : 1.5,
    // Touch tiers cap at 60, desktop runs every tick. This was 1000/30 on a
    // phone (26fps as the ticker measures it) and 1000/45 on a tablet, on the
    // skill's argument that a slowly evolving field cannot show a halved
    // frame rate — but nothing in this scene evolves slowly. The idle sweep
    // is a 0.45s stroke, the entrance is a burn, and the helmet tilts with
    // the pointer; at 26fps every one of them stepped, and it was reported
    // as lag from a device emulator on a desktop GPU, where fill cannot have
    // been the cost. The frame is paid for elsewhere: the backdrop's reveal
    // loop no longer runs where it is invisible, and the wireframe is off.
    frameInterval: name === "desktop" ? 0 : CAP_60,
    pointerEnabled: !coarse && !reducedMotion,
    antialias: name === "desktop",
    trailSamples: mobile ? 28 : name === "tablet" ? 44 : 72,
    outline: !mobile,
    reveal: !mobile,
    freeze: reducedMotion || mobile && saver
  };
};
const ASSETS = ASSET_BASE_URL + "/hero/scene";
const readToken = (token) => {
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${token})`;
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
};
const HEAD_HEIGHT = 5.4;
const DEG = Math.PI / 180;
const swing = (v, ampDeg, curve) => {
  const amp = ampDeg * DEG;
  if (curve < 1e-3) return amp * v;
  return amp * Math.tanh(curve * v) / Math.tanh(curve);
};
const HELMET_WORN_OFFSET = new Vector3(0, -0.56, 0.35);
const HEAD_EXTEND = 0.14;
const STATIC_POSE = { x: 0.3, y: 0.1 };
const CAMERA_FOV = 35;
const CAMERA_Y = 0.1;
const visibleWorldHeight = (cameraZ) => 2 * cameraZ * Math.tan(CAMERA_FOV * Math.PI / 360);
const fitSubjectToBox = (params, box, canvasHeight) => {
  if (canvasHeight <= 0 || box.height <= 0) {
    return { subjectScale: params.subjectScale, subjectY: params.subjectY };
  }
  const ratio = box.height / canvasHeight;
  const world = visibleWorldHeight(params.cameraZ);
  const centreShift = canvasHeight / 2 - (box.top + box.height / 2);
  return {
    subjectScale: params.subjectScale * ratio,
    subjectY: CAMERA_Y + (params.subjectY - CAMERA_Y) * ratio + centreShift * world / canvasHeight
  };
};
const OUTLINE_MAX_WAVES = 8;
const BACKDROP_Z = -3;
const REFERENCE_ASPECT = 1.778;
const PORT_WIDTH = 1440;
const MIN_FIT = 0.9;
const NARROW_STEP = 0.25;
const STEP_UNDER = 1280;
const AUTO_SWEEP_PATH = [
  { x: -0.85, y: -0.62 },
  { x: 0.78, y: -0.2 },
  { x: -0.7, y: 0.2 },
  { x: 0.82, y: 0.6 }
];
const revealTrailFunction = (name, trail, boundsMin, boundsMax, pace, warp, length, radius, samples) => (
  /* glsl */
  `
  float ${name}(vec2 ndc) {
    // Cheapest rejection first. Below the gate this trail contributes nothing
    // at all, so skipping here removes the entire loop for whichever trail is
    // resting \u2014 which, for the cursor, is most of the time.
    float gate = smoothstep(uGateStart, uGateStart + uGateWidth, ${pace});
    if (gate <= 0.0) return 0.0;

    // Then reject anything outside this trail's bounding box. The backdrop is
    // full-screen, so without this the mask would run its loop over every
    // pixel of the frame; a trail only ever covers a small part of it. The
    // bounds already carry the brush radius and the warp's reach as margin.
    vec2 bounded = vec2(ndc.x * uAspect, ndc.y);
    if (any(lessThan(bounded, ${boundsMin})) || any(greaterThan(bounded, ${boundsMax}))) {
      return 0.0;
    }

    // Displace the point being measured, not the result. Warping the sample
    // position bends the whole shape \u2014 so a parked cursor still shows a blob
    // that kneads itself rather than a perfect disc \u2014 whereas nudging the
    // final value only shifts the threshold and leaves the silhouette round.
    //
    // Branched, because the two texture fetches are the expensive part and a
    // trail with no warp should not pay for them at all.
    vec2 point = bounded;
    if (${warp} > 0.001) {
      vec2 noiseUv = ndc * 0.5 + 0.5;
      float nx = texture2D(uNoiseTex, noiseUv * uWarpScale + vec2(uTime * 0.07, uTime * 0.05)).r;
      float ny = texture2D(uNoiseTex, noiseUv * uWarpScale * 1.4 - vec2(uTime * 0.06, uTime * 0.09)).r;
      point += (vec2(nx, ny) - 0.5) * ${warp} * 0.22;
    }

    // Speed drives the shape: barely moving gives a small tight blob, a fast
    // sweep widens the brush and flattens the age falloff so the whole path
    // stays above threshold as one long trail.
    float radius = ${radius} * mix(uIdleScale, 1.0, ${pace});
    float taper = uTaper * mix(uTaperIdle, uTaperFast, ${pace});

    // Sweep a capsule along every link of the recent path and keep the
    // strongest. Linking successive samples \u2014 rather than stamping a dot per
    // sample \u2014 is what keeps the stroke unbroken when the point being tracked
    // outruns the frame rate.
    float span = max(${length} * float(${samples} - 1), 1.0);
    float ceiling = uThreshold + uEdge;
    float trail = 0.0;
    for (int i = 0; i < ${samples} - 1; i++) {
      // Links past this trail's length contribute nothing, so stop rather than
      // multiplying by zero \u2014 this is what keeps a long history affordable.
      if (float(i) >= span) break;
      float weight = pow(1.0 - float(i) / span, taper);

      // Two exact early exits. Neither changes a pixel; both cut the common
      // case hard, which matters because this loop now runs twice per
      // fragment over a full-screen plane.
      //
      // 1. A link's contribution is weight * smoothstep(...), and smoothstep
      //    tops out at 1 \u2014 so weight is its ceiling. weight decreases
      //    monotonically with age, so once it drops to what we already have,
      //    no remaining link can beat it. This fires almost immediately in
      //    the solid core of a stroke.
      if (weight <= trail) break;

      vec2 a = vec2(${trail}[i].x * uAspect, ${trail}[i].y);
      vec2 b = vec2(${trail}[i + 1].x * uAspect, ${trail}[i + 1].y);
      float r = radius * weight;
      trail = max(trail, weight * smoothstep(r, r * 0.35, revealSegment(point, a, b)));

      // 2. Past the upper threshold edge the final smoothstep saturates, so
      //    a larger trail value is indistinguishable from this one.
      if (trail >= ceiling) break;
    }

    return smoothstep(uThreshold - uEdge, uThreshold + uEdge, trail) * gate;
  }
`
);
const buildRevealDeclarations = (samples) => (
  /* glsl */
  `
  uniform vec2 uTrail[${samples}];
  uniform vec2 uTrailMin;
  uniform vec2 uTrailMax;
  uniform float uPace;
  uniform vec2 uSweep[${samples}];
  uniform vec2 uSweepMin;
  uniform vec2 uSweepMax;
  uniform float uSweepPace;
  uniform float uSweepWarp;
  uniform float uSweepLength;
  uniform float uSweepRadius;
  uniform float uAspect;
  uniform float uRadius;
  uniform float uIdleScale;
  uniform float uTaper;
  uniform float uTaperIdle;
  uniform float uTaperFast;
  uniform float uLength;
  uniform float uGateStart;
  uniform float uGateWidth;
  uniform float uWarpScale;
  uniform float uTime;
  uniform float uEdge;
  uniform float uThreshold;
  uniform float uWarp;
  uniform float uRevealMix;
  uniform sampler2D uNoiseTex;

  /** Distance from p to the segment a-b \u2014 one link of a trail. */
  float revealSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
  }

  ${revealTrailFunction("revealCursorTrail", "uTrail", "uTrailMin", "uTrailMax", "uPace", "uWarp", "uLength", "uRadius", samples)}
  ${revealTrailFunction("revealSweepTrail", "uSweep", "uSweepMin", "uSweepMax", "uSweepPace", "uSweepWarp", "uSweepLength", "uSweepRadius", samples)}

  float revealTrail(vec2 ndc) {
    // Short-circuit rather than max(): where the cursor already reveals fully
    // the sweep cannot add anything, so its whole loop is skipped. Exactly the
    // region where both trails overlap \u2014 which is the case that was costing.
    float cursor = revealCursorTrail(ndc);
    if (cursor >= 1.0) return 1.0;
    return max(cursor, revealSweepTrail(ndc));
  }
`
);
const DEFAULT_PARAMS = {
  cameraZ: 6.5,
  subjectScale: 1.15,
  // The photograph is not symmetric: the head sits ~43px left of the 2048px
  // texture's centre while the shoulders sit ~14px right of it, so the figure
  // reads as leaning left. 0.09 world units (~19px at an 800px-tall canvas)
  // puts the head back on the axis.
  subjectX: 0,
  subjectY: 0.42,
  subjectParallax: 0.02,
  riseDistance: 200,
  riseDuration: 2,
  headScale: 0.8,
  headY: 0.58,
  headParallax: 5e-3,
  headRelight: 0.32,
  helmetScale: 0.69,
  helmetX: -0.08,
  helmetY: 0.45,
  helmetZ: 0,
  helmetFollow: 0.01,
  // The owner's pass on the degree sliders (2026-09-08, second tune of the
  // day): a small, **linear** turn on both axes, and the pitch now goes *with*
  // the cursor — positive looks down as the cursor goes down. Before it, the
  // shipped tilt was −8.6° at curve 6.67 (the old `−1 × 0.15 rad` restated),
  // steep through the middle and held at the ends; that read as too much
  // helmet, and once the angle was a number on a slider the owner took it to
  // a fraction. About 6px of crown travel across a full sweep at 1440×900 —
  // under the whole composition's own `subjectParallax`, which is the point:
  // the helmet is worn, it is not looking around.
  helmetAmpX: 2.5,
  helmetCurveX: 0,
  helmetAmpY: 2.1,
  helmetCurveY: 0,
  helmetBrightness: 1,
  trailRadius: 0.46,
  trailIdleScale: 0.28,
  trailTaper: 1.9,
  trailTaperIdle: 1.6,
  trailTaperFast: 1.25,
  trailLength: 0.64,
  revealThreshold: 0.08,
  revealEdge: 5e-3,
  revealWarp: 1.29,
  revealWarpScale: 2.9,
  revealSpeed: 1.25,
  pointerLerp: 0.17,
  pacePeak: 0.029,
  paceAttack: 0.09,
  paceRelease: 0.205,
  paceThreshold: 0.06,
  paceRamp: 0.15,
  outlinePeriod: 3.1,
  sweepWarp: 0.86,
  sweepLength: 0.67,
  sweepRadius: 0.33,
  outlineStagger: 1.2,
  outlineOpacity: 0.09,
  outlineWidth: 0.15,
  outlineBase: 0,
  outlineLightness: 0.64,
  bgLineScale: 3.8,
  // 1 slices the noise field into a single band, so the backdrop draws one
  // sparse iso-line rather than a dense contour map.
  bgLineCount: 2.5,
  bgLineThickness: 1.4,
  bgLineOpacity: 0.85,
  bgWaveAmount: 0.37,
  bgWaveSpeed: 1.66,
  // Linear, so the sRGB encode lands this near mid grey — close to the lit
  // helmet's on-screen value, which is what makes the two halves read as one.
  bgRevealLightness: 0.62,
  bgRevealLightnessAlt: 0.44,
  bgRevealOpacity: 1,
  introDuration: 4,
  burnStart: 0.14,
  burnSoftness: 0.02,
  burnGlow: 4,
  // **Off.** The idle sweep is a second, synthetic cursor that runs on its own
  // cycle whether or not anyone is pointing at the scene, so the helmet kept
  // revealing itself with the mouse nowhere near it. The reveal is a hover
  // effect and nothing else. The slider still brings it back — 0.76 was the
  // tuned extent, if it is ever wanted.
  autoSweepAmount: 0,
  autoSweepPeriod: 5,
  autoSweepStroke: 0.45,
  autoSweepHold: 0
};
const outlineVertex = (
  /* glsl */
  `
  varying float vHeight;
  uniform float uMinY;
  uniform float uRangeY;
  void main() {
    vHeight = (position.y - uMinY) / max(uRangeY, 0.0001);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
);
const outlineFragment = (
  /* glsl */
  `
  varying float vHeight;
  uniform float uTime;
  uniform float uPeriod;
  uniform float uStagger;
  uniform float uOpacity;
  uniform float uBase;
  uniform float uWidth;
  uniform float uLightness;
  uniform float uRevealMix;
  uniform vec3 uColor;

  void main() {
    float width = max(uWidth, 0.0001);
    float period = max(uPeriod, 0.0001);
    float stagger = max(uStagger, 0.0001);

    // Enter three widths above the crown, leave three below the chin, so a
    // wave is fully faded at both ends of its travel.
    float start = 1.0 + width * 3.0;
    float travel = 1.0 + width * 6.0;

    // A wave is *spawned* every uStagger seconds and lives uPeriod seconds,
    // so several are in flight at once whenever stagger < period \u2014 that is
    // the wave train. Walking back from the most recent spawn means the loop
    // costs only as many iterations as there are live waves; set stagger >=
    // period and it collapses to the single-wave behaviour.
    float wave = 0.0;
    for (int i = 0; i < ${OUTLINE_MAX_WAVES}; i++) {
      float age = mod(uTime, stagger) + float(i) * stagger;
      if (age > period) break;
      float centre = start - (age / period) * travel;
      float d = (vHeight - centre) / width;
      // max, not sum: waves all travel the same way at the same speed so they
      // never actually meet, and summing would blow out if they ever did.
      wave = max(wave, exp(-d * d));
    }

    // Lift off the foreground token toward white, so the token stays the
    // source of the colour and this is only a tuning offset from it.
    vec3 stroke = mix(uColor, vec3(1.0), uLightness);
    gl_FragColor = vec4(stroke, (uBase + wave * uOpacity) * uRevealMix);
  }
`
);
const backdropVertex = (
  /* glsl */
  `
  varying vec4 vBackdropClip;
  void main() {
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vBackdropClip = clip;
    gl_Position = clip;
  }
`
);
const buildBackdropFragment = (samples) => (
  /* glsl */
  `
  varying vec4 vBackdropClip;
  uniform vec3 uBackground;
  uniform vec3 uLineColor;
  uniform vec3 uRevealColor;
  uniform vec3 uRevealColorAlt;
  uniform float uLineScale;
  uniform float uLineCount;
  uniform float uLineThickness;
  uniform float uLineOpacity;
  uniform float uWaveAmount;
  uniform float uWaveSpeed;
  uniform float uRevealOpacity;
  ${buildRevealDeclarations(samples)}

  /**
   * Smooth analytic field the contours are sliced from.
   *
   * Four sines at incommensurate frequencies, two of them diagonal. This
   * replaced a noise-texture lookup: the texture is low-resolution and
   * tiling, so its contours came out ragged and broken up \u2014 "messy". An
   * analytic field is continuous everywhere and infinitely magnifiable, so
   * every iso-line is one unbroken solid curve however far it is scaled.
   */
  float backdropField(vec2 p, float t) {
    float f = sin(p.x * 1.00 + t * 0.60) * 0.50;
    f += sin(p.y * 0.85 - t * 0.45) * 0.45;
    f += sin((p.x + p.y) * 0.65 + t * 0.35) * 0.35;
    f += sin((p.x - p.y) * 0.95 - t * 0.55) * 0.25;
    return f * 0.5 + 0.5;
  }

  void main() {
    vec2 ndc = vBackdropClip.xy / vBackdropClip.w;
    vec2 p = vec2(ndc.x * uAspect, ndc.y) * uLineScale;

    // Two out-of-phase displacements, one per axis: a single sine reads as a
    // flag rippling, crossing them makes the whole field roll.
    float t = uTime * uWaveSpeed;
    vec2 q = p;
    q.x += sin(p.y * 0.8 + t * 0.7) * uWaveAmount;
    q.y += cos(p.x * 0.7 - t * 0.6) * uWaveAmount;

    float scaled = backdropField(q, t) * uLineCount;

    // Derivative of the *unwrapped* field, never of fract(): fract's jump at
    // each integer makes fwidth spike there and punches holes in the stroke.
    float w = max(fwidth(scaled) * uLineThickness, 1e-5);
    float line = 1.0 - smoothstep(0.0, w, abs(fract(scaled) - 0.5));

    vec3 color = mix(uBackground, uLineColor, line * uLineOpacity * uRevealMix);

    // The lines sit halfway between integers, so flooring the half-offset
    // field numbers the bands they enclose. Alternating two greys by that
    // band's parity makes the reveal read as the lines dividing it, rather
    // than as a flat shape laid over the top of them.
    float parity = mod(floor(scaled + 0.5), 2.0);
    vec3 revealShade = mix(uRevealColor, uRevealColorAlt, parity);

    // Skipped outright where the grey reveal is switched off \u2014 which is every
    // touch width (see applyFit's bgRevealOpacity). A uniform branch is
    // coherent across the whole draw, so it costs nothing; without it the
    // sweep's loop ran over every fragment of a full-screen plane on a phone
    // only to be multiplied by zero. On a 390\xD7844 screen that was ~6M
    // segment distances per frame for no pixel.
    if (uRevealOpacity > 0.001) {
      color = mix(
        color,
        revealShade,
        revealTrail(ndc) * uRevealMix * uRevealOpacity
      );
    }

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`
);
const headVertex = (
  /* glsl */
  `
  uniform float uExtend;
  varying vec2 vUv;
  void main() {
    // Top edge stays pinned to v = 1; the plane's extra height at the bottom
    // runs v negative, which the texture's clamp-to-edge turns into a repeat
    // of the last row. See HEAD_EXTEND.
    vUv = vec2(uv.x, 1.0 - (1.0 - uv.y) * (1.0 + uExtend));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
);
const headFragment = (
  /* glsl */
  `
  uniform sampler2D uDiffuse;
  uniform sampler2D uDepth;
  uniform sampler2D uAlpha;
  uniform sampler2D uNormal;
  uniform vec2 uParallax;
  uniform float uReveal;
  uniform float uDepthScale;
  uniform float uRelight;
  varying vec2 vUv;
  void main() {
    float depth = texture2D(uDepth, vUv).r;
    vec2 offset = uParallax * (depth - 0.5) * uDepthScale;
    vec2 uv = vUv + offset;
    vec4 color = texture2D(uDiffuse, uv);
    float alpha = texture2D(uAlpha, uv).r;

    vec3 normal = normalize(texture2D(uNormal, uv).rgb * 2.0 - 1.0);
    vec3 lightDir = normalize(vec3(uParallax * 1.6, 1.0));
    // Signed around the flat-normal response so the relight brightens the
    // slopes facing the cursor and shades the ones turning away, instead of
    // washing the whole portrait lighter.
    float lambert = max(dot(normal, lightDir), 0.0) - 0.72;
    vec3 lit = color.rgb * (1.0 + lambert * uRelight);

    gl_FragColor = vec4(clamp(lit, 0.0, 1.0), alpha * uReveal);

    // uDiffuse is an sRGB texture, so the sampler hands back linear values.
    // Without this encode the portrait is written to an sRGB framebuffer
    // still linear and reads several stops too dark \u2014 three only injects the
    // chunk automatically for its built-in materials, not a ShaderMaterial.
    #include <colorspace_fragment>
  }
`
);
class HeroScene {
  renderer;
  scene = new Scene();
  camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 50);
  headMaterial = null;
  headMesh = null;
  shellMaterial = null;
  /** The shell's own maps, unpacked from the GLB — prewarmed like the rest. */
  helmetTextures = [];
  revealUniforms = null;
  outlineMaterial = null;
  /** The wireframe itself — kept so `retune()` can show or hide it per tier. */
  outlineMesh = null;
  /** How many samples each trail keeps — from the tier. */
  samples;
  /** Pointer history in NDC, newest first — the reveal mask's input. */
  trail;
  /** Placement and scale of the worn helmet — no rotation of its own. */
  helmetGroup = new Group();
  /**
   * The helmet's own centre, and the node the cursor tilt turns.
   *
   * This exists because rotating `helmetGroup` does not turn the helmet, it
   * *orbits* it: the mesh sits `HELMET_WORN_OFFSET` away from that group's
   * origin, ~0.66 units, so a tilt swung the helmet through an arc of that
   * radius and dragged it along z. Under a perspective camera a z-swing is an
   * apparent size change, so the helmet lunged toward the viewer and grew on
   * one side of centre and receded on the other — the same `rot x` magnitude
   * reading far stronger negative than positive. Carrying the offset here and
   * turning this node instead makes the rotation a rotation.
   */
  helmetPivot = new Group();
  /** Head plane + helmet, so the pair scales and moves as one composition. */
  subjectGroup = new Group();
  backdropMesh = null;
  backdropMaterial = null;
  params = { ...DEFAULT_PARAMS };
  pointer = { x: 0, y: 0 };
  smoothed = { x: 0, y: 0 };
  lastSmoothed = { x: 0, y: 0 };
  /**
   * Whether a real cursor position has ever been seen. Until one has, the
   * three above hold (0, 0) — the centre of the window, where the cursor
   * almost certainly is not. See `setPointer`.
   */
  pointerSeen = false;
  /**
   * The tilt's own follower, one filter downstream of `smoothed`.
   *
   * A single lerp is at its fastest the instant its target moves and decays
   * from there, so the helmet left every gesture at full speed and coasted in
   * — a lurch, whatever the amplitude. Running the tilt through a second
   * filter makes its velocity start at zero and ramp, which is the difference
   * between a snap and a lean. Costs about 0.2s of extra settle, which is what
   * a helmet with weight should cost.
   *
   * Both are the **angle itself**, in radians, not the pointer input that
   * produced it — `swing` runs upstream of the filter, so the filter smooths
   * what is drawn.
   */
  tilt = 0;
  /**
   * The yaw's, the same one filter downstream. It went without while its gain
   * was under a degree at the edge — nothing to lurch with — but the amplitude
   * is a slider now, and a yaw raised to match the pitch needs the same weight.
   */
  yaw = 0;
  /** Eased 0–1 pointer speed feeding the reveal's blob-to-trail response. */
  pace = 0;
  /** Seconds-since-start at which the scene finished prewarming. */
  readyAt = null;
  /** Entrance progress 0–1 — helmet whole, then burned away. */
  intro = 0;
  /** Canvas height in CSS pixels, for pixel-denominated distances. */
  viewportHeight = 1;
  viewportWidth = 1;
  /** Set when the loader hands over; the rise is clocked from there. */
  riseStarted = false;
  riseAt = null;
  /**
   * The idle sweep's own pointer, history and pace — a complete second copy
   * of the cursor's state. It runs unconditionally and in parallel with the
   * real cursor rather than taking it over, so both reveals can be open at
   * once and simply overlap.
   */
  sweepPointer = {
    x: AUTO_SWEEP_PATH[0].x,
    y: AUTO_SWEEP_PATH[0].y
  };
  sweepSmoothed = { ...this.sweepPointer };
  sweepLast = { ...this.sweepPointer };
  sweepPace = 0;
  /** Previous frame's position within the sweep period, to detect the wrap. */
  sweepCycle = 0;
  sweepTrail;
  aspect = 1;
  reveal = 0;
  settled = false;
  disposed = false;
  startTime = null;
  /**
   * The live tier. Replaced by `retune()` when the container's width or the
   * pointer class changes; what is baked into the context or the shaders
   * (`antialias`, `trailSamples`) is carried over from the tier the scene was
   * built under, so those two fields always describe what is actually drawn.
   */
  _tier;
  get tier() {
    return this._tier;
  }
  /** Flips to true once every async asset is in the scene and prewarmed. */
  ready = false;
  onReady = null;
  onError = null;
  constructor(canvas) {
    this._tier = getSceneTier();
    this.samples = this._tier.trailSamples;
    this.trail = Array.from(
      { length: this.samples },
      () => new Vector2(STATIC_POSE.x, -STATIC_POSE.y)
    );
    this.sweepTrail = Array.from(
      { length: this.samples },
      () => new Vector2(AUTO_SWEEP_PATH[0].x, -AUTO_SWEEP_PATH[0].y)
    );
    this.renderer = new WebGLRenderer({
      canvas,
      // Opaque canvas — cheaper compositing than alpha; the clear colour is
      // read from the page so the brand token stays the single source.
      alpha: false,
      antialias: this._tier.antialias,
      stencil: false,
      powerPreference: this._tier.mobile ? "default" : "high-performance"
    });
    this.renderer.setClearColor(
      new Color(getComputedStyle(document.body).backgroundColor)
    );
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, this._tier.maxDpr)
    );
    this.renderer.toneMapping = ACESFilmicToneMapping;
    if (!this._tier.pointerEnabled) this.parkPointer();
    this.camera.position.set(0, CAMERA_Y, 6.5);
    this.helmetGroup.add(this.helmetPivot);
    this.subjectGroup.add(this.helmetGroup);
    this.scene.add(this.subjectGroup);
    this.load().catch((error) => this.onError?.(error));
  }
  /**
   * Re-reads the device tier and applies everything that can change without
   * a rebuild: the pixel-ratio cap, the frame budget, whether the wireframe
   * draws, whether the pointer is parked, and whether a frozen scene resumes.
   * Returns the tier so the React wrapper can follow it — the frame budget
   * into the ticker, the pointer flag into its listener.
   *
   * Called when the container's width changes or the pointer class flips. A
   * desktop window dragged across a breakpoint genuinely changes tier, and
   * so does a device emulator switched off: until 2026-09-08 the second case
   * was never handled, because touch-class devices were excluded from the
   * resize path wholesale, so a page opened under emulation and returned to
   * a desktop viewport kept a phone's canvas size, budget and parked pointer
   * for the rest of the session. The skill's "read the tier once" rule is
   * about a *device* not changing class mid-session, which still holds — the
   * iOS URL bar only ever changes the height, and the wrapper ignores that.
   *
   * `trailSamples` and `antialias` deliberately do **not** update: one is
   * baked into the shader source and the other into the GL context, so
   * honouring them would mean recompiling every material or rebuilding the
   * context mid-session. A window dragged from phone-width to desktop keeps
   * the shorter trail and no MSAA until reload — a slightly stubbier reveal,
   * and nothing else.
   */
  retune() {
    const fresh = getSceneTier();
    const previous = this._tier;
    const tier = {
      ...fresh,
      antialias: previous.antialias,
      trailSamples: previous.trailSamples
    };
    this._tier = tier;
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, tier.maxDpr)
    );
    if (this.outlineMesh) this.outlineMesh.visible = tier.outline;
    if (!tier.pointerEnabled) this.parkPointer();
    else if (!previous.pointerEnabled) this.pointerSeen = false;
    if (!tier.freeze) this.settled = false;
    return tier;
  }
  /**
   * Parks the cursor at `STATIC_POSE` and settles every follower on it, so a
   * scene with no pointer — touch, reduced motion, or a tier that has just
   * lost its cursor — holds the composition's fixed off-axis pose rather than
   * whatever the last real event left behind.
   */
  parkPointer() {
    this.pointer = { ...STATIC_POSE };
    this.smoothed = { ...STATIC_POSE };
    this.lastSmoothed = { ...STATIC_POSE };
    this.tilt = this.pitchFor(STATIC_POSE.y);
    this.yaw = this.yawFor(STATIC_POSE.x);
    this.pointerSeen = false;
  }
  /**
   * Starts the composition's rise into place. Called the moment the loader's
   * veil begins to fade, so the two read as one movement — the page opening
   * *onto* something already arriving, rather than a curtain lifting on a
   * static frame.
   */
  beginRise() {
    this.riseStarted = true;
  }
  setPointer(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    if (!this.pointerSeen) {
      this.pointerSeen = true;
      this.smoothed.x = x;
      this.smoothed.y = y;
      this.lastSmoothed.x = x;
      this.lastSmoothed.y = y;
      this.tilt = this.pitchFor(y);
      this.yaw = this.yawFor(x);
    }
  }
  /** The pitch the cursor's vertical position asks for, in radians. */
  pitchFor(y) {
    return swing(y, this.params.helmetAmpX, this.params.helmetCurveX);
  }
  /** The yaw its horizontal position asks for. */
  yawFor(x) {
    return swing(x, this.params.helmetAmpY, this.params.helmetCurveY);
  }
  /** Live-apply a partial set of effect parameters. */
  setParams(partial) {
    Object.assign(this.params, partial);
    this.settled = false;
  }
  resize(width, height) {
    this.renderer.setSize(width, height, false);
    this.viewportHeight = Math.max(height, 1);
    this.viewportWidth = Math.max(width, 1);
    this.aspect = width / height;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    if (this.revealUniforms) this.revealUniforms.uAspect.value = this.aspect;
  }
  update(time) {
    if (this.disposed || this.settled) return;
    if (this.startTime === null) this.startTime = time;
    const t = (time - this.startTime) / 1e3;
    const p = this.params;
    if (this._tier.freeze && this.reveal > 0.995 && this.intro >= 1) {
      this.settled = true;
    }
    const autoEnabled = p.autoSweepAmount > 0 && !this._tier.freeze && this.intro >= 1;
    if (autoEnabled) {
      const cycle = t % Math.max(p.autoSweepPeriod, 1e-3);
      if (cycle < this.sweepCycle) this.resetSweep();
      this.sweepCycle = cycle;
      const legs = AUTO_SWEEP_PATH.length - 1;
      const stroke = Math.max(p.autoSweepStroke, 0.05);
      const slot = stroke + Math.max(p.autoSweepHold, 0);
      const leg = Math.floor(cycle / slot);
      if (leg < legs) {
        const local = Math.min(1, (cycle - leg * slot) / stroke);
        const eased = 1 - (1 - local) * (1 - local);
        const from = AUTO_SWEEP_PATH[leg];
        const to = AUTO_SWEEP_PATH[leg + 1];
        this.sweepPointer.x = (from.x + (to.x - from.x) * eased) * p.autoSweepAmount;
        this.sweepPointer.y = (from.y + (to.y - from.y) * eased) * p.autoSweepAmount;
      }
    }
    this.sweepSmoothed.x += (this.sweepPointer.x - this.sweepSmoothed.x) * p.pointerLerp;
    this.sweepSmoothed.y += (this.sweepPointer.y - this.sweepSmoothed.y) * p.pointerLerp;
    const sweepStep = Math.hypot(
      this.sweepSmoothed.x - this.sweepLast.x,
      this.sweepSmoothed.y - this.sweepLast.y
    );
    const sweepTarget = autoEnabled ? Math.min(1, sweepStep / Math.max(p.pacePeak, 1e-5)) : 0;
    this.sweepPace += (sweepTarget - this.sweepPace) * (sweepTarget > this.sweepPace ? p.paceAttack : p.paceRelease);
    this.sweepLast.x = this.sweepSmoothed.x;
    this.sweepLast.y = this.sweepSmoothed.y;
    const oldestSweep = this.sweepTrail.pop();
    if (oldestSweep) {
      oldestSweep.set(this.sweepSmoothed.x, -this.sweepSmoothed.y);
      this.sweepTrail.unshift(oldestSweep);
    }
    this.smoothed.x += (this.pointer.x - this.smoothed.x) * p.pointerLerp;
    this.smoothed.y += (this.pointer.y - this.smoothed.y) * p.pointerLerp;
    if (this.ready) {
      if (this.readyAt === null) this.readyAt = t;
      this.intro = Math.min(
        1,
        (t - this.readyAt) / Math.max(p.introDuration, 1e-3)
      );
      if (this._tier.freeze) this.intro = 1;
    }
    this.camera.position.z = p.cameraZ;
    this.subjectGroup.scale.setScalar(p.subjectScale * this.narrowFit());
    this.subjectGroup.position.x = p.subjectX + // Landscape only. On a portrait screen the copy sits above the figure
    // rather than beside it, so there is nothing to step away from — and
    // stepping anyway put him off the block's centre line.
    (this.viewportWidth < STEP_UNDER && this.aspect >= 1.2 ? NARROW_STEP : 0) + this.smoothed.x * p.subjectParallax;
    this.subjectGroup.position.y = p.subjectY - this.smoothed.y * p.subjectParallax - this.riseOffset(t, p);
    if (this.headMaterial) {
      this.headMaterial.uniforms.uParallax.value.set(
        this.smoothed.x,
        -this.smoothed.y
      );
      this.headMaterial.uniforms.uReveal.value = this.reveal;
      this.headMaterial.uniforms.uDepthScale.value = p.headParallax;
      this.headMaterial.uniforms.uRelight.value = p.headRelight;
    }
    if (this.headMesh) {
      this.headMesh.scale.setScalar(p.headScale);
      this.headMesh.position.y = -0.55 + p.headY - HEAD_HEIGHT * HEAD_EXTEND * p.headScale / 2;
    }
    this.tilt += (this.pitchFor(this.smoothed.y) - this.tilt) * p.pointerLerp;
    this.yaw += (this.yawFor(this.smoothed.x) - this.yaw) * p.pointerLerp;
    this.helmetPivot.rotation.x = this.tilt;
    this.helmetPivot.rotation.y = this.yaw;
    this.helmetGroup.position.x = p.helmetX + this.smoothed.x * p.helmetFollow;
    this.helmetGroup.position.y = p.helmetY - this.smoothed.y * p.helmetFollow * 0.8;
    this.helmetGroup.position.z = p.helmetZ;
    this.helmetGroup.scale.setScalar(p.helmetScale);
    const step = Math.hypot(
      this.smoothed.x - this.lastSmoothed.x,
      this.smoothed.y - this.lastSmoothed.y
    );
    if (this._tier.pointerEnabled) {
      const target = Math.min(1, step / Math.max(p.pacePeak, 1e-5));
      this.pace += (target - this.pace) * (target > this.pace ? p.paceAttack : p.paceRelease);
    } else if (!autoEnabled && this.intro >= 1 && this._tier.reveal) {
      this.pace = 1;
    }
    this.lastSmoothed.x = this.smoothed.x;
    this.lastSmoothed.y = this.smoothed.y;
    const oldest = this.trail.pop();
    if (oldest) {
      oldest.set(this.smoothed.x, -this.smoothed.y);
      this.trail.unshift(oldest);
    }
    if (this.revealUniforms) {
      this.revealUniforms.uAspect.value = this.aspect;
      this.revealUniforms.uRadius.value = p.trailRadius;
      this.revealUniforms.uIdleScale.value = p.trailIdleScale;
      this.revealUniforms.uTaper.value = p.trailTaper;
      this.revealUniforms.uTaperIdle.value = p.trailTaperIdle;
      this.revealUniforms.uTaperFast.value = p.trailTaperFast;
      this.revealUniforms.uLength.value = p.trailLength;
      this.revealUniforms.uPace.value = this.pace;
      this.revealUniforms.uGateStart.value = p.paceThreshold;
      this.revealUniforms.uGateWidth.value = p.paceRamp;
      this.revealUniforms.uWarpScale.value = p.revealWarpScale;
      this.revealUniforms.uTime.value = t * p.revealSpeed;
      this.revealUniforms.uRevealMix.value = this.reveal;
      this.revealUniforms.uThreshold.value = p.revealThreshold;
      this.revealUniforms.uEdge.value = p.revealEdge;
      this.revealUniforms.uWarp.value = p.revealWarp;
      this.revealUniforms.uIntro.value = this.intro;
      this.revealUniforms.uBurnStart.value = p.burnStart;
      this.revealUniforms.uBurnSoft.value = p.burnSoftness;
      this.revealUniforms.uBurnGlow.value = p.burnGlow;
      this.revealUniforms.uSweepPace.value = this.sweepPace;
      this.revealUniforms.uSweepWarp.value = p.sweepWarp;
      this.revealUniforms.uSweepLength.value = p.sweepLength;
      this.revealUniforms.uSweepRadius.value = p.sweepRadius;
      this.writeTrailBounds(
        this.trail,
        p.trailLength,
        p.revealWarp,
        p.trailRadius,
        this.revealUniforms.uTrailMin.value,
        this.revealUniforms.uTrailMax.value
      );
      this.writeTrailBounds(
        this.sweepTrail,
        p.sweepLength,
        p.sweepWarp,
        p.sweepRadius,
        this.revealUniforms.uSweepMin.value,
        this.revealUniforms.uSweepMax.value
      );
    }
    if (this.backdropMesh && this.backdropMaterial) {
      const distance = this.camera.position.z - BACKDROP_Z;
      const height = 2 * distance * Math.tan(this.camera.fov * Math.PI / 360) * 1.06;
      this.backdropMesh.scale.set(height * this.aspect, height, 1);
      const bg = this.backdropMaterial.uniforms;
      bg.uLineScale.value = p.bgLineScale;
      bg.uLineCount.value = p.bgLineCount;
      bg.uLineThickness.value = p.bgLineThickness;
      bg.uLineOpacity.value = p.bgLineOpacity;
      bg.uWaveAmount.value = p.bgWaveAmount;
      bg.uWaveSpeed.value = p.bgWaveSpeed;
      bg.uRevealOpacity.value = p.bgRevealOpacity;
      bg.uRevealColor.value.setScalar(p.bgRevealLightness);
      bg.uRevealColorAlt.value.setScalar(p.bgRevealLightnessAlt);
    }
    if (this.outlineMaterial) {
      const outline = this.outlineMaterial.uniforms;
      outline.uTime.value = t;
      outline.uPeriod.value = p.outlinePeriod;
      outline.uStagger.value = p.outlineStagger;
      outline.uOpacity.value = p.outlineOpacity;
      outline.uWidth.value = p.outlineWidth;
      outline.uLightness.value = p.outlineLightness;
      outline.uBase.value = p.outlineBase;
      outline.uRevealMix.value = this.reveal * this.burnProgress(p);
    }
    this.shellMaterial?.color.setScalar(p.helmetBrightness);
    this.renderer.render(this.scene, this.camera);
  }
  /**
   * World-space drop still to be travelled by the composition's entrance.
   *
   * `riseDistance` is given in CSS pixels so it stays the same apparent
   * movement on every screen; converting it needs the frustum height at the
   * subject's depth, which changes with `cameraZ`, so it is resolved per
   * frame rather than baked once.
   *
   * Holds at the full drop until `beginRise()` — the loader covers that, and
   * settling into place before the veil lifts would waste the whole gesture.
   */
  riseOffset(t, p) {
    if (this._tier.freeze || p.riseDistance === 0) return 0;
    let remaining = 1;
    if (this.riseStarted) {
      if (this.riseAt === null) this.riseAt = t;
      const u = Math.min(
        1,
        (t - this.riseAt) / Math.max(p.riseDuration, 1e-3)
      );
      remaining = 1 - (1 - (1 - u) * (1 - u));
    }
    if (remaining <= 0) return 0;
    const visible = 2 * p.cameraZ * Math.tan(this.camera.fov * Math.PI / 360);
    return remaining * p.riseDistance * (visible / this.viewportHeight);
  }
  /**
   * How far the entrance burn has progressed, 0 before it starts and 1 once
   * the shell is gone. Mirrors the `smoothstep(uBurnStart, 1.0, uIntro)` the
   * burn shader uses, so anything keyed off it stays in step with the front.
   */
  burnProgress(p) {
    const span = Math.max(1 - p.burnStart, 1e-4);
    const x = Math.min(1, Math.max(0, (this.intro - p.burnStart) / span));
    return x * x * (3 - 2 * x);
  }
  /** Collapses the sweep back to its first waypoint with no motion recorded. */
  resetSweep() {
    const start = AUTO_SWEEP_PATH[0];
    const amount = this.params.autoSweepAmount;
    const x = start.x * amount;
    const y = start.y * amount;
    this.sweepPointer.x = x;
    this.sweepPointer.y = y;
    this.sweepSmoothed.x = x;
    this.sweepSmoothed.y = y;
    this.sweepLast.x = x;
    this.sweepLast.y = y;
    this.sweepPace = 0;
    for (const sample of this.sweepTrail) sample.set(x, -y);
  }
  /**
   * How much the figure gives back on a narrow screen, and how far right it
   * steps, as the viewport closes on the masthead.
   *
   * The masthead is set in rem and the figure in world units against a fixed
   * camera, so the two do not shrink together: below 1440 the name keeps its
   * share of the width while the figure keeps its share of the *height*, and
   * on a 1280x800 screen the helmet had closed on "antonelli" until the last
   * letters were reading through the glass. At 1440 and above both are
   * identities — 1 and 0 — so the frame the block is drawn at is untouched.
   */
  narrowFit() {
    if (this.viewportWidth >= PORT_WIDTH) return 1;
    if (this.aspect < 1.2) return 1;
    return Math.max(MIN_FIT, Math.min(1, this.aspect / REFERENCE_ASPECT));
  }
  /**
   * Screen-space bounding box of the samples the shader will actually visit,
   * inflated by the widest brush and the warp's reach so nothing inside the
   * mask is ever clipped by the early-out. Written in place — this runs twice
   * a frame and must not allocate.
   */
  writeTrailBounds(trail, length, warp, radius, min, max) {
    const active = Math.min(
      trail.length,
      Math.ceil(length * (this.samples - 1)) + 1
    );
    const margin = radius + warp * 0.22 + 0.05;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < active; i++) {
      const sample = trail[i];
      const x = sample.x * this.aspect;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (sample.y < minY) minY = sample.y;
      if (sample.y > maxY) maxY = sample.y;
    }
    min.set(minX - margin, minY - margin);
    max.set(maxX + margin, maxY + margin);
  }
  dispose() {
    this.disposed = true;
    this.scene.traverse((object) => {
      const mesh = object;
      if (mesh.geometry) mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material) continue;
        for (const value of Object.values(material)) {
          if (value instanceof Texture) value.dispose();
        }
        material.dispose();
      }
    });
    this.renderer.dispose();
  }
  async load() {
    const textureLoader = new TextureLoader();
    const loadTexture = (file, srgb = false, forGltf = false) => new Promise((resolve, reject) => {
      textureLoader.load(
        `${ASSETS}/${file}`,
        (texture) => {
          if (srgb) texture.colorSpace = SRGBColorSpace;
          if (forGltf) texture.flipY = false;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.generateMipmaps = true;
          resolve(texture);
        },
        void 0,
        () => reject(new Error(`${ASSETS}/${file}`))
      );
    });
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(DRACO_PATH);
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);
    const [env, headMaps, helmetGltf, noise] = await Promise.all([
      named(`${ASSETS}/studio-light.hdr`, new RGBELoader().loadAsync(`${ASSETS}/studio-light.hdr`)),
      // Derived from the source portrait by scripts/generate-person-maps.mjs
      // — the cut-out PNG carries neither depth nor normals.
      Promise.all([
        loadTexture("person-diffuse.webp", true),
        loadTexture("person-depth.webp"),
        loadTexture("person-alpha.webp"),
        loadTexture("person-normal.webp")
      ]),
      // helmet3.glb ships its own baked PBR set — base colour, normal and
      // metallic-roughness painted into the model's own UV layout, embedded
      // as WebP. That is exactly the input ADR-0022 said the old helmet had
      // never been given, so there is no external livery atlas to load any
      // more: the shell keeps the material the GLB arrives with. See ADR-0027.
      named(`${ASSETS}/helmet3.glb`, gltfLoader.loadAsync(`${ASSETS}/helmet3.glb`)),
      // Not a helmet map — the shared reveal/burn noise, read by both the
      // helmet mask and the backdrop's copy of it.
      loadTexture("noise.webp")
    ]);
    if (this.disposed) return;
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromEquirectangular(env).texture;
    env.dispose();
    pmrem.dispose();
    this.buildHead(headMaps[0], headMaps[1], headMaps[2], headMaps[3]);
    this.buildHelmet(helmetGltf.scene, noise);
    this.buildBackdrop(noise);
    this.reveal = 1;
    for (const texture of [...headMaps, noise, ...this.helmetTextures]) {
      this.renderer.initTexture(texture);
    }
    await this.renderer.compileAsync(this.scene, this.camera);
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.ready = true;
    this.onReady?.();
  }
  buildHead(diffuse, depth, alpha, normal) {
    this.headMaterial = new ShaderMaterial({
      vertexShader: headVertex,
      fragmentShader: headFragment,
      uniforms: {
        uDiffuse: { value: diffuse },
        uDepth: { value: depth },
        uAlpha: { value: alpha },
        uNormal: { value: normal },
        uParallax: { value: new Vector2() },
        uReveal: { value: 0 },
        uDepthScale: { value: DEFAULT_PARAMS.headParallax },
        uRelight: { value: DEFAULT_PARAMS.headRelight },
        uExtend: { value: HEAD_EXTEND }
      },
      transparent: true
    });
    const geometry = new PlaneGeometry(
      HEAD_HEIGHT,
      HEAD_HEIGHT * (1 + HEAD_EXTEND)
    );
    const head = new Mesh(geometry, this.headMaterial);
    head.position.set(0, -0.55, 0);
    this.headMesh = head;
    this.subjectGroup.add(head);
  }
  buildHelmet(root, noise) {
    noise.wrapS = RepeatWrapping;
    noise.wrapT = RepeatWrapping;
    this.revealUniforms = {
      uTrail: { value: this.trail },
      uTrailMin: { value: new Vector2(-1e3, -1e3) },
      uTrailMax: { value: new Vector2(1e3, 1e3) },
      uSweep: { value: this.sweepTrail },
      uSweepMin: { value: new Vector2(-1e3, -1e3) },
      uSweepMax: { value: new Vector2(1e3, 1e3) },
      uSweepPace: { value: 0 },
      uSweepWarp: { value: DEFAULT_PARAMS.sweepWarp },
      uSweepLength: { value: DEFAULT_PARAMS.sweepLength },
      uSweepRadius: { value: DEFAULT_PARAMS.sweepRadius },
      uAspect: { value: this.aspect },
      uRadius: { value: DEFAULT_PARAMS.trailRadius },
      uIdleScale: { value: DEFAULT_PARAMS.trailIdleScale },
      uTaper: { value: DEFAULT_PARAMS.trailTaper },
      uTaperIdle: { value: DEFAULT_PARAMS.trailTaperIdle },
      uTaperFast: { value: DEFAULT_PARAMS.trailTaperFast },
      uLength: { value: DEFAULT_PARAMS.trailLength },
      uPace: { value: 0 },
      uGateStart: { value: DEFAULT_PARAMS.paceThreshold },
      uGateWidth: { value: DEFAULT_PARAMS.paceRamp },
      uWarpScale: { value: DEFAULT_PARAMS.revealWarpScale },
      uTime: { value: 0 },
      uThreshold: { value: DEFAULT_PARAMS.revealThreshold },
      uEdge: { value: DEFAULT_PARAMS.revealEdge },
      uWarp: { value: DEFAULT_PARAMS.revealWarp },
      uRevealMix: { value: 0 },
      uNoiseTex: { value: noise },
      uIntro: { value: 0 },
      uBurnStart: { value: DEFAULT_PARAMS.burnStart },
      uBurnSoft: { value: DEFAULT_PARAMS.burnSoftness },
      uBurnGlow: { value: DEFAULT_PARAMS.burnGlow },
      uBurnColor: { value: new Color(readToken("--accent")) }
    };
    root.traverse((object) => {
      if (!object.isMesh) return;
      const mesh = object;
      const shell = mesh.material;
      shell.side = FrontSide;
      shell.transparent = true;
      shell.depthWrite = false;
      shell.envMapIntensity = 1.3;
      this.injectRevealMask(shell);
      mesh.renderOrder = 1;
      this.shellMaterial = shell;
      for (const map of [
        shell.map,
        shell.normalMap,
        shell.roughnessMap,
        shell.metalnessMap
      ]) {
        if (map && !this.helmetTextures.includes(map)) {
          this.helmetTextures.push(map);
        }
      }
    });
    const bounds = new Box3().setFromObject(root);
    const size = bounds.getSize(new Vector3());
    const scale = HEAD_HEIGHT * 0.56 / size.y;
    root.scale.setScalar(scale);
    bounds.setFromObject(root);
    const center = bounds.getCenter(new Vector3());
    root.position.sub(center);
    this.helmetPivot.position.copy(HELMET_WORN_OFFSET);
    this.helmetPivot.add(root);
    this.helmetGroup.updateMatrixWorld(true);
    this.buildOutline(root);
  }
  /**
   * The scanning wireframe. Built from the helmet's own geometries merged into
   * one mesh so the scan is a single draw rather than one per shell, and
   * parented to the same node as the shell — the pivot — so it inherits every
   * transform including the tilt; a separately-placed copy drifts out of
   * register the moment the helmet follows the pointer.
   */
  buildOutline(root) {
    const toGroupLocal = this.helmetPivot.matrixWorld.clone().invert();
    const geometries = [];
    root.traverse((object) => {
      const mesh = object;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
      const geometry = mesh.geometry.clone();
      geometry.applyMatrix4(
        new Matrix4().multiplyMatrices(toGroupLocal, mesh.matrixWorld)
      );
      for (const name of Object.keys(geometry.attributes)) {
        if (name !== "position") geometry.deleteAttribute(name);
      }
      geometries.push(geometry);
    });
    if (!geometries.length) return;
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) return;
    merged.computeBoundingBox();
    const bounds = merged.boundingBox;
    const minY = bounds?.min.y ?? 0;
    const rangeY = bounds ? bounds.max.y - bounds.min.y : 1;
    this.outlineMaterial = new ShaderMaterial({
      vertexShader: outlineVertex,
      fragmentShader: outlineFragment,
      wireframe: true,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPeriod: { value: DEFAULT_PARAMS.outlinePeriod },
        uStagger: { value: DEFAULT_PARAMS.outlineStagger },
        uOpacity: { value: DEFAULT_PARAMS.outlineOpacity },
        uWidth: { value: DEFAULT_PARAMS.outlineWidth },
        uLightness: { value: DEFAULT_PARAMS.outlineLightness },
        uBase: { value: DEFAULT_PARAMS.outlineBase },
        uRevealMix: { value: 0 },
        uColor: { value: new Color(readToken("--foreground")) },
        uMinY: { value: minY },
        uRangeY: { value: rangeY }
      }
    });
    const outline = new Mesh(merged, this.outlineMaterial);
    outline.renderOrder = 3;
    outline.visible = this._tier.outline;
    this.outlineMesh = outline;
    this.helmetPivot.add(outline);
  }
  /**
   * Injects the liquid reveal into a material's alpha.
   *
   * The mask is the cursor's recent *path* (see `SceneTier.trailSamples`), not a falloff
   * around its current position: the helmet floods along the way the pointer
   * came and drains behind it. The threshold is deliberately narrow —
   * `uEdge` is a few hundredths — because a hard boundary is what makes the
   * surface read as liquid metal instead of a soft spotlight; the softness
   * that keeps it from looking cut out comes from `uWarp` displacing the
   * lookup with scrolling noise, so the edge crawls.
   *
   * Shares one uniforms object across every masked material (shell + visor).
   */
  injectRevealMask(material) {
    const uniforms = this.revealUniforms;
    if (!uniforms) return;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace(
        "#include <common>",
        "#include <common>\nvarying vec4 vRevealClip;"
      ).replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvRevealClip = gl_Position;"
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>
           varying vec4 vRevealClip;
           uniform float uIntro;
           uniform float uBurnStart;
           uniform float uBurnSoft;
           uniform float uBurnGlow;
           uniform vec3 uBurnColor;
           ${buildRevealDeclarations(this.samples)}`
      ).replace(
        "#include <alphamap_fragment>",
        `#include <alphamap_fragment>
           vec2 revealNdc = vRevealClip.xy / vRevealClip.w;

           // Entrance: the helmet arrives whole, then burns off.
           //
           // Every pixel gets a threshold from a noise lookup biased by
           // height, and the burn front sweeps that threshold from 0 to 1.
           // Pure noise dissolves as an even speckle; pure height is a flat
           // wipe. Mixing them gives a ragged front that still travels
           // crown-to-chin, which is the direction the outline wave runs.
           float burnFront = smoothstep(uBurnStart, 1.0, uIntro);
           float burnNoise = texture2D(uNoiseTex, revealNdc * 0.5 + 0.5).r;
           float burnHeight = 1.0 - (revealNdc.y * 0.5 + 0.5);
           float burnAt = mix(burnHeight, burnNoise, 0.45);
           // 1 where the shell is still intact, 0 where the burn has passed.
           float intact = smoothstep(
             burnFront - uBurnSoft,
             burnFront + uBurnSoft,
             burnAt
           );

           // Union, so the cursor can already be carving the helmet back in
           // while the tail of the burn is still finishing.
           float mask = max(revealTrail(revealNdc), intact);
           diffuseColor.a *= mask * uRevealMix;

           // The dissolve front itself glows \u2014 without it the shell just
           // thins out and the burn reads as a fade, not a burn.
           //
           // Derived from intact rather than from a second gaussian over
           // burnAt, which is what made the burn flicker. That form had its
           // own width (uBurnSoft) applied to a *noisy* field, so at a tight
           // setting the glowing pixels were a scatter that re-rolled every
           // frame as the front crept \u2014 sparkle, not a moving edge. This peaks
           // at exactly intact == 0.5, so it is pinned to the real dissolve
           // boundary however ragged that is, and can never be noisier than
           // the dissolve already is.
           float burnEdge = 4.0 * intact * (1.0 - intact);

           // No step() gate either: that snapped the glow off the instant
           // uIntro reached 1 and popped. intact is already 0 once the burn
           // has passed, so the term retires on its own.
           diffuseColor.rgb += uBurnColor * burnEdge * uBurnGlow * uRevealMix;`
      );
    };
  }
  /**
   * The backdrop plane — animated contour lines plus the grey half of the
   * cursor reveal. Sits behind everything and is re-scaled to the frustum
   * each frame, so it fills the view at any aspect or camera distance.
   *
   * It replaces the circuit-outline `LineSegments` that used to sit here.
   * Those could not do what was asked of them: `LineBasicMaterial.linewidth`
   * is ignored by every WebGL backend, so "a little thicker" was impossible
   * without pulling in fat-line geometry, and they were five draws for art
   * that a single shader now produces and animates.
   */
  buildBackdrop(noise) {
    const uniforms = this.revealUniforms;
    if (!uniforms) return;
    this.backdropMaterial = new ShaderMaterial({
      vertexShader: backdropVertex,
      fragmentShader: buildBackdropFragment(this.samples),
      depthWrite: false,
      uniforms: {
        ...uniforms,
        uNoiseTex: { value: noise },
        uBackground: { value: new Color(readToken("--background")) },
        uLineColor: { value: new Color(readToken("--surface-soft")) },
        uRevealColor: {
          value: new Color().setScalar(DEFAULT_PARAMS.bgRevealLightness)
        },
        uRevealColorAlt: {
          value: new Color().setScalar(DEFAULT_PARAMS.bgRevealLightnessAlt)
        },
        uLineScale: { value: DEFAULT_PARAMS.bgLineScale },
        uLineCount: { value: DEFAULT_PARAMS.bgLineCount },
        uLineThickness: { value: DEFAULT_PARAMS.bgLineThickness },
        uLineOpacity: { value: DEFAULT_PARAMS.bgLineOpacity },
        uWaveAmount: { value: DEFAULT_PARAMS.bgWaveAmount },
        uWaveSpeed: { value: DEFAULT_PARAMS.bgWaveSpeed },
        uRevealOpacity: { value: DEFAULT_PARAMS.bgRevealOpacity }
      }
    });
    const backdrop = new Mesh(new PlaneGeometry(1, 1), this.backdropMaterial);
    backdrop.position.z = BACKDROP_Z;
    backdrop.renderOrder = -1;
    this.backdropMesh = backdrop;
    this.scene.add(backdrop);
  }
}
{
  CAMERA_FOV,
  CAMERA_Y,
  DEFAULT_PARAMS,
  HeroScene,
  fitSubjectToBox,
  getSceneTier,
  visibleWorldHeight
};
