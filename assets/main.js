/* ---------- Start when scrolled to (24 Dec 2026, Jay: "only start the
   animations when scrolled to on both phone and desktop for all 3 projects")
   ----------
   The one rule for everything that moves on the case studies: enter() runs
   once all but its last quarter is on screen (at most 160px still hidden; the
   window's height stands in for anything taller), leave() once none of it is.
   Nothing starts while the page is still fading in. */
const whenReached = (() => {
  const els = new Map();
  let queued = false;
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  const check = () => {
    queued = false;
    const c = document.documentElement.classList, vh = innerHeight;
    if (c.contains("has-intro") || (c.contains("pt-in") && !c.contains("pt-ready"))) { setTimeout(ask, 120); return; }
    els.forEach((o, el) => {
      const r = el.getBoundingClientRect();
      const full = Math.min(r.height, vh), shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      const off = el.closest(".cs-carousel__slide.is-off");          // a slide out of view waits its turn
      if (!o.on && !off && r.height > 0 && shown >= full - Math.min(0.25 * full, 160) - 2) { o.on = true; o.enter(); }
      else if (o.on && (off || shown <= 0)) { o.on = false; if (o.leave) o.leave(); }
    });
  };
  return (el, enter, leave) => {
    if (!els.size) ["scroll", "resize", "load", "pageshow"].forEach((t) => addEventListener(t, ask, { passive: true }));
    els.set(el, { on: false, enter, leave });
    ask();
  };
})();

/* ============================================================
   Portfolio 2026 — interactions
   Keep it lean: reveal, nav state, cursor, magnetic, copy, VT.
   Respects prefers-reduced-motion throughout.
   ============================================================ */
(function () {
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;

  /* ---------- Sky backdrop: a flowing fluid in Jay's palette ----------
     A WebGL shader paints one continuous field of colour (white, pale aqua
     #CBF9FF, cyan #7FE3FF, sky #00BBFF) that flows like liquid, using warped
     noise, so there are no shapes or edges to see. With a mouse, the cursor
     moves through the water like a finger through dye: the water ahead is
     shoved aside, the strip just behind the finger is left clear, and further
     back the water pushed aside flows back in from both sides and closes the
     trail, curling into a pair of small swirls. Then it all slowly dissolves
     back into the flow. Nothing springs back.
     How: a small velocity field (the water under the finger moves with it, it
     carries itself and calms down) kept incompressible by a pressure step, as
     real water is: water can't be squashed, so what the finger pushes away
     has to go round it and come back in behind it. A colour field is carried
     by that velocity, cleared where the finger is, and eased towards the
     flowing noise each frame. Both live in half-float textures so
     tiny changes don't round away. Rendered at half screen resolution
     (lightly blurred), paused when off-screen or in a background tab. Runs
     even under reduced motion, at Jay's request. If WebGL or half-float
     textures are missing, the layer falls back to a still CSS wash. */
  let skyFinger = () => {};                           // set by sky(): push the liquid from code
  // sky(true): build everything and draw one frame, unseen, then wait for
  // the function it returns to be called. Used under the peel, so the hand-
  // over doesn't stall while the graphics programs are built.
  const sky = (wait = false) => {
    let waiting = wait, warmed = false;
    const layer = document.createElement("div");
    layer.className = "sky";
    // One sky for the whole visit (10 Dec 2026, Jay: "the liquid sky should
    // not reload itself"): its clock counts from the visit's first sky, kept
    // in sessionStorage, so the flow carries on from page to page instead of
    // starting the same pattern over, and once it has been seen it's there
    // at once on the next page, with no fade in.
    let skyEpoch = 0, skySeen = false;
    // A visit starts 42s into the pattern: the steadiest 20 seconds of its first
    // ten minutes. Its real start swings a lot (26 Dec 2026, Jay).
    const CALM = 42e3;
    try {
      skySeen = sessionStorage.getItem("skySeen") === "1";
      skyEpoch = +sessionStorage.getItem("skyEpoch") || 0;
      if (!skyEpoch || Date.now() - skyEpoch > 4 * 3600e3 + CALM) { skyEpoch = Date.now() - CALM; sessionStorage.setItem("skyEpoch", String(skyEpoch)); }
    } catch { skyEpoch = Date.now() - CALM; }
    if (skySeen && !wait) layer.classList.add("sky--instant");
    layer.setAttribute("aria-hidden", "true");
    document.body.prepend(layer);
    const canvas = document.createElement("canvas");
    canvas.className = "sky__canvas";
    layer.appendChild(canvas);
    const fallback = () => { layer.classList.add("sky--static"); canvas.remove(); };
    // failIfMajorPerformanceCaveat: no fluid when the browser is drawing
    // WebGL on the processor (graphics acceleration off, old drivers); the
    // still fallback shows instead (PC lag, 12 Nov 2026).
    const gl = canvas.getContext("webgl", { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: true });
    if (!gl) return fallback();
    const half = gl.getExtension("OES_texture_half_float");
    gl.getExtension("EXT_color_buffer_half_float");
    const smooth = gl.getExtension("OES_texture_half_float_linear");
    if (!half) return fallback();

    const vert = "attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }";
    // highp where the chip has it: at mediump (16 bits on many phones) the
    // noise's coordinates lose detail as the clock grows (26 Nov 2026).
    const hiF = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const head = `precision ${hiF && hiF.precision > 0 ? "highp" : "mediump"} float; varying vec2 uv;\n#define DARK ${document.body.classList.contains("page-dark") ? "true" : "false"}\n`;
    // The ambient flow, as premultiplied colour over the page.
    const flow = `
      uniform float uTime, uAspect;
      uniform sampler2D uLiftT;   // each region's cut-off shift, 3 x 3, blended smoothly
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.5;
        for (int k = 0; k < 3; k++) { v += a * noise(p); p = p * 2.02 + 17.0; a *= 0.5; }
        return v;
      }
      // The three values the colour layers are cut from.
      vec3 flowField(vec2 st){
        vec2 p = vec2(st.x * uAspect, 1.0 - st.y) * 0.9;
        float t = uTime * 0.11;                       // slower drift (26 Dec 2026; was 0.18): whole patches swelled and faded within 3 seconds, which read as dimming
        vec2 q = vec2(fbm(p + vec2(0.0, t)), fbm(p + vec2(5.2, -t * 0.8)));
        vec2 r = vec2(fbm(p + 3.0 * q + vec2(1.7, 9.2) + t * 0.6), fbm(p + 3.0 * q + vec2(8.3, 2.8) - t * 0.5));
        float f = fbm(p + 2.5 * r);
        return vec3(f, r.x, min(1.0, f * r.y * 1.6));
      }
      // L lowers every layer's cut-off (or raises it, below 0), region by
      // region, so every part of the sky keeps the same amount of colour
      // however the noise drifts.
      vec4 flowColour(vec2 st){
        vec3 fl = flowField(st);
        float L = texture2D(uLiftT, st).r * 0.55 - 0.15;
        // Ramune blue, the soda bottle's glass (8 Nov 2026, Jay; navy before:
        // #97A8C8, #465F90, #132652; the hojicha browns #EBD6B4, #D6AE83, #9A6A3C)
        // lighter (Jay, 8 Nov 2026; was #CDEFFA, #7FD3EE, #2FA8D8)
        // a touch darker (Jay, 5 Dec 2026; was #DEF5FC, #A9E3F5, #63C4E7)
        // On the dark site (10 Dec 2026) the same Ramune blues glow out of the
        // black instead: deep sea, then lit blue, then bright Ramune.
        vec3 sky1 = DARK ? vec3(0.055, 0.153, 0.220) : vec3(0.804, 0.933, 0.980);   // #0E2738 / #CDEEFA
        vec3 cyan = DARK ? vec3(0.094, 0.341, 0.494) : vec3(0.576, 0.851, 0.945);   // #18577E / #93D9F1
        vec3 sky2 = DARK ? vec3(0.180, 0.580, 0.780) : vec3(0.294, 0.714, 0.878);   // #2E94C7 / #4BB6E0
        vec4 o = vec4(0.0);
        float a = smoothstep(0.45 - L, 0.85 - L, fl.x) * 0.85;
        o = vec4(sky1 * a + o.rgb * (1.0 - a), a + o.a * (1.0 - a));
        a = smoothstep(0.42 - L, 0.78 - L, fl.y) * 0.4;
        o = vec4(cyan * a + o.rgb * (1.0 - a), a + o.a * (1.0 - a));
        a = smoothstep(0.45 - L, 0.85 - L, fl.z) * 0.22;
        o = vec4(sky2 * a + o.rgb * (1.0 - a), a + o.a * (1.0 - a));
        return o;
      }`;
    // Velocity: carried along by itself, calming every frame, plus the
    // cursor's push along its last stretch of path (forward, and a little
    // outward on each side, so the water parts around it). At the edges of the
    // screen the water bounces back instead of flowing off it.
    const velFrag = head + `
      uniform sampler2D uV; uniform float uAspect, uOn, uR, uDisc, uClr; uniform vec4 uSeg; uniform vec2 uVel; uniform vec2 uPad;
      void main(){
        vec2 v = texture2D(uV, uv).xy;
        vec2 nv = texture2D(uV, uv - v).xy * 0.97;
        vec2 k = vec2(uAspect, 1.0);
        vec2 pa = (uv - uSeg.xy) * k, ba = (uSeg.zw - uSeg.xy) * k;
        float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
        vec2 d = pa - ba * h;
        // The finger: the water where it is moves with it. The pressure step
        // then makes the water ahead go round it and refill the trail behind.
        // the cursor: a soft round blur (3/4 of its old radius since 8 Nov
        // 2026: 3200 was 1800, and 4980 was 2800 below); the flying glass (uDisc): a disc of
        // radius uR with a short soft edge, so it stays inside the cup
        float g = uOn * (uDisc > 0.5 ? 1.0 - smoothstep(uR * 0.7, uR, length(d)) : exp(-dot(d, d) * 3200.0));
        // uClr: the glass only takes hold once it's really moving, and more
        // loosely than the cursor, or it stamps its launch spot and the water
        // it drags curls into two lobes there (starting vortices)
        nv = mix(nv, uVel, g * uClr * (uDisc > 0.5 ? 0.3 : 1.0));
        // Walls at the visible edges (the canvas overhangs them by uPad):
        // water moving into a wall turns round, losing a little speed.
        vec2 lo = uPad + 0.012, hi = 1.0 - uPad - 0.012;
        if (uv.x < lo.x && nv.x < 0.0) nv.x = -nv.x * 0.8;
        if (uv.x > hi.x && nv.x > 0.0) nv.x = -nv.x * 0.8;
        if (uv.y < lo.y && nv.y < 0.0) nv.y = -nv.y * 0.8;
        if (uv.y > hi.y && nv.y > 0.0) nv.y = -nv.y * 0.8;
        gl_FragColor = vec4(nv, 0.0, 1.0);
      }`;
    // Incompressibility, in three steps (the standard pressure projection):
    // measure where water is piling up or thinning out (divergence), solve
    // for the pressure that would undo it (a few relaxation passes, starting
    // from last frame's answer), then take that pressure's slope off the
    // velocity. What's left only swirls and flows round, never squashes.
    const hp = "precision highp float; varying vec2 uv;\n";
    const divFrag = hp + `
      uniform sampler2D uV; uniform vec2 uTx;
      void main(){
        float L = texture2D(uV, uv - vec2(uTx.x, 0.0)).x, R = texture2D(uV, uv + vec2(uTx.x, 0.0)).x;
        float B = texture2D(uV, uv - vec2(0.0, uTx.y)).y, T = texture2D(uV, uv + vec2(0.0, uTx.y)).y;
        gl_FragColor = vec4(0.5 * ((R - L) / uTx.x + (T - B) / uTx.y), 0.0, 0.0, 1.0);
      }`;
    // Two relaxation steps in one pass (25 Dec 2026, lighter): p' = (sum of the
    // four neighbours - d) / 4, put into itself. Same answer, half the passes.
    // The part that only depends on the divergence (duoFrag) is done once.
    const duoFrag = hp + `
      uniform sampler2D uD; uniform vec2 uTx;
      void main(){
        float n = texture2D(uD, uv - vec2(uTx.x, 0.0)).x + texture2D(uD, uv + vec2(uTx.x, 0.0)).x
                + texture2D(uD, uv - vec2(0.0, uTx.y)).x + texture2D(uD, uv + vec2(0.0, uTx.y)).x;
        gl_FragColor = vec4(n * 0.0625 + texture2D(uD, uv).x * 0.25, 0.0, 0.0, 1.0);
      }`;
    const jacFrag = hp + `
      uniform sampler2D uP, uD; uniform vec2 uTx;
      void main(){
        vec2 x = vec2(uTx.x, 0.0), y = vec2(0.0, uTx.y);
        float far = texture2D(uP, uv - 2.0 * x).x + texture2D(uP, uv + 2.0 * x).x + texture2D(uP, uv - 2.0 * y).x + texture2D(uP, uv + 2.0 * y).x;
        float diag = texture2D(uP, uv + x + y).x + texture2D(uP, uv + x - y).x + texture2D(uP, uv - x + y).x + texture2D(uP, uv - x - y).x;
        gl_FragColor = vec4((far + 2.0 * diag + 4.0 * texture2D(uP, uv).x) * 0.0625 - texture2D(uD, uv).x, 0.0, 0.0, 1.0);
      }`;
    const gradFrag = hp + `
      uniform sampler2D uV, uP; uniform vec2 uTx;
      void main(){
        float L = texture2D(uP, uv - vec2(uTx.x, 0.0)).x, R = texture2D(uP, uv + vec2(uTx.x, 0.0)).x;
        float B = texture2D(uP, uv - vec2(0.0, uTx.y)).x, T = texture2D(uP, uv + vec2(0.0, uTx.y)).x;
        vec2 v = texture2D(uV, uv).xy - 0.5 * vec2((R - L) * uTx.x, (T - B) * uTx.y);
        gl_FragColor = vec4(v, 0.0, 1.0);
      }`;
    // Colour: carried by the velocity, cleared where the finger is (the dye
    // is pushed out of its way), then eased a little towards the flow.
    const colFrag = head + flow + `
      uniform sampler2D uC, uV; uniform float uK, uOn, uR, uDisc, uClr; uniform vec4 uSeg;
      void main(){
        vec2 v = texture2D(uV, uv).xy;
        vec2 k = vec2(uAspect, 1.0);
        vec2 pa = (uv - uSeg.xy) * k, ba = (uSeg.zw - uSeg.xy) * k;
        float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
        vec2 d = pa - ba * h;
        float g = uOn * (uDisc > 0.5 ? 1.0 - smoothstep(uR * 0.7, uR, length(d)) : exp(-dot(d, d) * 4980.0));
        vec4 c = texture2D(uC, uv - v) * (1.0 - 0.8 * g * uClr);
        gl_FragColor = mix(c, flowColour(uv), uK);
      }`;
    // Milk, as in a latte that's already mixed: no pours or blobs, just
    // streaks of milk marbled through the tea. The milk is still a dye the
    // water carries (a slow current that can only swirl, never squash, plus
    // the cursor's push), so the streaks stretch and fold like real liquid;
    // it's gently kept topped up towards a marbled pattern (long swirling
    // bands, bent by layered noise) that itself drifts very slowly, so the
    // swirls never run out or smear into one flat colour.
    const milkFrag = head + flow + `
      uniform sampler2D uM, uV; uniform float uDt, uFresh;
      vec2 current(vec2 st){
        vec2 p = vec2(st.x * uAspect, st.y) * 5.0;               // small eddies: lots of shear, little drift
        float t = uTime * 0.04, e = 0.02;
        float n = fbm(p + vec2(0.0, e) + t), s2 = fbm(p - vec2(0.0, e) + t);
        float ea = fbm(p + vec2(e, 0.0) - t), we = fbm(p - vec2(e, 0.0) - t);
        return vec2(n - s2, we - ea) / (2.0 * e) * 0.012;   // curl: swirls, never squashes
      }
      float marble(vec2 st){
        vec2 p = vec2(st.x * uAspect, st.y) * 1.6;
        float t = uTime * 0.02;
        vec2 q = vec2(fbm(p + vec2(t, 0.0)), fbm(p + vec2(4.1, -t)));      // bend the bands into swirls
        float w = fbm(p + 2.2 * q) * 3.0;
        float band = 0.5 + 0.5 * sin((p.x * 0.6 + p.y) * 7.0 + w * 6.0);
        return smoothstep(0.62, 0.95, band);                     // thin streaks of milk
      }
      void main(){
        vec2 v = texture2D(uV, uv).xy + current(uv) * uDt;
        float m = texture2D(uM, uv - v).x;
        m = mix(m, marble(uv), max(uFresh, 0.25 * uDt));   // topped up very gently
        gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
      }`;
    // Shown over the white page: the tea, then the milk in it (a soft
    // cream, partly see-through, so it reads as lighter, milkier tea).
    // Where the liquid gets darker than MAX_DARK (how far below white it may
    // go, 0 to 1), the whole pixel is thinned out to that limit, keeping its
    // colour, so it never goes muddy.
    // MILK: how much the milk swirls show (0.5 on; 0 off, Jay, 8 Nov 2026,
    // hardly visible on Ramune). At 0 the milk isn't simulated at all.
    const MILK = 0;
    const MAX_DARK = "0.24";
    const MAX_LIGHT = "0.30";   // on the dark site: how bright the glow may get (0 to 1)   // 0.2 until the blues went a touch darker (5 Dec 2026)
    // (0.2 with the browns, 0.35 for navy; Ramune is light, so a touch over the browns keeps it bright)
    // The soft blur happens here, on the small render (9 taps about 4 CSS px
    // apart), instead of a CSS filter re-blurring the full-size canvas every
    // frame, which was heavy on PC graphics (12 Nov 2026).
    const showFrag = head + `uniform sampler2D uC, uM; uniform vec2 uOff; void main(){
      vec2 o = uOff;
      vec4 c = texture2D(uC, uv) * 0.25
        + (texture2D(uC, uv + vec2(o.x, 0.0)) + texture2D(uC, uv - vec2(o.x, 0.0))
         + texture2D(uC, uv + vec2(0.0, o.y)) + texture2D(uC, uv - vec2(0.0, o.y))) * 0.125
        + (texture2D(uC, uv + o) + texture2D(uC, uv - o)
         + texture2D(uC, uv + vec2(o.x, -o.y)) + texture2D(uC, uv - vec2(o.x, -o.y))) * 0.0625;
      c = clamp(c, 0.0, 1.0);
      float a = smoothstep(0.15, 0.85, texture2D(uM, uv).x) * ${MILK.toFixed(2)};    // cream, mixed in, not white
      c = vec4(vec3(0.95, 0.97, 1.0) * a + c.rgb * (1.0 - a), a + c.a * (1.0 - a));   // cool milk on navy (warm cream with the browns)
      float dark = DARK ? dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) : dot(vec3(c.a) - c.rgb, vec3(0.2126, 0.7152, 0.0722));
      gl_FragColor = c * min(1.0, (DARK ? ${MAX_LIGHT} : ${MAX_DARK}) / max(dark, 1e-4));
    }`;

    // The dot grid (24 Dec 2026, Jay). The liquid above is no longer shown: it's
    // drawn into a small texture, and a grid of dots reads it. Each dot looks at
    // the liquid under its own centre, and that sets the whole dot: bigger,
    // brighter and milkier where the liquid is thick, small and dark where it's
    // thin, faint (floor) where the cursor (or the intro's glass) has pushed it away.
    // The colours are Hojicha's drink, a little redder than his real browns
    // (#9A6A3C, #D6AE83, #EBD6B4), which look yellow as tiny dots on black.
    const DOT = {
      cell: 4.5,                                    // grid spacing, px
      min: 0.6, max: 1.01,                          // radius of the smallest and biggest lit dot, px
      dim: 0.6,                                     // brightness of the smallest (the biggest is 1)
      thin: 0.13, thick: 0.45,                      // liquid that gives the smallest and the biggest dot
      off: 0.15, grain: 0.04,                       // below this a dot is pushed away; each dot differs by up to grain
      floor: 0.52,                                  // brightness of a dot with no liquid at all, so where the cursor
                                                    // has been is dim, never black (25 Dec 2026, Jay); 0 is off
      blend: 13,                                    // how far neighbours share their liquid, px (smoother shapes)
      // overall brightness; softer on phones, where the text sits right on
      // the dots (24 Dec 2026, phone audit), a little less so on Home
      strength: matchMedia("(max-width: 720px)").matches ? (document.body.classList.contains("page-home") ? 0.62 : 0.46) : 0.78,
      tea: ["#A05A2C", "#D08A52", "#EBC49A"],       // thin to thick: roasted, latte, milk foam
    };
    const PAD = 48;                                 // the canvas overhangs its layer by this much (styles.css)
    const n2 = (v) => v.toFixed(4);
    const ink3 = (hex) => `vec3(${[1, 3, 5].map((k) => n2(parseInt(hex.slice(k, k + 2), 16) / 255 * DOT.strength)).join(", ")})`;
    // Lighter (25 Dec 2026, Jay: less graphics load, same look): what each dot
    // shows is worked out once, in a texture with one pixel per dot (cellFrag:
    // its thickness, or below 0 for pushed away: -1 is no liquid at all). It used to be worked out again, with six
    // reads of the liquid, for every screen pixel of every dot.
    const cellFrag = hp + `
      uniform sampler2D uS; uniform vec2 uBox; uniform float uCell;   // uBox: the canvas in CSS px
      float liquid(vec2 c){ return texture2D(uS, vec2(c.x / uBox.x, 1.0 - c.y / uBox.y)).a; }
      void main(){
        vec2 id = floor(gl_FragCoord.xy);
        vec2 m = (id + 0.5) * uCell + ${PAD.toFixed(1)}; float o = ${n2(DOT.blend)};
        float here = liquid(m);
        float own = fract(52.9829189 * fract(dot(id, vec2(0.06711056, 0.00583715))));   // this dot's fixed switch point
        float around = (here * 2.0 + liquid(m + vec2(o, 0.0)) + liquid(m - vec2(o, 0.0)) + liquid(m + vec2(0.0, o)) + liquid(m - vec2(0.0, o))) / 6.0;
        float h = clamp((around - ${n2(DOT.thin)}) / ${n2(DOT.thick - DOT.thin)}, 0.0, 1.0);
        gl_FragColor = vec4(here < ${n2(DOT.off)} + (own - 0.5) * ${n2(DOT.grain)} ? min(here / ${n2(DOT.off)}, 0.99) - 1.0 : h, 0.0, 0.0, 1.0);
      }`;
    // The dots' light holds steady (26 Dec 2026, Jay: "why did the screen dim
    // after entering the site"). Steady coverage (further down) only holds how
    // much liquid there is; how bright the dots come out still swung by about
    // 40%, and every visit starts at the same bright moment, so it dimmed just
    // as the page came in. meterFrag reads the light of the dots in the top half
    // four times a second, and uGain (left, middle, right) evens it out.
    const LIGHT = 0.30;                             // the light it holds to, about its own long average
    const gainAt = `uniform vec3 uGain; float gainAt(float x){ return x < 0.5 ? mix(uGain.x, uGain.y, smoothstep(0.1, 0.5, x)) : mix(uGain.y, uGain.z, smoothstep(0.5, 0.9, x)); }`;
    const meterFrag = hp + `uniform sampler2D uCells; void main(){
      float v = texture2D(uCells, uv * vec2(1.0, 0.5)).x, h = max(v, 0.0), low = clamp(v + 1.0, 0.0, 1.0), rad = mix(${n2(DOT.min)}, ${n2(DOT.max)}, h);
      vec3 ink = h < 0.45 ? mix(${ink3(DOT.tea[0])}, ${ink3(DOT.tea[1])}, h / 0.45) : mix(${ink3(DOT.tea[1])}, ${ink3(DOT.tea[2])}, (h - 0.45) / 0.55);
      float a = h > 0.0 ? mix(${n2(DOT.dim)}, 1.0, h) : mix(${n2(DOT.floor)}, ${n2(DOT.dim)}, low * low);
      gl_FragColor = vec4(dot(ink, vec3(0.3, 0.59, 0.11)) * a * rad * rad / ${n2(DOT.strength)}, 0.0, 0.0, 1.0);
    }`;
    const dotFrag = hp + gainAt + `
      uniform sampler2D uCells; uniform vec2 uBox, uGrid;   // uBox: the canvas in CSS px; uGrid: dots across and down
      uniform float uPx, uCell;                  // screen pixels per CSS px; the grid's spacing, a whole number of screen pixels so every dot is cut the same
      void main(){
        gl_FragColor = vec4(0.0);
        vec2 px = vec2(uv.x, 1.0 - uv.y) * uBox - ${PAD.toFixed(1)};          // from the layer's top left
        vec2 view = uBox - ${(PAD * 2).toFixed(1)};
        vec2 id = floor(px / uCell), c = (id + 0.5) * uCell;
        float far = distance(px, c);
        if (far > ${n2(DOT.max + 1)}) return;                                     // between dots: done, nothing to work out
        if (px.x < 0.0 || px.y < 0.0 || c.x + uCell * 0.5 > view.x) return;   // no half dots at the edge
        float fall = clamp((0.95 - c.y / view.y) / 0.5, 0.0, 1.0);             // fades out down the page
        if (fall <= 0.0) return;
        float h = texture2D(uCells, (id + 0.5) / uGrid).x;
        float low = clamp(h + 1.0, 0.0, 1.0);                                  // pushed away: how much liquid is left, 0 to 1
        h = max(h, 0.0);
        float rad = mix(${n2(DOT.min)}, ${n2(DOT.max)}, h);
        float a = clamp((rad - far) * uPx + 0.5, 0.0, 1.0);                     // a solid circle, its edge one screen pixel wide
        a *= (h > 0.0 ? mix(${n2(DOT.dim)}, 1.0, h) : mix(${n2(DOT.floor)}, ${n2(DOT.dim)}, low * low)) * fall;
        vec3 ink = h < 0.45 ? mix(${ink3(DOT.tea[0])}, ${ink3(DOT.tea[1])}, h / 0.45) : mix(${ink3(DOT.tea[1])}, ${ink3(DOT.tea[2])}, (h - 0.45) / 0.55);
        gl_FragColor = vec4(ink * a * gainAt(id.x / uGrid.x), a);
      }`;

    // The cursor drags a sheet of real jelly (25 Dec 2026, Jay: "make it as real
    // as u can"). The dots are printed on a rubbery solid stuck to a soft bed.
    // u is how far each point has moved, F = 1 + grad u how the jelly there is
    // stretched and turned, J = det F how much its area has grown:
    //   u'' = div P - bed u - drag u' + finger
    //   P   = mu (F - F^-T) + lam ln(J) F^-T + thick (grad u' + its transpose)
    // P is a neo-Hookean solid's stress at any size of stretch (rubber, gels),
    // plus its viscosity. Squeezing it runs ahead at `squeeze` px/s, shearing it
    // follows at `shear`, and ln(J) pushes back harder the more it's squashed. The
    // finger rubs where the jelly is now, not where it was at rest, and grips
    // only so hard (`slip`): on a very fast flick it skids, like skin on jelly.
    // Nothing else shapes the trail. Solved with square finite elements between
    // the dots. A small texture holds u and u' (xy, zw), one pixel per dot; while
    // anything is out of place the grid is drawn as points (fxVert), not by dotFrag.
    // A fifth slower (26 Dec 2026, Jay: the jiggle was "kinda fast making it look
    // laggy"): both waves at 0.8 of their speed and the pull home at 0.8 squared,
    // which is the same jelly in slow motion. Then the same again (Jay: "slower
    // jelly"). Was 200, 450 and 40, then 160, 360 and 26.
    const JELLY = {
      shear: 125, squeeze: 280,                     // how fast sideways and squeezing waves cross it, px/s (shear slower: a narrower cone; squeeze higher: harder to compress, but past about 600 the sum needs shorter steps)
      bed: 16,                                      // the pull home, 1/s^2
      drag: 6,                                      // friction with the bed, 1/s (lower: it lingers and wobbles; 3 until 26 Dec 2026, Jay: "too jiggly")
      thick: 500,                                   // the jelly's viscosity, px^2/s (higher: fewer small ripples)
      grip: 16, slip: 48000, reach: 13,             // the finger: how fast it takes the jelly along, 1/s; the most it can push before it skids, px/s^2; its radius, px
      spare: 90,                                    // how far the sheet runs on past the screen, px; waves die out there instead of bouncing back
      follow: 60, lead: 0.7,                        // the mouse only reports uneven hops; a point on a stiff spring to it (1/s) gives back a smooth path and speed. lead: how much it goes by the hand's own speed (0: about 100px late on a quick reach; 1: overshoots when the hand stops)
      step: 1 / 240,                                // the longest time step, s: with these numbers and this dot spacing the sum stays stable
    };
    const fxMu = JELLY.shear ** 2, fxLam = JELLY.squeeze ** 2 - 2 * fxMu;
    const fxFrag = hp + `
      uniform sampler2D uS; uniform vec2 uGrid, uM, uM0, uMv; uniform float uCell, uIn, uDt, uSpare, uReach;   // uSpare: dots past the screen on each side
      // the finger's soft round print, averaged over the stretch it covered
      // in this step (uM0 to uM), with upTo() the running total along the way.
      float upTo(float x){ return 1.0 / (1.0 + exp(-clamp(x * 1.7 / uReach, -30.0, 30.0))); }
      float print(vec2 at){
        vec2 way = uM - uM0; float len = length(way);
        if (len < 1.0) { vec2 d = uM - at; return exp(-dot(d, d) / (2.0 * uReach * uReach)); }
        way /= len;
        vec2 q = at - uM0; float along = dot(q, way), side = q.x * way.y - q.y * way.x;
        return exp(-side * side / (2.0 * uReach * uReach)) * uReach * 2.5066 * (upTo(along) - upTo(along - len)) / len;
      }
      // One square of jelly between four dots, and its push on the dot at the
      // corner it reaches out from in the direction c.
      vec2 push(vec4 sw, vec4 se, vec4 nw, vec4 ne, vec2 c){
        vec4 dx = (se + ne - sw - nw) / (2.0 * uCell), dy = (nw + ne - sw - se) / (2.0 * uCell);
        vec4 F = vec4(1.0 + dx.x, dy.x, dx.y, 1.0 + dy.y);                        // xx, xy, yx, yy
        float J = max(F.x * F.w - F.y * F.z, 0.6);                               // squashed past 0.6 it gets no stiffer: real jelly would, but the sum would need shorter steps or blow up
        vec4 P = ${n2(fxMu)} * F + (${n2(fxLam)} * log(J) - ${n2(fxMu)}) * vec4(F.w, -F.z, -F.y, F.x) / J
          + ${n2(JELLY.thick)} * vec4(2.0 * dx.z, dy.z + dx.w, dy.z + dx.w, 2.0 * dy.w);
        return vec2(P.x * c.x + P.y * c.y, P.z * c.x + P.w * c.y) / (2.0 * uCell);
      }
      void main(){
        vec2 id = floor(gl_FragCoord.xy), t = 1.0 / uGrid;
        vec4 s = texture2D(uS, uv),
          w = texture2D(uS, uv - vec2(t.x, 0.0)), e = texture2D(uS, uv + vec2(t.x, 0.0)), so = texture2D(uS, uv - vec2(0.0, t.y)), no = texture2D(uS, uv + vec2(0.0, t.y)),
          sw = texture2D(uS, uv - t), ne = texture2D(uS, uv + t), se = texture2D(uS, uv + vec2(t.x, -t.y)), nw = texture2D(uS, uv + vec2(-t.x, t.y));
        vec2 acc = push(s, e, no, ne, vec2(1.0)) + push(w, s, nw, no, vec2(-1.0, 1.0)) + push(so, se, s, e, vec2(1.0, -1.0)) + push(sw, so, w, s, vec2(-1.0));
        // these squares can't feel a checkerboard of dots; a little stiffness against it (standard for them)
        vec4 check = 4.0 * s - 2.0 * (w + e + so + no) + sw + se + nw + ne;
        acc -= (${n2(0.1 * fxMu)} * check.xy + ${n2(0.1 * JELLY.thick)} * check.zw) / (uCell * uCell);
        vec2 past = clamp(max(uSpare - id, id - uGrid + uSpare) / uSpare, 0.0, 1.0);
        float drag = ${n2(JELLY.drag)} + 40.0 * dot(past, past);
        vec2 vel = s.zw + uDt * (acc - ${n2(JELLY.bed)} * s.xy - drag * s.zw);
        float on = print((id - uSpare + 0.5) * uCell + s.xy) * uIn;
        vec2 rub = (uMv - vel) * (1.0 - exp(-${n2(JELLY.grip)} * uDt * on));        // sticking, solved exactly over the step
        vel += rub * min(1.0, ${n2(JELLY.slip)} * uDt * on / max(length(rub), 1e-4));   // or skidding
        gl_FragColor = vec4(s.xy + vel * uDt, vel);
      }`;
    const fxVert = `precision highp float; attribute float p; ${gainAt}
      uniform sampler2D uCells, uS; uniform vec2 uBox, uGrid, uSheet; uniform float uPx, uCell, uSpare;   // uGrid: dots on screen; uSheet: in the whole sheet
      varying vec3 vDot; varying vec4 vInk, vBack;                              // centre and radius, in screen pixels; vBack undoes the jelly's stretch
      void main(){
        float row = floor((p + 0.5) / uSheet.x);
        vec2 at0 = vec2(p - row * uSheet.x, row), id = at0 - uSpare, home = (id + 0.5) * uCell, view = uBox - ${(PAD * 2).toFixed(1)};
        float fall = clamp((0.95 - home.y / view.y) / 0.5, 0.0, 1.0);
        vDot = vec3(0.0); vInk = vec4(0.0); vBack = vec4(1.0, 0.0, 0.0, 1.0); gl_PointSize = 1.0; gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        if (fall <= 0.0) return;
        vec4 cl = texture2D(uCells, (id + 0.5) / uGrid), s = texture2D(uS, (at0 + 0.5) / uSheet);   // past the screen: as the nearest dot on it
        if (abs(home.x - view.x) < uCell * 0.5 && length(s.xy) < 0.5) return;       // no half dots at the edge, as in dotFrag
        vec2 off = s.xy; float lit = 0.35 * smoothstep(5.0, 26.0, length(off));   // only what the finger is really dragging catches a little light. All moved dots used to light up, half as much light again over the whole top, and its fading looked like the page dimming (26 Dec 2026, Jay)
        float h = max(cl.x, 0.0), low = clamp(cl.x + 1.0, 0.0, 1.0);
        float a = h > 0.0 ? mix(${n2(DOT.dim)}, 1.0, h) : mix(${n2(DOT.floor)}, ${n2(DOT.dim)}, low * low);
        a = mix(a, 1.0, lit) * fall; h = mix(h, 1.0, lit * 0.85);
        float rad = mix(${n2(DOT.min)}, ${n2(DOT.max)}, h);
        // the dot is printed on the jelly, so it stretches and squashes with it
        float wide = 1.0;
        if (dot(off, off) > 0.01) {
        vec2 t = 1.0 / uSheet, mid = (at0 + 0.5) * t;
        vec2 dx = (texture2D(uS, mid + vec2(t.x, 0.0)).xy - texture2D(uS, mid - vec2(t.x, 0.0)).xy) / (2.0 * uCell);
        vec2 dy = (texture2D(uS, mid + vec2(0.0, t.y)).xy - texture2D(uS, mid - vec2(0.0, t.y)).xy) / (2.0 * uCell);
        dx = clamp(dx, -0.45, 0.45); dy = clamp(dy, -0.45, 0.45);
        vec4 F = vec4(1.0 + dx.x, dy.x, dx.y, 1.0 + dy.y);
        vBack = vec4(F.w, -F.y, -F.z, F.x) / max(F.x * F.w - F.y * F.z, 0.1);
        wide = max(length(F.xy), length(F.zw));
        }
        vec3 ink = h < 0.45 ? mix(${ink3(DOT.tea[0])}, ${ink3(DOT.tea[1])}, h / 0.45) : mix(${ink3(DOT.tea[1])}, ${ink3(DOT.tea[2])}, (h - 0.45) / 0.55);
        vec2 at = home + off + ${PAD.toFixed(1)};
        gl_Position = vec4((at / uBox * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
        gl_PointSize = 2.0 * (rad * uPx * wide + 1.5);
        vDot = vec3(at.x * uPx, (uBox.y - at.y) * uPx, rad * uPx);
        vInk = vec4(ink * a * gainAt((id.x + 0.5) / uGrid.x), a);
      }`;
    const fxDotFrag = `precision highp float; varying vec3 vDot; varying vec4 vInk, vBack;
      void main(){
        vec2 d = gl_FragCoord.xy - vDot.xy, q = vec2(d.x, -d.y);                  // the sheet's y runs down the page
        q = vec2(dot(vBack.xy, q), dot(vBack.zw, q));
        float far = length(q), px = far > 1e-3 ? length(d) / far : 1.0;           // px: back to screen pixels, so the edge stays one pixel soft
        gl_FragColor = vInk * clamp((vDot.z - far) * px + 0.5, 0.0, 1.0);
      }`;

    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const program = (frag, vs = vert) => {
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, frag));
      gl.bindAttribLocation(pr, 0, "p");
      gl.linkProgram(pr);
      return { pr, u: null };
    };
    // Every program is started before any result is asked for (25 Dec 2026,
    // Jay: smoother site), so the browser can prepare them side by side
    // instead of holding the page up for each in turn.
    const ready = (P) => {
      const pr = P.pr;
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
      const u = P.u = {};
      for (let i = 0, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < n; i++) {
        const name = gl.getActiveUniform(pr, i).name;
        u[name] = gl.getUniformLocation(pr, name);
      }
      return true;
    };
    // A tiny render of the bare flow's three values, read back to steady it.
    const probeFrag = head + flow + `void main(){ gl_FragColor = vec4(flowField(uv), 1.0); }`;
    const probeP = program(probeFrag);
    const velP = program(velFrag), colP = program(colFrag), showP = program(showFrag), cellP = program(cellFrag), dotP = program(dotFrag), meterP = program(meterFrag), milkP = MILK > 0 ? program(milkFrag) : null;
    const divP = program(divFrag), duoP = program(duoFrag), jacP = program(jacFrag), gradP = program(gradFrag);
    // copies one texture into another of a different size (see resize())
    const copyP = program(head + "uniform sampler2D uT; void main(){ gl_FragColor = texture2D(uT, uv); }");
    const canFx = (!coarse || document.documentElement.classList.contains("has-intro")) && !matchMedia("(prefers-reduced-motion: reduce)").matches && gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) >= 2;
    let fxP = canFx && program(fxFrag), fxDotP = canFx && program(fxDotFrag, fxVert);
    if (![velP, colP, showP, cellP, dotP, meterP, ...(milkP ? [milkP] : []), divP, duoP, jacP, gradP, probeP, copyP].every(ready)) return fallback();
    if (fxP && !ready(fxP)) fxP = null;
    if (fxDotP && !ready(fxDotP)) fxDotP = null;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // A render target: a half-float texture with its framebuffer.
    const target = (w, h) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const f = smooth ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, half.HALF_FLOAT_OES, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return ok ? { tex, fb } : null;
    };
    const free = (t) => { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } };

    // Half resolution: sharp enough to see the water move. Slower machines
    // step down automatically (see "Adaptive quality" in frame()), so a PC
    // with modest graphics doesn't lag (Jay, 11 Nov 2026).
    const LEVELS = [
      { scale: 1 / 2, jacobi: 24 },   // as designed
      { scale: 1 / 2, jacobi: 8 },    // fewer pressure passes (warm-started, so still smooth)
      { scale: 1 / 3, jacobi: 8 },    // a third of the pixels; the CSS blur hides the difference
      { scale: 1 / 4, jacobi: 6 },
      { scale: 1 / 4, jacobi: 6, still: true },   // even that's too much: one picture of the dots, then nothing more is drawn (27 Dec 2026)
    ];
    // Where a slow machine ended up is remembered for the visit, so it doesn't
    // lag again at the start of every page (27 Dec 2026, Jay: laggy on a PC).
    let level = 0;
    try { level = Math.min(LEVELS.length - 1, Math.max(0, +sessionStorage.getItem("skyLevel") || 0)); } catch {}
    let SCALE = LEVELS[level].scale;
    let vel = [], col = [], prs = [], milk = [], div = null, duo = null, seen = null, cells = null, gridW = 0, gridH = 0, simW = 0, simH = 0, fresh = true, milkFresh = true;
    // the dots' own springs (see JELLY above): made the first time the mouse moves
    let fxOk = !!(fxP && fxDotP) && level < 3, fx = null, fxN = 0, fxBuf = null, fxW = 0, fxH = 0, spare = 0;
    let fxIn = 0, fxMoved = -1e9, fxT = 0, mx = 0, my = 0, tx = 0, ty = 0, mvx = 0, mvy = 0, hvx = 0, hvy = 0, fxHere = false, fxFlat = true, fxReach = JELLY.reach, flying = false;   // m: the press, t: the mouse, hv: the hand's speed
    const fxClear = () => { if (fx) fx.forEach(free); fx = null; };
    const fxMake = () => {
      spare = Math.ceil(JELLY.spare / cell); fxW = gridW + spare * 2; fxH = gridH + spare * 2;
      fx = [target(fxW, fxH), target(fxW, fxH)];
      if (!fx.every(Boolean)) { fxClear(); fxOk = false; return false; }
      if (fxN !== fxW * fxH) {
        fxN = fxW * fxH; fxBuf = fxBuf || gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf);
        gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from({ length: fxN }, (_, i) => i), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      }
      return true;
    };
    const fxOn = (now) => fxOk && !held && now - fxMoved < 3500;   // settled by then, also under a cursor that stays put
    // Every position the mouse reported since the last picture, not only the
    // last (26 Dec 2026, Jay: smoother). A mouse reports far more often than the
    // screen draws, so at 30 or 60 pictures a second a fast curve used to be
    // pressed into the jelly as straight pieces with corners.
    let path = [];                                  // [x, y, ms], in the sheet's px
    const along = (pts, f) => {                     // where the hand was at f (0 to 1) of the way through them, by time
      const at = pts[0][2] + (pts[pts.length - 1][2] - pts[0][2]) * f;
      let i = 1; while (i < pts.length - 1 && pts[i][2] < at) i++;
      const a = pts[i - 1], b = pts[i], k = b[2] > a[2] ? Math.min(1, Math.max(0, (at - a[2]) / (b[2] - a[2]))) : 1;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    };
    const fxStep = (now) => {
      const dt = Math.min(1 / 24, Math.max(1 / 240, (now - fxT) / 1000)); fxT = now;
      const here = cx !== null;
      const x = here ? cx * boxW - PAD : tx, y = here ? (1 - cy) * boxH - PAD : ty;
      if (here && !fxHere) { mx = tx = x; my = ty = y; mvx = mvy = hvx = hvy = 0; }          // just arrived: no streak from where it left
      fxHere = here;
      const last = path[path.length - 1], pts = here && path.length > 1 && Math.hypot(last[0] - x, last[1] - y) < 2
        ? [[tx, ty, path[0][2] - (last[2] - path[0][2]) / (path.length - 1)], ...path] : [[tx, ty, 0], [x, y, 1]];
      path = [];
      let far = 0; for (let i = 1; i < pts.length; i++) far += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      fxIn += ((here ? 1 : 0) - fxIn) * Math.min(1, dt * 14);
      const n = Math.max(Math.ceil(dt / JELLY.step - 0.12), Math.min(16, Math.ceil(far / 12))), h = dt / n;   // extra steps on fast moves keep the path round
      gl.viewport(0, 0, fxW, fxH);
      const u = fxP.u;
      gl.useProgram(fxP.pr);
      gl.uniform1i(u.uS, 0); gl.uniform2f(u.uGrid, fxW, fxH); gl.uniform1f(u.uSpare, spare); gl.uniform1f(u.uCell, cell);
      gl.uniform1f(u.uIn, fxIn); gl.uniform1f(u.uReach, fxReach); gl.uniform1f(u.uDt, dt / n);
      gl.activeTexture(gl.TEXTURE0);
      let wasX = tx, wasY = ty;
      for (let i = 0; i < n; i++) {
        const [gx, gy] = along(pts, (i + 1) / n), w = JELLY.follow, k = 1 - Math.exp(-h / 0.015);
        hvx += ((gx - wasX) / h - hvx) * k; hvy += ((gy - wasY) / h - hvy) * k; wasX = gx; wasY = gy;
        mvx += (w * w * (gx - mx) - 2 * w * (mvx - hvx * JELLY.lead)) * h; mvy += (w * w * (gy - my) - 2 * w * (mvy - hvy * JELLY.lead)) * h;
        const ox = mx, oy = my;
        mx += mvx * h; my += mvy * h;
        gl.uniform2f(u.uM, mx, my); gl.uniform2f(u.uM0, ox, oy); gl.uniform2f(u.uMv, mvx, mvy);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fx[1].fb); gl.bindTexture(gl.TEXTURE_2D, fx[0].tex);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        fx.reverse();
      }
      tx = x; ty = y;
    };
    const fxDraw = () => {
      const u = fxDotP.u;
      gl.useProgram(fxDotP.pr); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      tex(0, cells, u.uCells); tex(1, fx[0], u.uS);
      gl.uniform2f(u.uBox, boxW, boxH); gl.uniform2f(u.uSheet, fxW, fxH); gl.uniform1f(u.uSpare, spare); gl.uniform2f(u.uGrid, gridW, gridH);
      gl.uniform1f(u.uPx, dpx); gl.uniform1f(u.uCell, cell); gl.uniform3fv(u.uGain, shownGains());
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, fxBuf); gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
      // only the rows that can be seen: a few past the top, down to the fade
      const top = Math.max(0, spare - 8), end = Math.min(fxH, spare + Math.ceil(0.95 * (boxH - PAD * 2) / cell) + 1);
      gl.drawArrays(gl.POINTS, top * fxW, (end - top) * fxW);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND);
    };
    let dpx = 1, boxW = 0, boxH = 0, cell = DOT.cell, sized = false, ratio = 0;                 // the dots: pixels per CSS px, and the canvas in CSS px
    const resize = () => {
      sized = true; ratio = window.devicePixelRatio;
      const cw = layer.clientWidth + PAD * 2, ch = layer.clientHeight + PAD * 2;
      const w = Math.max(2, Math.round(cw * SCALE));
      const h = Math.max(2, Math.round(ch * SCALE));
      // The canvas itself is full size, for crisp dots; the liquid keeps its
      // own small size. Only the slowest machines draw the dots at 1x.
      // One canvas pixel is exactly one screen pixel (24 Dec 2026, Jay: "make
      // the dot matrix HD"): up to 3x, for phones, and the CSS size is set from
      // the pixels, since 90vh is rarely a whole number and stretching smears.
      dpx = level > 2 ? 1 : Math.min(window.devicePixelRatio || 1, 3);
      const W = Math.max(2, Math.round(cw * dpx)), H = Math.max(2, Math.round(ch * dpx));
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      if (boxW !== W / dpx || boxH !== H / dpx) {
        boxW = W / dpx; boxH = H / dpx;
        canvas.style.width = boxW + "px"; canvas.style.height = boxH + "px";
      }
      cell = Math.round(DOT.cell * dpx) / dpx;
      const gw = Math.max(1, Math.ceil((boxW - PAD * 2) / cell)), gh = Math.max(1, Math.ceil((boxH - PAD * 2) / cell));
      if (gw !== gridW || gh !== gridH || !cells) {
        free(cells); cells = target(gw, gh); gridW = gw; gridH = gh;
        if (!cells) return false;
        fxClear();
      }
      if (simW === w && simH === h && vel.length) return true;
      simW = w; simH = h;
      // A new size (the window, the scrollbar coming back after the intro,
      // or a step down in quality) used to start the liquid over, filled
      // straight from the flow, so the sky visibly reset (10 Dec 2026, Jay:
      // "the liquid sky shouldn't reload after the loading animation is
      // done"). Now what's there is stretched into the new textures and
      // carries on.
      const old = { vel, col, prs, milk, div, duo, seen };
      vel = [target(w, h), target(w, h)];
      col = [target(w, h), target(w, h)];
      prs = [target(w, h), target(w, h)];
      milk = MILK > 0 ? [target(w, h), target(w, h)] : [target(1, 1), target(1, 1)];   // off: no need for its memory
      div = target(w, h); duo = target(w, h);
      seen = target(w, h);
      const ok = [...vel, ...col, ...prs, ...milk, div, duo, seen].every(Boolean);
      const keep = ok && old.col.length && old.col[0] && old.vel[0] && copyP;
      if (keep) {
        const copy = (from, to) => { gl.useProgram(copyP.pr); gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, w, h);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform1i(copyP.u.uT, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
        copy(old.col[0], col[0]);
        copy(old.vel[0], vel[0]);
        if (MILK > 0 && old.milk[0]) copy(old.milk[0], milk[0]);
      } else {
        milkFresh = true;
        fresh = true;                                 // fill the colour straight from the flow
      }
      [...old.vel, ...old.col, ...old.prs, ...old.milk, old.div, old.duo, old.seen].forEach(free);
      return ok;
    };
    if (!resize()) return fallback();
    // Measured again only when its size can have changed (25 Dec 2026; it was
    // read every frame, which makes the browser settle the page's layout).
    const resized = () => { sized = false; };
    window.addEventListener("resize", resized, { passive: true });
    if ("ResizeObserver" in window) new ResizeObserver(resized).observe(layer);

    // The cursor, in texture units (y up). Each frame takes the stretch of
    // path since the last frame and pushes the water along it.
    let px = null, py = null, cx = null, cy = null;
    // The intro's flying glass is a finger too: skyFinger(x, y, diameter)
    // in page pixels pushes the liquid with a disc that size; while it holds
    // on the cursor is ignored, and taking hold starts fresh where it is (no
    // jump from the cursor's last spot). skyFinger(null) lets go.
    let fingerR = 1, held = false, disc = 0;
    skyFinger = (x, y, size) => {
      if (x === null) {
        if (flying) fxMoved = performance.now();
        cx = cy = px = py = null; fingerR = 1; held = flying = false; disc = 0; fxHere = false; rouse(); return;
      }
      const r = canvas.getBoundingClientRect();
      // He drags the jelly just as the cursor does (25 Dec 2026, Jay: "not
      // acting the same as cursor"), with a finger as wide as he is; where
      // the jelly can't run he still clears the liquid, as he used to.
      if (fxOk) {
        if (!flying) { flying = true; fxHere = false; }
        path = [];
        fxReach = Math.max(JELLY.reach, size * 0.3);
        cx = (x - r.left) / r.width; cy = 1 - (y - r.top) / r.height;
        fxMoved = performance.now(); rouse(); return;
      }
      disc = 1; fingerR = size / 2 / canvas.clientHeight;
      cx = (x - r.left) / r.width;
      cy = 1 - (y - r.top) / r.height;
      if (!held) { px = cx; py = cy; held = true; }
      rouse();
    };
    if (!coarse) {
      // Coming back to the page (another tab or app, or the mouse leaving the
      // window) starts fresh where the cursor is now. It used to count as one
      // huge move from where it left, dragging a streak through the sky
      // (24 Dec 2026, Jay). A real mouse never skips far after a pause, so a
      // long jump after one is a return too, whatever the browser told us.
      let ex = 0, ey = 0, et = 0;
      const letGo = () => { if (held || flying) return; if (cx !== null) { fxMoved = performance.now(); rouse(); } cx = cy = px = py = null; fxHere = false; path = []; };
      document.documentElement.addEventListener("mouseleave", letGo);
      document.addEventListener("visibilitychange", letGo);
      ["blur", "focus", "pageshow"].forEach((n) => window.addEventListener(n, letGo));
      window.addEventListener("pointermove", (e) => {
        if (e.pointerType === "touch" || held || flying) return;
        if (e.timeStamp - et > 200 && Math.hypot(e.clientX - ex, e.clientY - ey) > 80) letGo();
        ex = e.clientX; ey = e.clientY; et = e.timeStamp;
        const r = touchAt(), seen = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        (seen.length ? seen : [e]).forEach((c) => path.push([c.clientX - r.left - PAD, c.clientY - r.top - PAD, c.timeStamp]));
        if (path.length > 120) path = path.slice(-120);
      }, { passive: true });
      const touchAt = () => {
        const r = canvas.getBoundingClientRect();
        cx = (ex - r.left) / r.width;
        cy = 1 - (ey - r.top) / r.height;
        fxMoved = performance.now(); fxReach = JELLY.reach;
        rouse();
        return r;
      };
      // Scrolling slides the jelly under a cursor that stays put, so it rubs
      // just the same (it used to be left behind, then jump into a streak at
      // the next move). A leap down the page isn't a rub.
      let sy = window.scrollY;
      window.addEventListener("scroll", () => {
        const by = Math.abs(window.scrollY - sy); sy = window.scrollY;
        if (cx === null || held || flying) return;
        if (by > 250) fxHere = false;
        path = [];
        touchAt();
      }, { passive: true });
    }

    // Steady coverage (26 Nov 2026, Jay: "stop it fading or thinning"). The
    // noise has only a few big shapes on screen, so the share of the sky
    // that's coloured swung from almost nothing to about 40% as they drifted
    // (mean opacity 3 to 108 of 255 over 20 minutes, sometimes 78 to 11 in
    // five seconds). Four times a second the flow is drawn at 63 x 36 and
    // read back; the cut-off shift that gives exactly COVER (average
    // opacity) is found by halving the search, and the shift eases towards
    // it (now region by region, below).
    // Before: .verbose-backup/main-before-steady-cover.js
    const COVER = 0.26, PW = 63, PH = 36;   // 63 x 36 splits evenly into 3 x 3 regions
    const probeTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, probeTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, PW, PH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const probeFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, probeTex, 0);
    const probePx = new Uint8Array(PW * PH * 4);
    // Per region (26 Nov 2026, Jay: "still fading"): holding the whole sky's
    // total steady wasn't enough, since the few big shapes could drift out
    // of the part you see (the top still swung 21 to 90 of 255). So the sky
    // is split into GX x GY regions and each gets its own cut-off shift,
    // solved the same way; they're stored in a tiny texture whose smooth
    // (linear) filtering blends them, so there are no seams. Every region
    // keeps COVER, and the shapes still flow through.
    const GX = 3, GY = 3, CW = PW / GX, CH = PH / GY;
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const cover = (L, gx, gy) => {
      let sum = 0;
      for (let y = gy * CH; y < (gy + 1) * CH; y++) for (let x = gx * CW; x < (gx + 1) * CW; x++) {
        const i = (y * PW + x) * 4;
        const f = probePx[i] / 255, rx = probePx[i + 1] / 255, z = probePx[i + 2] / 255;
        let o = ss(0.45 - L, 0.85 - L, f) * 0.85;
        let a = ss(0.42 - L, 0.78 - L, rx) * 0.4; o = a + o * (1 - a);
        a = ss(0.45 - L, 0.85 - L, z) * 0.22; o = a + o * (1 - a);
        sum += o;
      }
      return sum / (CW * CH);
    };
    const lifts = new Float32Array(GX * GY), liftGoals = new Float32Array(GX * GY), liftBytes = new Uint8Array(GX * GY * 4);
    let lifted = false, probed = -1e9;
    const liftTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, liftTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GX, GY, 0, gl.RGBA, gl.UNSIGNED_BYTE, liftBytes);
    const probe = (time, aspect) => {
      gl.useProgram(probeP.pr);
      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
      gl.viewport(0, 0, PW, PH);
      gl.uniform1f(probeP.u.uTime, time); gl.uniform1f(probeP.u.uAspect, aspect);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const probeRead = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
      gl.readPixels(0, 0, PW, PH, gl.RGBA, gl.UNSIGNED_BYTE, probePx);
      for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
        let lo = -0.15, hi = 0.4;
        for (let k = 0; k < 11; k++) { const m = (lo + hi) / 2; if (cover(m, gx, gy) < COVER) lo = m; else hi = m; }
        liftGoals[gy * GX + gx] = (lo + hi) / 2;
      }
      if (!lifted) { lifts.set(liftGoals); lifted = true; }
    };
    const easeLifts = (k) => {
      let changed = false;
      for (let i = 0; i < lifts.length; i++) {
        lifts[i] += (liftGoals[i] - lifts[i]) * k;
        const v = Math.round(Math.min(1, Math.max(0, (lifts[i] + 0.15) / 0.55)) * 255);
        if (v !== liftBytes[i * 4]) { liftBytes[i * 4] = v; changed = true; }
      }
      if (!changed) return;
      gl.bindTexture(gl.TEXTURE_2D, liftTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GX, GY, gl.RGBA, gl.UNSIGNED_BYTE, liftBytes);
    };

    // The whole sky is held to LIGHT; left, middle and right are evened three quarters of the way,
    // so its shapes still come and go.
    const gains = new Float32Array([1, 1, 1]), gainGoals = [1, 1, 1];
    let metered = false;
    // Stepped down to one pixel per CSS pixel the dots sit a little further
    // apart and came out about a sixth darker; they're lit up by as much.
    const shown3 = new Float32Array(3);
    const shownGains = () => {
      const full = Math.min(window.devicePixelRatio || 1, 3), wide = Math.round(DOT.cell * full) / full, k = dpx < full ? 0.95 * (cell / wide) ** 2 : 1;
      for (let i = 0; i < 3; i++) shown3[i] = gains[i] * k;
      return shown3;
    };
    const meter = () => {
      gl.useProgram(meterP.pr);
      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb); gl.viewport(0, 0, PW, PH);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, cells.tex); gl.uniform1i(meterP.u.uCells, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const meterRead = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, probeFb);
      gl.readPixels(0, 0, PW, PH, gl.RGBA, gl.UNSIGNED_BYTE, probePx);
      const part = [0, 0, 0];
      for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) part[Math.floor(x / CW)] += probePx[(y * PW + x) * 4] / 255 / (CW * PH);
      const all = Math.max(0.01, (part[0] + part[1] + part[2]) / 3);
      part.forEach((v, i) => { gainGoals[i] = Math.min(1.5, Math.max(0.6, LIGHT / all * Math.pow(all / Math.max(0.01, v), 0.75))); });
      if (!metered) { gains.set(gainGoals); metered = true; }
    };
    const easeGains = (k) => { for (let i = 0; i < 3; i++) gains[i] += (gainGoals[i] - gains[i]) * k; };

    const pass = (p, out, bind) => {
      gl.useProgram(p.pr);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fb : null);
      gl.viewport(0, 0, out ? simW : canvas.width, out ? simH : canvas.height);
      bind(p.u);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const tex = (unit, t, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(loc, unit); };

    const clear = (t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); };
    let visible = true, raf = 0, lastPush = -1e9, shown = false;
    const born = performance.now();
    const start = born - Math.max(0, Date.now() - skyEpoch);   // the visit's clock, not this page's
    let prevNow = null;
    // Adaptive quality: average the time between frames over about a second;
    // if it stays above 22ms (under ~45fps) the graphics chip is struggling,
    // so step down one level. Skips the first 2.5s (page load) and resets
    // after the tab was hidden or the sky was off screen.
    // An even 30 a second isn't struggling: that's the browser or the Mac saving
    // power (Low Power Mode, Energy Saver), and drawing less doesn't speed it up.
    // It used to count as slow, so a few seconds after the cursor started moving
    // the dots dropped to half resolution: a visible reset and dim (26 Dec 2026, Jay).
    // Four holes closed (27 Dec 2026, Jay: laggy on a PC). Frames over a quarter
    // of a second were thrown out, so the slowest machines never stepped down at
    // all. It didn't look while the page was at rest. An even 30 a second was
    // always taken for power saving, but a PC that just misses 60 is held to
    // exactly that too; away from Apple it now steps down, though never as far
    // as the last two levels on that alone. And each page began again at the top.
    const apple = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
    let lastT = 0, slowSum = 0, slowN = 0, slowMs = 0, even = 0;
    const adapt = (now, still) => {
      const gap = lastT ? now - lastT : 0;
      lastT = now;
      if (!gap || gap > 2000 || now - born < 2500 || level >= LEVELS.length - 1) return;
      const g = Math.min(gap, 250);                                         // one long hiccup isn't a slow machine
      slowSum += g / (still ? 90 : 22); slowMs += g; slowN++; if (gap > 30 && gap < 37) even++;
      if (slowN < 60 && !(slowMs > 1200 && slowN > 7)) return;
      const by = slowSum / slowN, capped = even > slowN * 0.85;             // by: over 1 is too slow
      slowSum = slowMs = slowN = even = 0;
      if (by <= 1 || (capped && (apple || level > 1))) return;
      level = Math.min(LEVELS.length - 1, level + (by > 2.5 ? 2 : 1));
      SCALE = LEVELS[level].scale; sized = false;
      if (level > 2) { fxOk = false; fxClear(); }                           // the jelly rests
      try { sessionStorage.setItem("skyLevel", String(level)); } catch {}
    };
    // At most about 60 frames a second: on a 120Hz screen every other
    // frame is skipped, halving the graphics work for no visible change.
    // At rest (25 Nov 2026, Jay: smoother, less heavy): once the water has
    // calmed (5s after the cursor last pushed it) the velocity is all but
    // zero, so its pass is skipped and the slow drift is drawn about 30
    // times a second instead of 60. It looks the same; the first push of
    // the cursor wakes it fully. The dissolve rate follows real time, so it
    // doesn't change with the frame rate.
    // Lighter still (25 Dec 2026, Jay). Between two drawings at rest it sleeps
    // on a timer instead of waking for every screen refresh (rouse() ends the
    // sleep when the cursor moves). And the water counts as still once its
    // speed really is nothing (speed: the fastest push so far, losing 3% a
    // frame as the water does), at the latest 5s after the last push: a slow
    // stroke settles in about 3s. Its last crawl, under a third of a pixel a
    // frame, needs only 8 pressure steps.
    const STILL = 1e-5, CRAWL = 2.5e-4;
    let drawn = 0, liquidAt = -1e9, calmed = false, speed = 0, nap = 0, slept = false;
    let asked = 0, turn = false, frozen = false, lastHeld = -1e9;
    const rouse = () => {
      if (nap) { clearTimeout(nap); nap = 0; kick(); }
      else if (frozen && held) kick();                                      // the intro's glass still parts a still sky
    };
    const pushing = () => {
      if (cx === null || px === null || Math.hypot(cx - px, cy - py) <= 0.0004) return false;
      // the mouse further down the page than the sky reaches moves no water
      return held;                                  // only the intro's glass pushes the liquid now; the cursor plays with the dots (see JELLY)
    };
    const restMs = () => (level ? 43 : 28);                                  // the slow drift, on a machine that struggles: about 20 a second
    const frame = (now) => {
      raf = 0;
      if (!visible || document.hidden) { lastT = 0; return; }
      const atRest = (speed < STILL || now - lastPush > 5000) && !held && !pushing();
      const still = atRest && !(fxOk && now - fxMoved < 3500);           // moving jelly is drawn on every frame, even at 120 a second, so it keeps up with the hand
      if (!slept && now - drawn < (still ? restMs() + 2 : atRest && !level ? 6 : 14)) { raf = requestAnimationFrame(frame); return; }
      slept = false;
      const step = drawn ? Math.min(4, (now - drawn) / (1000 / 60)) : 1;
      drawn = now;
      adapt(now, still); if (held) lastHeld = now;
      if (atRest && !calmed) { vel.forEach(clear); calmed = true; }
      if (!atRest) calmed = false;
      if (!sized || ratio !== window.devicePixelRatio) { if (!resize()) return fallback(); liquidAt = -1e9; }
      const aspect = simW / simH;
      // Read back one picture after it was drawn, when the graphics chip has
      // long finished it. Read straight away, the page stood still until the
      // chip had caught up, twice at a time (27 Dec 2026, PC lag).
      if (asked) { if (asked > 1) meterRead(); else probeRead(); asked = 0; }
      if (!lifted) { probed = now; probe((now - start) / 1000, aspect); probeRead(); }
      easeLifts(1 - Math.pow(0.04, step / 60)); easeGains(1 - Math.pow(0.001, step / 60));   // quick, or it lags behind the drift   // eases most of the way in about a second
      // This frame's push, capped so a flick doesn't tear the water.
      let on = 0, vx = 0, vy = 0, clr = 1;
      if (cx !== null && px !== null) {
        vx = cx - px; vy = cy - py;
        const sp = Math.hypot(vx * aspect, vy), cap = 0.03;
        if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
        on = sp > 0.0004 && held ? 1 : 0;
        // the glass clears the liquid only as fast as it moves through it
        // (cubed: crawling off the start it barely touches it)
        if (held) { const f = Math.min(1, sp / (0.1 * fingerR)); clr = f * f * f; }
      }
      if (!atRest) pass(velP, vel[1], (u) => {
        tex(0, vel[0], u.uV);
        gl.uniform1f(u.uAspect, aspect);
        gl.uniform1f(u.uOn, on);
        gl.uniform1f(u.uR, fingerR); gl.uniform1f(u.uDisc, disc); gl.uniform1f(u.uClr, clr);
        gl.uniform4f(u.uSeg, px ?? 0, py ?? 0, cx ?? 0, cy ?? 0);
        gl.uniform2f(u.uVel, vx, vy);
        gl.uniform2f(u.uPad, 48 / boxW, 48 / boxH);   // the CSS overhang
      });
      if (!atRest) vel.reverse();
      // The pressure step, only while the water is still moving from the
      // cursor (it calms to nothing within a few seconds).
      if (on) { lastPush = now; speed = Math.max(speed, Math.hypot(vx, vy)); }
      if (!atRest) {
        const tw = 1 / simW, th = 1 / simH;
        pass(divP, div, (u) => { tex(0, vel[0], u.uV); gl.uniform2f(u.uTx, tw, th); });
        pass(duoP, duo, (u) => { tex(0, div, u.uD); gl.uniform2f(u.uTx, tw, th); });
        const steps = speed < CRAWL ? Math.min(8, LEVELS[level].jacobi) : LEVELS[level].jacobi;
        gl.useProgram(jacP.pr);
        tex(1, duo, jacP.u.uD); gl.uniform2f(jacP.u.uTx, tw, th); gl.uniform1i(jacP.u.uP, 0);
        gl.viewport(0, 0, simW, simH);
        gl.activeTexture(gl.TEXTURE0);
        for (let i = 0; i < steps; i += 2) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, prs[1].fb);
          gl.bindTexture(gl.TEXTURE_2D, prs[0].tex);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          prs.reverse();
        }
        pass(gradP, vel[1], (u) => { tex(0, vel[0], u.uV); tex(1, prs[0], u.uP); gl.uniform2f(u.uTx, tw, th); });
        vel.reverse();
        speed *= 0.97;
      } else if (lastPush > 0) { prs.forEach(clear); lastPush = -1e9; speed = 0; }
      // The liquid drifts slowly, so at rest 30 pictures a second are enough
      // (as when nothing moves), even while the jelly is drawn at 60 or 120
      // (25 Dec 2026, Jay: "make it lighter").
      if (!atRest || still || fresh || now - liquidAt > 28) {
      const flowed = Math.min(4, (now - liquidAt) / (1000 / 60)); liquidAt = now;
      // It starts as it will go on (26 Dec 2026, Jay: "resetting and dimming
      // after loading"): what's shown is the flow blended over its last few
      // seconds, but the first picture was the bare flow, sharper and brighter,
      // and it melted into the blend just as the page came in. So the first
      // time, the last 4 seconds are run through at once.
      if (fresh) for (let i = 0; i <= 20; i++) {
        pass(colP, col[1], (u) => {
          tex(0, col[0], u.uC); tex(1, vel[0], u.uV);
          gl.uniform1f(u.uAspect, aspect); gl.uniform1f(u.uTime, (now - start) / 1000 - (20 - i) * 0.2);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, liftTex); gl.uniform1i(u.uLiftT, 2);
          gl.uniform1f(u.uK, i ? 1 - Math.pow(1 - 0.012, 12) : 1);
          gl.uniform1f(u.uOn, 0); gl.uniform1f(u.uR, 1); gl.uniform1f(u.uDisc, 0); gl.uniform1f(u.uClr, 1);
          gl.uniform4f(u.uSeg, 0, 0, 0, 0);
        });
        col.reverse();
      }
      pass(colP, col[1], (u) => {
        tex(0, col[0], u.uC);
        tex(1, vel[0], u.uV);
        gl.uniform1f(u.uAspect, aspect);
        gl.uniform1f(u.uTime, (now - start) / 1000);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, liftTex); gl.uniform1i(u.uLiftT, 2);
        gl.uniform1f(u.uK, fresh ? 0 : 1 - Math.pow(1 - 0.012, flowed));       // dissolves back over a few seconds
        gl.uniform1f(u.uOn, on);
        gl.uniform1f(u.uR, fingerR); gl.uniform1f(u.uDisc, disc); gl.uniform1f(u.uClr, clr);
        gl.uniform4f(u.uSeg, px ?? 0, py ?? 0, cx ?? 0, cy ?? 0);
      });
      const ts = (now - start) / 1000, dt = prevNow === null ? 1 / 60 : Math.min(0.05, Math.max(0, (now - prevNow) / 1000));
      prevNow = now;
      if (MILK > 0) pass(milkP, milk[1], (u) => {
        tex(0, milk[0], u.uM);
        tex(1, vel[0], u.uV);
        gl.uniform1f(u.uAspect, aspect);
        gl.uniform1f(u.uTime, ts);
        gl.uniform1f(u.uDt, dt);
        gl.uniform1f(u.uFresh, milkFresh ? 1 : 0);
      });
      if (MILK > 0) { milkFresh = false; milk.reverse(); }
      col.reverse();
      fresh = false;
      pass(showP, seen, (u) => { tex(0, col[0], u.uC); tex(1, milk[0], u.uM); gl.uniform2f(u.uOff, 4 / boxW, 4 / boxH); });
gl.viewport(0, 0, gridW, gridH);
      gl.useProgram(cellP.pr);
      gl.bindFramebuffer(gl.FRAMEBUFFER, cells.fb);
      tex(0, seen, cellP.u.uS); gl.uniform2f(cellP.u.uBox, boxW, boxH); gl.uniform1f(cellP.u.uCell, cell);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      if (!metered) { meter(); meterRead(); }                                                // the first picture is already at the right light
      px = cx; py = cy;
      const moving = fxOn(now) && (fx || fxMake());
      if (moving) { fxStep(now); fxDraw(); fxFlat = false; } else {
      if (fx && !fxFlat) { fx.forEach(clear); fxFlat = true; }              // all but flat by now: rest there until it's touched again
      // the dots, only where there can be any: not the overhang, nor below the fade
      const reach = Math.ceil((PAD + 0.95 * (boxH - PAD * 2) + cell) * dpx);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(PAD * dpx), Math.max(0, canvas.height - reach), Math.ceil((boxW - PAD * 2) * dpx) + 1, reach - Math.floor(PAD * dpx));
      pass(dotP, null, (u) => { tex(0, cells, u.uCells); gl.uniform2f(u.uBox, boxW, boxH); gl.uniform2f(u.uGrid, gridW, gridH); gl.uniform1f(u.uPx, dpx); gl.uniform1f(u.uCell, cell); gl.uniform3fv(u.uGain, shownGains()); });
      gl.disable(gl.SCISSOR_TEST);
      }
      if (now - probed > 125) { probed = now; turn = !turn; if (turn) { meter(); asked = 2; } else { probe((now - start) / 1000, aspect); asked = 1; } }   // each four times a second
      if (waiting) { warmed = true; raf = 0; return; }                      // warmed up: hold here, unseen
      if (!shown) {
        shown = true;
        if (layer.classList.contains("sky--instant")) layer.classList.add("is-on");          // already seen this visit: just there
        else requestAnimationFrame(() => layer.classList.add("is-on"));                      // fade in once there's a picture
        try { sessionStorage.setItem("skySeen", "1"); } catch {}
      }
      frozen = Boolean(LEVELS[level].still) && !held && now - lastHeld > 4000;
      if (frozen) { asked = 0; return; }
      if (still) nap = setTimeout(() => { nap = 0; slept = true; kick(); }, restMs());
      else raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf && !nap && visible && !document.hidden && !(waiting && warmed)) raf = requestAnimationFrame(frame); };
    if ("IntersectionObserver" in window) {
      new IntersectionObserver((es) => { visible = es[0].isIntersecting; kick(); }).observe(layer);
    }
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("resize", () => { if (frozen) kick(); });
    kick();
    return () => { waiting = false; kick(); };
  };
  // Started straight away, even under the logo intro: its shader is set up
  // before the intro starts moving, and it's already flowing behind the
  // white cover, so it's there with everything else when the site fades in.
  // Not on the case studies (Jay, 8 Nov 2026): they open straight onto the
  // work, on plain white.
  // No sky on the case studies or the dark side project pages.
  // The secret page ([data-secret], the Side projects page since 26 Nov 2026)
  // shown under the home page's peel, in an iframe. When the peel finishes,
  // the home page hands the screen to this already loaded copy instead of
  // reloading (see "Peel corner"); its links open in the whole window. If a
  // page with a sky is ever used there, its sky is built and warmed while
  // hidden and fades in on the hand-over (sky(true)).
  const skyHere = !/\b(cs--|page-side)/.test(document.body.className);   // the whole site went dark on 10 Dec 2026; page-dark pages keep the sky, recoloured   // page-dark: About, dark with no sky (26 Nov 2026)
  const underPeel = (() => { try { return !!(window.frameElement && window.frameElement.classList.contains("peel__frame")); } catch { return false; } })();
  // On touch screens the sky starts once the page has arrived (3 Dec 2026,
  // mobile load): building it (the graphics context, programs and textures)
  // took about 300ms of a phone's main thread, right under the arrival
  // fade. It fades in by itself once drawn. The intro still needs it at once.
  if (skyHere && !underPeel) {
    const de = document.documentElement;
    let seen = false;
    try { seen = sessionStorage.getItem("skySeen") === "1"; } catch {}
    // once the sky has been seen this visit it's built at once, so it's
    // there with the page rather than popping in a second later
    if (coarse && !seen && !de.classList.contains("has-intro") && !de.classList.contains("intro-wait")) {
      setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback(() => sky(), { timeout: 600 }) : sky()), 1100);
    } else sky();
  }
  if (underPeel) {
    const base = document.createElement("base");
    base.target = "_top";
    document.head.prepend(base);
    const release = skyHere ? sky(true) : null;
    addEventListener("message", (e) => {
      if (e.origin === location.origin && e.data === "peel:open" && release) release();
    });
  }

  /* Draft mode shows .todo-shot placeholders: local previews (and file://),
     or any URL with ?draft. On jayho.fyi they stay hidden. */
  const local = ["localhost", "127.0.0.1", "::1", ""].includes(window.location.hostname);
  if (local || /[?&]draft\b/.test(window.location.search)) {
    document.documentElement.classList.add("is-draft");
  }

  /* ---------- Reveal on scroll ---------- */
  const revealEls = document.querySelectorAll(".reveal");
  if (revealEls.length && "IntersectionObserver" in window && !prefersReduced) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -8% 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-in"));
  }

  /* ---------- Nav border on scroll ---------- */
  const nav = document.querySelector(".nav");
  if (nav) {
    const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    /* Case studies below 1200px stack the nav and the section tabs (113px on
       a phone). Scrolling down tucks the nav away and the tabs slide up to
       the top; any scroll up brings it back (polish, 10 Nov 2026). */
    // Off since 3 Dec 2026: phones no longer show the section tabs, so the
    // island stays put like on every other page.
    if (false && document.body.classList.contains("has-toc")) {
      const narrow = window.matchMedia("(max-width: 767px)");
      const root = document.documentElement;
      let lastY = window.scrollY;
      window.addEventListener("scroll", () => {
        const y = window.scrollY, dy = y - lastY;
        if (Math.abs(dy) < 6) return;                     // ignore jitter
        lastY = y;
        const tuck = narrow.matches && dy > 0 && y > 160 && !nav.classList.contains("is-open");
        root.classList.toggle("nav-tucked", tuck);
      }, { passive: true });
      narrow.addEventListener("change", (e) => { if (!e.matches) root.classList.remove("nav-tucked"); });
    }
  }

  /* ---------- Logo animation ----------
     The logo is one posable figure (logo-src/rig.py draws the same figure as
     still frames). makeFigure() builds it inline and animates it live. It
     acts through facial expression, blocked out in key poses (anticipation,
     action, overshoot, settle), with physics doing the secondary motion:
       - the pupils hang on springs inside the eyes, so when the body jolts,
         hops or leans they lag behind and wobble back into place
       - the drink is a small shallow-water simulation (see "Liquid" below)
       - squash and stretch on the cup
     Mood: chill. Relaxed half-lidded eyes with a hint of a smile, a slow
     lazy blink, an easy sway, and an unhurried glance over.
     Frames only run while something is moving, so at rest it costs nothing.
     Where it plays:
       - a short intro the first time the site opens in a visit (or with
         ?intro): a big figure in the middle of a blank screen blasts off
         into the nav logo's corner, does a little hop there, and the site
         fades in around it (about 1.8s)
       - hovering or focusing the nav logo: one of five moves, at random
     The plain logo <img> stays as the fallback; under reduced motion only
     the ?intro link plays anything. */
  const NS = "http://www.w3.org/2000/svg";
  const SCLERA = "M33.3336 460.225C75.3699 494.384 143.013 478.455 184.42 424.648C225.826 370.841 225.315 299.53 183.279 265.372C141.243 231.213 73.5994 247.141 32.1931 300.949C31.9697 301.239 31.7475 301.53 31.5265 301.821C4.89342 336.935 -4.01336 379.326 4.6985 413.963C9.3107 432.3 18.8611 448.465 33.3336 460.225Z";
  const EYE_DX = 155.758;
  const EYE_C = [115.2, 366];                               // centre of an eye
  // Each eye is one group: the white and pupil (blended into each other, as
  // Jay drew them), then that eye's own lids on top, so lids always move and
  // stack with their eye.
  const eyeMarkup = (i) => `<g data-eye="${i}" transform="translate(${EYE_DX * i} 0)"><g data-eyescale>
    <clipPath id="lg-sclera${i}"><path d="${SCLERA}"/></clipPath>
    <g style="mix-blend-mode:hard-light">
      <path d="${SCLERA}" fill="#FFFCFF"/>
      <g clip-path="url(#lg-sclera${i})"><path data-pupil fill="#0B091E"/></g>
    </g>
    <g clip-path="url(#lg-sclera${i})">
      <path data-lid fill="url(#lg-lid)"/><path data-lash stroke="#4C2D0E" stroke-width="7" stroke-linecap="round"/>
    </g></g></g>`;

  const E = {
    inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    out: (t) => 1 - Math.pow(1 - t, 3),
    in: (t) => t * t * t,
    back: (t) => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },   // overshoots, settles
    spring: (t) => 1 - Math.exp(-6.5 * t) * Math.cos(13 * t),                                          // wobbles in
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Build one figure. `id` keeps its gradients and clips apart from any
  // other figure on the page.
  const makeFigure = (id, className) => {
    // The nav logo is drawn at about a twentieth of this size, so its last
    // ripples are far smaller than a pixel: it settles once nothing on it moves
    // by a fiftieth of one, seconds sooner (25 Dec 2026, lighter).
    const STILL = className.includes("nav__logo") ? 0.3 : 0.04;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", "0 0 540 639");
    svg.setAttribute("width", "540");                    // gives it the logo's proportions
    svg.setAttribute("height", "639");
    svg.setAttribute("fill", "none");                    // outlines (the rim) stay hollow
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.innerHTML = `<defs>
      <linearGradient id="lg-glass" x1="34" y1="0" x2="530" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#E4F3F6" stop-opacity=".62"/><stop offset=".09" stop-color="#E4F3F6" stop-opacity=".26"/><stop offset=".3" stop-color="#E4F3F6" stop-opacity=".1"/><stop offset=".72" stop-color="#E4F3F6" stop-opacity=".08"/><stop offset=".92" stop-color="#E4F3F6" stop-opacity=".22"/><stop offset="1" stop-color="#E4F3F6" stop-opacity=".55"/></linearGradient>
      <linearGradient id="lg-latte" x1="152.196" y1="323.496" x2="281.227" y2="546.984" gradientUnits="userSpaceOnUse"><stop stop-color="#DFC9A6"/><stop offset="0.72959" stop-color="#E7C39E"/></linearGradient>
      <linearGradient id="lg-coffee" x1="411.5" y1="291.504" x2="281" y2="618.004" gradientUnits="userSpaceOnUse"><stop stop-color="#E6C39E"/><stop offset="1" stop-color="#4C2D0E"/></linearGradient>
      <linearGradient id="lg-straw" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#FFFFFF"/><stop offset=".55" stop-color="#F7F7F7"/><stop offset="1" stop-color="#E4E6E7"/></linearGradient>
      <linearGradient id="lg-lid" x1="0" y1="245" x2="0" y2="487" gradientUnits="userSpaceOnUse"><stop stop-color="#9A6A3C"/><stop offset="1" stop-color="#7A5230"/></linearGradient>
      <linearGradient id="lg-shine" x1="0" y1="150" x2="0" y2="560" gradientUnits="userSpaceOnUse"><stop stop-color="#FFFFFF" stop-opacity=".7"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
      <clipPath id="lg-inside"><path d="M50.7266 0H511.727V550.294C511.727 587.581 408.469 617.808 281.228 617.808C153.988 617.808 50.8393 587.581 50.8393 550.294Z"/></clipPath>
      <clipPath id="lg-below"><path d="M0 193H540V953H0Z"/></clipPath>
      <clipPath id="lg-above"><path d="M-60 -700H800V193H-60Z"/></clipPath>
      <mask id="lg-rimfront" maskUnits="userSpaceOnUse" x="0" y="0" width="540" height="639"><rect x="0" y="116.963" width="540" height="40" fill="#fff"/></mask>
    </defs>
    <g data-ground><ellipse data-cast cx="332" cy="590" rx="262" ry="50" fill="#1B3A5C" fill-opacity=".14"/><ellipse data-contact cx="291" cy="592" rx="252" ry="58" fill="#1B3A5C" fill-opacity=".34"/></g>
    <g data-body>
      <path d="M529.466 576.294C529.466 610.586 418.575 638.385 281.784 638.385C144.993 638.385 34.1016 610.586 34.1016 576.294V133.448C34.1016 122.112 44.0917 112.922 56.4153 112.922H507.152C519.476 112.922 529.466 122.112 529.466 133.448Z" fill="url(#lg-glass)" stroke="#E4F3F6" stroke-opacity=".7" stroke-width="4"/>
      <ellipse cx="281.782" cy="116.963" rx="237.641" ry="17.447" fill="#E4F3F6" fill-opacity=".16"/>
      <ellipse cx="281.782" cy="116.963" rx="232" ry="14.6" stroke="#DAF9FC" stroke-width="5.6"/>
      <!-- the glass's thick base, the floor inside, and the last drop: drawn under
           the drink, so they only show as it's drunk (flat shapes, no outlines) -->
      <path d="M34.1 576.3C34.1 610.6 145 638.4 281.8 638.4C418.6 638.4 529.5 610.6 529.5 576.3V556A247.7 44 0 0 1 34.1 556Z" fill="#E4F3F6" fill-opacity=".34"/>
      <g clip-path="url(#lg-inside)">
      <ellipse cx="281.8" cy="556" rx="247.7" ry="44" fill="#E4F3F6" fill-opacity=".12"/>
      <ellipse cx="281.8" cy="553" rx="214" ry="33" fill="#E4F3F6" fill-opacity=".2"/>
      <g data-drop opacity="0"><ellipse cx="300" cy="572" rx="64" ry="12" fill="#D9BE98"/>
      <ellipse cx="304" cy="574" rx="44" ry="7" fill="#C49E74"/>
      <ellipse cx="284" cy="569" rx="16" ry="2.6" fill="#FFFFFF" fill-opacity=".8"/></g>
      </g>
      <g clip-path="url(#lg-inside)"><g data-drink clip-path="url(#lg-below)">
        <rect x="40" y="-60" width="480" height="709" fill="url(#lg-latte)"/>
        <path data-wave d="M166.032 408.512C188.626 408.512 191.991 434.804 223.631 434.804C255.271 434.804 273.949 419.516 281.226 408.512C294.749 377.025 307.185 434.804 338.825 434.804C370.465 434.804 369.923 405.824 396.421 408.512C406.157 411.018 431.035 461.063 454.02 434.804C477.005 408.546 495.998 416.122 506.208 411.315L511.617 408.512H560V680H0V408.512H50.8393C59.2069 419.919 87.9358 442.818 108.437 434.804C128.937 426.791 112.493 408.512 166.032 408.512Z" fill="url(#lg-coffee)"/>
      </g>
      <path data-surface fill="#EBD6B4"/></g>
      <g clip-path="url(#lg-above)"><g data-straw>
        <path d="M538.279 18.9721L345.4 560L287.4 560L485.867 3.1615Z" fill="url(#lg-straw)"/>
        <ellipse cx="3.35588" cy="27.3723" rx="3.35588" ry="27.3723" transform="matrix(0.335799 -0.941934 0.957387 0.288808 484.75 6.32812)" fill="#9F9999"/>
        <ellipse cx="2.91432" cy="23.8686" rx="2.91432" ry="23.8686" transform="matrix(0.335799 -0.941934 0.957387 0.288808 488.227 7.00781)" fill="#767676"/>
      </g></g>
      <rect x="40" y="150" width="7" height="400" rx="3.5" fill="url(#lg-shine)"/>
      <ellipse cx="281.782" cy="116.963" rx="232" ry="14.6" stroke="#DAF9FC" stroke-width="5.6" mask="url(#lg-rimfront)"/>
      <g data-eyes>${eyeMarkup(0)}${eyeMarkup(1)}</g>
      <g data-horn transform="translate(196 528) scale(-1 1) rotate(-9)" style="display:none"><g data-horn-pop>
        <path data-horn-tube stroke="#FF6B5B" stroke-width="52" stroke-linecap="round" stroke-linejoin="round"/>
        <path data-horn-tube stroke="#FFC83D" stroke-width="52" stroke-dasharray="34 38" stroke-linejoin="round"/>
        <path d="M-6 -30L64 -24L64 24L-6 30Z" fill="#FFF3D1"/>
        <path d="M48 -25L64 -24L64 24L48 25Z" fill="#F2B53A"/>
      </g></g>
      <g data-straw><g data-hat transform="translate(473 122) rotate(19.6) scale(.9)" style="display:none"><g data-hat-pop>
        <clipPath id="lg-hatclip"><path d="M-108 0L0 -240L108 0Q0 24 -108 0Z"/></clipPath>
        <path d="M-108 0L0 -240L108 0Q0 24 -108 0Z" fill="#5AA9FF"/>
        <g clip-path="url(#lg-hatclip)">
          <circle cx="-38" cy="-40" r="17" fill="#FFC83D"/><circle cx="40" cy="-58" r="17" fill="#FFC83D"/>
          <circle cx="-4" cy="-118" r="15" fill="#FFC83D"/><circle cx="20" cy="-178" r="11" fill="#FFC83D"/>
          <circle cx="-70" cy="2" r="13" fill="#FFC83D"/><circle cx="78" cy="4" r="13" fill="#FFC83D"/>
          <path d="M0 -240L108 0Q60 14 0 12Z" fill="#0B2B55" fill-opacity=".16"/>
        </g>
        <path d="M-116 -4Q-104 -22 -90 -6Q-76 -24 -60 -4Q-44 -20 -30 0Q-14 -18 0 2Q14 -18 30 0Q44 -20 60 -4Q76 -24 90 -6Q104 -22 116 -4Q118 14 100 16Q50 30 0 28Q-50 30 -100 16Q-118 14 -116 -4Z" fill="#FFF3D1"/>
        <circle cx="0" cy="-246" r="30" fill="#FF6B5B"/><circle cx="-9" cy="-255" r="9" fill="#FFFFFF" fill-opacity=".55"/>
      </g></g></g>
    </g>`.replace(/\blg-/g, `${id}-`);
    const $ = (sel) => svg.querySelector(sel);
    const $$ = (sel) => [...svg.querySelectorAll(sel)];
    const el = {
      body: $("[data-body]"), ground: $("[data-ground]"), cast: $("[data-cast]"), contact: $("[data-contact]"), straws: $$("[data-straw]"), wave: $("[data-wave]"), surface: $("[data-surface]"), drop: $("[data-drop]"), drink: $("[data-drink]"),
      eyes: $("[data-eyes]"), eye: [$('[data-eye="0"]'), $('[data-eye="1"]')],
      scale: $$("[data-eyescale]"), pupils: $$("[data-pupil]"),
      lids: $$("[data-lid]"), lashes: $$("[data-lash]"),
      below: $(`#${id}-below path`), above: $(`#${id}-above path`),
    };

    // The pose, as numbers. Everything on screen is drawn from these.
    const P = {
      look: 0,      // 0 pupils left (as drawn), 1 pupils right
      lid: 0,       // top lids: 0 open, 1 closed
      wide: 0,      // eyes pop bigger (surprise)
      perk: 0,      // pupils lift (alert, interested)
      tilt: 0,      // cup lean in degrees (+ leans right)
      lift: 0,      // cup hop (negative is up)
      squash: 0,    // + squashes (shorter, wider), - stretches
      straw: 0,     // straw swing in degrees, pivoting where it meets the drink (+ leans right)
      sip: 0,       // straw slides along itself (+ pokes up out of the drink)
      drain: 0,     // how much has been drunk: 0 full, 1 empty
    };
    // Physics: the pupils sit on springs and get flung by the body's
    // movement; the drink sloshes the same way.
    const pupil = { x: 0, y: 0, vx: 0, vy: 0 };
    const sway = { a: 0, va: 0, s: 0, vs: 0 };            // the straw lags and wobbles loose in the cup

    // Liquid: the drink is simulated with the 1D shallow-water equations on
    // a staggered grid (the "virtual pipes" heightfield used for real-time
    // water): N columns across the cup, eta = how far each column's surface
    // sits above the mean level, u = flow between neighbouring columns.
    //   du/dt   = -g_eff * d(eta)/dx + f_x - damping   (pressure + inertia)
    //   deta/dt = -H * du/dx                           (mass is conserved)
    // It runs in the cup's own frame, so leaning the cup shows up as a
    // sideways pull (g sin(tilt)), swinging it as the inertia of the water
    // (angular acceleration x height above the pivot), and hopping as a
    // change in effective gravity (lighter going up, heavier landing).
    // H is capped at 1/k for the cup's first mode, so waves move at the
    // real dispersion speed sqrt(g tanh(kH)/k): a full glass sloshes
    // faster than a nearly empty one. Walls reflect (no flow through them).
    const LQ = { N: 24, x0: 50.7, W: 461, G: 26000 };
    LQ.dx = LQ.W / LQ.N;
    const eta = new Float64Array(LQ.N), flow = new Float64Array(LQ.N + 1);
    let prevDrain = 0, sAl = 0, sAt = 0;                 // smoothed accelerations the water feels
    const etaAt = (x) => {                                // surface height at x, between column centres
      const f = clamp((x - LQ.x0) / LQ.dx - 0.5, 0, LQ.N - 1), i = Math.floor(f), t = f - i;
      return i >= LQ.N - 1 ? eta[LQ.N - 1] : eta[i] * (1 - t) + eta[i + 1] * t;
    };
    let prevLift = 0, prevTilt = 0, velLift = 0, velTilt = 0;

    let leftInFront = false;
    // Only what changed is written, and nothing finer than the eye can see
    // (27 Dec 2026, Jay: "make it as smooth as you can"). Every frame used to
    // rewrite every part, moved or not, and a wave far too small to show kept
    // the whole nav repainting for seconds after each scroll: about half of
    // Home's graphics load. snap: a twenty-fifth of a screen pixel, in the
    // drawing's own units, measured as he wakes.
    // Before: .verbose-backup/main-before-logo-lighter.js
    let snap = 0.1;
    const to = (v) => +(Math.round(v / snap) * snap).toFixed(2);
    const deg = (v) => +(Math.round(v * 11 / snap) * snap / 11).toFixed(4);   // the same step at the far end of the glass
    const wrote = new WeakMap();
    const put = (node, name, v) => {
      let o = wrote.get(node); if (!o) wrote.set(node, (o = {}));
      if (o[name] !== v) { o[name] = v; node.setAttribute(name, v); }
    };
    const measureSnap = () => { const w = svg.clientWidth; if (w) snap = Math.min(0.8, Math.max(0.1, 540 / (w * (window.devicePixelRatio || 1)) * 0.04)); };
    const render = () => {
      const sq = P.squash;
      put(el.body, "transform",
        `translate(281 630) translate(0 ${to(P.lift)}) rotate(${deg(P.tilt)}) scale(${1 + sq * 0.6} ${1 - sq}) translate(-281 -630)`);
      // Ground shadows, the way a resting object casts them (light from the
      // top left), in two flat tones and no gap, so it sits on the ground
      // rather than hovering:
      //  - contact: dark and tight, the glass's own base footprint, a hair
      //    larger, right where it touches; it's what grounds it
      //  - cast: lighter and broader, pushed back and to the right, away from
      //    the light
      // Both stay on the ground. As the glass hops up the contact shadow
      // goes first (it's no longer touching) and the cast shadow shrinks and
      // fades more slowly; squashing spreads them, leaning slides the
      // contact towards the lean. Hidden while the glass is in flight.
      {
        const up = Math.max(0, -P.lift), wide = 1 + sq * 0.6;
        const kc = Math.max(0, 1 - up / 40), ks = 1 - Math.min(0.6, up / 200);
        put(el.contact, "cx", to(291 + P.tilt * 4));
        put(el.contact, "rx", to(252 * wide * (0.85 + 0.15 * kc)));
        put(el.contact, "fill-opacity", (0.34 * kc).toFixed(3));
        put(el.cast, "cx", to(332 + P.tilt * 2 + up * 0.15));
        put(el.cast, "rx", to(262 * wide * ks));
        put(el.cast, "ry", to(50 * ks));
        put(el.cast, "fill-opacity", (0.14 * ks).toFixed(3));
      }
      // the dark layer below follows the surface's overall slope (a
      // least-squares line through the columns), more gently
      let sxy = 0, sxx = 0;
      for (let i = 0; i < LQ.N; i++) { const xc = i - (LQ.N - 1) / 2; sxy += xc * eta[i]; sxx += xc * xc; }
      const slope = sxy / sxx / LQ.dx;
      const tip = Math.atan(-slope) * 57.3 * 0.6;
      put(el.wave, "transform", `rotate(${deg(tip)} 281 430)`);
      // drink level: the surface sits at L (193 full, 622 is past the bottom),
      // and turns coffee-coloured once it drops into the dark layer
      const L = 193 + 429 * P.drain;
      // the body of the drink starts at the simulated surface line
      let bd = `M0 ${to(L - etaAt(0))}`;
      for (let x = 40; x <= 520; x += 20) bd += `L${x} ${to(L - etaAt(x))}`;
      put(el.below, "d", `${bd}L540 ${to(L - etaAt(540))}V953H0Z`);
      // the straw is cut along the same surface line, so wherever the
      // surface tilts or waves, the straw goes under it exactly there
      let ad = `M-60 -700H800V${to(L - etaAt(540))}`;
      for (let x = 520; x >= 40; x -= 20) ad += `L${x} ${to(L - etaAt(x))}`;
      put(el.above, "d", `${ad}L-60 ${to(L - etaAt(0))}Z`);
      // the surface: the ellipse of the glass's opening at that height,
      // lifted and dropped along its width by the simulated waves
      // The last of it: once the level reaches the floor (556) the drink's
      // body thins to a film (fading out by 566) and the surface itself
      // becomes the last drop, in one motion: it narrows from the glass's
      // width to the drop's, drifts to where the drop sits (300, 572),
      // calms its waves and lightens to the drop's colour. When it is
      // exactly the drop's size the drawn drop (with its glint) takes over.
      const fin = clamp((L - 556) / 66, 0, 1), e = fin * fin * (3 - 2 * fin);
      const pcx = 281.2 + (300 - 281.2) * e, pcy = L < 556 ? L : 556 + (572 - 556) * e;
      const prx = 230.5 + (64 - 230.5) * e, pry = 17 + (12 - 17) * e;
      let d = "";
      for (let i = 0; i <= 48; i++) {
        const th = (i / 48) * Math.PI * 2, x = pcx + prx * Math.cos(th);
        const y = pcy - etaAt(x) * (1 - e) + pry * Math.sin(th);
        d += `${i ? "L" : "M"}${to(x)} ${to(y)}`;
      }
      put(el.surface, "d", d + "Z");
      const c = clamp((L - 395) / 40, 0, 1), mix = (a, b) => Math.round(a + (b - a) * c);
      const toDrop = (v, w) => Math.round(v + (w - v) * e);
      put(el.surface, "fill", `rgb(${toDrop(mix(235, 107), 217)} ${toDrop(mix(214, 72), 190)} ${toDrop(mix(180, 38), 152)})`);
      el.drink.style.opacity = clamp((566 - L) / 20, 0, 1);
      const swap = clamp((fin - 0.9) / 0.1, 0, 1);
      el.surface.style.opacity = 1 - swap;
      put(el.drop, "opacity", swap.toFixed(3));
      // straw: swings about where it enters the drink (447, 193) and slides
      // along its own length (up the straw is 0.336, -0.942)
      const sl = P.sip + sway.s;
      // it leans on the rim: swinging right, its edge meets the inside of the
      // rim at about 4.4 degrees, so it eases to a stop there instead of
      // passing through the glass (a soft stop, no hard corner in the motion)
      const a0 = P.straw + sway.a, A = 4.4;
      const ang = a0 > A - 1 ? A - Math.exp(-(a0 - (A - 1))) : a0;
      const stf = `translate(${to(0.336 * sl)} ${to(-0.942 * sl)}) rotate(${deg(ang)} 447 193)`;
      el.straws.forEach((g) => put(g, "transform", stf));   // above and under the drink move as one
      // eyes: size, then pupils (pose + spring), then lids
      const s = 1 + 0.14 * P.wide;
      el.scale.forEach((g) => put(g, "transform", `translate(${EYE_C[0]} ${EYE_C[1]}) scale(${s}) translate(${-EYE_C[0]} ${-EYE_C[1]})`));
      const k = clamp(P.look, 0, 1);
      const px = 96 * P.look + pupil.x, py = 16 * k - 34 * P.perk + pupil.y;
      // At rest the pupil's left side is tucked past the edge of the white;
      // as it slides right that edge tightens so it doesn't look wider.
      const pd = `M${-19 + 50.4 * k} 301.83H129.375L103.977 396.208C101.156 406.689 91.6527 413.972 80.7989 413.971H${-44.6 + 27.4 * k}Z`;
      el.pupils.forEach((p) => { put(p, "transform", `translate(${to(px)} ${to(py)})`); put(p, "d", pd); });
      const front = P.look > 0.5;                          // looking right, the left eye comes forward
      if (front !== leftInFront) { leftInFront = front; el.eyes.appendChild(el.eye[front ? 0 : 1]); }
      const top = P.lid, y = 245 + 250 * top;
      const lid = top > 0.005 ? `M-10 235H235V${y - 10}Q112 ${y + 14} -10 ${y - 10}Z` : "";
      const lash = top > 0.005 && top < 0.97 ? `M-10 ${y - 10}Q112 ${y + 14} 235 ${y - 10}` : "";
      for (let i = 0; i < 2; i++) { put(el.lids[i], "d", lid); put(el.lashes[i], "d", lash); }
    };

    const tweens = new Set();
    let raf = 0, last = 0;
    const tick = () => {
      const now = performance.now();                     // one clock for tweens and frames
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
      for (const tw of [...tweens]) {
        const t = clamp((now - tw.t0) / tw.ms, 0, 1), e = tw.ease(t);
        for (const key in tw.props) P[key] = tw.from[key] + (tw.props[key] - tw.from[key]) * e;
        if (t >= 1) { Object.assign(P, tw.props); tweens.delete(tw); tw.done(); }   // land exactly on the pose
      }
      // body acceleration flings the pupils (they lag, then spring back)
      const vl = (P.lift - prevLift) / dt, vt = (P.tilt - prevTilt) / dt;
      const al = (vl - velLift) / dt, at = (vt - velTilt) / dt;
      prevLift = P.lift; prevTilt = P.tilt; velLift = vl; velTilt = vt;
      pupil.vy += (-320 * pupil.y - 16 * pupil.vy - al * 0.55) * dt;
      pupil.vx += (-320 * pupil.x - 16 * pupil.vx - at * 6) * dt;
      pupil.y = clamp(pupil.y + pupil.vy * dt, -28, 28);
      pupil.x = clamp(pupil.x + pupil.vx * dt, -24, 24);
      // straw: loose in the cup, it swings against the lean and jumps a
      // little against hops, then springs back to where it was
      sway.va += (-110 * sway.a - 7 * sway.va - at * 0.9) * dt;
      sway.vs += (-260 * sway.s - 12 * sway.vs + al * 0.12) * dt;
      sway.a = clamp(sway.a + sway.va * dt, -14, 14);
      sway.s = clamp(sway.s + sway.vs * dt, -30, 30);
      // liquid: forces in the cup's frame, then the shallow-water steps
      {
        const { N, dx, G } = LQ;
        const L = 193 + 429 * P.drain, depth = Math.max(6, 618 - L);
        const H = Math.min(depth, LQ.W / Math.PI);       // deep water: waves feel about 1/k of depth
        // keyframed motion can turn on a dime, which no real hand does: the
        // water feels the accelerations smoothed over ~60ms, and capped
        const a60 = 1 - Math.exp(-dt / 0.06);
        sAl += (clamp(al, -60000, 60000) - sAl) * a60;
        sAt += (clamp(at, -3000, 3000) - sAt) * a60;
        const th = P.tilt / 57.3, alpha = sAt / 57.3;
        const gEff = clamp(G * Math.cos(th) - sAl, G * 0.3, G * 2.5);   // hops change the felt gravity
        // lean + the water's inertia when the cup swings (at the middle of the water's depth)
        const fx = clamp(G * Math.sin(th) - alpha * (630 - (L + 618) / 2), -G * 0.3, G * 0.3);
        // drinking pulls water from the straw's end; a refill pours in left of centre
        const vd = (P.drain - prevDrain) / dt; prevDrain = P.drain;
        const q = 429 * vd, src = q > 0 ? 14 : 8;
        const steps = Math.ceil(dt / (1 / 240)), h = dt / steps;   // small steps keep it stable (CFL)
        for (let n = 0; n < steps; n++) {
          for (let i = 1; i < N; i++) {
            flow[i] += h * (-gEff * (eta[i] - eta[i - 1]) / dx + fx);
          }
          for (let i = 1; i < N; i++) {                   // viscosity: smooth the flow, and damp it
            flow[i] += h * 3 * (flow[i + 1] - 2 * flow[i] + flow[i - 1]) * (i < N - 1 && i > 1 ? 1 : 0.5);
            flow[i] *= 1 - 2.2 * h;
          }
          flow[0] = flow[N] = 0;                          // walls
          for (let i = 0; i < N; i++) eta[i] -= h * H * (flow[i + 1] - flow[i]) / dx;
          if (q) {                                        // the level change itself, minus where it's drawn
            eta[src] -= h * q * 0.5;
            for (let i = 0; i < N; i++) eta[i] += h * q * 0.5 / N;
          }
          for (let i = 0; i < N; i++) eta[i] = clamp(eta[i], -depth * 0.9, 60);
        }
      }
      render();
      // He stops once all that's left is under the smallest step drawn (snap):
      // a speed counts as what it could still become on its spring, a turn as
      // how far it moves the far end of the glass.
      const still = (v, per = 1) => Math.abs(v) < Math.max(0.02, snap / per);
      let wet = 0;
      for (let i = 0; i < LQ.N; i++) wet = Math.max(wet, Math.abs(eta[i]), Math.abs(flow[i]) * 0.05);
      const moving = tweens.size || wet > Math.max(STILL, snap) ||
        !still(pupil.x) || !still(pupil.y) || !still(pupil.vx, 1 / 18) || !still(pupil.vy, 1 / 18) ||
        !still(sway.a, 11) || !still(sway.va, 1) || !still(sway.s) || !still(sway.vs, 1 / 16);
      if (!moving) {                                       // at rest: settle exactly on the original pose
        sway.a = sway.va = sway.s = sway.vs = 0;
        eta.fill(0); flow.fill(0); pupil.x = pupil.y = pupil.vx = pupil.vy = 0;
        render();
      }
      raf = moving ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => { if (!raf) { measureSnap(); last = performance.now(); raf = requestAnimationFrame(tick); } };
    // a shove to the water: sets it flowing sideways (v < 0 to the left)
    const kick = (v) => { for (let i = 1; i < LQ.N; i++) flow[i] += v * 90; wake(); };
    // Move to a key pose: which numbers, how long, what easing. A newer move
    // takes over any part an older one was still driving.
    // halt() stops any move still playing from issuing new poses (its later
    // steps become no-ops); only go() can pose the figure after that.
    let halted = false;
    const halt = () => { halted = true; };
    const key = (props, ms, ease = E.inOut, force) => new Promise((done) => {
      if (halted && !force) return done();
      for (const tw of tweens) {
        for (const k in props) delete tw.props[k];
        if (!Object.keys(tw.props).length) { tweens.delete(tw); tw.done(); }
      }
      const from = {};
      for (const k in props) from[k] = P[k];
      tweens.add({ from, props, ms, ease, t0: performance.now(), done });
      wake();
    });
    const set = (props) => { Object.assign(P, props); render(); };

    // The moves, built around a key() so that run() can hand them one that
    // goes quiet when stop() is called: a stopped move's remaining steps do
    // nothing, so something else (a sip) can take over cleanly.
    const moveset = (key) => {
    // Blink: lids drop fast, hold a frame, lift slower.
    const blink = async () => {
      key({ squash: 0.015 }, 60, E.out);
      await key({ lid: 1 }, 60, E.in);
      await wait(30);
      key({ squash: 0 }, 300, E.spring);
      await key({ lid: 0 }, 130, E.out);
    };
    // Curious: an easy glance over and back.
    const curious = async () => {
      await key({ look: -0.08 }, 120, E.inOut);                // anticipation
      key({ tilt: 1.6, straw: 5 }, 420, E.inOut);             // the straw tips the way it looks
      await key({ look: 0.9 }, 420, E.inOut);
      await wait(450);
      key({ tilt: 0, straw: 0 }, 460, E.inOut);
      await key({ look: 0 }, 460, E.inOut);
    };
    // Chill: relaxed half-lidded eyes with a hint of a smile, a slow lazy
    // blink, and an easy sway like he's nodding along to something.
    const chill = async () => {
      key({ lid: 0.32, perk: 0, wide: 0, look: 0 }, 450, E.inOut);
      for (const [tilt, ms] of [[2.4, 520], [-2.2, 560], [0, 520]]) {
        kick(tilt > 0 ? -0.4 : 0.4);
        key({ lift: -5, squash: -0.012 }, ms / 2, E.inOut).then(() => key({ lift: 0, squash: 0.006 }, ms / 2, E.inOut));
        if (tilt < 0) {                                        // a slow, lazy blink mid-sway
          key({ lid: 1 }, 160, E.inOut).then(() => wait(90)).then(() => key({ lid: 0.32 }, 300, E.inOut));
        }
        key({ straw: tilt * 2.2 }, ms * 1.15, E.inOut);         // the straw sways a beat behind
        await key({ tilt }, ms, E.inOut);
      }
      key({ squash: 0 }, 300, E.inOut);
      await key({ straw: 0 }, 360, E.inOut);
    };
    // Back to the resting face.
    const relax = () => key({ lid: 0, perk: 0 }, 420, E.inOut);
    // A little hop on the spot: crouch, spring up, land with a squash.
    const hop = async () => {
      await key({ squash: 0.08, lift: 6 }, 130, E.inOut);           // crouch
      kick(-1.6);
      await key({ squash: -0.07, lift: -120, wide: 0.3 }, 200, E.out);   // up
      await key({ squash: 0, lift: 0 }, 180, E.in);                 // down
      kick(1.2);
      key({ squash: 0.07 }, 70, E.out).then(() => key({ squash: 0, wide: 0 }, 320, E.spring));   // land
    };

    // Bounce: two small, easy hops on the spot, the drink sloshing along.
    const bounce = async () => {
      for (const [h, ms] of [[-48, 170], [-26, 140]]) {
        await key({ squash: 0.06, lift: 4 }, 110, E.inOut);           // crouch
        kick(-1.1);
        await key({ squash: -0.05, lift: h }, ms, E.out);             // up
        key({ sip: 14 }, ms, E.out);                                  // the straw floats up in the drink
        await key({ squash: 0, lift: 0 }, ms, E.in);                  // down
        key({ sip: 0 }, 160, E.in);
        kick(0.9);
      }
      key({ squash: 0.05 }, 70, E.out).then(() => key({ squash: 0, sip: 0 }, 300, E.spring));
    };
    // Shimmy: a quick little side-to-side wiggle, eyes half-closed, enjoying it.
    const shimmy = async () => {
      key({ lid: 0.3 }, 200, E.inOut);
      for (const tilt of [4, -4, 3.5, -3, 0]) {
        kick(tilt > 0 ? -0.7 : 0.7);
        key({ straw: -tilt * 1.8 }, 150, E.inOut);              // the straw wags the other way
        await key({ tilt, lift: tilt ? -3 : 0 }, 150, E.inOut);
      }
      key({ straw: 0 }, 300, E.inOut);
      await relax();
    };
    // Doze: the lids slowly droop and the cup sags into a nod, then an easy
    // blink and it's back.
    const doze = async () => {
      key({ squash: 0.025, lift: 3, tilt: 1.8, straw: 7, sip: -8 }, 900, E.inOut);   // the straw slumps too
      await key({ lid: 0.78, perk: -0.3 }, 900, E.inOut);
      await wait(380);
      key({ squash: 0, lift: 0, tilt: 0 }, 380, E.out);
      key({ straw: 0, sip: 0 }, 520, E.spring);
      await key({ lid: 0, perk: 0 }, 260, E.out);
      await blink();
    };
      const chillOut = async () => { await chill(); await relax(); };
      return { blink, curious, chill, relax, hop, bounce, shimmy, doze, chillOut };
    };
    const base = moveset(key);
    let epoch = 0;
    const stop = () => { epoch++; };
    // grounded: the move plays without leaving the ground or changing shape
    // (no lift, squash or stretch, no straw floating up); the nav logo uses
    // it so he stays centred in the island (3 Dec 2026, Jay)
    const run = (name, grounded) => {
      const me = ++epoch;
      return moveset((p, ms, ease) => {
        if (me !== epoch) return Promise.resolve();
        if (grounded) { p = { ...p }; delete p.lift; delete p.squash; if (p.sip > 0) delete p.sip; }
        return key(p, ms, ease);
      })[name]();
    };

    render();
    const go = (props, ms, ease) => key(props, ms, ease, true);
    // the ground shadow off while the glass flies (it has no ground), back on after
    const ground = (on, instant) => { el.ground.style.transition = instant ? "none" : "opacity .25s ease"; el.ground.style.opacity = on ? 1 : 0; };
    // Party horn (8 Dec 2026, Jay): a paper blower held in his mouth, just
    // under his eyes (Jay moved it there from the straw the same day), and
    // pointing out the way he faces. Its tube is drawn along a centreline:
    // a straight run out of the mouthpiece, then the rest rolled up in a coil
    // that tightens towards its end, the way the paper sits when it's
    // rolled. u is how far it's blown out (0 rolled, 1 straight with a curl
    // at the tip); wob makes the curl flutter while it's held out.
    const hornEl = $("[data-horn]"), hornPop = $("[data-horn-pop]"), hornTubes = $$("[data-horn-tube]");
    const hornD = (u, wob = 0) => {
      const LT = 640, EL = 110, LC = 110, BEND = 0, R0 = 40 * (1 + wob);
      const straight = clamp(u, 0, 1) * (LT - EL - LC), R = LT - EL - straight, ds = 3;
      let x = 44, y = 0, a = 0, d = "M44 0";
      for (let s = 0; s < LT; s += ds) {
        let k = 0;
        if (s < EL) k = BEND / EL;
        else if (s > EL + straight) k = 1 / (R0 * (1 - 0.85 * (s - EL - straight) / R));
        a += k * ds; x += Math.cos(a) * ds; y += Math.sin(a) * ds;
        d += `L${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      return d;
    };
    // Party hat (8 Dec 2026, Jay: "add party hat?"): a dotted cone worn over
    // the straw (Jay, same day), tilted along it and swinging with it. dy lifts it (negative is
    // up), tip tilts it, pop scales it in from its base.
    const hatEl = $("[data-hat]"), hatPop = $("[data-hat-pop]");
    const hat = (show, dy = 0, tip = 0, pop = 1) => {
      hatEl.style.display = show ? "" : "none";
      if (!show) return;
      hatPop.setAttribute("transform", `translate(0 ${dy.toFixed(1)}) rotate(${tip.toFixed(2)}) scale(${pop.toFixed(3)})`);
      hatPop.setAttribute("opacity", Math.min(1, pop * 1.6).toFixed(3));
    };
    const horn = (u, wob, show, pop = 1) => {
      hornEl.style.display = show ? "" : "none";
      if (!show) return;
      const d = hornD(u, wob);
      hornTubes.forEach((p) => p.setAttribute("d", d));
      hornPop.setAttribute("transform", `scale(${pop})`);
      hornPop.setAttribute("opacity", Math.min(1, pop * 1.6).toFixed(3));
    };

    return { svg, ...base, key, go, set, halt, kick, run, stop, ground, horn, hat };
  };

  // Confetti (8 Dec 2026, Jay): a burst of paper bits from (x, y) on the
  // screen, drawn on one canvas over the page that goes away when they've
  // fallen. Each bit flies out fast, then the air catches it: its drag
  // rises over the first half second until it flutters down at its own
  // slow speed, swaying side to side and flipping over (its width follows
  // the cosine of the flip, and its back is a shade darker).
  const confetti = (x0, y0) => {
    const cv = document.createElement("canvas");
    cv.className = "confetti";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    const ctx = cv.getContext("2d");
    const dpr = Math.min(2, devicePixelRatio || 1);
    const fit = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
    fit();
    addEventListener("resize", fit);
    const COLS = ["#FFC83D", "#FF6B5B", "#5AA9FF", "#7ED9A8", "#FFFFFF", "#E7C39E", "#FF9F43"];
    const N = innerWidth < 720 ? 70 : 120, G = 1400;
    const bits = Array.from({ length: N }, () => {
      // all round, but most go down and out: he's at the top of the screen
      const ang = Math.random() < 0.7 ? Math.PI * (-0.08 + 1.16 * Math.random()) : -Math.PI * Math.random();
      const sp = 320 + Math.random() * 820;
      const kind = Math.random();
      return {
        x: x0 + (Math.random() - 0.5) * 8, y: y0 + (Math.random() - 0.5) * 6,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        w: kind < 0.55 ? 7 + Math.random() * 4 : kind < 0.85 ? 3.5 : 5.5,
        h: kind < 0.55 ? 4 + Math.random() * 2.5 : kind < 0.85 ? 10 + Math.random() * 5 : 5.5,
        round: kind >= 0.85,
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 9,
        flip: Math.random() * Math.PI * 2, vf: 5 + Math.random() * 9,
        sway: Math.random() * Math.PI * 2, vs: 2 + Math.random() * 2.5, amp: 25 + Math.random() * 35,
        kEnd: 0.035 + Math.random() * 0.04,        // terminal fall about 135 to 200 px/s
        col: COLS[(Math.random() * COLS.length) | 0],
      };
    });
    const t0 = performance.now(), LIFE = 4600;
    let last = t0;
    const frame = (now) => {
      const dt = Math.min(0.033, (now - last) / 1000), age = now - t0;
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      const air = clamp(age / 550, 0, 1);
      let alive = 0;
      for (const b of bits) {
        const k = 0.0018 + (b.kEnd - 0.0018) * air * air;
        const sp = Math.hypot(b.vx, b.vy);
        b.vx += (-k * sp * b.vx) * dt;
        b.vy += (G - k * sp * b.vy) * dt;
        b.sway += b.vs * dt; b.rot += b.vr * dt; b.flip += b.vf * dt;
        b.x += (b.vx + Math.cos(b.sway) * b.amp * air) * dt;
        b.y += b.vy * dt;
        if (b.y > innerHeight + 20) continue;
        alive++;
        const c = Math.cos(b.flip);
        ctx.globalAlpha = clamp((LIFE - age) / 700, 0, 1) * (c < 0 ? 0.78 : 1);
        ctx.fillStyle = b.col;
        ctx.save();
        ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.scale(1, Math.max(0.08, Math.abs(c)));
        if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.w / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.restore();
      }
      if (alive && age < LIFE) requestAnimationFrame(frame);
      else { removeEventListener("resize", fit); cv.remove(); }
    };
    requestAnimationFrame(frame);
  };

  // ---------- Nav emotes (23 Dec 2026, Jay) ----------
  // Hovering each nav link puts him in a costume: Work a painter
  // (palette, brush), About scanned by a flying robot, Resume a reader (a scroll), Contact on his phone with
  // its light on him, the Playground his party hat. He has no hands, so props
  // sit where hands would hold them. Bold flat shapes, like the horn and hat:
  // he is only about 30px tall. They live inside the body, so they lean with
  // him; the suit is behind his eyes, the rest in front. wear(name) swaps:
  // the old one pops off as the new one pops on. Frames run only while
  // something is worn. (A finance bro's fleece vest is drawn too, unworn.)
  // The party horn's blow, by the clock (ms): a short toot, then the big blow,
  // held with a flutter, rolled back. Shared by the party and the hover.
  const hornBlow = (t) => {
    const ease = (v) => 1 - Math.pow(1 - clamp(v, 0, 1), 3);
    if (t >= 560 && t < 760) return [0.5 * ease((t - 560) / 200), 0];
    if (t >= 760 && t < 960) return [0.5 * (1 - E.inOut(clamp((t - 760) / 200, 0, 1))), 0];
    if (t >= 1180 && t < 1380) return [ease((t - 1180) / 200), 0];
    if (t >= 1380 && t < 2060) return [1, 0.18 * Math.sin((t - 1380) / 38) * (1 - (t - 1380) / 680)];
    if (t >= 2060 && t < 2380) return [1 - E.inOut(clamp((t - 2060) / 320, 0, 1)), 0];
    return [0, 0];
  };
  const addCostumes = (fig) => {
    const CUP = "M529.466 576.294C529.466 610.586 418.575 638.385 281.784 638.385C144.993 638.385 34.1016 610.586 34.1016 576.294V133.448C34.1016 122.112 44.0917 112.922 56.4153 112.922H507.152C519.476 112.922 529.466 122.112 529.466 133.448Z";
    const eyes = fig.svg.querySelector("[data-eyes]");
    const layer = (html, before) => {
      const g = document.createElementNS(NS, "g");
      g.innerHTML = html;
      if (before) eyes.before(g); else eyes.parentNode.appendChild(g);
      return g;
    };
    // What he looks at (the phone, the scroll) is real 3D, projected: held up
    // in front of him where he looks, turned 45 degrees to face him and tipped
    // back like in a hand, seen from a little above. at(u, v, n): u across it
    // towards us, v down it, n out of the side he sees. So we see its back.
    const YAW = 45 / 57.3, TIP = 20 / 57.3, CAM = 14 / 57.3;
    const n0 = [Math.cos(YAW), 0, -Math.sin(YAW)], tc = Math.cos(TIP), td = Math.sin(TIP);
    const U3 = [Math.sin(YAW), 0, Math.cos(YAW)], N3 = [n0[0] * tc, -td, n0[2] * tc], V3 = [n0[0] * td, tc, n0[2] * td];
    const proj = (u, v, n, far = 1100) => {                              // far: a little perspective (Infinity: none)
      const [x, y, z] = [0, 1, 2].map((i) => U3[i] * u + V3[i] * v + N3[i] * n);
      const y2 = y * Math.cos(CAM) + z * Math.sin(CAM), z2 = z * Math.cos(CAM) - y * Math.sin(CAM);
      const k = 1 / (1 - z2 / far);
      return [x * k, y2 * k];
    };
    const hull = (pts) => {                                              // the outline round a solid's faces
      const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const half = (list) => list.reduce((h, q) => {
        while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop();
        h.push(q); return h;
      }, []);
      return [...half(p).slice(0, -1), ...half(p.reverse()).slice(0, -1)];
    };
    const D = (pts) => `M${pts.map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;
    const flat = (u, v, n) => proj(u, v, n, Infinity);
    // a scroll's wooden roll: a cylinder across the paper, a knob on each end
    const roll3d = () => {
      const disc = (u, r) => Array.from({ length: 25 }, (_, i) => flat(u, r * Math.cos(i * 0.2618), r * Math.sin(i * 0.2618)));
      const tube = (a, b, r) => D(hull([...disc(a, r), ...disc(b, r)]));
      return `<path d="${tube(-176, -140, 15)}" fill="#8E5B2B"/><path d="${tube(-144, 144, 27)}" fill="#E3C184"/>
        <path d="${D(disc(144, 27))}" fill="#C4995A"/><path d="${tube(142, 176, 15)}" fill="#8E5B2B"/><path d="${D(disc(176, 15))}" fill="#B27A42"/>`;
    };
    const phone3d = () => {
      const W = 206, H = 356, T = 40, R = 46, at = proj;
      const rr = (cu, cv, w, h, r, n) => {                               // a rounded rectangle lying at depth n
        const pts = [];
        [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].forEach(([sx, sy, a0]) => {
          for (let i = 0; i <= 8; i++) {
            const a = (a0 + i * 11.25) / 57.3;
            pts.push(at(cu + sx * (w / 2 - r) + r * Math.cos(a), cv + sy * (h / 2 - r) + r * Math.sin(a), n));
          }
        });
        return pts;
      };
      const face = (n, grow = 0) => rr(0, 0, W + grow, H + grow, R + grow / 2, n);
      return `<path d="${D(hull([...face(T / 2), ...face(T / 2 + 16)]))}" fill="#D6F8FF" data-screen/>
        <path d="${D(hull([...face(-T / 2), ...face(T / 2)]))}" fill="#A9B5CA"/>
        <path d="${D(face(-T / 2))}" fill="#4A5366"/>
        <path d="${D(rr(-W / 2 + 62, -H / 2 + 66, 84, 92, 26, -T / 2 - 6))}" fill="#262C3A"/>
        <path d="${D(rr(-W / 2 + 62, -H / 2 + 46, 34, 34, 17, -T / 2 - 8))}" fill="#B9C6DC"/><path d="${D(rr(-W / 2 + 62, -H / 2 + 86, 34, 34, 17, -T / 2 - 8))}" fill="#B9C6DC"/>`;
    };
    // The vest's front is cut flat, then wrapped round the cup and turned to
    // face where he looks: x goes round the cylinder, y follows its curve.
    const TURN = 28 / 57.3, CX = 281, CR = 250;
    const hem = (x) => { const k = (x - 20) / 524; return 168 * k * (1 - k); };   // the vest's top edge, a curve round the cup
    const wrap = (x, y) => { const x2 = CX + CR * Math.sin((x - CX) / CR - TURN); return [x2, y - hem(x) + hem(x2)]; };
    const sew = (fill, ...xy) => {
      const pts = [];
      for (let i = 0; i < xy.length; i += 2) {
        const j = (i + 2) % xy.length;
        for (let k = 0; k < 8; k++) pts.push(wrap(xy[i] + (xy[j] - xy[i]) * k / 8, xy[i + 1] + (xy[j + 1] - xy[i + 1]) * k / 8));
      }
      return `<path d="${D(pts)}" fill="${fill}"/>`;
    };
    const back = layer(`<clipPath id="nc-cup"><path d="${CUP}"/></clipPath>
      <g clip-path="url(#nc-cup)"><g data-c="suit" style="display:none"><g transform="translate(0 192) scale(1 .7)">
        <path d="M20 436Q281 520 544 436V660H20Z" fill="#C3D6EC"/>
        <path d="M544 436Q500 453 470 461V660H544Z" fill="#9FB8D6"/>
        ${sew("#6B4825", 240, 474, 322, 474, 281, 560)}
        ${sew("#6E7279", 70, 447, 214, 474, 281, 612, 281, 660, 60, 660, 88, 540)}
        ${sew("#5C6067", 348, 474, 520, 443, 496, 540, 530, 660, 281, 660, 281, 612)}
        ${sew("#EEF4FB", 240, 464, 281, 566, 254, 562, 204, 474)}${sew("#EEF4FB", 322, 464, 281, 566, 308, 562, 358, 474)}
        ${sew("#33363C", 186, 464, 212, 464, 284, 606, 274, 632)}${sew("#33363C", 376, 464, 350, 464, 278, 606, 288, 632)}
        ${sew("#33363C", 274, 606, 288, 606, 288, 660, 274, 660)}
        ${sew("#33363C", 392, 500, 480, 494, 478, 574, 394, 580)}${sew("#F08A3C", 408, 516, 464, 512, 464, 534, 408, 538)}${sew("#F4F1EA", 408, 538, 464, 534, 464, 552, 408, 556)}
        <g data-tie>${sew("#E4E6EA", 272, 602, 290, 602, 292, 640, 270, 640)}</g>
      </g></g></g>`, true);
    const front = layer(`<radialGradient id="nc-glow" cx="0" cy="410" r="470" gradientUnits="userSpaceOnUse"><stop stop-color="#C9F3FF" stop-opacity=".95"/><stop offset=".45" stop-color="#8FDCFF" stop-opacity=".5"/><stop offset="1" stop-color="#6FC8FF" stop-opacity="0"/></radialGradient>
      <clipPath id="nc-lit"><path d="${CUP}"/><path d="${SCLERA}"/></clipPath><g clip-path="url(#nc-lit)"><rect data-glow x="-30" y="100" width="570" height="560" fill="url(#nc-glow)" style="display:none"/></g>
      <g clip-path="url(#nc-lit)"><g data-scan style="display:none"><path data-far fill="#7DEBFF" opacity=".16"/><path data-near fill="#7DEBFF" opacity=".3"/><path data-line stroke="#D9FBFF" stroke-width="20" fill="none"/></g></g>
      <path data-beam fill="#7DEBFF" style="display:none"/>
      <g data-c="drone" style="display:none">
        <path d="M-8 -104V-138" stroke="#8D95A3" stroke-width="16" stroke-linecap="round"/><circle cx="-8" cy="-146" r="20" data-lamp fill="#7DEBFF"/>
        <circle r="110" fill="#F1F3F6"/>
        <path d="M96 -54A110 110 0 0 1 -70 85A130 130 0 0 0 96 -54Z" fill="#B9C0CC"/>
        <path d="M-108 22Q-30 62 100 46" stroke="#8D95A3" stroke-width="10" fill="none"/>
        <g data-eye><ellipse cx="82" rx="27" ry="62" fill="#20242E"/><ellipse cx="95" rx="17" ry="38" data-lens fill="#7DEBFF"/><ellipse cx="96" cy="-14" rx="5" ry="9" fill="#FFFFFF"/></g>
      </g>
      <g data-c="brush" style="display:none">
        <path d="M-10 10Q0 22 10 10L18 -200H-18Z" fill="#3F9BFF"/><path d="M0 16Q6 16 10 10L18 -200H2Z" fill="#2575D0"/>
        <path d="M-22 -200H22L26 -256H-26Z" fill="#E6EBF1"/>
        <path d="M-26 -256C-42 -312 -14 -336 4 -372C18 -336 42 -308 26 -256Z" fill="#FF5A49"/><path d="M-26 -256Q-32 -278 -28 -296Q0 -280 30 -296Q32 -276 26 -256Z" fill="#FFF0D2"/>
      </g>
      <g data-c="palette" style="display:none">
        <path d="M-152 24C-162 -56 -62 -98 38 -90C138 -82 190 -26 176 38C166 88 112 76 84 88C56 102 66 126 20 128C-70 130 -144 98 -152 24Z" fill="#C99A62"/>
        <path d="M-152 8C-162 -72 -62 -114 38 -106C138 -98 190 -42 176 22C166 72 112 60 84 72C56 86 66 110 20 112C-70 114 -144 82 -152 8Z" fill="#FFF0D2"/>
        <ellipse cx="116" cy="22" rx="24" ry="19" fill="#C99A62"/>
        <circle cx="-94" cy="10" r="32" fill="#FF5A49"/><circle cx="-46" cy="-54" r="31" fill="#FFC42E"/><circle cx="36" cy="-60" r="31" fill="#3F9BFF"/><circle cx="-24" cy="56" r="31" fill="#3CC282"/>
      </g>
      <g data-c="scroll" style="display:none">
        <path data-paper fill="#FFF0CF"/>
        <g data-lines stroke="#C79F68" stroke-width="14" stroke-linecap="round">${[[-84, 84], [-84, 56], [-84, 84], [-84, 24]].map(([l, r], i) => `<path d="M${flat(l, -82 + 48 * i, 0).join(" ")}L${flat(r, -82 + 48 * i, 0).join(" ")}"/>`).join("")}</g>
        <g transform="translate(${flat(0, -146, 0).join(" ")})">${roll3d()}</g>
        <g data-roll>${roll3d()}</g>
      </g>
      <g data-c="phone" style="display:none">
        ${phone3d()}
      </g>`);
    const q = (s) => back.querySelector(s) || front.querySelector(s);
    const c = (n) => q(`[data-c="${n}"]`);
    const parts = { suit: c("suit"), tie: q("[data-tie]"), glow: q("[data-glow]"), palette: c("palette"), brush: c("brush"), scroll: c("scroll"), paper: q("[data-paper]"), lines: [...q("[data-lines]").children], roll: q("[data-roll]"), phone: c("phone"), screen: q("[data-screen]"),
      drone: c("drone"), scan: q("[data-scan]"), far: q("[data-far]"), near: q("[data-near]"), line: q("[data-line]"), beam: q("[data-beam]"), lens: q("[data-lens]"), eye: q("[data-eye]"), lamp: q("[data-lamp]") };
    const out3 = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
    // place(el, k, x, y, rot, dx, dy): k 0 to 1 pops it in, coming from (dx, dy) away
    const place = (el, k, x, y, rot = 0, dx = 0, dy = 0) => {
      el.style.display = k > 0.01 ? "" : "none";
      if (k <= 0.01) return;
      el.setAttribute("transform", `translate(${(x + dx * (1 - k)).toFixed(1)} ${(y + dy * (1 - k)).toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${Math.max(0.05, 0.4 + 0.6 * k).toFixed(3)})`);
      el.setAttribute("opacity", clamp(k * 1.8, 0, 1).toFixed(3));
    };
    // Each costume draws itself from how far on it is: at(delay, ms) eases one
    // piece in (with a small overshoot) and all of them out together; t is
    // seconds since it went on, for the little idle motion.
    const POST = 0.95, LIGHT = [1, 0.7, 0.06, 0.85, 1, 0.45, 0.04, 0.9, 0.6];   // seconds a post; how bright each is
    const TOY = 3300;                                     // one round on the horn
    // his eyes while he's at it, from t seconds on (a track: each step eases
    // the pose on from wherever the last one left it)
    const track = (t, base, steps) => {
      const v = { ...base };
      for (const [t0, ms, to] of steps) {
        if (t < t0) break;
        const e = E.inOut(clamp((t - t0) / ms, 0, 1));
        for (const p in to) v[p] += (to[p] - v[p]) * e;
      }
      return v;
    };
    // The drone's round: it swoops in from the left, then scans him down and up,
    // blinks green, waits a beat and goes again. y: where the scan line is on
    // him; dir: which way it's moving; on: how lit the beam is; ok: the green.
    const FLY = 0.7, PASS = 1.15, ROUND = 3.3, TOP = 140, LOW = 590;
    const scan = (t) => {
      const T = t - FLY, f = T < 0 ? 0 : T % ROUND, up = f > PASS;
      const e = E.inOut(clamp((up ? f - PASS : f) / PASS, 0, 1));
      return {
        y: up ? LOW - (LOW - TOP) * e : TOP + (LOW - TOP) * e, dir: up ? -1 : 1,
        on: T < 0 ? 0 : clamp(f / 0.12, 0, 1) * clamp((PASS * 2 - f) / 0.12, 0, 1),
        ok: T > 0 && f > PASS * 2 + 0.12 && f < PASS * 2 + 0.72,
      };
    };
    const GAZE = {
      // watches it arrive, then his eyes ride the line, squinting as it crosses them
      drone: (t) => {
        const { y, on, ok } = scan(t), u = E.inOut(clamp((t - 0.4) / 0.45, 0, 1));
        const glare = on * clamp(1 - Math.abs(y - 400) / 130, 0, 1);
        return { look: 0, perk: 0.7 - 1.5 * u * (y - TOP) / (LOW - TOP), lid: 0.1 + 0.4 * glare + (ok ? 0.12 : 0) };
      },
      // reading: along the line in small jumps, a quick flick back, a line down
      scroll: (t) => {
        const LINE = 1.15, T = t - 0.75;                  // the scroll has unrolled
        if (T < 0) return null;
        const n = Math.floor(T / LINE), f = T / LINE - n, row = n % 4;
        const hop = (at) => E.inOut(clamp((f - at) / 0.1, 0, 1)), step = (hop(0.24) + hop(0.52)) / 2;   // two small jumps a line (Jay)
        const back = E.inOut(clamp((f - 0.82) / 0.18, 0, 1));
        const down = (r) => -1 - 0.14 * r;            // looking down at it, a little lower each line
        return { look: 0.3 * step * (1 - back), perk: down(row) + (down((row + 1) % 4) - down(row)) * back };
      },
      // a look down at the zip as he fiddles with it, then up, pleased
      vest: (t) => track((t % 3) * 1000, { perk: 0.1, lid: 0.3, look: 0 }, [[300, 200, { perk: -0.5, lid: 0.42 }], [1250, 260, { perk: 0.3, lid: 0.16 }], [2100, 90, { lid: 1 }], [2210, 160, { lid: 0.3 }], [2500, 350, { perk: 0.1 }]]),
      // eyes ride each post up as it scrolls, then drop to the next
      contact: (t) => {
        const f = (t / POST) % 1, up = f < 0.25 ? E.inOut(f / 0.25) : 1 - (f - 0.25) / 0.75;
        return { perk: (-0.15 + 0.6 * (0.5 - up)) * clamp((t - 0.25) / 0.3, 0, 1) - 0.15 * (1 - clamp((t - 0.25) / 0.3, 0, 1)) };
      },
      // the party's own faces: breath in, toot, breath, the big blow, delight
      toy: (t) => track((t * 1000) % TOY, { perk: 0.4, wide: 0.35, lid: 0 }, [[380, 160, { perk: 0.55, wide: 0.4 }], [560, 120, { lid: 0.5, wide: 0, perk: 0.2 }], [860, 180, { lid: 0, wide: 0.35, perk: 0.5 }], [1180, 140, { lid: 0.62, wide: 0, perk: 0.15 }], [2060, 220, { lid: 0, wide: 0.5, perk: 0.5 }], [2800, 300, { perk: 0.4, wide: 0.35 }]]),
    };
    // one-off nudges on the way: the drink sloshes and he leans with the blow
    const CUES = { toy: [TOY, [[560, () => fig.kick(-0.5)], [1180, () => { fig.kick(-0.9); fig.key({ tilt: 2.5 }, 140, E.out); }], [2060, () => { fig.kick(0.8); fig.key({ tilt: 1.2 }, 420, E.inOut); }]]] };
    const DRAW = {
      drone: (at, t) => {
        const k = at(0, 200), u = E.inOut(clamp(t / FLY, 0, 1)), w = 1 - u;
        const curve = (a, b, c2, d) => w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c2 + u * u * u * d;
        const { y, dir, on, ok } = scan(t), follow = 0.5 * (y - TOP);   // it rises and sinks with the line, half as far
        const nod = ok ? 10 * Math.sin((t - FLY) * 16) : 0;
        const x = curve(-400, -330, -210, -150) + 5 * Math.sin(t * 1.9), dy = curve(60, 30, 270, 210) + follow + 7 * Math.sin(t * 2.7) + nod;
        place(parts.drone, k, x, dy, 8 * Math.sin(Math.PI * u) + 2 * Math.sin(t * 2.1));   // leans into the flight
        // its eye is on the side turned to him (Jay), seen nearly edge on: it
        // looks at him as it flies in, then along the line it scans
        const aim = Math.atan2(400 + (y - 400) * u + 35 - dy, 281 - x);
        parts.eye.setAttribute("transform", `rotate(${(aim * 57.3 - 8 * Math.sin(Math.PI * u)).toFixed(1)})`);
        const hue = ok ? "#6BE39A" : "#7DEBFF";
        parts.lens.setAttribute("fill", hue); parts.lamp.setAttribute("fill", hue);
        const g = on * clamp(k, 0, 1), show = g > 0.01 ? "" : "none";
        parts.scan.style.display = parts.beam.style.display = show;
        if (show) return;
        const band = (h) => `M20 ${y}Q281 ${y + 70} 544 ${y}V${y - dir * h}Q281 ${y - dir * h + 70} 20 ${y - dir * h}Z`;   // the glow it leaves behind
        parts.far.setAttribute("d", band(150)); parts.near.setAttribute("d", band(70));
        parts.line.setAttribute("d", `M20 ${y}Q281 ${y + 70} 544 ${y}`);
        parts.scan.setAttribute("opacity", g.toFixed(3));
        parts.beam.setAttribute("d", `M${(x + 106 * Math.cos(aim)).toFixed(1)} ${(dy + 106 * Math.sin(aim)).toFixed(1)}L34 ${y}Q281 ${y + 70} 529 ${y}Z`);
        parts.beam.setAttribute("opacity", (0.3 * g).toFixed(3));
      },
      work: (at, t) => {
        place(parts.palette, at(70, 340), 492, 556, 6 + 1.5 * Math.sin(t * 2.6 + 1), 90, 60);
        const dab = Math.sin(t * 6.4) * (0.5 + 0.5 * Math.sin(t * 1.6));      // a few strokes, a pause, a few more
        place(parts.brush, at(140, 340), -64 - 8 * dab, 580 - 10 * Math.abs(dab), -9 - 9 * dab, -80, 60);
      },
      scroll: (at, t) => {
        place(parts.scroll, at(0, 320), -2, 530 + 4 * Math.sin(t * 2.2), 1.2 * Math.sin(t * 1.7), -70, 70);
        const u = E.inOut(clamp((t - 0.2) / 0.5, 0, 1)), y = -100 + 254 * u;   // it unrolls downward
        parts.paper.setAttribute("d", D([flat(-126, -146, 0), flat(126, -146, 0), flat(126, y, 0), flat(-126, y, 0)]));
        parts.roll.setAttribute("transform", `translate(${flat(0, y, 0).map((v) => v.toFixed(1)).join(" ")})`);
        parts.lines.forEach((l, i) => { l.style.opacity = clamp((y - (-82 + 48 * i) - 26) / 20, 0, 1); });
      },
      vest: (at, t) => {
        const k = at(0, 380);
        parts.suit.style.display = k > 0.01 ? "" : "none";
        parts.suit.setAttribute("transform", `translate(0 ${(210 * (1 - k)).toFixed(1)})`);          // pulled up round the cup
        const c = t % 3, w = c > 0.45 && c < 1.15 ? Math.sin((c - 0.45) * 18) * (1.15 - c) * 24 : 0;   // fiddles with his zip, every 3s
        parts.tie.setAttribute("transform", `rotate(${w.toFixed(2)} ${wrap(CX, 604).map((v) => v.toFixed(1)).join(" ")})`);
      },
      contact: (at, t) => {
        const k = at(0, 340);
        place(parts.phone, k, -64, 430 + 4 * Math.sin(t * 2.1), 1.2 * Math.sin(t * 1.6), -90, 80);
        // the screen's light on him, up a beat after the phone. He's scrolling a
        // feed: each post has its own brightness and some are dark, and the
        // light shivers a little all along (small, so it never strobes)
        const n = Math.floor(t / POST), f = E.inOut(clamp((t / POST - n) * 5, 0, 1));
        const lit = LIGHT[(n + LIGHT.length - 1) % LIGHT.length] * (1 - f) + LIGHT[n % LIGHT.length] * f;
        const shiver = 1 - 0.07 * (Math.sin(t * 23) * Math.sin(t * 9.1) + 1) / 2 - 0.1 * Math.sin(Math.PI * f);
        const g = 0.5 * k * clamp((t - 0.12) / 0.22, 0, 1) * lit * shiver;   // 0.5: how strong the light on him is (1 washed him out, Jay)
        parts.screen.setAttribute("opacity", (0.12 + 0.88 * clamp(lit * shiver, 0, 1)).toFixed(3));
        parts.glow.style.display = g > 0.01 ? "" : "none";
        parts.glow.setAttribute("opacity", g.toFixed(3));
      },
      toy: (at, t) => {
        // the entering-the-Playground act without the confetti, over and over
        const k = at(0, 380), c = (t * 1000) % TOY, q = clamp((c - 1300) / 400, 0, 1);
        const hop = Math.sin(Math.PI * q);
        fig.hat(k > 0.01, -170 * (1 - k) - 60 * hop, 10 * (1 - k) + 9 * Math.sin(Math.PI * 2 * q) * (1 - q), Math.max(0.001, clamp(k * 1.4, 0, 1)));
        const p = at(80, 260), [u, wob] = hornBlow(c);
        fig.horn(u, wob, p > 0.01, Math.max(0.001, p));
      },
    };
    const OUT = 150;
    const on = new Map();                                 // name -> { t0, off }
    let raf = 0;
    const frame = () => {
      const now = performance.now();
      for (const [name, s] of on) {
        const age = now - s.t0, off = s.off ? clamp((now - s.off) / OUT, 0, 1) : 0;
        const at = (delay, ms) => {
          const v = clamp((age - delay) / ms, 0, 1);
          return (v > 0 ? E.back(v) : 0) * (1 - out3(off));
        };
        DRAW[name](at, age / 1000);
        if (!s.off && age > 260) {                         // once the pose has eased in
          const g = GAZE[name] && GAZE[name](age / 1000);
          if (g) fig.set(g);
          if (CUES[name]) {
            const [every, list] = CUES[name], c = age % every;
            for (const [ms, go] of list) if (c >= ms && (s.c === undefined || s.c < ms || s.c > c)) { if (s.c !== undefined) go(); }
            s.c = c;
          }
        }
        if (off >= 1) on.delete(name);
      }
      raf = on.size ? requestAnimationFrame(frame) : 0;
    };
    let worn = null;
    return (name, now0) => {                              // now0: off at once (the party brings its own hat)
      if (now0) { on.forEach((s, n) => DRAW[n](() => 0, 0)); on.clear(); worn = null; return; }
      if (name === worn) return;
      const now = performance.now();
      if (worn && on.has(worn)) on.get(worn).off = now;
      worn = DRAW[name] ? name : null;
      if (worn) { on.delete(worn); on.set(worn, { t0: now, off: 0 }); }
      if (!raf && on.size) raf = requestAnimationFrame(frame);
    };
  };

  // His handwritten name on hover was removed (3 Dec 2026, Jay); the code
  // is in .verbose-backup/main-before-no-hover-name.js.

  // Hover: the nav logo is the live figure, at rest until it's hovered.
  if (!prefersReduced) {
    const logoImg = document.querySelector("img.nav__logo");
    if (logoImg) {
      const fig = makeFigure("lg", "nav__logo logo-live");
      logoImg.replaceWith(fig.svg);
      const brand = fig.svg.closest(".nav__brand");
      // Five moves, picked at random, never the same one twice in a row.
      // Run through fig.run() so the side eye below can cut one short.
      // No bounce here, and every move grounded: in the nav he never leaves
      // the ground or stretches, so he stays centred while the island changes
      // shape (3 Dec 2026, Jay). The intro and Hojicha's page keep all five.
      const moves = ["chillOut", "curious", "shimmy", "doze"];
      let busy = false, prev = -1, eyeing = false, jumping = false, jumpTok = 0, backT = 0;
      const play = async () => {
        if (busy || eyeing || jumping) return;
        busy = true;
        let i;
        do i = Math.floor(Math.random() * moves.length); while (i === prev);
        prev = i;
        await fig.run(moves[i], true);
        busy = false;
      };
      const navEl = brand && brand.closest(".nav");
      // Side eye (3 Dec 2026, Jay: "side eye emote when im hovering in the
      // nav bar over links"): with a mouse over a nav link he stops whatever
      // he's doing and gives it a sideways look, lids half down, leaning back
      // a touch; the farther the link, the harder the look. Off the links he
      // eases back to rest.
      const lookAt = (a) => {
        if (a === brand) return 0.5;                     // his own link (home): eyes front
        const d = a.getBoundingClientRect(), f = fig.svg.getBoundingClientRect();
        return 0.82 + 0.18 * clamp((d.left + d.width / 2 - (f.left + f.width / 2)) / 320, 0, 1);
      };
      const navLinks = navEl && navEl.querySelector(".nav__links");
      let wear = () => {}, over = null, reEye = () => {};
      if (navLinks && !coarse) {
        wear = addCostumes(fig);
        // which costume a link gets, and the face that goes with it
        // Resume reads the scroll (24 Dec 2026, Jay; it was About's). About gets
        // scanned by a little flying robot (same day, Jay). "vest" (the
        // finance bro) is drawn but no link wears it.
        const WEARS = { work: "work", about: "drone", contact: "contact" };
        const which = (a) => (a.matches(".nav__link--toy") ? "toy" : WEARS[(a.getAttribute("href").match(/(work|about|contact)/) || [])[1]]);
        // (eyes stay left, the way he's drawn: what he holds is on that side)
        const FACE = {
          work: { look: 0, lid: 0.28, perk: 0.15, wide: 0, tilt: 1.6, straw: 2 },        // eyes on the brush
          scroll: { look: 0, lid: 0.38, perk: -1, wide: 0, tilt: 1.2, straw: 1.5 },      // reading
          drone: { look: 0, lid: 0.1, perk: 0.7, wide: 0.1, tilt: 1.4, straw: 1.6 },  // watching it fly in
          vest: { look: 0, lid: 0.3, perk: 0.1, wide: 0, tilt: 0, straw: 0 },          // composed
          contact: { look: 0, lid: 0.22, perk: -0.15, wide: 0.1, tilt: -2, straw: -2 },  // leaning into the screen
          toy: { look: 0, lid: 0, perk: 0.4, wide: 0.35, tilt: 1.2, straw: 1.2 },        // delighted
        };
        const eye = (a) => {
          clearTimeout(backT);
          over = a;
          if (jumping) return;
          if (!eyeing) { eyeing = true; fig.stop(); }
          const name = which(a), f = FACE[name] || { look: 0, lid: 0.5, perk: -0.12, wide: 0, tilt: 1.6, straw: 2 };
          fig.key({ look: f.look, lid: f.lid, perk: f.perk, wide: f.wide, lift: 0, squash: 0 }, 240, E.out);
          fig.key({ tilt: f.tilt, straw: f.straw }, 420, E.inOut);
          wear(name);
        };
        reEye = () => { if (over) eye(over); };
        const unEye = () => {
          over = null;
          backT = setTimeout(() => {
            if (!eyeing) return;
            eyeing = false;
            wear(null);
            fig.key({ look: 0, lid: 0, perk: 0, wide: 0, tilt: 0, straw: 0 }, 380, E.inOut);
          }, 90);                                          // gliding from link to link doesn't flick him back
        };
        navLinks.addEventListener("pointerover", (e) => {
          const a = e.pointerType === "mouse" && e.target.closest("a[href]");
          if (a && navLinks.contains(a)) eye(a);
        });
        navLinks.addEventListener("pointerout", (e) => {
          if (e.pointerType !== "mouse" || !e.target.closest("a[href]")) return;
          const to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("a[href]");
          if (!to || !navLinks.contains(to)) unEye();
        });
      }
      // Click (3 Dec 2026, Jay: "make it react on click and continues after
      // the page loads"): clicking a nav link (or him) makes him react, eyes
      // wide on the link, and the next page's Hojicha arrives with that look
      // and settles back with a blink: one reaction across the page change.
      // He no longer jumps (3 Dec 2026, Jay: "don't elongate at all and don't
      // lift it off the ground, it should be center aligned the whole way"):
      // no crouch, stretch, lift or straw float, so he stays exactly where he
      // sits in the island while it folds and opens; only his eyes and the
      // drink react. (The names jump, land and AIR are kept.)
      const AIR = { squash: 0, lift: 0, sip: 0, wide: 0.45, perk: 0.45, lid: 0, tilt: 0, straw: 0 };
      const land = async (me) => {
        fig.kick(0.6);                                       // a little slosh as he settles
        await wait(280);
        if (me !== jumpTok) return;
        await fig.key({ look: 0, wide: 0, perk: 0 }, 380, E.inOut);
        if (me !== jumpTok) return;
        await fig.run("blink", true);
        if (me === jumpTok) { jumping = false; reEye(); }     // still over a link: back into its costume
      };
      const jump = async (look, leaving) => {
        const me = ++jumpTok;
        jumping = true; eyeing = false; clearTimeout(backT); wear(null); fig.stop();
        fig.key({ look, wide: 0.45, perk: 0.45, lid: 0, tilt: 0, straw: 0, squash: 0, lift: 0, sip: 0 }, 140, E.out);
        fig.kick(-0.8);                                      // the drink sloshes; he stays put
        // Leaving the page he holds the look while the next one loads, and
        // that page's Hojicha settles; if it takes over 1.8s he settles here.
        await wait(leaving ? 1800 : 220);
        if (me === jumpTok) land(me);
      };
      // Party (8 Dec 2026, Jay: "when clicked onto playground create an emote
      // for hojicha where he has a blow tube thing at birthday parties and he
      // blows it and confetti burst out of him when the site loads up"): a
      // paper horn on his straw, a short toot, then a long one that blows it
      // all the way out, and confetti bursts out of him. Grounded like his
      // other nav moves: only his eyes, the drink and a little lean react.
      const party = async () => {
        const me = ++jumpTok;
        jumping = true; eyeing = false; clearTimeout(backT); wear(null, true); fig.stop();
        const r = fig.svg.getBoundingClientRect();
        const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
        const inOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
        // the horn's own timeline (ms): pops on, toot, big blow, held, rolls back, gone
        const hornAt = (t) => {
          const pop = t < 260 ? E.back(t / 260) : t > 2380 ? 1 - ease((t - 2380) / 220) : 1;
          const [u, wob] = hornBlow(t);
          return [u, wob, t < 2600, Math.max(0.001, pop)];
        };
        const t0 = performance.now();
        const step = (now) => {
          if (me !== jumpTok) { fig.horn(0, 0, false); fig.hat(false); return; }
          const t = now - t0, [u, wob, show, pop] = hornAt(t);
          fig.horn(u, wob, show, pop);
          // the hat drops on first, hops when the confetti goes, pops off last
          const hOn = t < 2700;
          let dy = 0, tip = 0, hp = 1;
          if (t < 380) { const q = t / 380; dy = -170 * (1 - E.back(q)); hp = Math.min(1, q * 2.2); tip = 10 * (1 - q); }
          if (t >= 1480 && t < 1880) { const q = (t - 1480) / 400; dy = -70 * Math.sin(Math.PI * q) * (1 - q * 0.3); tip = 9 * Math.sin(Math.PI * 2 * q) * (1 - q); }
          if (t >= 2460) { const q = clamp((t - 2460) / 240, 0, 1); dy = -60 * ease(q); hp = Math.max(0.001, 1 - ease(q)); }
          fig.hat(hOn, dy, tip, hp);
          if (show || hOn) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        const ok = () => me === jumpTok;
        fig.key({ look: 0, perk: 0.1, wide: 0.25, lid: 0, tilt: 0, straw: 0 }, 220, E.out);     // eyes on the horn
        await wait(380); if (!ok()) return;
        fig.key({ wide: 0.4, perk: 0.55 }, 160, E.out);                                         // a breath in
        await wait(180); if (!ok()) return;
        fig.key({ lid: 0.5, wide: 0, perk: 0.2 }, 120, E.out); fig.kick(-0.5);                  // toot
        await wait(300); if (!ok()) return;
        fig.key({ lid: 0, wide: 0.35, perk: 0.5 }, 180, E.out);
        await wait(420); if (!ok()) return;
        fig.key({ lid: 0.62, wide: 0, perk: 0.15, tilt: 2.5 }, 140, E.out); fig.kick(-0.9);   // the big blow
        await wait(200); if (!ok()) return;
        const r2 = fig.svg.getBoundingClientRect();
        confetti(r2.left + r2.width * 0.5, r2.top + r2.height * 0.3);                            // out of him
        fig.kick(1.2);
        fig.key({ lid: 0, wide: 0.5, perk: 0.5, tilt: -1.6 }, 160, E.out);
        await wait(160); if (!ok()) return;
        await fig.key({ tilt: 0 }, 520, E.spring); if (!ok()) return;
        await wait(700); if (!ok()) return;
        await fig.key({ look: 0, wide: 0, perk: 0 }, 420, E.inOut); if (!ok()) return;
        await fig.run("blink", true);
        if (ok()) { jumping = false; reEye(); }
        void r;
      };
      const PARTY = ".nav__link--toy";
      if (navEl) {
        navEl.addEventListener("click", (e) => {
          const a = e.target.closest("a[href]");
          if (!a || !navEl.contains(a) || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === "_blank") return;
          const look = coarse || a === brand ? lookAt(a) : 0;   // with a mouse his eyes stay left, as in the costumes
          const url = new URL(a.href, location.href);
          const leaving = url.origin === location.origin && url.pathname !== location.pathname;
          if (leaving) {
            try {
              sessionStorage.hojiJump = JSON.stringify({ t: Date.now(), look });
              if (a.matches(PARTY)) sessionStorage.hojiParty = String(Date.now());
            } catch (err) {}
          }
          if (!leaving && a.matches(PARTY)) { e.preventDefault(); party(); }   // already on the Playground: party here, no reload
          else jump(look, leaving);
        });
        // Arriving from a click on the last page: start in the air, land.
        try {
          const j = JSON.parse(sessionStorage.hojiJump || "null");
          sessionStorage.removeItem("hojiJump");
          if (j && Date.now() - j.t < 4000 && performance.getEntriesByType("navigation")[0]?.type !== "back_forward") {
            fig.set({ ...AIR, look: j.look });
            jumping = true;
            const me = ++jumpTok;
            requestAnimationFrame(() => requestAnimationFrame(() => land(me)));
          }
        } catch (err) {}
        // Arriving on the Playground from its nav button: once the page has
        // loaded and the island has opened back out, the party.
        try {
          const p = +sessionStorage.hojiParty || 0;
          sessionStorage.removeItem("hojiParty");
          if (Date.now() - p < 5000 && performance.getEntriesByType("navigation")[0]?.type !== "back_forward") {
            const isl = navEl.querySelector(".nav__island"), t0 = performance.now();
            const ready = () => {
              const busy = document.readyState !== "complete" || navEl.classList.contains("is-shut") || (isl && isl.classList.contains("is-morphing"));
              if (!busy || performance.now() - t0 > 4000) setTimeout(party, 120); else setTimeout(ready, 80);
            };
            ready();
          }
        } catch (err) {}
        addEventListener("pageshow", (e) => { if (e.persisted) { jumpTok++; jumping = false; wear(null, true); fig.horn(0, 0, false); fig.hat(false); fig.key({ ...AIR, squash: 0, lift: 0, sip: 0, wide: 0, perk: 0, look: 0 }, 200, E.out); } });
      }
      if (brand && !coarse) {
        brand.addEventListener("mouseenter", play);
        brand.addEventListener("focus", play);
      }
      // And whenever the island changes shape (3 Dec 2026, Jay: "make hojicha
      // do one of the moves when on hover, when nav close, minimize, just
      // whenever the nav bar moves"): opening, folding, the phone menu.
      document.addEventListener("nav:morph", play);
    }
  }

  // ---------- Side projects page: Switch Fidget demo and Hojicha stage ----------
  // (16 Nov 2026.) The keycap plays a real switch's press and release sounds
  // (from Jay's Switch Fidget app) through Web Audio, so clicks land with no
  // lag; buffers load on the first press. Phones that can vibrate get a short
  // tap. Hojicha's stage is a big live figure with buttons for his five moves.
  const fidget = document.querySelector("[data-fidget]");
  if (fidget) {
    // Jay's own two-key setup, rendered from the app's 3D scene: one frame at
    // rest and one per key pressed. A press shows that key's frame for the
    // app's key travel (the release lands 0.13s later, its releaseDelay).
    const keys = [...fidget.querySelectorAll("[data-key]")];
    const frames = Object.fromEntries([...fidget.querySelectorAll("[data-frame]")].map((f) => [f.dataset.frame, f]));
    const countEl = fidget.querySelector("[data-fidget-count]");
    const packs = [...fidget.querySelectorAll("[data-pack]")];
    const RELEASE = 0.13;
    let pack = "cherrymx-blue-abs", ctx = null, count = 0, upTimer = 0;
    const buffers = {};
    try { count = +sessionStorage.getItem("fidgetCount") || 0; } catch {}
    countEl.textContent = count;
    const show = (name) => Object.entries(frames).forEach(([k, f]) => f.classList.toggle("is-on", k === name));
    const load = (name) => {
      if (!buffers[name]) {
        const get = async (part) => ctx.decodeAudioData(await (await fetch(`assets/side/sounds/${name}-${part}.wav`)).arrayBuffer());
        buffers[name] = Promise.all([get("press"), get("release")]);
      }
      return buffers[name];
    };
    const play = (buf, when = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(ctx.currentTime + when);
    };
    // counts = false for a sound preview (picking a pack): it plays and
    // presses the key but doesn't add to the click count.
    const press = async (k = "0", counts = true) => {
      clearTimeout(upTimer);
      show(k);
      upTimer = setTimeout(() => show("rest"), RELEASE * 1000);
      if (counts) {
        count++; countEl.textContent = count;
        try { sessionStorage.setItem("fidgetCount", count); } catch {}
      }
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch {} }
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === "suspended") await ctx.resume();
        const [down, up] = await load(pack);
        play(down); play(up, RELEASE);
      } catch {}
    };
    keys.forEach((b) => b.addEventListener("click", () => press(b.dataset.key)));
    // the nav's liquid glass drop: rests on the chosen sound, follows the pointer (3 Dec 2026, Jay)
    const packRow = fidget.querySelector(".fidget__packs");
    const packDrop = packRow && packs.length ? makeLiquidDrop(packRow, packs, {
      id: "pd", sel: "[data-pack]", measure: true, cls: "ctl-drop",
      current: packs.find((x) => x.getAttribute("aria-checked") === "true"),
    }) : null;
    packs.forEach((b) => b.addEventListener("click", () => {
      pack = b.dataset.pack;
      packs.forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      if (packDrop) packDrop.setCurrent(b);
      press("0", false);
    }));
  }

  /* ---------- Liquid glass drop, shared (3 Dec 2026). The nav's drop, made
     reusable for the side pages' controls (Jay: "add the nav bubble on the
     pill buttons"). links: the row; linkEls: its segments; opts: current
     (the segment it rests on), sel (segment selector), after (insert the
     SVG after this, else first in the row), wide (a matchMedia it needs,
     else always), measure (size it to the segments), cls (extra class),
     onCurrent, id (prefix for its mask). */
  function makeLiquidDrop(links, linkEls, opts) {
    const id = opts.id || "nd";
    let current = opts.current || null;
    const NS = "http://www.w3.org/2000/svg";
    const drop = document.createElementNS(NS, "svg");
    drop.setAttribute("class", "nav__drop");
    drop.setAttribute("aria-hidden", "true");
    drop.innerHTML =
      '<defs>' +
      '<linearGradient id="nd-fill" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fff" stop-opacity=".2"/>' +
        '<stop offset=".5" stop-color="#fff" stop-opacity=".07"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity=".13"/></linearGradient>' +
      '<linearGradient id="nd-rim" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fff" stop-opacity=".62"/>' +
        '<stop offset=".3" stop-color="#fff" stop-opacity=".1"/>' +
        '<stop offset=".72" stop-color="#fff" stop-opacity=".04"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity=".34"/></linearGradient>' +
      '<radialGradient id="nd-spec" cx=".5" cy=".5" r=".5">' +
        '<stop offset="0" stop-color="#fff" stop-opacity=".5"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      // the pressed-in look it wears at rest on the current page
      '<linearGradient id="nd-dark" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#04080c" stop-opacity=".5"/>' +
        '<stop offset="1" stop-color="#0e141a" stop-opacity=".34"/></linearGradient>' +
      '<linearGradient id="nd-dark-rim" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#000" stop-opacity=".22"/>' +
        '<stop offset=".75" stop-color="#000" stop-opacity=".16"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity=".14"/></linearGradient>' +
      '<filter id="nd-in" x="-5%" y="-20%" width="110%" height="140%" color-interpolation-filters="sRGB">' +
        '<feComponentTransfer in="SourceAlpha"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>' +
        '<feOffset dy="1.5"/><feGaussianBlur stdDeviation="1.5" result="bl"/>' +
        '<feFlood flood-color="#000" flood-opacity=".42"/><feComposite in2="bl" operator="in"/>' +
        '<feComposite in2="SourceAlpha" operator="in" result="ins"/>' +
        '<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="ins"/></feMerge></filter>' +
      '<filter id="nd-sh" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="2.4"/></filter>' +
      // on the dark pages the resting segment is lit instead of pressed in (CSS swaps it)
      '<linearGradient id="nd-lift" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fff" stop-opacity=".22"/>' +
        '<stop offset=".55" stop-color="#fff" stop-opacity=".13"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity=".17"/></linearGradient>' +
      '<linearGradient id="nd-lift-rim" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="#fff" stop-opacity=".4"/>' +
        '<stop offset=".4" stop-color="#fff" stop-opacity=".1"/>' +
        '<stop offset="1" stop-color="#fff" stop-opacity=".26"/></linearGradient>' +
      // the rim keeps only its outer half: where the liquid's parts overlap, no seams
      '<mask id="' + id + '-out" maskUnits="userSpaceOnUse" x="-400" y="-200" width="3000" height="440">' +
        '<rect x="-400" y="-200" width="3000" height="440" fill="#fff"/><path class="nav__drop-cut" fill="#000"/></mask>' +
      '</defs>' +
      '<path class="nav__drop-shadow" fill="#000" fill-opacity=".3" filter="url(#nd-sh)" transform="translate(0 2)"/>' +
      '<path class="nav__drop-dark" fill="url(#nd-dark)" filter="url(#nd-in)"/>' +
      '<path class="nav__drop-dark-rim" fill="none" stroke="url(#nd-dark-rim)" stroke-width="2" mask="url(#' + id + '-out)"/>' +
      '<path class="nav__drop-body" fill="url(#nd-fill)"/>' +
      '<path class="nav__drop-rim" fill="none" stroke="url(#nd-rim)" stroke-width="2" mask="url(#' + id + '-out)"/>' +
      '<ellipse class="nav__drop-spec" fill="url(#nd-spec)"/>';
    if (opts.after) opts.after.after(drop); else links.prepend(drop);
    if (opts.cls) drop.classList.add(opts.cls);
    const dBody = drop.querySelector(".nav__drop-body");
    const dRim = drop.querySelector(".nav__drop-rim");
    const dSpec = drop.querySelector(".nav__drop-spec");
    const dShadow = drop.querySelector(".nav__drop-shadow");
    const dDark = drop.querySelector(".nav__drop-dark");
    const dCut = drop.querySelector(".nav__drop-cut");
    const dDarkRim = drop.querySelector(".nav__drop-dark-rim");
    const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dWide = opts.wide || { matches: true, addEventListener() {} };
    let HB = 36, CY = 18;                                  // the segments' height and middle
    // controls other than the nav measure their own segments
    const measure = () => {
      if (!opts.measure || !linkEls[0]) return;
      HB = linkEls[0].offsetHeight || 36; CY = HB / 2;
      drop.style.top = `${linkEls[0].offsetTop}px`; drop.style.height = `${HB}px`;
    };
    measure();
    // One drop of liquid glass that follows the cursor (3 Dec 2026, Jay: "no
    // split, just liquid glass following cursor"). While the pointer is over
    // the links the drop's goal is the link under it, sized to that link but
    // pulled well towards the cursor, so it glides along with the pointer
    // and is handed on from link to link without jumping. Its two ends are
    // springs: the end in the direction of travel stiff and a little bouncy,
    // the trailing end soft, so it stretches more the faster you go, the
    // trailing end narrowing into a teardrop, then gathers and settles with
    // a slight overshoot; it thins a touch as it stretches and fattens as it
    // squashes. At rest it is exactly the 36px pill of the segments.
    const LEAD = { k: 420, z: 0.64 }, TRAIL = { k: 420, z: 0.84 }, REST = { k: 300, z: 0.72 };   // trailing end k 300 until 3 Dec 2026: shorter stretch
    let L = 0, R = 0, vL = 0, vR = 0, alpha = 0, want = 0, dk = 0;   // dk: how much of the pressed-in look
    const dkWant = () => (current && target === current ? 1 : 0);
    let target = null, cx = null, side = 1, raf = 0, last = 0, gather = false;
    // Held back while the bar opens (4 Dec 2026, Jay: "the highlighted link
    // is too sudden, make it ease in after the nav bar expands on hover"):
    // hold(delay, dur) hides the drop, then eases it in (ease-out cubic)
    // once the island has finished growing. It still moves meanwhile, so
    // it fades in wherever the pointer has taken it.
    let gateAt = 0, gateDur = 0;
    const gate = () => {
      if (!gateDur) return 1;
      const u = (performance.now() - gateAt) / gateDur;
      if (u >= 1) { gateDur = 0; return 1; }
      return u <= 0 ? 0 : 1 - (1 - u) ** 3;
    };
    const goal = () => {
      if (!target) return null;
      let l = target.offsetLeft, w = target.offsetWidth;
      if (gather) { const c = l + w / 2; w = Math.max(HB * 0.8, w * 0.55); l = c - w / 2; }
      let r = l + w;
      if (cx != null && !gather) {                         // follows the cursor, held loosely by its link
        const c = l + w / 2;
        const pull = Math.max(-w * 0.2, Math.min(w * 0.2, (cx - c) * 0.35));   // a gentle lean (was 0.42 of the width at 0.6)
        l += pull; r += pull;
        if (pull > 0) r += pull * 0.15; else l += pull * 0.15;   // the side nearest the cursor reaches out
      }
      // contained by the bar (3 Dec 2026, Jay: "don't let me spill out"):
      // pulled past an end, it presses against it and squishes instead
      const nat = r - l, [lo, hi] = bounds();
      if (l < lo) { l = lo; r = Math.max(r, lo + HB * 0.75); }
      if (r > hi) { r = hi; l = Math.min(l, hi - HB * 0.75); }
      return [l, r, nat];
    };
    const bounds = () => {
      const a = linkEls[0], z = linkEls[linkEls.length - 1];
      return a ? [a.offsetLeft, z.offsetLeft + z.offsetWidth] : [-Infinity, Infinity];
    };
    const spring = (x, v, t, p, dt) => {
      const c = 2 * p.z * Math.sqrt(p.k);
      v += (p.k * (t - x) - c * v) * dt;
      return [x + v * dt, v];
    };
    const path = (x0, x1, h, rT, lead) => {
      // drawn with the round front on the right, then mirrored if it leads left
      const rL = h / 2, w = x1 - x0;
      let kx = 1;
      if (w < rL + rT) kx = Math.max(w, 1) / (rL + rT);
      const rxL = rL * kx, rxT = rT * kx;
      const a = x0 + rxT, b = x1 - rxL, d = Math.max(0, b - a) * 0.42;
      const X = (u) => (lead > 0 ? u : x0 + x1 - u);
      const sw = lead > 0 ? 1 : 0;
      const f = (n) => n.toFixed(2);
      return `M${f(X(a))} ${f(CY - rT)}` +
        `C${f(X(a + d))} ${f(CY - rT)} ${f(X(b - d))} ${f(CY - rL)} ${f(X(b))} ${f(CY - rL)}` +
        `A${f(rxL)} ${f(rL)} 0 0 ${sw} ${f(X(b))} ${f(CY + rL)}` +
        `C${f(X(b - d))} ${f(CY + rL)} ${f(X(a + d))} ${f(CY + rT)} ${f(X(a))} ${f(CY + rT)}` +
        `A${f(rxT)} ${f(rT)} 0 0 ${sw} ${f(X(a))} ${f(CY - rT)}Z`;
    };
    const draw = () => {
      const g = goal();
      const tw = g ? g[2] || g[1] - g[0] : R - L;          // squished against an end, it fattens a touch
      const w = R - L;
      const s = (w - tw) / Math.max(tw, 1);                // stretch (+) or squash (-)
      const h = HB * Math.max(0.8, Math.min(1.08, 1 - 0.2 * s));
      const vc = (vL + vR) / 2;
      if (Math.abs(vc) > 25) side = vc > 0 ? 1 : -1;
      const taper = Math.max(0, Math.min(1, s / 0.9));
      const rT = (h / 2) * (1 - 0.34 * taper);
      const d = path(L, R, h, rT, side);
      for (const el of [dBody, dRim, dShadow, dDark, dDarkRim, dCut]) el.setAttribute("d", d);
      const glass = 1 - dk;
      dDark.style.opacity = dDarkRim.style.opacity = dk.toFixed(3);
      dBody.style.opacity = dRim.style.opacity = dShadow.style.opacity = glass.toFixed(3);
      // a thin glint along the top, sliding a little towards the front as it moves
      const sw = Math.max(10, (w - h) * 0.9 + h * 0.5), sx = (L + R) / 2 + side * Math.min(8, Math.abs(vc) / 90);
      dSpec.setAttribute("cx", sx.toFixed(2));
      dSpec.setAttribute("cy", (CY - h * 0.4).toFixed(2));
      dSpec.setAttribute("rx", (sw / 2).toFixed(2));
      dSpec.setAttribute("ry", (h * 0.045).toFixed(2));
      dSpec.style.opacity = (glass * Math.min(1, 0.45 + Math.abs(vc) / 1100)).toFixed(3);
      drop.style.opacity = (alpha * gate()).toFixed(3);
    };
    const tick = (now) => {
      const dtAll = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      const g = goal();
      if (g) {
        const steps = Math.ceil(dtAll / (1 / 240)), dt = dtAll / steps;
        for (let i = 0; i < steps; i++) {
          const dc = (g[0] + g[1]) / 2 - (L + R) / 2;
          const dir = Math.abs(dc) < 0.5 ? 0 : Math.sign(dc);
          const pl = dir === 0 ? REST : dir < 0 ? LEAD : TRAIL;
          const pr = dir === 0 ? REST : dir > 0 ? LEAD : TRAIL;
          [L, vL] = spring(L, vL, g[0], pl, dt);
          [R, vR] = spring(R, vR, g[1], pr, dt);
          const [lo, hi] = bounds();                         // the bar's ends are walls: no bounce through them
          if (L < lo) { L = lo; if (vL < 0) vL = 0; }
          if (R > hi) { R = hi; if (vR > 0) vR = 0; }
        }
      }
      // fade: quick in, slower out so it visibly dissolves where it lands
      const rate = want > alpha ? 9 : gather ? 4.2 : 6;
      alpha += (want - alpha) * (1 - Math.exp(-rate * dtAll));
      alpha = Math.max(0, Math.min(1, alpha));
      if (want === 0 && alpha < 0.01) alpha = 0;
      // lightens to clear glass as it leaves home, darkens as it settles back
      const dt2 = dkWant();
      const near = g ? Math.max(0, 1 - (Math.abs(g[0] - L) + Math.abs(g[1] - R)) / 40) : 1;
      dk += (dt2 * near - dk) * (1 - Math.exp(-(dt2 > dk ? 7 : 12) * dtAll));
      draw();
      const still = !g || (Math.abs(vL) < 2 && Math.abs(vR) < 2 && Math.abs(g[0] - L) < 0.3 && Math.abs(g[1] - R) < 0.3);
      if (still && !gateDur && Math.abs(want - alpha) < 0.005 && Math.abs(dkWant() - dk) < 0.005) {
        if (g) { L = g[0]; R = g[1]; vL = vR = 0; }
        alpha = want; dk = dkWant(); draw(); raf = 0;
        if (!want) { target = null; gather = false; }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    const show = (l) => {
      if (!dWide.matches) return;
      if (alpha < 0.05 || !target) {                       // appears: from the pressed segment, or as a droplet at the cursor
        if (current && motion && !gather) { L = current.offsetLeft; R = L + current.offsetWidth; }
        else {
          const c = cx != null ? cx : l.offsetLeft + l.offsetWidth / 2;
          L = c - HB * 0.4; R = c + HB * 0.4;
          const [lo, hi] = bounds();
          if (L < lo) { R += lo - L; L = lo; }
          if (R > hi) { L -= R - hi; R = hi; }
        }
        vL = vR = 0;
      }
      target = l; want = 1; gather = false;
      if (!motion) { L = l.offsetLeft; R = L + l.offsetWidth; vL = vR = 0; alpha = 1; dk = dkWant(); draw(); return; }
      run();
    };
    const hide = () => {
      cx = null;
      if (current) {                                       // flows home and becomes the pressed segment again
        target = current; want = 1; gather = false;
        if (!motion) { L = current.offsetLeft; R = L + current.offsetWidth; vL = vR = 0; alpha = 1; dk = 1; draw(); return; }
        run(); return;
      }
      want = 0;
      if (!motion) { alpha = 0; target = null; draw(); return; }
      gather = true;                                       // Home: draws itself in where it is and fades
      run();
    };
    // at rest it sits on the current page as the pressed-in segment
    const home = () => {
      if (!current || !dWide.matches || raf || (target && target !== current)) return;
      target = current; want = alpha = dk = 1; cx = null;
      L = current.offsetLeft; R = L + current.offsetWidth; vL = vR = 0;
      draw();
    };
    // whether a real mouse is over the bar: phones keep a tapped spot
    // ":hover", so that can't be the test (5 Dec 2026, Jay: tapping a sound
    // left the highlight on the old one)
    let mouseIn = false;
    links.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mouseIn = true;
      const r = links.getBoundingClientRect();
      cx = (e.clientX - r.left) * (links.offsetWidth / (r.width || 1));
      // in the bar's edges and gaps (not over a segment) it goes with the segment under that x
      const l = (e.target.closest && e.target.closest(opts.sel)) ||
        linkEls.reduce((m, x) => {
          const d = Math.max(0, x.offsetLeft - cx, cx - (x.offsetLeft + x.offsetWidth));
          return !m || d < m.d ? { x, d } : m;
        }, null)?.x;
      if (l && (l !== target || !want)) show(l);
      else if (target && want) run();
    }, { passive: true });
    const keyed = () => { const a = document.activeElement; return a && links.contains(a) && a.matches(":focus-visible") ? a : null; };
    links.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      mouseIn = false; cx = null;
      const k = keyed();
      if (k) show(k); else hide();                         // back to the keyboard's link, if there is one
    });
    linkEls.forEach((l) => l.addEventListener("focus", () => { if (l.matches(":focus-visible")) { cx = null; show(l); } }));
    links.addEventListener("focusout", () => setTimeout(() => { if (!links.contains(document.activeElement) && !mouseIn) hide(); }, 0));
    addEventListener("resize", () => { measure(); if (target && !raf) { const g = goal(); if (g) { [L, R] = g; draw(); } } else home(); });
    dWide.addEventListener("change", home);
    home();
    const setCurrent = (l) => {
      if (l === current) return;
      current = l; if (opts.onCurrent) opts.onCurrent(l);
      if (mouseIn || keyed()) return;                       // the mouse's own move takes it there
      if (!current) { hide(); return; }
      if (alpha < 0.05 && !raf) { target = null; home(); return; }
      target = current; want = 1; gather = false; cx = null;
      if (!motion) { L = current.offsetLeft; R = L + current.offsetWidth; alpha = dk = 1; draw(); return; }
      run();
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!raf && target === current) { target = null; home(); } });
    const hold = (delay, dur) => {
      if (!motion) return;
      gateAt = performance.now() + delay; gateDur = dur;
      draw(); run();
    };
    return { setCurrent, hold, home: () => { measure(); home(); } };
  }

  // ---------- Side projects: the lamp (16 Nov 2026, Jay) ----------
  // One pendant lamp hangs at the top of the dark side project pages and is
  // the room's only light: it switches on shortly after you arrive (a quick
  // warm flicker, then steady), and its glow spreads down the page so the
  // frosted cards catch it from above, brightest at the top, fading with
  // distance like a real light. Decorative, so hidden from screen readers.
  if (document.body.classList.contains("page-side")) {
    // On the Playground the cord is longer, so the lamp hangs lower (3 Dec
    // 2026, Jay: "make lamp hang lower in playground"): 90 extra units on
    // the cord, about 54px on desktop and 38 on phones. The drawing, the
    // swing physics (L1) and the beam all take it from here.
    const DROP = 90;   // the same on every lamp page and screen size (25 Dec 2026, Jay)
    const room = document.createElement("div");
    room.className = "lamp-room";
    room.style.setProperty("--lamp-drop", DROP);
    room.setAttribute("aria-hidden", "true");
    room.innerHTML = `
      <div class="lamp-light"></div>
      <svg class="lamp" viewBox="0 0 200 ${250 + DROP}" width="200" height="${250 + DROP}">
        <defs>
          <linearGradient id="lampShade" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#3a3f48"/><stop offset=".28" stop-color="#6b727e"/>
            <stop offset=".45" stop-color="#4a505a"/><stop offset="1" stop-color="#1e2228"/>
          </linearGradient>
          <linearGradient id="lampShadeTop" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
          </linearGradient>
          <radialGradient id="lampInside" cx=".5" cy=".2" r=".9">
            <stop offset="0" class="lamp-in-a" stop-color="#2a2d33"/><stop offset="1" class="lamp-in-b" stop-color="#15171b"/>
          </radialGradient>
          <radialGradient id="lampBulb" cx=".42" cy=".38" r=".7">
            <stop offset="0" class="lamp-bulb-a" stop-color="#6f6a60"/><stop offset="1" class="lamp-bulb-b" stop-color="#3b3833"/>
          </radialGradient>
          <radialGradient id="lampArc">
            <stop offset="0" stop-color="#fff"/><stop offset=".12" stop-color="#dff0ff" stop-opacity=".9"/>
            <stop offset=".4" stop-color="#ffcf8a" stop-opacity=".28"/><stop offset="1" stop-color="#ffb35c" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <path class="lamp-cord" d="M100 0 L100 ${108 + DROP}" stroke="#2b2f36" stroke-width="2.4" fill="none" stroke-linecap="round"/>
        <circle class="lamp-arc" r="0" fill="url(#lampArc)"/>
        <g class="lamp-sparks" fill="none" stroke-linecap="round">
          <path stroke="#c2410c" stroke-width="1.5"/><path stroke="#ff8a2a" stroke-width="1.9"/>
          <path stroke="#ffd27a" stroke-width="2.2"/><path stroke="#fffdf2" stroke-width="2.4"/>
        </g>
        <g class="lamp-rod" visibility="hidden">
          <line x1="100" y1="-12" x2="100" y2="0" stroke="#4a505a" stroke-width="5"/>
          <line x1="99" y1="-12" x2="99" y2="0" stroke="#fff" stroke-opacity=".16" stroke-width="1.4"/>
          <circle cx="100" cy="0" r="5.5" fill="#4a505a"/><circle cx="98.6" cy="-1.4" r="1.8" fill="#fff" fill-opacity=".25"/>
        </g>
        <g class="lamp-shade" transform="translate(0 ${DROP})">
        <rect x="93" y="104" width="14" height="16" rx="3" fill="#2f343c"/>
        <rect x="95" y="105" width="3" height="14" rx="1.5" fill="#fff" fill-opacity=".12"/>
        <path d="M100 118 C64 118 40 146 34 192 L166 192 C160 146 136 118 100 118 Z" fill="url(#lampShade)"/>
        <path d="M100 118 C64 118 40 146 34 192 L166 192 C160 146 136 118 100 118 Z" fill="url(#lampShadeTop)"/>
        <path d="M78 128 C62 140 52 160 48 186" stroke="#fff" stroke-opacity=".22" stroke-width="3" fill="none" stroke-linecap="round"/>
        <!-- The bulb lives entirely inside the opening: it's clipped to the
             opening's oval inset by more than the rim line's width, and sized
             to fit inside it, so neither rim line can ever cross it (Jay,
             16 Nov 2026: the line drew over the bulb twice). Change the oval
             and this clip together. -->
        <clipPath id="lampOpening">
          <ellipse cx="100" cy="192" rx="63.5" ry="14"/>
        </clipPath>
        <ellipse cx="100" cy="192" rx="66" ry="16" fill="url(#lampInside)"/>
        <path d="M34 192 A66 16 0 0 1 166 192" fill="none" stroke="#5c636e" stroke-width="1.6"/>
        <path d="M34 192 A66 16 0 0 0 166 192" fill="none" stroke="#5c636e" stroke-width="1.6"/>
        <g clip-path="url(#lampOpening)">
          <ellipse class="lamp-halo" cx="100" cy="196" rx="30" ry="12" fill="#ffe2b0"/>
          <circle cx="100" cy="194" r="12" fill="url(#lampBulb)"/>
        </g>
        </g>
      </svg>`;
    document.body.prepend(room);
    // The product cards (and the project pages' demo panels) wait in the dark
    // and appear as the light comes up: switch-on at 0.9s, then 0.5s, when
    // the flicker reaches full strength (Jay, 17 Nov 2026: waiting for the
    // whole 1.1s flicker felt late). Under reduced motion all at once.
    const html = document.documentElement;
    html.classList.add("lamp-wait");
    const on = () => room.classList.add("is-on");
    const lit = () => html.classList.add("lamp-lit");
    // Under the home page's peel (the secret side, in an iframe) the room
    // stays dark, lamp off and cards hidden, until the peel hands over; then
    // a short beat, the flicker, and the cards (26 Nov 2026, Jay: "the lamp
    // should only turn on after the peel").
    const peelHidden = (() => { try { return !!(window.frameElement && window.frameElement.classList.contains("peel__frame")); } catch { return false; } })();
    const start = (delay) => {
      if (prefersReduced) { on(); lit(); }
      else { setTimeout(on, delay); setTimeout(lit, delay + 500); }
    };
    if (peelHidden) {
      addEventListener("message", function once(e) {
        if (e.origin !== location.origin || e.data !== "peel:open") return;
        removeEventListener("message", once);
        start(400);
      });
    }
    // The Playground (10 Dec 2026, Jay: "make the lamp drop down after the
    // playground page is loaded"): the lamp starts up out of view and, once
    // the page has loaded, is lowered in on the same spring as a replacement
    // lamp after a break, sways, then switches on; the cards follow as before.
    const dropIn = !prefersReduced && !peelHidden;   // every lamp page since 23 Dec 2026 (Jay); the Playground only before
    if (dropIn) swingLamp(room, false, { dropIn: true, lit });
    else {
      if (!peelHidden) start(900);
      if (!prefersReduced) swingLamp(room, peelHidden);
    }
  }

  // ---------- The lamp swings when tapped (24 Nov 2026, Jay) ----------
  // A real double pendulum: the cord (length L1, pinned to the ceiling) and
  // the shade (a rigid body hinged on the cord's end), with the exact coupled
  // equations of motion stepped by RK4 at 240Hz. Forces: gravity, friction at
  // the ceiling (viscous, plus the hook's dry friction, which brings it to rest), air drag on the shade (grows with speed squared) and a stiff,
  // damped joint where cord meets shade, so the shade lags and tips. A tap is
  // an impulse at the spot you hit, so the rim kicks harder than the cap; like
  // a real hand it adds less the faster the lamp already moves. Taps push the
  // way it's going, so they build: sway, big swings, then full loops. A loop
  // round the ceiling would be off screen, so as the energy nears what a loop
  // needs, a sprung rod lowers the pivot (its acceleration is felt as extra or
  // less gravity) and pulls back up as the lamp calms. Lengths are the SVG's
  // own units (200 wide). The beam is fixed to the shade and swings with it.
  //
  // It can come off (24 Nov 2026, Jay). Looping fast pulls the cord past its
  // strength for part of every turn; once it has spent SNAP seconds over that
  // and gone round three times, it breaks at the bottom of a loop, where the
  // pull peaks. The shade is then a free body: it keeps the speed and spin it
  // had, with gravity and air drag, bounces off the screen's sides and falls
  // out of view, and its light cuts out. The bare cord whips and
  // is wound in as the rod springs back up, then a new lamp is lowered on a
  // spring, sways from its own drop and switches on.
  function swingLamp(room, waitForPeel = false, opts = {}) {
    const svg = room.querySelector(".lamp");
    const cord = room.querySelector(".lamp-cord");
    const rod = room.querySelector(".lamp-rod");
    const shade = room.querySelector(".lamp-shade");
    const beam = room.querySelector(".lamp-light");
    const arc = room.querySelector(".lamp-arc");
    const sparkPaths = [...room.querySelectorAll(".lamp-sparks path")];
    const DROP = +getComputedStyle(room).getPropertyValue("--lamp-drop") || 0;
    const L1 = 108 + DROP, L2 = 52, M1 = 0.12, M2 = 1, I2 = 784, G = 2600;
    const A = (M1 + M2) * L1 * L1, B = M2 * L1 * L2, C = M2 * L2 * L2 + I2;
    const PIVOT_DRAG = 9000, HOOK = 5000, AIR = 5e-5, JOINT_K = 90000, JOINT_D = 9000;
    const TAP = 345, HAND = 2600;           // impulse, and how fast a hand can hit
    const ROD = 224, ROD_W = 6;             // full drop, and its spring's frequency
    const E_LOOP = 2 * G * (M1 * L1 + M2 * (L1 + L2));
    let st = [0, 0, 0, 0];                  // cord angle, speed, shade angle, speed
    let rodY = 0, rodV = 0, raf = 0, last = 0, acc = 0;
    const STRENGTH = 12000, SNAP = 1.1;     // cord's safe pull, and seconds over it
    const UP = -270 - DROP, LOWER_W = 5.5;         // new lamp starts this far up; its spring
    const TUG = 340, PULL = 9600;           // leaving: a tug down, then pulled up (out of view in about 0.3s)
    let mode = "hang";                      // hang, gone (broken off), lower (new one), up (leaving)
    let strain = 0, turns = 0, pull = 0;    // wear on this cord
    let drop = 0, dropV = 0, wait = 0;      // how far the new lamp still is from place
    let litQueued = false;                  // its switch-on has been set going
    let fly = null, len = L1, lenV = 0;     // the loose shade; the bare cord's length
    let rope = null;                        // the bare cord's links once it's cut

    const solve = (d, q1, q2) => {          // accelerations from generalised forces
      const b = B * Math.cos(d), det = A * C - b * b;
      return [(C * q1 - b * q2) / det, (A * q2 - b * q1) / det];
    };
    const deriv = ([t1, w1, t2, w2], g) => {
      const d = t1 - t2, sn = Math.sin(d);
      const c1 = Math.cos(t1), s1 = Math.sin(t1), c2 = Math.cos(t2), s2 = Math.sin(t2);
      const vx = L1 * w1 * c1 + L2 * w2 * c2, vy = -L1 * w1 * s1 - L2 * w2 * s2;
      const drag = AIR * Math.hypot(vx, vy);
      const joint = JOINT_K * (t2 - t1) + JOINT_D * (w2 - w1);
      const q1 = -B * sn * w2 * w2 - (M1 + M2) * g * L1 * s1 - PIVOT_DRAG * w1
        - HOOK * Math.tanh(w1 / 0.006) + joint
        - drag * L1 * (vx * c1 - vy * s1);
      const q2 = B * sn * w1 * w1 - M2 * g * L2 * s2 - joint - drag * L2 * (vx * c2 - vy * s2);
      const [a1, a2] = solve(d, q1, q2);
      return [w1, a1, w2, a2];
    };
    const add = (a, k, h) => a.map((v, i) => v + k[i] * h);
    const energy = () => {
      const [t1, w1, t2, w2] = st;
      return 0.5 * A * w1 * w1 + 0.5 * C * w2 * w2 + B * w1 * w2 * Math.cos(t1 - t2)
        + G * ((M1 + M2) * L1 * (1 - Math.cos(t1)) + M2 * L2 * (1 - Math.cos(t2)));
    };
    const step = (h) => {
      const e = mode === "up" ? 0 : Math.min(1, Math.max(0, (energy() / E_LOOP - 0.2) / 0.35));
      const ra = ROD_W * ROD_W * (ROD * e * e * (3 - 2 * e) - rodY) - 2 * ROD_W * rodV;
      rodV += ra * h; rodY += rodV * h;
      if (rodY < 0) { rodY = 0; if (rodV < 0) rodV = 0; }
      let da = 0;
      if (mode === "lower") {
        da = -LOWER_W * LOWER_W * drop - 2 * 0.6 * LOWER_W * dropV;
        dropV += da * h; drop += dropV * h;
      } else if (mode === "up") {
        da = drop + rodY > UP ? -PULL : 0;                       // pulled up out of the room; it stops once out of view
        if (da) { dropV += da * h; drop += dropV * h; } else dropV = 0;
      }
      const g = Math.max(G * 0.25, G - ra - da);
      const k1 = deriv(st, g), k2 = deriv(add(st, k1, h / 2), g);
      const k3 = deriv(add(st, k2, h / 2), g), k4 = deriv(add(st, k3, h), g);
      st = st.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      // Keep whole turns out of the cord's angle (both together: the joint
      // only cares about the difference).
      const turn = Math.round(st[0] / (2 * Math.PI)) * 2 * Math.PI;
      if (turn) { st[0] -= turn; st[2] -= turn; turns++; }
      if (mode !== "hang") return;
      const was = pull;
      pull = M2 * (g * Math.cos(st[0]) + L1 * st[1] * st[1] + L2 * st[3] * st[3]);
      if (pull > STRENGTH) strain += h;
      if (strain > SNAP && turns >= 3 && pull > STRENGTH && pull < was && Math.abs(st[0]) < 0.3) snap();
    };
    const snap = () => {
      const [t1, w1, t2, w2] = st;
      const s1 = Math.sin(t1), c1 = Math.cos(t1), s2 = Math.sin(t2), c2 = Math.cos(t2);
      fly = {
        x: 100 + L1 * s1 + L2 * s2, y: rodY + L1 * c1 + L2 * c2, a: t2, w: w2,
        vx: L1 * w1 * c1 + L2 * w2 * c2, vy: rodV - L1 * w1 * s1 - L2 * w2 * s2,
      };
      const s = scale(), half = (room.clientWidth / 2) / s - 62;
      fly.lo = 100 - half; fly.hi = 100 + half;
      mode = "gone"; len = L1; lenV = 0; wait = 0;
      cutRope(t1, w1);
      room.classList.add("is-cut");
      spit(34, 900);
      if (navigator.vibrate) { try { navigator.vibrate(25); } catch {} }
    };
    // After the snap: the loose shade falls freely; the bare cord is a rope
    // being reeled in (26 Nov 2026, Jay: it swung as one straight line). It's
    // ROPE_N links stepped by Verlet integration: gravity, air drag, links
    // that keep their length and a little bending stiffness, like a cable.
    // Each point starts with the speed it had on the swinging cord, plus a
    // recoil towards the ceiling: the cord was stretched by the pull that
    // broke it, and letting go throws it back, so it buckles and whips; a
    // sideways ripple along it (a real cable is never perfectly even) sets
    // the buckle into S-curves that travel down it. As it's wound in the
    // links shorten together.
    const ROPE_N = 18, RECOIL = 900, WAVE = 620, ROPE_DRAG = 1.6, BEND = 0.05;
    const cutRope = (t1, w1) => {
      const s1 = Math.sin(t1), c1 = Math.cos(t1), h = 1 / 240;
      const ph = Math.random() * 2 * Math.PI, side = Math.random() < 0.5 ? -1 : 1;
      rope = [];
      for (let i = 0; i <= ROPE_N; i++) {
        const f = i / ROPE_N, r = L1 * f;
        const x = 100 + r * s1, y = rodY + r * c1;
        // swing speed, the recoil (strongest at the free end, with a little
        // scatter so it doesn't fold up neatly), and the rod's own motion
        const k = RECOIL * f * (0.8 + 0.4 * Math.random());
        const q = side * WAVE * f * Math.sin(3 * Math.PI * f + ph);
        const vx = r * w1 * c1 - k * s1 + q * c1, vy = rodV - r * w1 * s1 - k * c1 - q * s1;
        rope.push({ x, y, ox: x - vx * h, oy: y - vy * h });
      }
    };
    const stepRope = (h) => {
      const keep = Math.exp(-ROPE_DRAG * h), g = G * h * h;
      for (let i = 1; i <= ROPE_N; i++) {
        const p = rope[i], vx = (p.x - p.ox) * keep, vy = (p.y - p.oy) * keep;
        p.ox = p.x; p.oy = p.y;
        p.x += vx; p.y += vy + g;
      }
      const seg = len / ROPE_N;
      for (let it = 0; it < 8; it++) {
        rope[0].x = 100; rope[0].y = rodY;
        for (let i = 0; i < ROPE_N; i++) {            // links keep their length
          const a = rope[i], b = rope[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
          const e = (d - seg) / d, wa = i ? 0.5 : 0, wb = 1 - wa;
          a.x += dx * e * wa; a.y += dy * e * wa; b.x -= dx * e * wb; b.y -= dy * e * wb;
        }
        for (let i = 1; i < ROPE_N; i++) {            // and resist bending a little
          const a = rope[i - 1], b = rope[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
          if (d >= 2 * seg) continue;
          const e = BEND * (d - 2 * seg) / d / 2, wa = i > 1 ? 1 : 0;
          a.x += dx * e * wa; a.y += dy * e * wa; b.x -= dx * e; b.y -= dy * e;
        }
      }
      rope[0].x = 100; rope[0].y = rodY;
    };
    // Sparks from the live end (24 Nov 2026, Jay): a burst at the break, then
    // the cable shorts again at random, less and less often, for LIVE seconds.
    // Each is a hot speck thrown off in any direction on top of the cable
    // end's own speed, with gravity and air drag, cooling from white through
    // yellow and orange to red; drawn as a streak the length of its motion.
    const LIVE = 1;
    let sparks = [], flash = 0;
    const tip = () => (rope ? [rope[ROPE_N].x, rope[ROPE_N].y] : [100 + len * Math.sin(st[0]), rodY + len * Math.cos(st[0])]);
    const spit = (n, power) => {
      const [x, y] = tip(), e = rope && rope[ROPE_N];
      const tx = e ? (e.x - e.ox) * 240 : 0, ty = e ? (e.y - e.oy) * 240 : 0;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 2 * Math.PI, v = power * (0.25 + 0.75 * Math.random());
        sparks.push({ x, y, age: 0, life: 0.2 + 0.55 * Math.random(),
          vx: 0.35 * tx + v * Math.cos(a), vy: 0.35 * ty + v * Math.sin(a) - 120 });
      }
      flash = Math.max(flash, Math.min(1, n / 22));
    };
    const stepSparks = (h) => {
      if (wait < LIVE && len > 4 && Math.random() < h * 16 * (1 - wait / LIVE)) spit(4 + Math.floor(Math.random() * 7), 620);
      flash *= Math.exp(-h * 22);
      sparks.forEach((p) => {
        p.age += h;
        p.vx -= 1.8 * p.vx * h; p.vy += (G * 0.8 - 1.8 * p.vy) * h;
        p.x += p.vx * h; p.y += p.vy * h;
      });
      sparks = sparks.filter((p) => p.age < p.life);
    };
    const drawSparks = () => {
      const d = ["", "", "", ""];
      sparks.forEach((p) => {
        const t = p.age / p.life, k = t < 0.18 ? 3 : t < 0.5 ? 2 : t < 0.78 ? 1 : 0, l = 0.014 * (1 - 0.6 * t);
        d[k] += `M${p.x.toFixed(1)} ${p.y.toFixed(1)}l${(-p.vx * l).toFixed(1)} ${(-p.vy * l).toFixed(1)}`;
      });
      sparkPaths.forEach((el, i) => el.setAttribute("d", d[i]));
      const [x, y] = tip();
      arc.setAttribute("cx", x.toFixed(1)); arc.setAttribute("cy", y.toFixed(1));
      arc.setAttribute("r", flash > 0.03 ? (95 * Math.sqrt(flash)).toFixed(1) : "0");
      arc.setAttribute("opacity", Math.min(1, flash * 1.3).toFixed(2));
    };
    const stepGone = (h) => {
      stepSparks(h);
      if (fly) {
        const d = AIR * Math.hypot(fly.vx, fly.vy);
        fly.vx -= d * fly.vx * h; fly.vy += (G - d * fly.vy) * h; fly.w -= 0.15 * fly.w * h;
        fly.x += fly.vx * h; fly.y += fly.vy * h; fly.a += fly.w * h;
        // The sides of the screen are the room's walls: it bounces off them
        // losing half its speed, and scraping the wall turns it.
        const wall = fly.x < fly.lo ? fly.lo : fly.x > fly.hi ? fly.hi : null;
        if (wall !== null && (fly.x - wall) * fly.vx > 0) {
          fly.w = 0.5 * fly.w + Math.sign(fly.vx) * fly.vy * 0.004;
          fly.vx *= -0.45; fly.vy *= 0.85;
        }
        if (wall !== null) fly.x = wall;
      }
      wait += h;
      const ra = -ROD_W * ROD_W * rodY - 2 * ROD_W * rodV;
      if (wait > 0.25) { rodV += ra * h; rodY = Math.max(0, rodY + rodV * h); }
      if (wait > 0.45 && len > 0) { lenV -= 420 * h; len = Math.max(0, len + lenV * h); }
      if (rope && len > 0.5) stepRope(h);
    };
    const stepAny = (h) => (mode === "gone" ? stepGone(h) : step(h));

    const hinge = () => [100 + L1 * Math.sin(st[0]), rodY + drop + L1 * Math.cos(st[0])];
    // The lamp's size is cached (3 Dec 2026, mobile load): reading
    // clientWidth after setting attributes forced a style pass and layout on
    // every frame of the sway.
    let sc = svg.clientWidth / 200;
    if ("ResizeObserver" in window) new ResizeObserver(() => { sc = svg.clientWidth / 200; }).observe(svg);
    const scale = () => sc;
    const draw = () => {
      const loose = mode === "gone";
      const t2 = loose && fly ? fly.a : st[2], deg = (-t2 * 180) / Math.PI;
      const sx = Math.sin(t2), cx = Math.cos(t2);
      const [x, y] = !loose ? hinge() : fly ? [fly.x - L2 * sx, fly.y - L2 * cx] : [100, -600];
      const pv = rodY + drop;
      if (loose) {
        // a smooth curve through the rope's links (midpoint quadratics)
        let d = "";
        if (rope) {
          const f = (v) => v.toFixed(2);
          d = `M${f(rope[0].x)} ${f(rope[0].y)}`;
          for (let i = 1; i < ROPE_N; i++) {
            const a = rope[i], b = rope[i + 1];
            d += `Q${f(a.x)} ${f(a.y)} ${f((a.x + b.x) / 2)} ${f((a.y + b.y) / 2)}`;
          }
          d += `L${f(rope[ROPE_N].x)} ${f(rope[ROPE_N].y)}`;
        }
        cord.setAttribute("d", d);
        cord.setAttribute("visibility", len > 0.5 && rope ? "visible" : "hidden");
      } else {
        cord.setAttribute("visibility", "visible");
        cord.setAttribute("d", `M100 ${Math.min(0, pv).toFixed(2)} L100 ${pv.toFixed(2)} Q${(x - sx * 40).toFixed(2)} ${(y - cx * 40).toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      if (loose) drawSparks();
      shade.setAttribute("transform", `translate(${(x - 100).toFixed(2)} ${(y - 108).toFixed(2)}) rotate(${deg.toFixed(3)} 100 108)`);
      rod.setAttribute("visibility", rodY > 0.3 ? "visible" : "hidden");
      rod.setAttribute("transform", `translate(0 ${rodY.toFixed(2)})`);
      rod.querySelectorAll("line").forEach((l) => l.setAttribute("y1", (-rodY - 12).toFixed(2)));
      const s = scale();
      beam.style.transform = `translate(${((x + 84 * sx - 100) * s).toFixed(2)}px, ${((y + 84 * cx - 192 - DROP) * s).toFixed(2)}px) rotate(${deg.toFixed(3)}deg)`;
    };
    const tick = (now) => {
      acc += Math.min(mode === "up" ? 0.25 : 0.05, last ? (now - last) / 1000 : 1 / 60);   // leaving keeps real time even if frames drop: the page is about to change
      last = now;
      while (acc >= 1 / 240) { stepAny(1 / 240); acc -= 1 / 240; }
      if (mode === "gone") {
        // Off the page once it's past an edge of what's on screen.
        if (fly) {
          const s = scale(), b = svg.getBoundingClientRect();
          const cy = b.top + fly.y * s;
          if (cy > innerHeight + 140 || wait > 4) { fly = null; beam.style.visibility = "hidden"; }
        }
        if (!fly && len <= 0 && rodY < 0.5 && wait > 2.1) {
          // A new lamp, dark, up in the ceiling; a nudge so it sways on arrival.
          mode = "lower"; drop = UP; dropV = 0; wait = 0; rodY = rodV = 0; rope = null; litQueued = false;
          st = [0, 0.5 * (Math.random() < 0.5 ? -1 : 1), 0, 0];
          strain = turns = pull = 0;
          room.classList.remove("is-on", "is-cut");
        }
      } else if (mode === "lower" && !litQueued && Math.abs(drop) < 8 && Math.abs(dropV) < 80) {
        // nearly in place: switch on now rather than waiting for the last
        // of the spring to die away
        litQueued = true;
        setTimeout(() => { if (mode === "up") return; beam.style.visibility = ""; room.classList.add("is-on"); }, 250);
        if (opts.lit) setTimeout(opts.lit, 750);   // the cards come up as the flicker peaks
      } else if (mode === "lower" && Math.abs(drop) < 1 && Math.abs(dropV) < 12) {
        mode = "hang"; drop = dropV = 0;
      }
      if (mode === "hang" && energy() < E_LOOP * 8e-6 && rodY < 0.2 && Math.abs(rodV) < 0.5) {
        st = [0, 0, 0, 0]; rodY = rodV = 0; raf = 0; last = 0; acc = 0;
        strain = turns = 0;
        draw();
        beam.style.transform = ""; beam.style.willChange = "";
        return;
      }
      draw();
      raf = requestAnimationFrame(tick);
    };

    // at: distance down the shade from the hinge; side: which side was hit.
    const tap = (at, side) => {
      if (mode !== "hang") return;
      const [t1, w1, t2, w2] = st;
      const along = L1 * w1 * Math.cos(t1 - t2) + at * w2;   // speed of the spot hit
      const dir = Math.abs(along) > 25 ? Math.sign(along) : side;
      const j = dir * TAP * Math.max(0, 1 - Math.abs(along) / HAND);
      const [d1, d2] = solve(t1 - t2, j * L1 * Math.cos(t1 - t2), j * at);
      st[1] += d1; st[3] += d2;
      beam.style.willChange = "transform";
      if (!raf) raf = requestAnimationFrame(tick);
    };

    // Taps are matched by position, not by an element on top, because the lamp
    // hangs behind the nav and text. Links and buttons win, except in the
    // middle of a run of taps (0.7s since the last), so tapping fast never
    // opens a link the lamp happens to be passing. While it's moving fast the
    // whole circle it swings through counts.
    let lastTap = -1e4, swallow = false;
    const hit = (e) => {
      const el = e.target;
      if (mode !== "hang" || !el.closest || el.closest(".zoom, .pdf-modal, .nav.is-open, video, input")) return null;
      const run = raf && performance.now() - lastTap < 700;
      if (!run && el.closest("a, button, [role=button], img[data-zoom]")) return null;
      const s = scale(), box = svg.getBoundingClientRect();
      const x = (e.clientX - box.left) / s, y = (e.clientY - box.top) / s;
      const [hx, hy] = hinge(), t2 = st[2];
      const dx = x - hx, dy = y - hy;
      const down = dx * Math.sin(t2) + dy * Math.cos(t2);     // along the shade
      const across = dx * Math.cos(t2) - dy * Math.sin(t2);   // to its right
      const pad = (e.pointerType === "touch" ? 16 : 8) / s;
      const on = Math.abs(across) < 66 + pad && down > -8 - pad && down < 102 + pad;
      const fast = energy() > E_LOOP * 0.12 && Math.hypot(x - 100, y - rodY) < 225;
      if (!on && !fast) return null;
      return { at: Math.min(95, Math.max(20, on ? down : 70)), side: across > 4 ? -1 : across < -4 ? 1 : Math.random() < 0.5 ? -1 : 1 };
    };
    document.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      const h = hit(e);
      swallow = Boolean(h && e.target.closest("a, button, [role=button], img[data-zoom]"));
      if (!h) return;
      lastTap = performance.now();
      tap(h.at, h.side);
    }, true);
    document.addEventListener("click", (e) => {
      if (!swallow || e.detail === 0) return;
      swallow = false;
      e.preventDefault(); e.stopPropagation();
    }, true);
    document.addEventListener("mousedown", (e) => { if (hit(e)) e.preventDefault(); });   // no text selection
    document.addEventListener("pointermove", (e) => {
      const c = document.querySelector(".cursor");
      if (!c || e.pointerType !== "mouse") return;
      const over = Boolean(hit(e));
      if (over === c._lamp) return;
      if (over || c._lamp) c.classList.toggle("is-link", over || Boolean(e.target.closest("a, button, [role=button]")));
      c._lamp = over;
    }, { passive: true });

    // Entering a page stirs the air (24 Nov 2026, Jay): the lamp gets a small
    // push, about 9 degrees of sway, so it's already moving as it lights up.
    // Coming back to a kept page (Back button) does it again if it's at rest.
    const breeze = () => {
      if (mode !== "hang" || raf) return;
      const v = (Math.random() < 0.5 ? -1 : 1) * 0.68;
      st[1] += v; st[3] += v;
      beam.style.willChange = "transform";
      raf = requestAnimationFrame(tick);
    };
    // Lowered in on arrival (the Playground): up out of view and dark until
    // the page has loaded, then down on the spring with a little sway.
    if (opts.dropIn) {
      mode = "lower"; drop = UP; dropV = 0;
      st = [0, 0.35 * (Math.random() < 0.5 ? -1 : 1), 0, 0];
      beam.style.visibility = "hidden";
      draw();
      const go = () => setTimeout(() => {
        beam.style.willChange = "transform";
        if (!raf) raf = requestAnimationFrame(tick);
      }, 150);
      // Not held up by pictures (21 Dec 2026, mobile audit): on a slow phone
      // the load event came seconds after the page was ready, and the heading
      // waits for this lamp. So: when everything has loaded, or 0.2s after
      // this script runs, whichever is first.
      let gone = false;
      const once = () => { if (!gone) { gone = true; go(); } };
      if (document.readyState === "complete") once();
      else { addEventListener("load", once, { once: true }); setTimeout(once, 200); }
    }
    // under the peel, the air stirs when the page is handed over, not before
    if (waitForPeel) {
      addEventListener("message", function once(e) {
        if (e.origin !== location.origin || e.data !== "peel:open") return;
        removeEventListener("message", once);
        breeze();
      });
    } else breeze();
    // Leaving a lamp page (23 Dec 2026, Jay: "the lamp should retract first
    // and fade out fast and then go to the other page"): a small tug down, then
    // it's pulled up out of view on the same physics (still swaying if it was),
    // its light fading as it goes. Back to a kept page lowers it in again.
    let fades = [];
    {                                                      // every lamp page (Jay, same day: "all lamps should retract")
      document.addEventListener("page:leave", () => {
        if (mode !== "hang" && mode !== "lower") return;   // broken off: nothing to pull up
        mode = "up"; dropV = TUG;
        beam.style.willChange = "transform";
        fades = [beam, room.querySelector(".lamp-halo")].map((el) =>
          el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], { duration: 190, delay: 50, easing: "cubic-bezier(.4,0,1,1)", fill: "both" }));
        if (!raf) raf = requestAnimationFrame(tick);
      });
    }
    window.addEventListener("pageshow", (e) => {
      if (!e.persisted) return;
      if (mode !== "up") { breeze(); return; }
      fades.forEach((f) => f.cancel()); fades = [];
      room.classList.remove("is-on");
      mode = "lower"; drop = UP; dropV = 0; litQueued = false; last = 0;
      if (!raf) raf = requestAnimationFrame(tick);
    });

    // Keyboard: a see-through button over the lamp, last in the tab order.
    const key = document.createElement("button");
    key.type = "button";
    key.className = "lamp-key";
    key.setAttribute("aria-label", "Swing the lamp");
    key.addEventListener("click", () => tap(70, 1));
    document.body.appendChild(key);
  }

  const hojiStage = document.querySelector("[data-hoji-stage]");
  if (hojiStage && !prefersReduced) {
    const fig = makeFigure("hs", "hoji-stage__svg logo-live");
    hojiStage.querySelector(".hoji-stage__fig").replaceChildren(fig.svg);
    const buttons = [...document.querySelectorAll("[data-move]")];
    const names = buttons.map((b) => b.dataset.move);
    // Separate pill buttons, one per emote (5 Dec 2026, Jay: "instead of nav
    // bar ... make it individual pill buttons"): no liquid glass drop over
    // them any more (it joined them into one bar, 3 Dec 2026; before:
    // .verbose-backup/main-before-hoji-pills.js). Each pill lights with a
    // hojicha-brown ring while its move plays (.is-on).
    const moveDrop = null;
    const mark = (name) => {
      buttons.forEach((b) => b.classList.toggle("is-on", b.dataset.move === name));
      if (moveDrop) moveDrop.setCurrent(buttons.find((b) => b.dataset.move === name) || null);
    };
    let prev = "", token = 0, busy = false;
    const REST = { look: 0, lid: 0, wide: 0, perk: 0, tilt: 0, lift: 0, squash: 0, straw: 0, sip: 0 };
    // Only the latest move owns the highlight: a move cut short by a newer
    // one must not clear the newer one's button when it ends. A cut-short
    // move is eased back to rest first so no half-done pose carries over.
    const perform = async (name) => {
      const me = ++token;
      mark(name);
      if (busy) { fig.stop(); await fig.go(REST, 160, E.out); }
      if (me !== token) return;
      busy = true;
      await fig.run(name);
      if (me !== token) return;
      busy = false;
      mark(null);
    };
    buttons.forEach((b) => b.addEventListener("click", () => perform(b.dataset.move)));
    hojiStage.addEventListener("click", () => {
      let n;
      do n = names[Math.floor(Math.random() * names.length)]; while (n === prev && names.length > 1);
      prev = n;
      perform(n);
    });
  } else if (hojiStage) {
    document.querySelectorAll("[data-move]").forEach((b) => { b.disabled = true; });
  }

  // ---------- Make a hojicha (28 Dec 2026, Jay) ----------
  // About, in the gap beside the photo. One button, one step per press:
  // whisk the bowl (a few clicks; it then pours by itself), pour the milk that comes forward, add
  // the straw. The cup IS Hojicha (makeFigure, the same drawing and the same water), with his eyes and straw put away until
  // the end: the tea stops where his two colours meet, the milk fills him to
  // his usual line, his eyes pop out, he flies up into the nav, and a clean
  // cup slides in.
  // Everything moves on springs that can be sent somewhere new at any moment
  // (aim), so one move runs into the next without stopping, and a press is
  // taken as soon as the last pour ends, not once everything has settled.
  // Whatever is next gives a small hop now and then, and lifts under the
  // cursor. Drawn at twice its size on screen (840 x 340), ground at G.
  // Before the redraw: .verbose-backup/before-brew-cute/
  const brew = document.querySelector("[data-brew]");
  if (brew) {
    const slow = !prefersReduced;
    const stage = brew.querySelector(".brew__stage"), hint = brew.querySelector(".brew__hint");
    const bar = brew.querySelector(".brew__bar"), fill = bar.firstElementChild, count = brew.querySelector(".brew__count");
    brew.hidden = false;

    const G = 304;                                         // the middle of the tray, front to back
    // Everything is to one scale, 18 to a centimetre: a 12 cm tea bowl, an 8 cm
    // glass about 9 tall, and the small 200 ml milk carton, 5.7 by 11.
    // (The cup's size is set in styles.css, .brew__cup, and has to match CUP.)
    // The same scatter every time, so the glaze and foam never change between visits.
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const dot = (x, y, r, sq = 1) => `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r.toFixed(2)} ${(r * sq).toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${(r * sq).toFixed(2)} 0 1 0 -${(2 * r).toFixed(2)} 0Z`;
    // The whisk's bristles, one stroke each: split from the cane at the
    // thread, bowed out, tips turned in. They stand in a ring, so seen from
    // the front they crowd towards the sides (sin) and the gaps stay open.
    const bristles = (n, wide, tip, base, shift = 0, bow = 0) => Array.from({ length: n }, (_, i) => {
      const k = Math.sin(((i + 0.5 + shift) / n - 0.5) * Math.PI * 0.94), foot = base + bow * Math.sqrt(1 - k * k);
      return `M${(k * Math.min(18, wide * 0.9)).toFixed(1)} 82C${(k * wide * 0.62).toFixed(1)} 104 ${(k * wide * 1.1).toFixed(1)} 140 ${(k * wide).toFixed(1)} 168S${(k * tip * 1.05).toFixed(1)} ${foot - 8} ${(k * tip).toFixed(1)} ${foot}`;
    }).join("");
    // Microfoam: hundreds of tiny bubbles that move, grow and pop (stir, below).
    // One path per size and tone, each bubble a dot of its round line cap.
    const SIZES = [1.3, 1.9, 2.6, 3.4], TONES = ["#FBEFD6", "#EFDAB5", "#D0AB79"];
    const speck = (n, r0, r1) => Array.from({ length: n }, () => dot(-112 + rand() * 224, -100 + rand() * 88, r0 + rand() * (r1 - r0), 0.8)).join("");
    // The milk is a real gable-top box, worked out in 3D (across, up, towards
    // us) and seen from the bowl's own angle, square on (TURN).
    // The ridge is still sealed on the left; on the right it's been pulled open
    // and the fold pushed out into a spout, whose tip is TIP3. It stands to the
    // right of the glass, so see() turns it round: the spout points left.
    const TURN = 0, EYE = 0.2745, TC = Math.cos(TURN), TS = Math.sin(TURN), EC = Math.sqrt(1 - EYE * EYE);
    const see = ([x, y, d]) => [d * TS - x * TC, -y * EC + (x * TS + d * TC) * EYE - 7];
    const face = (...pts) => `M${pts.map((q) => see(q).map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;
    const CW = 36, CH = 98, RIDGE = CH + 30, FIN = RIDGE + 11;
    const TIP3 = [CW + 13, CH + 31, 0], SPLIT = [3, RIDGE, 0], SPLITTOP = [3, FIN, 0], RIMF = [23, FIN - 3, 13], RIMB = [23, FIN - 3, -13];
    const EF = [CW, CH, CW], EB = [CW, CH, -CW], MOUTH = [SPLITTOP, RIMB, TIP3, RIMF];
    const plane = (o, ux, uy) => { const [ox, oy] = see(o), [ax, ay] = see(ux), [bx, by] = see(uy); return `matrix(${[ax - ox, ay - oy, bx - ox, by - oy, ox, oy].map((v) => v.toFixed(4)).join(" ")})`; };
    // The bowl is one piece of clay: wall, foot and spout are a single outline
    // with one glaze and one set of shading over all of it, so there's no edge
    // where they meet. The foot is half as wide as the rim, as on a chawan.
    const CLAY = "M-112 -112C-121 -58 -99 -25 -67 -15.500C-60 -13.400 -57.500 -11 -56 -6A56 15.400 0 0 0 56 -6C57.500 -11 60 -13.400 67 -15.500C99 -25 119.500 -56 115 -84C115.500 -92 117.500 -98 121.500 -102Q125.500 -106 122 -108C115 -106 109 -103 103 -98.700A112 34 0 0 1 -112 -112Z";
    const scene = document.createElementNS(NS, "svg");
    scene.setAttribute("viewBox", "0 0 840 340");
    scene.setAttribute("class", "brew__scene");
    scene.setAttribute("fill", "none");
    scene.setAttribute("aria-hidden", "true");
    scene.innerHTML = `<defs>
      <linearGradient id="bw-tray" x1="0" y1="276" x2="0" y2="324" gradientUnits="userSpaceOnUse"><stop stop-color="#6E472A"/><stop offset="1" stop-color="#8A5C38"/></linearGradient>
      <linearGradient id="bw-glaze" x1="-116" y1="0" x2="116" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#B9AC98"/><stop offset=".12" stop-color="#D9CDBA"/><stop offset=".32" stop-color="#EBE1D0"/><stop offset=".55" stop-color="#DDD1BE"/><stop offset=".82" stop-color="#B5A690"/><stop offset="1" stop-color="#93846F"/></linearGradient>
      <linearGradient id="bw-under" x1="0" y1="-70" x2="0" y2="8" gradientUnits="userSpaceOnUse"><stop stop-color="#5E4E3B" stop-opacity="0"/><stop offset="1" stop-color="#5E4E3B" stop-opacity=".5"/></linearGradient>
      <linearGradient id="bw-lip" x1="-112" y1="0" x2="112" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#CFC2AE"/><stop offset=".3" stop-color="#F6EEDF"/><stop offset="1" stop-color="#BBAC96"/></linearGradient>
      <linearGradient id="bw-inner" x1="-60" y1="-138" x2="40" y2="-88" gradientUnits="userSpaceOnUse"><stop stop-color="#7F715E"/><stop offset=".6" stop-color="#AC9D87"/><stop offset="1" stop-color="#D2C5B1"/></linearGradient>
      <linearGradient id="bw-bamboo" x1="-19" y1="0" x2="19" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#B08A50"/><stop offset=".3" stop-color="#EBD19B"/><stop offset=".55" stop-color="#DDBE83"/><stop offset="1" stop-color="#9A7340"/></linearGradient>
      <linearGradient id="bw-tines" x1="-42" y1="0" x2="42" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#B8925A"/><stop offset=".35" stop-color="#F3DDAE"/><stop offset=".65" stop-color="#E0C28A"/><stop offset="1" stop-color="#A47C46"/></linearGradient>
      <linearGradient id="bw-milk" x1="-44" y1="0" x2="40" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#E9E1D2"/><stop offset=".2" stop-color="#F8F3E8"/><stop offset=".55" stop-color="#EFE8DA"/><stop offset="1" stop-color="#CDC1AD"/></linearGradient>
      <linearGradient id="bw-gable" x1="-36" y1="-140" x2="40" y2="-88" gradientUnits="userSpaceOnUse"><stop stop-color="#A3BDBF"/><stop offset=".35" stop-color="#B4CBCB"/><stop offset="1" stop-color="#7B989C"/></linearGradient>
      <linearGradient id="bw-seal" x1="-8" y1="0" x2="36" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#C2D4D3"/><stop offset=".4" stop-color="#D3E0DE"/><stop offset="1" stop-color="#A9C0C1"/></linearGradient>
      <linearGradient id="bw-band" x1="-37" y1="0" x2="37" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#94AFB2"/><stop offset=".25" stop-color="#A9C2C3"/><stop offset="1" stop-color="#718E93"/></linearGradient>
      <linearGradient id="bw-stand" x1="0" y1="-92" x2="0" y2="4" gradientUnits="userSpaceOnUse"><stop stop-color="#5E4E3B" stop-opacity=".3"/><stop offset=".12" stop-color="#5E4E3B" stop-opacity="0"/><stop offset=".62" stop-color="#5E4E3B" stop-opacity="0"/><stop offset="1" stop-color="#5E4E3B" stop-opacity=".34"/></linearGradient>
      <linearGradient id="bw-gleam" x1="0" y1="-88" x2="0" y2="-28" gradientUnits="userSpaceOnUse"><stop stop-color="#FFFDF6" stop-opacity="0"/><stop offset=".3" stop-color="#FFFDF6" stop-opacity=".78"/><stop offset="1" stop-color="#FFFDF6" stop-opacity="0"/></linearGradient>
      <radialGradient id="bw-sheen"><stop stop-color="#FFFDF6" stop-opacity=".5"/><stop offset=".5" stop-color="#FFFDF6" stop-opacity=".2"/><stop offset="1" stop-color="#FFFDF6" stop-opacity="0"/></radialGradient>
      <radialGradient id="bw-bounce"><stop stop-color="#C08650" stop-opacity=".42"/><stop offset="1" stop-color="#C08650" stop-opacity="0"/></radialGradient>
      <linearGradient id="bw-cane" x1="0" y1="-26" x2="0" y2="3" gradientUnits="userSpaceOnUse"><stop stop-color="#EBD19B"/><stop offset="1" stop-color="#A97E45"/></linearGradient>
      <linearGradient id="bw-scoop" x1="-24" y1="0" x2="24" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#C39A5C"/><stop offset=".35" stop-color="#F0D9A6"/><stop offset="1" stop-color="#9A7340"/></linearGradient>
      <linearGradient id="bw-gutter" x1="87" y1="0" x2="125" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#CDC0AB" stop-opacity="0"/><stop offset=".34" stop-color="#C8BAA5"/><stop offset=".7" stop-color="#B7A892"/><stop offset="1" stop-color="#CBBEA9"/></linearGradient>
      <linearGradient id="bw-rimshade" x1="-112" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#5E4E3B" stop-opacity=".2"/><stop offset=".75" stop-color="#5E4E3B" stop-opacity=".2"/><stop offset="1" stop-color="#5E4E3B" stop-opacity="0"/></linearGradient>
      <linearGradient id="bw-melt" x1="86" y1="0" x2="107" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#D3AF80" stop-opacity="0"/><stop offset="1" stop-color="#D3AF80"/></linearGradient>
      <linearGradient id="bw-edge" x1="76" y1="0" x2="112" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#F3EADA" stop-opacity="0"/><stop offset="1" stop-color="#F3EADA" stop-opacity=".9"/></linearGradient>
      <clipPath id="bw-wet"><ellipse cx="0" cy="-112" rx="102" ry="28"/><path d="M92 -124L103 -124.500C109 -121 115 -119 120 -117.500Q126 -112.500 122 -107.500C115 -105.500 109 -103 103 -98.800L92 -100Z"/></clipPath>
      <clipPath id="bw-air"><path d="M-100 -300H940V163H-100Z"/></clipPath>
      <linearGradient id="bw-fall" data-b="fall" x1="0" y1="0" x2="0" y2="50" gradientUnits="userSpaceOnUse"><stop/><stop offset="1"/></linearGradient>
      <radialGradient id="bw-shade"><stop stop-color="#241308" stop-opacity=".62"/><stop offset=".45" stop-color="#241308" stop-opacity=".46"/><stop offset=".75" stop-color="#241308" stop-opacity=".16"/><stop offset="1" stop-color="#241308" stop-opacity="0"/></radialGradient>
      <clipPath id="bw-top"><path d="M52 278H788Q804 278 812 288L832 314Q838 324 824 324H16Q2 324 8 314L28 288Q36 278 52 278Z"/></clipPath>
      <clipPath id="bw-into"><path d="M-300 -420H300V-112H102A102 27 0 0 1 -102 -112H-300Z"/></clipPath>
      <clipPath id="bw-mouth"><ellipse cx="0" cy="-112" rx="102" ry="28"/></clipPath>
      <clipPath id="bw-dip"><path data-b="dip" d="M-300 -420H300V-98H40A40 9 0 0 1 -40 -98H-300Z"/></clipPath>
      <clipPath id="bw-under-tea"><path data-b="deep" d="M-97 -98H97V-50H-97Z"/></clipPath>
      <clipPath id="bw-body"><path d="${CLAY}"/></clipPath>
      <clipPath id="bw-open"><path d="${face(...MOUTH)}"/></clipPath>
      <linearGradient id="bw-side" x1="${see(EF)[0].toFixed(1)}" y1="0" x2="${see(EB)[0].toFixed(1)}" y2="0" gradientUnits="userSpaceOnUse"><stop stop-color="#DDD8CE"/><stop offset="1" stop-color="#C9C2B5"/></linearGradient>
    </defs>
    <path d="M52 278H788Q804 278 812 288L832 314Q838 324 824 324H16Q2 324 8 314L28 288Q36 278 52 278Z" fill="url(#bw-tray)"/>
    <path d="M7 317Q8 324 16 324H824Q832 324 833 317L833 325Q833 337 819 337H21Q7 337 7 325Z" fill="#5A3720"/>
    <path d="M60 290H620M120 303H780" stroke="#5A3720" stroke-opacity=".28" stroke-width="3" stroke-linecap="round"/>
    <g clip-path="url(#bw-top)"><g data-b="cartonShade"><ellipse cx="9" cy="-7" rx="66" ry="17" fill="url(#bw-shade)"/><ellipse cx="-6" cy="-3" rx="46" ry="9" fill="url(#bw-shade)"/></g></g>
    <g clip-path="url(#bw-top)"><g data-b="bowlShade"><g><ellipse cx="22" cy="-9" rx="112" ry="22" fill="url(#bw-shade)" opacity=".85"/><ellipse cx="-2" cy="-5" rx="72" ry="21" fill="url(#bw-shade)"/><ellipse cx="-5" cy="-5" rx="59" ry="16.500" fill="#1E0F06" fill-opacity=".35"/></g></g></g>
    <g data-b="carton" stroke-linejoin="round">
      <path d="${face([CW, 0, CW], [CW, 0, -CW], EB, EF)}" fill="url(#bw-side)" stroke="url(#bw-side)" stroke-width="2"/>
      <path d="${face([-CW, 0, CW], [CW, 0, CW], EF, [-CW, CH, CW])}" fill="url(#bw-milk)" stroke="url(#bw-milk)" stroke-width="2"/>
      <g transform="${plane([0, 0, CW], [-1, 0, CW], [0, -1, CW])}">
        <path d="M-37 1V-17Q-28 -27 -18.500 -17T0 -17T18.500 -17T37 -17V1Z" fill="url(#bw-band)"/>
        <text y="-46" text-anchor="middle" font-size="29" font-weight="600" fill="#465F67" style="font-family:'Hiragino Maru Gothic ProN','Hiragino Sans','Yu Gothic','Noto Sans JP',sans-serif">牛乳</text>
      </g>
      <path d="${Array.from({ length: 34 }, () => dot(-33 + rand() * 66, -86 + rand() * 84, 0.35 + rand() * 0.5)).join("")}" fill="#6B543C" fill-opacity=".3"/>
      <path d="${face([-CW, 0, CW], [CW, 0, CW], EF, [-CW, CH, CW])}" fill="url(#bw-stand)"/>
      <path d="M-31 -84V-26" stroke="url(#bw-gleam)" stroke-width="3.500" stroke-linecap="round"/>
      <g transform="${plane([CW, 0, 0], [CW, 0, -1], [CW, -1, 0])}"><path d="M-36.500 1V-17Q-27 -7 -18 -17T0 -17T18 -17T37 -17V1Z" fill="#7F9B9E"/></g>
      <path d="${face(SPLITTOP, RIMB, TIP3, EB, [0, CH, -CW])}" fill="#7F9B9E" stroke="#7F9B9E" stroke-width="1.500"/>
      <path d="${face(...MOUTH)}" fill="#4B4A41"/>
      <g clip-path="url(#bw-open)"><path data-b="milk" fill="#FFFCF4"/></g>
      <path d="${face([-CW, CH, CW], EF, RIMF, SPLITTOP, SPLIT, [-CW, RIDGE, 0])}" fill="url(#bw-gable)" stroke="url(#bw-gable)" stroke-width="1.500"/>
      <path d="${face(EF, EB, TIP3)}" fill="#7F9B9E" stroke="#7F9B9E" stroke-width="1.500"/>
      <path d="${face(EF, TIP3, RIMF)}" fill="#A5BDBE" stroke="#A5BDBE" stroke-width="1.500"/>
      <path d="${face([-CW, RIDGE, 0], SPLIT, SPLITTOP, [-CW, FIN, 0])}" fill="url(#bw-seal)" stroke="url(#bw-seal)" stroke-width="1.500"/>
      <path d="M${see([-CW, RIDGE, 0]).join(" ")}L${see(SPLIT).join(" ")}M${see(EF).join(" ")}L${see(RIMF).join(" ")}M${see([-CW, CH, CW]).join(" ")}L${see(EF).join(" ")}L${see(EB).join(" ")}" stroke="#4F696E" stroke-opacity=".5" stroke-width="1.200" stroke-linecap="round"/>
      <path d="M-35 ${(see([-CW, CH, CW])[1] + 1.4).toFixed(1)}H35M35 ${(see([-CW, RIDGE, 0])[1] + 1.4).toFixed(1)}H-2" stroke="#FFFDF6" stroke-opacity=".38" stroke-width="1.100" stroke-linecap="round"/>
      <path d="M${see(SPLITTOP).join(" ")}L${see(RIMF).join(" ")}L${see(TIP3).join(" ")}L${see(RIMB).join(" ")}Z" stroke="#F6F0E3" stroke-width="1.800"/>
    </g>
    <path data-b="stream" stroke-linejoin="round" stroke-width="1.600" fill="url(#bw-fall)" stroke="url(#bw-fall)" opacity="0"/>
    <g data-b="bowl">
      <ellipse cx="0" cy="-112" rx="112" ry="34" fill="url(#bw-lip)"/>
      <g clip-path="url(#bw-mouth)">
        <rect x="-112" y="-148" width="224" height="72" fill="url(#bw-inner)"/>
        <path d="M-99 -116A99 23 0 0 1 99 -116M-97 -111A97 22 0 0 1 97 -111" stroke="#5E4E3B" stroke-opacity=".22" stroke-width="1.600"/>
      </g>
      <path d="${CLAY}" fill="url(#bw-glaze)"/>
      <g clip-path="url(#bw-body)">
        <path d="M-118 -76Q0 -42 118 -76M-116 -62Q0 -27 116 -62M-108 -46Q0 -12 108 -46M-96 -32Q0 -1 96 -32" stroke="#6E5D48" stroke-opacity=".16" stroke-width="2"/>
        <path d="M-118 -73.500Q0 -39.500 118 -73.500M-116 -59.500Q0 -24.500 116 -59.500M-108 -43.500Q0 -9.500 108 -43.500" stroke="#FFFFFF" stroke-opacity=".2" stroke-width="1.600"/>
        <rect x="-130" y="-74" width="260" height="90" fill="url(#bw-under)"/>
        ${[13, 9, 5.5, 2.5].map((w) => `<path d="M-68 -15A66 17.500 0 0 0 68 -15" stroke="#3A2C1E" stroke-opacity=".085" stroke-width="${w}"/>`).join("")}
        <path d="M-50 2A56 15.400 0 0 0 50 2" stroke="#F1E6D3" stroke-opacity=".2" stroke-width="2.500" stroke-linecap="round"/>
        <ellipse cx="114" cy="-86" rx="17" ry="24" fill="url(#bw-shade)" opacity=".34"/>
        <path d="${speck(70, 0.5, 1.2)}" fill="#6B543C" fill-opacity=".5"/><path d="${speck(12, 1.2, 2)}" fill="#7A6046" fill-opacity=".42"/>
        <ellipse cx="-58" cy="-58" rx="62" ry="36" transform="rotate(24 -58 -58)" fill="url(#bw-sheen)"/><ellipse cx="66" cy="-14" rx="62" ry="24" transform="rotate(-26 66 -14)" fill="url(#bw-bounce)"/>
        <path d="M-103 -88C-102 -66 -92 -46 -74 -30C-83 -46 -89 -62 -92 -83Q-97 -84 -103 -88Z" fill="url(#bw-gleam)"/>
        <path d="M-112 -106A112 34 0 0 0 100 -90.700" stroke="url(#bw-rimshade)" stroke-width="4"/>
      </g>
      <path d="M92 -128C103 -124 113 -120 120 -117.500Q126 -112.500 122 -107.500C115 -105.500 109 -103 102 -98.500L92 -96Q82 -112 92 -128Z" fill="url(#bw-gutter)"/>
      <g clip-path="url(#bw-wet)">
        <path data-b="film" fill="#7A4C25" opacity=".34"/>
        <g data-b="tea">
          <path data-b="teaTop"/>
          <path data-b="foam" fill="#D8B585"/>
          <g data-b="waves">${"<path/>".repeat(16)}</g>
          <g data-b="swirl" stroke-linecap="round" opacity="0"><path d="M-78 -8A78 78 0 0 1 20 -76M74 26A78 78 0 0 1 -10 78M-46 30A55 55 0 0 1 -30 -46M50 -22A55 55 0 0 1 28 48" stroke="#FFF3DB" stroke-width="7"/><path d="M-64 -44A78 78 0 0 1 -20 -75M30 -20A36 36 0 0 1 -14 33M-60 52A80 80 0 0 0 -34 72" stroke="#E9D1A9" stroke-width="5"/></g>
          <g data-b="bubbles" transform="scale(1 .76)" stroke-linecap="round"><path stroke="#D2AF7F" stroke-width="4.200"/>${TONES.map((c) => SIZES.map((w) => `<path stroke="${c}" stroke-width="${w}"/>`).join("")).join("")}</g>
          <path data-b="edge" stroke="#3B1F08" stroke-opacity=".16" stroke-width="4" stroke-linejoin="round"/>
          <ellipse data-b="ripA" stroke="#A9743F" stroke-width="2" opacity="0"/><ellipse data-b="ripB" stroke="#A9743F" stroke-width="2" opacity="0"/>
          <path data-b="melt" fill="url(#bw-melt)" stroke="url(#bw-melt)" stroke-width="4" opacity="0"/>
          <ellipse data-b="ring" cx="0" cy="-97" rx="52" ry="13" stroke="#FFF3DC" stroke-width="2" opacity="0"/>
          <ellipse data-b="wet" cx="0" cy="-97" rx="47" ry="11.500" fill="#3B1F08"/>
          <g clip-path="url(#bw-under-tea)"><use href="#bw-whisk" data-b="sunk"/></g>
        </g>
      </g>
      <g clip-path="url(#bw-into)"><g data-b="within"></g><path data-b="refill" stroke-linejoin="round" stroke-width="2" fill="#6B4320" stroke="#6B4320" opacity="0"/></g>
      <g clip-path="url(#bw-dip)"><g data-b="whisk" id="bw-whisk">
        <path d="${bristles(9, 34, 27, 197, 0.5, -7)}" stroke="#7D5A2C" stroke-width="1.800" stroke-linecap="round"/>
        <path d="${bristles(5, 13, 9, 194)}" stroke="#A47C46" stroke-width="2" stroke-linecap="round"/>
        <path d="${bristles(13, 41, 33, 197, 0, 8)}" stroke="url(#bw-tines)" stroke-width="2.300" stroke-linecap="round"/>
        <path d="M-19 41V84Q0 91 19 84V41Q0 32 -19 41Z" fill="url(#bw-bamboo)"/>
        <path d="M-11 46V81M-3 48V84M5 48V83M12.500 46V81" stroke="#8A6433" stroke-opacity=".26" stroke-width="1.100"/>
        <path d="M-19.300 58Q0 66 19.300 58" stroke="#8A6433" stroke-width="2.200"/><path d="M-19.300 61.200Q0 69.200 19.300 61.200" stroke="#FBEBC6" stroke-opacity=".7" stroke-width="1.200"/>
        <path d="M-15.500 77V86M-10.500 78V87.500M-5 79V88M0 79V88.500M5 79V88M10.500 78V87.500M15.500 77V86" stroke="#7D5A2C" stroke-width="1.200"/>
        <path d="M-21 92Q0 99.500 21 92M-22.500 96Q0 103.500 22.500 96M-24 100Q0 107.500 24 100" stroke="#33251A" stroke-width="2.200" stroke-linecap="round"/>
        <ellipse cx="0" cy="41" rx="19" ry="5.200" fill="#F6E4BB"/><ellipse cx="0" cy="41" rx="19" ry="5.200" stroke="#C9A567" stroke-width="1"/><ellipse cx="0" cy="41.300" rx="10.500" ry="2.800" fill="#A47C46"/><ellipse cx="0" cy="41.900" rx="9" ry="2" fill="#7D5A2C"/>
      </g></g>
      <g data-b="collar"><path d="M-42 -98A42 10 0 0 0 42 -98" stroke="#E6CCA2" stroke-width="2.600" stroke-linecap="round"/><path d="${Array.from({ length: 34 }, (_, i) => { const t = Math.PI * (i + 0.5) / 34; return dot(Math.cos(t) * (42 + rand() * 4), -98 + Math.sin(t) * (10 + rand() * 2.5), 0.8 + rand() * 1.1, 0.4); }).join("")}" fill="#F5E4C4"/></g>
      <path d="M80 -132.600C90 -129.300 109 -121.500 120 -117.500Q125.500 -112.500 122 -107.500" stroke="url(#bw-edge)" stroke-width="2.600" stroke-linecap="round"/>
      <path d="M-108 -109A107.500 31.500 0 0 0 98 -96C104 -100 113 -105.500 122 -107.500" stroke="#FBF5E9" stroke-opacity=".82" stroke-width="3" stroke-linecap="round"/>
    </g>
    <g data-b="ladle" opacity="0">
      <path d="M20 -11L172 -10Q176 -6.500 172 -3L20 0Z" fill="url(#bw-cane)"/><path d="M78 -10.500V-1.500M132 -10V-2.500" stroke="#8A6433" stroke-width="2"/>
      <path d="M-24 -20V16Q0 26 24 16V-20Z" fill="url(#bw-scoop)"/><path d="M-24 8Q0 18 24 8" stroke="#8A6433" stroke-opacity=".5" stroke-width="1.600"/>
      <ellipse cx="0" cy="-20" rx="24" ry="6.500" fill="#EBD19B"/><ellipse cx="0" cy="-19.500" rx="20.500" ry="4.800" fill="#7A5126"/><ellipse data-b="scoop" cx="0" cy="-18.500" rx="19" ry="3.800" fill="#6B4320"/>
    </g>
    <g data-b="bits"></g>`;
    // The bowl, the milk and the ladle live on a layer of their own, over the
    // glass; the stream and its splashes stay on the first one, inside it.
    const front = scene.cloneNode();
    front.setAttribute("class", "brew__scene brew__front");
    ["carton", "bowl", "ladle"].forEach((k) => front.append(scene.querySelector(`[data-b="${k}"]`)));
    // the first of a falling stream, from the lip down to the glass's rim, over
    // the lip it runs off; the same shape again behind the glass (stream)
    front.insertAdjacentHTML("beforeend", '<g clip-path="url(#bw-air)"><path data-b="neck" stroke-linejoin="round" stroke-width="1.600" fill="url(#bw-fall)" stroke="url(#bw-fall)" opacity="0"/></g><g data-b="over"></g>');
    const b = {};
    [scene, front].forEach((l) => l.querySelectorAll("[data-b]").forEach((n) => { b[n.dataset.b] = n; }));
    stage.append(scene, front);

    // ----- springs -----
    // Each number has a place (x), a speed (v) and somewhere to be (to). w is
    // how quick it is, z how much it wobbles (1 none).
    // A bare spring leaves at full force, which looks yanked. So a move chases a
    // point (g) that itself eases over to where it's going: a soft start, a long
    // glide, no bounce at the end. e: whether it's a move like that, or has to
    // track something exactly (a hand holding the lip over the glass).
    const V = {};
    const spring = (o) => { for (const k in o) V[k] = { x: o[k], v: 0, to: o[k], g: o[k], w: 12, z: 1, e: 0 }; };
    spring({ bx: 124, by: G, br: 0, bs: 0.965, bo: 1, bq: 0, cx: 704, cy: 288, cr: 0, cs: 1, co: 0.42, cq: 0, lift: 0, wy: 0, wo: 1, mix: 0, lx: 300, ly: 70, lr: 0, lo: 0, sip: 0, so: 0 });
    const aim = (o, w = 11, z = 0.86) => { for (const k in o) { const s = V[k]; if (!s.e || !s.v) s.g = s.x; Object.assign(s, { to: o[k], w, z: k === "sip" ? Math.max(z, 0.8) : 1, e: 1 }); if (!slow) { V[k].x = o[k]; V[k].v = 0; } } wake(); };
    const FRONT = { bx: 124, by: G, bs: 0.965, bo: 1 }, BACK = { bx: 124, by: 288, bs: 0.72, bo: 0.42 };
    const M_FRONT = { cx: 690, cy: G, cs: 1.42, co: 1 }, M_BACK = { cx: 704, cy: 288, cs: 1, co: 0.42 };

    // where a point on the bowl or carton is, once it has been moved and turned
    const LIP = [124, -106], SPOUT = see(TIP3);
    const off = (r, s, [px, py]) => { const c = Math.cos(r / 57.3), n = Math.sin(r / 57.3); return [s * (px * c - py * n), s * (px * n + py * c)]; };
    const hold = (p, at, pt) => { const [dx, dy] = off(V[`${p}r`].x, V[`${p}s`].x, pt); V[`${p}x`].to = at[0] - dx; V[`${p}y`].to = at[1] - dy; };
    const sway = (p) => clamp(V[`${p}x`].v * 0.007, -5, 5);     // it leans a little into a move
    const spot = (p, pt) => { const [dx, dy] = off(V[`${p}r`].x + sway(p), V[`${p}s`].x, pt); return [V[`${p}x`].x + dx, V[`${p}y`].x + dy]; };

    // ----- the tea in the bowl -----
    // Real moving water. The bowl is a dish IN.R wide and IN.D deep, cut into
    // N upright slices from the back of the tilt to the tip of the spout. Each slice holds
    // an amount of tea (A), each wall between two of them a speed (U). Gravity
    // pulls along the tilt, higher slices push on lower ones, thin tea drags
    // on the clay: so it surges to the lip, rocks back, and clings at the end.
    // Tea only leaves off the tip, and what leaves is what fills the cup.
    // In the drawing a slice is as deep front to back as its level lets it be.
    const IN = { R: 102, D: 64, foot: -48, FULL: 47.5, SEE: 0.2745 }, DISH = 46, N = 52, DX = 2 * IN.R / 48, GRAV = 7000;
    const A = new Float64Array(N), U = new Float64Array(N + 1), H = new Float64Array(N), FLUX = new Float64Array(N + 1), WET = new Float64Array(N);
    const XS = Array.from({ length: N }, (_, i) => -IN.R + (i + 0.5) * DX), SILL = 62, BED = XS.map((x, i) => (i < DISH ? IN.D * x * x / (IN.R * IN.R) : SILL + (i - DISH) * 0.05));
    const WID = XS.map((_, i) => (i < DISH ? 0 : 92 - (i - DISH) * 5.5));   // the spout: a narrow level channel from the wall to its tip
    const AK = 4 / 3 * IN.R / Math.sqrt(IN.D), HK = Math.pow(1 / AK, 2 / 3);     // a slice is a parabola too: area to height and back
    const level = (v) => { const e = IN.FULL * Math.sqrt(v); let sum = 0; A.fill(0); H.fill(0); for (let i = 0; i < DISH; i++) { H[i] = Math.max(0, e - BED[i]); A[i] = AK * Math.pow(H[i], 1.5); sum += A[i]; } U.fill(0); return sum; };
    const FULL = level(1);
    let vol = 1, pouring = false, out = 0, prevBx = 0, shove = 0, rough = 0;
    const lean = () => V.br.x + sway("b");
    let filling = false, ebb = 0, tick = 1;                // the ladle is at it; how far into the last of a pour; this frame, in seconds
    const flow = (h, wx, wv) => {
      const a = lean() / 57.3, gn = GRAV * Math.cos(a), gt = GRAV * (Math.sin(a) + 0.5 * ebb) - shove;
      rough = 0;
      for (let i = 1; i < N; i++) {
        let u = U[i];
        const dh = (BED[i] + H[i] - BED[i - 1] - H[i - 1]) / DX, thin = Math.max(H[i], H[i - 1]);
        const du = u > 0 ? u - U[i - 1] : U[i + 1] - u;
        u += (gt - gn * dh - u * du / DX) * h;
        if (wv) { const d = (i * DX - IN.R - wx) / 26; u += (wv * 0.3 - u) * Math.exp(-d * d) * 6 * h; }   // the whisk pushes it about
        u /= 1 + (1.5 + 14 * (1 - 0.85 * ebb) / (thin + 0.4)) * h;
        if (A[u > 0 ? i - 1 : i] < 0.05) u = 0;
        U[i] = clamp(u, -800, 800);
      }
      U[0] = 0;
      const over = H[N - 1];
      U[N] = pouring && over > 0.02 ? Math.max(U[N - 1], Math.sqrt(gn * over * 0.66)) * clamp(vol / 0.22, 0.22, 1) : 0;   // it falls away over the lip
      for (let i = 1; i <= N; i++) { const d = U[i] <= 0 ? A[i] || 0 : i === DISH ? Math.min(A[i - 1], WID[i] * Math.max(0, BED[i - 1] + H[i - 1] - SILL)) : A[i - 1]; FLUX[i] = clamp(U[i] * d * h / DX, -0.45 * d, 0.45 * d); rough = Math.max(rough, Math.abs(FLUX[i]) / h / FULL); }
      let sum = 0;
      for (let i = 0; i < N; i++) { A[i] = Math.max(0, A[i] + FLUX[i] - FLUX[i + 1]); H[i] = i < DISH ? HK * Math.pow(A[i], 2 / 3) : A[i] / WID[i]; sum += A[i]; }
      out += (FLUX[N] / h / FULL - out) * Math.min(1, h * 30);
      vol = sum / FULL;
    };
    const add = (x, v) => { const c = clamp(Math.round((x + IN.R) / DX - 0.5), 2, N - 3); for (let j = -2; j <= 2; j++) A[c + j] += v * FULL * [0.1, 0.22, 0.36, 0.22, 0.1][j + 2]; };
    const across = (h) => IN.R * Math.sqrt(Math.max(0, h) / IN.D) * IN.SEE;
    // Bowl and spout are one body of tea with one outline: the surface's height
    // (Y) and half its depth (W) at every slice, eased into each other where the
    // bowl narrows into the spout. null when it's dry.
    const profile = (hh, Y, W) => {
      const last = hh === H && ebb ? 0.35 + 0.65 * clamp(vol / 0.12, 0, 1) : 1;
      for (let i = 0; i < N; i++) {
        const h = hh[i];
        Y[i] = IN.foot - BED[i] - (i < DISH ? h : Math.min(h, 7) * 0.6);
        W[i] = i < DISH ? across(h) * last : (1 - 0.5 * (i - DISH + 1) / (N - DISH)) * WID[i] / 4.4 * IN.SEE * 1.25 * Math.sqrt(clamp(h / 2.2, 0, 1));
      }
      const k = clamp(hh[DISH] / 1.5, 0, 1);               // only once there's tea in the spout
      if (k) for (let j = 0; j < 4; j++) for (const L of [Y, W]) { let was = L[39]; for (let i = 40; i < N - 1; i++) { const me = L[i]; L[i] += k * ((was + 2 * me + L[i + 1]) / 4 - me); was = me; } }
    };
    const TY = new Float64Array(N), TW = new Float64Array(N), FY = new Float64Array(N), FW = new Float64Array(N);
    const shore = (hh, Y, W, min, near) => {
      let a = 0, z = N - 1;
      while (a < N && hh[a] < min) a++;
      while (z > a && hh[z] < min) z--;
      if (a >= z) return null;
      profile(hh, Y, W);
      const top = [], low = [], end = (i, d) => XS[i] + d * clamp(hh[i] / Math.max(0.3, hh[i - d] - hh[i]), 0.1, 1.3) * DX;
      let xl = end(a, -1), xr = z === N - 1 ? XS[z] + 4 : Math.min(XS[N - 1], end(z, 1));
      if (near) { const k = 1 - Math.exp(-tick * 30); xl = near.xl + (xl - near.xl) * k; xr = near.xr + (xr - near.xr) * k; }   // the shore glides, it doesn't hop from slice to slice
      for (let i = a; i <= z; i++) { if (XS[i] <= xl || XS[i] >= xr) continue; const w = Math.max(W[i], 1); top.push([XS[i], Y[i] - w]); low.unshift([XS[i], Y[i] + w]); }
      if (top.length < 2) return null;
      const pts = [[xl, Y[a]], ...top, [xr, Y[z]], ...low], f = (v) => v.toFixed(1);
      let d = "";
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], mx = f((p[0] + q[0]) / 2), my = f((p[1] + q[1]) / 2); d += i ? `Q${f(p[0])} ${f(p[1])} ${mx} ${my}` : `M${mx} ${my}`; });
      return { d: `${d}Q${f(xl)} ${f(Y[a])} ${f((pts[0][0] + pts[1][0]) / 2)} ${f((pts[0][1] + pts[1][1]) / 2)}Z`, a, z, xl, xr };
    };
    let pool = null;
    const surface = () => {
      if (!pool || pool.yc) return { xc: 0, yc: pool ? pool.yc : IN.foot, w: pool ? pool.xr - pool.xl : 0 };
      const xc = (pool.xl + pool.xr) / 2, i = clamp(Math.floor((xc + IN.R) / DX), 0, DISH - 1);
      return { xc, yc: IN.foot - BED[i] - H[i], w: pool.xr - pool.xl };
    };

    // ----- the milk in the carton -----
    // A box of milk with its own level: tip it and the surface stays level with
    // the world (and rocks, s), so it climbs to the spout by itself. What stands
    // above the lip runs out, faster the higher it stands. v: how full it is.
    const BOX = [[-CW, 0, CW], [CW, 0, CW], [CW, 0, -CW], TIP3, SPLITTOP, [-CW, RIDGE, 0], [-CW, CH, CW]].map(see), GIVE = 0.3;
    const milk = { v: 0.62, s: 0, sv: 0, q: 0, was: 0, on: false, open: false, y: 0, r: 0, ease: 1 };
    const under = (pts, y) => {                            // the area of the box below a level
      let sum = 0; const o = [];
      pts.forEach((p, i) => { const n = pts[(i + 1) % pts.length], a = p[1] >= y, z = n[1] >= y; if (a) o.push(p); if (a !== z) { const k = (y - p[1]) / (n[1] - p[1]); o.push([p[0] + (n[0] - p[0]) * k, y]); } });
      o.forEach((p, i) => { const n = o[(i + 1) % o.length]; sum += p[0] * n[1] - n[0] * p[1]; });
      return Math.abs(sum) / 2;
    };
    const BOXFUL = under(BOX, -999);
    const milkFlow = (dt) => {
      const push = (V.cx.v - milk.was) / dt; milk.was = V.cx.v;
      milk.sv += (-95 * milk.s - 4 * milk.sv - clamp(push * 0.0025, -9, 9)) * dt; milk.s = clamp(milk.s + milk.sv * dt, -0.3, 0.3);
      milk.r = (V.cr.x + sway("c")) / 57.3 + milk.s;
      const c = Math.cos(milk.r), n = Math.sin(milk.r), pts = BOX.map(([x, y]) => [x * c - y * n, x * n + y * c]);
      let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (under(pts, m) > milk.v * BOXFUL) lo = m; else hi = m; }
      milk.y = lo;
      const head = SPOUT[0] * n + SPOUT[1] * c - lo, want = milk.open && head > 0 ? Math.min(1, 0.017 * Math.pow(head, 1.5)) * milk.ease : 0;
      milk.q += (want - milk.q) * (1 - Math.exp(-dt * 16));
      if (milk.open) milk.v -= milk.q * GIVE * dt;
    };
    const milkDraw = () => {
      if (!milk.on) return;
      const c = Math.cos(milk.r), n = Math.sin(milk.r), back = (x, y) => `${(x * c + y * n).toFixed(1)} ${(-x * n + y * c).toFixed(1)}`;
      b.milk.setAttribute("d", `M${back(-300, milk.y)}L${back(300, milk.y)}L${back(300, milk.y + 400)}L${back(-300, milk.y + 400)}Z`);
    };

    // ----- bits: drops -----
    const bits = [];
    const bit = (o) => {
      const n = document.createElementNS(NS, "path");
      n.setAttribute("d", `M-${o.r} 0a${o.r} ${o.r} 0 1 0 ${2 * o.r} 0a${o.r} ${o.r} 0 1 0 -${2 * o.r} 0Z`);
      n.setAttribute("fill", o.fill);
      (o.inside ? b.bits : o.bowl ? b.within : b.over).append(n);
      bits.push({ age: 0, ...o, n });
    };
    const rnd = (a, z) => a + Math.random() * (z - a);

    const mixCol = (a, z, t) => `rgb(${a.map((v, i) => Math.round(v + (z[i] - v) * t)).join(" ")})`;
    let pace = 0, paceTo = 0, lastClick = 0, ang = 0, vel = 0;                                  // the whisk: a pendulum hung from the top of its handle
    const at3 = (n, v) => n.setAttribute("opacity", clamp(v, 0, 1).toFixed(3));
    // While it waits to be clicked the carton breathes: a slow swell from its
    // base, over and over, which lets go softly when it's pressed.
    let throb = 0, beating = false;
    const beat = () => {
      if (!slow || beating) return;
      beating = true;
      let k = 0;
      during((t, dt) => {
        const on = at === "pourMilk" && !busy && seen;
        k += ((on ? 1 : 0) - k) * (1 - Math.exp(-dt * (on ? 4 : 14)));
        throb = k * 0.06 * Math.pow(Math.sin(Math.PI * t / 1.4), 2);
        if (on || k > 0.02) return false;
        throb = 0; beating = false;
        return true;
      });
    };
    const thing = (n, p, next) => {
      const g = (k) => V[p + k].x, q = clamp(g("q") * 0.45, -0.1, 0.12);
      const lean = sway(p), big = g("s") * (p === "c" ? 1 + throb : 1), y = g("y") - (next ? V.lift.x : 0);
      n.setAttribute("transform", `translate(${g("x").toFixed(2)} ${y.toFixed(2)}) rotate(${(g("r") + lean).toFixed(2)}) scale(${(big * (1 + q * 0.6)).toFixed(4)} ${(big * (1 - q)).toFixed(4)})`);
      at3(n, g("o"));
      const sh = b[p === "b" ? "bowlShade" : "cartonShade"], high = Math.max(0, (p === "b" && V.bo.to < 1) || (p === "c" && V.co.to < 1) ? 0 : G - y);
      const near = clamp(1 - high / 130, 0, 1);
      sh.setAttribute("transform", `translate(${(g("x") + 8).toFixed(1)} ${Math.min(G, g("y") + high).toFixed(1)}) scale(${(g("s") * (0.6 + 0.4 * near)).toFixed(3)})`);
      at3(sh, near * near * g("o"));
    };
    const tea = () => {
      if (filling) {                                       // level and still: exactly an ellipse
        const e = IN.FULL * Math.sqrt(vol), rx = IN.R * Math.sqrt(e / IN.D), y = IN.foot - e, f = (v) => v.toFixed(2);
        pool = vol > 0 ? { d: `M${f(-rx)} ${f(y)}A${f(rx)} ${f(rx * IN.SEE)} 0 0 1 ${f(rx)} ${f(y)}A${f(rx)} ${f(rx * IN.SEE)} 0 0 1 ${f(-rx)} ${f(y)}Z`, a: 0, z: DISH, xl: -rx, xr: rx, yc: y } : null;
      } else pool = shore(H, TY, TW, 0.3, pool);
      const film = filling ? null : shore(WET, FY, FW, 0.3);
      b.film.setAttribute("d", film ? film.d : "");
      at3(b.tea, pool ? 1 : 0);
      if (!pool) return;
      [b.teaTop, b.foam, b.edge, b.melt].forEach((n) => n.setAttribute("d", pool.d));
      at3(b.edge, clamp((vol - 0.02) / 0.12, 0, 1));
      at3(b.melt, clamp((V.br.x - 6) / 8, 0, 1));          // froth and shoreline smooth out towards the tip, into the stream
      // light on the waves: a slice leaning away from level catches it or loses it
      const flat = Math.tan(lean() / 57.3), K = (DISH - 1) / 16;
      for (let j = 0; j < 16; j++) {
        const i = Math.floor(j * K), e = Math.floor((j + 1) * K), n = b.waves.children[j];
        if (H[i] < 0.6 || H[e] < 0.6) { n.setAttribute("opacity", 0); continue; }
        const sl = flat - (BED[e] + H[e] - BED[i] - H[i]) / (XS[e] - XS[i]);
        const y0 = IN.foot - BED[i] - H[i], y1 = IN.foot - BED[e] - H[e], w0 = across(H[i]), w1 = across(H[e]), bow = 7;
        n.setAttribute("d", `M${XS[i].toFixed(1)} ${(y0 - w0).toFixed(1)}L${XS[e].toFixed(1)} ${(y1 - w1).toFixed(1)}Q${(XS[e] + bow).toFixed(1)} ${y1.toFixed(1)} ${XS[e].toFixed(1)} ${(y1 + w1).toFixed(1)}L${XS[i].toFixed(1)} ${(y0 + w0).toFixed(1)}Q${(XS[i] + bow).toFixed(1)} ${y0.toFixed(1)} ${XS[i].toFixed(1)} ${(y0 - w0).toFixed(1)}Z`);
        n.setAttribute("fill", sl > 0 ? "#FFF6E2" : "#3B1F08"); n.setAttribute("opacity", (clamp(Math.abs(sl) * 1.5 - 0.02, 0, 0.3) * clamp((14 - j) / 5, 0, 1)).toFixed(3));
      }
    };
    const draw = () => {
      thing(b.bowl, "b", at === "whisk"); thing(b.carton, "c", at === "pourMilk");
      b.whisk.setAttribute("transform", `translate(0 ${(-229 + V.wy.x).toFixed(2)}) rotate(${(ang * 1.42).toFixed(2)} 0 39)`);   // hung from the top of its handle; 1.42: the foot goes as far as wx says
      at3(b.whisk, V.wo.x);
      const m = clamp(V.mix.x, 0, 1);
      b.teaTop.setAttribute("fill", mixCol([92, 56, 24], [160, 110, 66], m));
      at3(b.foam, clamp(m * 1.25 - 0.1, 0, 0.92));
      tea(); bubbles(m); milkDraw();
      b.ladle.setAttribute("transform", `translate(${V.lx.x.toFixed(2)} ${V.ly.x.toFixed(2)}) rotate(${V.lr.x.toFixed(2)})`); at3(b.ladle, V.lo.x);
      // The waterline is worked out, not placed: it sits on the tea as it is right
      // now, goes along with the whisk, and is as wide as the bristles are at that
      // depth (41 at their widest, 33 at the tips), so they meet all the way in.
      const wx = -Math.sin(ang / 57.3) * 131, lie = pool ? surface().yc - 2.5 : -98;
      const down = lie + 229 - V.wy.x, deepIn = 205 - down;      // how far along the whisk the surface is, and how much is under
      const girth = (41 - 8 * clamp((down - 168) / 32, 0, 1)) / 41, inTea = pool ? V.wo.x * clamp(deepIn / 12, 0, 1) : 0;
      const at0 = `translate(${wx.toFixed(2)} ${lie.toFixed(2)}) scale(${girth.toFixed(3)}) translate(0 98)`;
      b.dip.setAttribute("transform", pool ? at0 : "translate(0 300)");
      b.collar.setAttribute("transform", at0); b.wet.setAttribute("transform", at0); b.ring.setAttribute("transform", at0);
      b.deep.setAttribute("transform", `translate(0 ${(lie + 98).toFixed(2)})`);
      at3(b.collar, inTea * (0.35 + 0.65 * m)); at3(b.wet, inTea * (0.42 - 0.2 * m)); at3(b.sunk, inTea * 0.34 * (1 - m));
      at3(b.ring, clamp(Math.abs(vel) / 110, 0, 0.6) * V.wo.x);
      fill.style.transform = `scaleX(${Math.min(1, m / 0.985).toFixed(3)})`;   // full at the point whisked() moves on
    };

    // ----- the foam -----
    // Bubbles sit on a disc (-1 to 1 both ways) that the view flattens. The
    // whisk drags the ones near it and gets the whole surface turning, faster
    // in the middle; left alone it slows to a drift. Each bubble swells, pops,
    // and comes up somewhere else.
    const foam = Array.from({ length: 460 }, () => {
      const t = rand() * 6.283, q = Math.sqrt(rand());
      return { x: Math.cos(t) * q, y: Math.sin(t) * q, px: 0, s: Math.pow(rand(), 2.6), tone: Math.floor(rand() * 3), age: rand() * 4 + 0.4, life: 5 + rand() * 4 };
    });
    let spin = 0.12, turned = 0, clock = 0, wasX = 0;
    const stir = (dt) => {
      clock += dt;
      const go = Math.min(150, Math.abs(vel)) * V.wo.x, wx = -Math.sin(ang / 57.3) * 131 / 88, wv = clamp((wx - wasX) / dt, -5, 5) * V.wo.x; wasX = wx;
      spin += (0.12 + go * 0.022 - spin) * (1 - Math.exp(-dt * 1.3));
      turned += spin * dt * 57.3 * 0.75;
      const hurry = 1 + clamp(go / 40, 0, 2.5);            // whisked foam turns over faster
      for (const o of foam) {
        const q = Math.hypot(o.x, o.y), w = spin * (1.35 - 0.85 * q);
        const near = Math.exp(-((o.x - wx) ** 2 + o.y * o.y) / 0.11);
        const vx = -w * o.y + wv * near * 0.75 + 0.035 * Math.sin(o.y * 5 + clock * 0.8);
        const vy = w * o.x + (o.y < 0 ? -1 : 1) * Math.abs(wv) * near * 0.16 + 0.035 * Math.sin(o.x * 4 - clock * 0.6);
        const c = clamp(Math.round((o.px + IN.R) / DX), 0, N), run = pool ? U[c] / Math.max(20, (pool.xr - pool.xl) / 2) : 0;
        o.x += (vx + clamp(run, -3, 3) * 0.6) * dt; o.y += vy * dt;
        const e = Math.hypot(o.x, o.y);
        if (pouring && e > 0.95 && o.x > 0) o.age = o.life + 1;   // gone over the lip
        if (e > 0.985) { o.x *= 0.985 / e; o.y *= 0.985 / e; }
        o.age += dt * hurry;
        if (o.age > o.life) { const t = Math.random() * 6.283, k = Math.sqrt(Math.random()); Object.assign(o, { x: Math.cos(t) * k, y: Math.sin(t) * k, s: Math.pow(Math.random(), 2.6), age: 0, life: 3 + Math.random() * 6 }); }
      }
    };
    const bubbles = (m) => {
      if (!pool) return;
      const tl = lean() / 57.3, ca = Math.cos(tl), sa = Math.sin(tl);   // each lies flat on the tea, level with the world
      b.bubbles.setAttribute("transform", `rotate(${(-tl * 57.3).toFixed(2)}) scale(1 .36)`);
      const room = (pool.xr - pool.xl) / 2, mid = (pool.xl + pool.xr) / 2;
      const n = Math.round(foam.length * clamp((m - 0.03) / 0.8, 0, 1) * Math.pow(clamp(room / 88, 0, 1), 1.4)), d = Array(1 + TONES.length * SIZES.length).fill("");
      for (let i = 0; i < n; i++) {
        const o = foam[i], left = o.life - o.age;
        const z = o.s * clamp(o.age / 0.5, 0.1, 1) * (left < 0.2 ? 1.5 : 1) * (1.25 - 0.35 * m);   // big ones first, finer as it's whipped
        const k = z > 0.62 ? 3 : z > 0.3 ? 2 : z > 0.08 ? 1 : 0, px = mid + o.x * room * 0.96, c = clamp((px + IN.R) / DX - 0.5, 0, N - 1.001), i0 = Math.floor(c), fr = c - i0;
        const hh = H[i0] * (1 - fr) + H[i0 + 1] * fr;
        o.px = px;
        if (hh < 0.4) continue;
        const py = TY[i0] * (1 - fr) + TY[i0 + 1] * fr + o.y / Math.sqrt(Math.max(0.05, 1 - o.x * o.x)) * (TW[i0] * (1 - fr) + TW[i0 + 1] * fr) * 0.92;
        const at = `M${(px * ca - py * sa).toFixed(1)} ${((px * sa + py * ca) / 0.36).toFixed(1)}h0`;
        d[1 + (k === 3 ? 1 : o.tone) * SIZES.length + k] += at;
        if (k === 3) d[0] += at;                           // a thin dark edge, so it reads as a bubble
      }
      d.forEach((v, i) => b.bubbles.children[i].setAttribute("d", v));
      const dish = (Math.min(pool.xr, 92) - pool.xl) / 2;
      b.swirl.setAttribute("transform", `translate(${(pool.xl + dish).toFixed(1)} ${surface().yc.toFixed(1)}) rotate(${(-lean()).toFixed(1)}) scale(${(dish / 97).toFixed(3)} ${(dish / 97 * 0.25).toFixed(3)}) rotate(${turned.toFixed(2)})`);
      at3(b.swirl, clamp((m - 0.35) * 0.9, 0, 0.5) * clamp(dish / 44 - 1, 0, 1) * (pouring ? 0 : 1));
    };

    // ----- one clock for all of it -----
    let raf = 0, last = 0;
    const acts = new Set();                                // things that run every frame until they return true
    const during = (f) => new Promise((done) => { acts.add({ f, done, t: 0 }); wake(); });
    const till = (f) => (slow ? during(f) : Promise.resolve());
    const land = (p) => {                                  // it meets the tray: a small squash, hardly a bounce
      const y = V[`${p}y`];
      if (y.to === G && y.x > G && y.v > 0) { V[`${p}q`].v += Math.min(1.2, y.v * 0.002); y.x = G; y.v *= -0.12; }
    };
    const frame = () => {
      const now = performance.now(), dt = clamp((now - last) / 1000, 0.001, 0.04); last = now;
      const n = Math.ceil(dt * 240), h = dt / n; tick = dt;
      paceTo *= Math.exp(-dt / (now - lastClick > 350 ? 0.35 : 1.4)); pace += (paceTo - pace) * (1 - Math.exp(-dt * 9));
      for (let i = 0; i < n; i++) {
        for (const k in V) { const s = V[k]; s.g = s.e ? s.g + (s.to - s.g) * Math.min(1, h * s.w * 0.9) : s.to; s.v += (s.w * s.w * (s.g - s.x) - 2 * s.z * s.w * s.v) * h; s.x += s.v * h; }
        land("b"); land("c");
        const push = (V.bx.v - prevBx) / h; prevBx = V.bx.v;
        shove += (clamp(push * 0.16, -GRAV * 0.3, GRAV * 0.3) - shove) * Math.min(1, h * 40);
        if (vol > 0 && !filling) { const on = V.wo.x > 0.5 && V.wy.x > -20, wx = -Math.sin(ang / 57.3) * 131, wv = on ? clamp(-vel / 57.3 * 131, -200, 200) : 0; flow(h / 2, wx, wv); flow(h / 2, wx, wv); }
        // pace (clicks a second, fading) sets how quick and how wide it swings:
        // each time it passes the middle it's sent on at that speed
        const was = ang, w = 15 + pace * 2.6;
        vel += (-w * w * ang - 2.6 * vel) * h; ang += vel * h;
        if (pace > 0.5 && (was < 0) !== (ang < 0)) vel += (Math.sign(vel) * (2.4 + Math.min(pace, 9) * 0.4) * w - vel) * 0.5;
        if (Math.abs(ang) > 6) vel -= Math.sign(ang) * (Math.abs(ang) - 6) * 1400 * h;   // small, quick strokes, well inside the bowl
      }
      for (const a of [...acts]) { a.t += dt; if (a.f(a.t, dt)) { acts.delete(a); a.done(); } }
      for (let i = bits.length - 1; i >= 0; i--) {
        const p = bits[i];
        p.age += dt; p.vy += 1500 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.age > p.life) { p.n.remove(); bits.splice(i, 1); continue; }
        p.n.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
        at3(p.n, Math.min(1, (p.life - p.age) * 3));
      }
      stir(dt); if (milk.on) milkFlow(dt);
      for (let i = 0; i < N; i++) WET[i] = Math.max(H[i], WET[i] - (vol > 0 ? 1.2 + WET[i] * 0.5 : 6 + WET[i] * 3) * dt);   // the clay stays wet a while
      draw();
      let moving = acts.size || bits.length || (vol > 0 && rough > 0.012) || WET.some((v, i) => v > H[i] + 0.3) || Math.abs(ang) > 0.04 || Math.abs(vel) > 0.4;
      if (!moving) for (const k in V) { const s = V[k], u = Math.abs(s.to) < 2 && Math.abs(s.x) < 2 ? 0.001 : 0.04; if (Math.abs(s.to - s.x) > u || Math.abs(s.v) > u * 8) { moving = true; break; } }
      // only the foam drifting: that's slow, so every other frame will
      // do, and only while it's on screen
      const alive = vol > 0 && V.mix.x > 0.02 && at === "whisk";
      if (moving) raf = requestAnimationFrame(frame);
      else if (alive && seen) raf = requestAnimationFrame(() => { raf = requestAnimationFrame(frame); });
      else { U.fill(0); shove = pace = paceTo = 0; for (const k in V) { V[k].x = V[k].to; V[k].v = 0; } ang = vel = 0; raf = 0; tick = 1; draw(); }
    };
    function wake() { if (!raf && slow) { last = performance.now(); raf = requestAnimationFrame(frame); } else if (!slow) draw(); }

    // ----- the cup -----
    // 412 on his own drawing is where the milk and the tea meet; 193 is full.
    const TEA = (412 - 193) / 429, CUP = { x: 340, y: 131 }, SC = 154 / 540, UP = 280;
    let cup, cupN = 0;
    const newCup = () => {
      const f = makeFigure(`hc${cupN++}`, "brew__cup logo-live"), q = (s) => f.svg.querySelector(s);
      const latte = q("[data-drink] > rect"), wave = q("[data-wave]");
      const plain = latte.cloneNode();                     // tea only: his dark layer's own colour, up to the surface
      plain.setAttribute("fill", wave.getAttribute("fill"));
      wave.after(plain);
      const eyes = q("[data-eyes]"), straws = [...f.svg.querySelectorAll("[data-straw]")];
      eyes.style.display = "none";
      // His straw is drawn long, since the drink hides the rest of it. Held up
      // in the air it would all show, so this one is cut short: at UP its tip
      // is clear above the rim.
      straws[0].querySelector("path").setAttribute("d", "M560.279 -42.628L427.4 330Q398 335 375.1 314L507.867 -58.438Z");
      straws[0].querySelectorAll("ellipse").forEach((n) => n.setAttribute("transform", `translate(22 -61.6) ${n.getAttribute("transform")}`));
      straws.forEach((n) => { n.style.opacity = 0; });
      q("[data-drop]").style.display = "none";             // a clean glass, not a finished one
      f.set({ drain: 1, sip: UP });
      return { f, plain, eyes, straws, level: 1 };
    };
    const topOf = (d) => CUP.y + Math.min(566, 193 + 429 * d) * SC;
    const soft = (t) => t * t * (3 - 2 * t);
    // A falling stream from (x0, y0) to y1: it leaves sideways and thins as it
    // speeds up. head, tail: how far down its two ends are. fat: half its width.
    // from: the two edges of the liquid at the lip, so it begins as part of that
    // and gathers over the lip into the fall, with no join.
    const ribbon = (ns, x0, y0, y1, push, fat, head, tail, t, from) => {
      const L = [], R = [], P = [];
      for (let i = 0; i <= 16; i++) {
        const u = tail * tail + (head * head - tail * tail) * (i / 16);
        const x = x0 + push * Math.sqrt(u), y = y0 + (y1 - y0) * u;
        const w = Math.max(0.3, fat * (1 - 0.38 * u) + Math.sin(u * 9 - t * 26) * 0.05 * fat) * (tail ? [0.25, 0.6, 0.85][i] || 1 : 1) * (head < 1 ? [0.35, 0.75][16 - i] || 1 : 1);   // rounded where it ends in the air
        P.push([x - w, x + w, y]);
      }
      const f = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;
      if (from) P.shift();
      P.forEach(([l, r, y]) => { L.push(f(l, y)); R.unshift(f(r, y)); });
      const [l1, r1, yy] = P[0], bend = (a, z) => (a < z ? Math.min(z, a + 1 + (z - a) * 0.3) : z);
      const d = from
        ? `M${f(...from[1])}Q${f(l1, bend(from[1][1], yy))} ${L.join("L")}L${R.join("L")}Q${f(r1, bend(from[0][1], yy))} ${f(...from[0])}Z`
        : `M${L.join("L")}L${R.join("L")}Z`;
      ns.forEach((n) => n.setAttribute("d", d));
    };
    // Into the cup, behind its glass. drive() runs every frame and says how
    // much has left so far (0 to 1), how hard it's running, and if it's over.
    const pour = async (p, pt, edges, spotAt, colour, to, drive, leave) => {
      const way = p === "c" ? -1 : 1;                      // the tea falls away to the right, the milk to the left
      let lip = null;                                      // where it was when the last of it let go
      const c = cup, from = c.level;
      const [near, far] = colour, fall = b.fall.children;    // the surface's colour at the lip, the drink's own further down
      fall[0].setAttribute("stop-color", near); fall[1].setAttribute("stop-color", far);
      let head = 0, tail = 0, drops = 0, fat = 0, got = 0, from0 = null;
      await during((t, dt) => {
        if (!lip) hold(p, spotAt(t), pt);
        const { gone, run, over } = lip ? { gone: 1, run: 0, over: true } : drive(t, dt);
        if (over && !lip) { lip = spot(p, pt); leave(); }
        if (head === 1) got += (gone - got) * (1 - Math.exp(-dt * 14));   // only what has landed
        if (tail > 0.6) got = Math.max(got, tail === 1 ? 1 : got);
        c.level = from + (to - from) * got;
        c.f.set({ drain: c.level }); c.f.kick(0);          // his own water takes it from here
        if (run > 0) { fat += (run - fat) * (1 - Math.exp(-dt * 14)); head = Math.min(1, head + dt / 0.2); }
        if (over) tail = Math.min(1, tail + dt / 0.22);
        if (!head) return over;
        // The spout comes to a point and the liquid gathers there, so it leaves
        // slimmer than what's behind it (WIDE: half its width, at most). It
        // starts from the liquid itself, wherever that ends (edges), and falls
        // from the lip.
        const ends = lip ? null : edges().map((q) => spot(p, q));
        if (ends) from0 = ends[2];
        const [x0, y0] = from0, WIDE = 2.3, y1 = topOf(c.level) + 4;
        b.fall.setAttribute("y1", (y0 + 5).toFixed(1)); b.fall.setAttribute("y2", (y0 + 62).toFixed(1));
        ribbon([b.stream, b.neck], x0 + way * 0.5, y0, y1, 9 * way, Math.min(WIDE, fat * 0.42), head, tail, t, ends && (way < 0 ? [ends[1], ends[0]] : ends));
        at3(b.stream, 1); at3(b.neck, 1);
        drops += dt;
        if (drops > 0.09 && head === 1 && !over) {          // small splashes where it lands
          drops = 0;
          bit({ x: x0 + 9 * way + rnd(-6, 6), y: y1 - 4, vx: rnd(-70, 70), vy: rnd(-190, -110), r: rnd(1.6, 3), fill: far, life: 0.24, inside: true });
        }
        return tail >= 1;
      });
      at3(b.stream, 0); at3(b.neck, 0);
      c.f.key({ drain: to }, 160, E.out); c.level = to;
    };
    // A pour is one sweep, planned from start to end: the lip rides a single
    // curve from where it is to over the glass (CARRY seconds), and the tilt
    // only ever grows, following how much should be left by then. The liquid
    // answers to that by itself. As the last drop goes it's already leaving.
    const CARRY = 1.35;
    const glide = (t) => { const k = clamp(t, 0, 1); return k * k * k * (k * (k * 6 - 15) + 10); };
    const carry = (p, pt, to, size) => {
      const [x0, y0] = spot(p, pt), s0 = V[`${p}s`].x;
      ["x", "y", "r", "s"].forEach((k) => Object.assign(V[p + k], { w: 26, z: 1, e: 0 }));
      return (t) => {
        const k = glide(t / CARRY);
        V[`${p}s`].to = s0 + (size - s0) * k;
        return [x0 + (to[0] - x0) * k, y0 + (to[1] - y0) * glide(t / (CARRY * 0.7))];   // up a little ahead of across: an arc
      };
    };
    const sweep = (t, secs, brim, rest) => {               // the tilt at time t; brim(v): the tilt that brings v to the lip
      const left = 1 - (1 - rest) * glide((t - CARRY * 0.72) / secs), late = Math.max(0, t - CARRY * 0.72 - secs);
      return brim(left) * glide(t / CARRY) + 4 * glide((t - CARRY * 0.6) / 0.8) + late * 9;
    };
    // The next bowl: a bamboo ladle comes over, tips, fills it and leaves, all
    // on one timeline: every place, tilt and level here is read off the clock
    // (t), so nothing waits for anything else and nothing can stutter. The tea
    // stays level as it comes up, with rings spreading from where it lands.
    const refill = async () => {
      if (!slow) { level(1); vol = 1; return; }
      const SCOOP = [-23, -20], IN_T = 1.15, RUN = 1.45, START = 0.95;   // glides over; how long it runs; when it starts to
      const put = (o) => { for (const k in o) Object.assign(V[k], { x: o[k], g: o[k], to: o[k], v: 0, e: 0 }); };
      level(0); vol = 0; filling = true; WET.fill(0); ebb = 0;
      let head = 0, tail = 0, fat = 0;
      await during((t, dt) => {
        const came = glide(t / IN_T), went = glide((t - START - RUN) / 1.1), k = clamp((t - START) / RUN, 0, 1);
        const tilt = -47 * glide((t - 0.45) / 1.5) * (1 - went), [dx, dy] = off(tilt, 1, SCOOP);
        // it's the lip that's steered: over the middle of the bowl, then away
        const x = 330 - 188 * came + 170 * went, y = 84 + 30 * came - 34 * went;
        put({ lr: tilt, lx: x - dx, ly: y - dy, lo: clamp(t / 0.45, 0, 1) * (1 - clamp((went - 0.25) / 0.6, 0, 1)) });
        const run = Math.min(1, k * 5) * Math.min(1, (1 - k) * 6);         // on, steady, off
        vol = k < 1 ? Math.max(k > 0.12 ? 1e-5 : 0, soft(clamp((k - 0.12) / 0.88, 0, 1))) : 1; level(vol);
        if (vol) vol = k < 1 ? vol : 1;
        at3(b.scoop, 1 - soft(k));
        b.scoop.setAttribute("transform", `translate(${(-9 * k).toFixed(2)} 0) scale(${(1 - 0.55 * k).toFixed(3)} 1)`);
        const s = V.bs.x, floor = vol > 0 ? IN.foot - IN.FULL * Math.sqrt(vol) : IN.foot;
        if (k > 0) { head = Math.min(1, head + dt / 0.17); fat += (4.6 * run - fat) * (1 - Math.exp(-dt * 16)); }
        if (k >= 1) tail = Math.min(1, tail + dt / 0.17);
        if (head && tail < 1) ribbon([b.refill], (x - V.bx.x) / s, (y - V.by.x) / s, floor + 2, -14, Math.max(0.8, fat), head, tail, t);
        at3(b.refill, head && tail < 1 ? 1 : 0);
        const wide = IN.R * Math.sqrt(IN.FULL * Math.sqrt(vol) / IN.D);
        [b.ripA, b.ripB].forEach((n, i) => {
          const q = (t * 1.1 + i * 0.5) % 1, rx = wide * (0.1 + 0.85 * q);
          n.setAttribute("rx", rx.toFixed(1)); n.setAttribute("ry", (rx * IN.SEE).toFixed(1)); n.setAttribute("cy", floor.toFixed(1));
          at3(n, vol > 0 ? 0.6 * Math.sin(Math.PI * q) * (1 - tail) * Math.min(1, k * 4) : 0);
        });
        return went >= 0.9;
      });
      put({ lo: 0 }); at3(b.ripA, 0); at3(b.ripB, 0);
      level(1); vol = 1; filling = false;
    };

    // ----- the count -----
    // Kept in this browser only. A count shared by everyone needs somewhere
    // online to live, which a plain site has not got.
    let gifted = 0;
    try { gifted = +localStorage.hojichasGifted || 0; } catch (e) { /* private window: starts at 0 */ }
    const showCount = () => { count.textContent = `${gifted.toLocaleString("en-CA")} Hojicha${gifted === 1 ? "" : "s"} made`; };
    showCount();

    // ----- the steps -----
    // "Tap" on touch and at phone width (28 Dec 2026, Jay), so a narrow preview reads like the phone
    const narrow = matchMedia("(max-width: 720px)");
    const STEP = { whisk: "whisk", pourMilk: "pour the milk", straw: "add the straw" };
    const sayFor = (step) => `${coarse || narrow.matches ? "Tap" : "Click"} to ${STEP[step]}`;
    const NAME = { whisk: "Whisk the hojicha", pourMilk: "Pour the milk", straw: "Add the straw" };
    let at = "whisk", busy = false, whipped = 0, downOn = "", nudge = 0, over = false, seen = false;
    // the words change with a short fade, never a jump
    let sayN = 0;
    const words = (t) => {
      const me = ++sayN;
      if (!slow || !hint.textContent) { hint.textContent = t; hint.style.opacity = t ? 1 : 0; return; }
      hint.style.opacity = 0;
      setTimeout(() => { if (me === sayN) { hint.textContent = t; hint.style.opacity = t ? 1 : 0; } }, t ? 160 : 600);   // emptied only once the bar beside them has faded too, or it slides left mid-fade
    };
    const say = (step) => {
      at = step; busy = false;
      words(sayFor(step));
      stage.setAttribute("aria-label", NAME[step]);
      bar.classList.toggle("is-off", step !== "whisk");
      if (over) aim({ lift: 7 }, 16, 0.7);
      if (step === "pourMilk") beat(); else remind(step === "straw" ? 800 : 1500);
    };
    narrow.addEventListener("change", () => { if (!busy && hint.textContent) words(sayFor(at)); });
    const begin = (keep) => { busy = true; clearTimeout(nudge); if (!keep) words(""); aim({ lift: 0 }, 16, 0.9); };
    // whatever is next gives a small hop, so it's clear what to press
    const remind = (ms = 3200) => {
      clearTimeout(nudge);
      if (!slow) return;
      nudge = setTimeout(() => {
        if (busy || !seen || document.hidden) { if (!busy) remind(); return; }
        if (at === "whisk") vel += vel < 0 ? -40 : 40;
        else if (at === "straw") {                          // a dip towards the glass: in it wants to go
          aim({ sip: UP - 72 }, 17, 1);
          setTimeout(() => { if (at === "straw" && !busy) aim({ sip: UP }, 10, 0.8); }, 260);
        }
        wake(); remind(at === "straw" ? 1700 : 3200);
      }, ms);
    };

    // The whisk swings like a pirate ship ride: hung from the top of its
    // handle, each stroke pushes it the way it's already going. Strokes are
    // short and quick, the way a real one is used. CLICKS of them and it's
    // done. How fast they come is how fast it whisks (pace, in frame).
    const CLICKS = slow ? 11 : 6;
    const stroke = (v) => {
      const dir = vel < 0 ? -1 : 1;
      vel += dir * v; V.bq.v += 0.16;
      if (whipped > 0.3 && Math.random() < 0.4) bit({ bowl: true, x: dir * rnd(30, 60), y: -100, vx: dir * rnd(10, 60), vy: rnd(-210, -130), r: rnd(1.2, 2.2), fill: "#E2C497", life: 0.3 });
    };
    const froth = (d) => {
      whipped = whipped + d > 0.999 ? 1 : whipped + d;
      Object.assign(V.mix, { to: whipped, w: 6, z: 1 });
      if (!slow) { V.mix.x = whipped; draw(); }
      const pct = Math.round(whipped * 100);
      if (bar.getAttribute("aria-valuenow") !== `${pct}`) bar.setAttribute("aria-valuenow", pct);
      if (whipped === 1) whisked();
    };
    const whisk = () => {
      if (at !== "whisk" || busy || whipped === 1) return;
      const now = performance.now(), rate = clamp(1000 / (now - lastClick), 1.5, 9); lastClick = now;
      paceTo += (rate - paceTo) * 0.6;
      if (slow) stroke(24);
      froth(1 / CLICKS); remind(); wake();
    };
    const whisked = async () => {
      begin(true);
      stage.setAttribute("aria-label", "Pouring the hojicha");
      await till(() => V.mix.x > 0.985);                   // the bar fills right up, then goes with the words
      words(""); bar.classList.add("is-off");
      aim({ wy: -118 }, 7, 1);
      await till(() => V.wy.x < -70);                      // clear of the tea before it fades
      aim({ wo: 0 }, 11, 1);
      await till((t) => t > 0.12);
      doTea();
    };

    const doTea = async () => {
      const to = [390, 77];                                // over the opening, high enough that no part of the bowl meets the glass
      const back = async () => {
        pouring = false; out = 0; ebb = 0; level(0); vol = 0;
        aim({ br: 0, bx: BACK.bx, bs: BACK.bs }, 6.5, 1);
        await till((t) => t > 0.3);
        aim({ by: BACK.by }, 6.5, 1); aim({ bo: BACK.bo }, 4, 1);
      };
      if (!slow) { cup.level = TEA; cup.f.set({ drain: TEA }); back(); }
      else {
        const over = carry("b", LIP, to, 0.82), tip = [XS[N - 1] - 2, 0];
        const thin = () => clamp((vol - 0.015) / 0.2, 0, 1);  // the last fifth thins to a thread, the way the ladle ends
        // the last slice there's tea in: near the end that's short of the tip, and the stream reaches back to it
        const edges = () => {
          const i = pool ? clamp(Math.round((pool.xr + IN.R) / DX - 0.5) - 2, DISH - 8, N - 2) : N - 2, w = Math.max(0.8, Math.min(TW[i], 6) * (0.35 + 0.65 * thin()));
          return [[XS[i], TY[i] - w], [XS[i], TY[i] + w], [tip[0] + 1, TY[N - 1]]];
        };
        // the lip comes down a little as the bowl goes over, so the back of it stays off the words above
        await pour("b", LIP, edges, (t) => { const q = over(t); return [q[0], q[1] + 26 * soft(clamp((V.br.x - 18) / 28, 0, 1))]; }, ["#D3AF80", "#8F5E35"], TEA, (t, dt) => {
          pouring = t > CARRY * 0.8 && V.br.x > 13;             // tipped first, then it runs
          V.br.to = 46 * soft(clamp((t - 0.4) / 2.2, 0, 1));    // one long tip, no stops on the way
          // the last of it goes with the rest: no slow end, nothing left in the bowl
          ebb += ((vol < 0.45 && pouring ? 1 : 0) - ebb) * (1 - Math.exp(-dt * 5));
          const done = vol < 0.015 || t > 6;
          return { gone: done ? 1 : clamp((1 - vol) / 0.985, 0, 1), run: out > 0.004 ? Math.max(0.7, clamp(1.6 + 9 * out, 1.6, 7) * thin()) : 0, over: done };
        }, back);
      }
      // the milk comes forward while the bowl is still on its way back
      await till(() => V.bx.x < 220);
      aim({ cs: M_FRONT.cs, co: 1, cx: M_FRONT.cx, cy: M_FRONT.cy }, 7.5, 1);
      await till(() => V.cs.x > M_FRONT.cs - 0.03);
      say("pourMilk");
    };
    const doPourMilk = async () => {
      const to = [450, 82];                                // the same: over the opening, clear of the glass
      const back = async () => {
        milk.open = false; cup.plain.style.opacity = 0;
        aim({ cr: 0, cx: M_BACK.cx, cs: M_BACK.cs }, 6.5, 1);
        await till((t) => t > 0.3);
        aim({ cy: M_BACK.cy }, 6.5, 1); aim({ co: M_BACK.co }, 4, 1);
      };
      milk.on = true; milk.ease = 1; milk.s = milk.sv = 0; milk.was = V.cx.v;
      // the milk finds its way in over the tea: his two layers and the wavy line between
      if (!slow) { cup.level = 0; cup.f.set({ drain: 0 }); back(); }
      else {
        const had = milk.v;
        const brim = (left) => {                           // tilt until what fits under the spout is what's in there
          const v = (had - GIVE * (1 - left)) * BOXFUL;
          let lo = 0, hi = 88;
          for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2, c = Math.cos(m / 57.3), n = -Math.sin(m / 57.3); if (under(BOX.map(([x, y]) => [x * c - y * n, x * n + y * c]), SPOUT[0] * n + SPOUT[1] * c) > v) lo = m; else hi = m; }
          return lo;
        };
        // from the top of the milk standing in the opening, a little inside its rim, down to the tip
        const lerp3 = (q, k) => see(TIP3.map((v, i) => v + (q[i] - v) * k)), BACKRIM = RIMB.map((v, i) => v + (RIMF[i] - v) * 0.3), HIGH = see(RIMB);
        const edges = () => {
          const c = Math.cos(milk.r), n = Math.sin(milk.r), yt = SPOUT[0] * n + SPOUT[1] * c, yb = HIGH[0] * n + HIGH[1] * c;
          const k = clamp((yt - milk.y) / Math.max(1, yt - yb), 0.04, 0.8);
          return [lerp3(BACKRIM, k), lerp3(RIMF, 0.02), lerp3(RIMB, k * 0.3)];
        };
        await pour("c", SPOUT, edges, carry("c", SPOUT, to, 1.24), ["#FFFCF4", "#FFFCF4"], 0, (t) => {
          milk.open = t > CARRY * 0.8 && V.cr.x < -30;
          V.cr.to = -Math.min(88, sweep(t, 1.7, brim, 0));
          const gone = clamp((had - milk.v) / GIVE, 0, 1), over = gone > 0.985 || t > 6;
          milk.ease = clamp((1 - gone) / 0.2, 0.22, 1);
          cup.plain.style.opacity = 1 - soft(clamp(gone / 0.4, 0, 1));
          return { gone: over ? 1 : gone, run: milk.q > 0.004 ? Math.max(0.7, clamp(1 + 10 * milk.q, 1, 7) * clamp((0.985 - gone) / 0.2, 0, 1)) : 0, over };
        }, back);
      }
      await till(() => V.cx.x > 650);
      // the straw comes to wait over the glass
      cup.f.set({ sip: UP + 60 });
      Object.assign(V.sip, { x: UP + 60, v: 0 }); aim({ sip: UP }, 10, 0.6); Object.assign(V.so, { x: 0, v: 0 }); aim({ so: 1 }, 9, 1);
      follow(cup);
      say("straw");
    };
    // while it waits and as it drops, the straw goes where its spring does
    const follow = (c) => {
      const put = () => { c.f.set({ sip: V.sip.x }); c.straws.forEach((n) => { n.style.opacity = clamp(V.so.x, 0, 1).toFixed(2); }); };
      if (!slow) { put(); return; }
      let was = NaN;
      during(() => { if (V.sip.x !== was || V.so.x < 0.99) { was = V.sip.x; put(); } return c.done; });
    };
    const doStraw = async () => {
      const c = cup, { f, eyes, straws } = c;
      if (slow) {
        aim({ sip: UP + 34 }, 14, 1);                      // up a touch, then in
        await till((t) => t > 0.2);
        aim({ sip: 0 }, 12, 0.8);
        await till(() => V.sip.x < 60);
        f.kick(0.8);
        for (let i = 0; i < 5; i++) bit({ x: 465 + rnd(-8, 8), y: topOf(0) - 4, vx: rnd(-90, 60), vy: rnd(-260, -150), r: rnd(2, 3.500), fill: "#EBD6B4", life: 0.34, inside: true });
        await till((t) => t > 0.34);
      } else { V.sip.x = 0; f.set({ sip: 0 }); straws.forEach((n) => { n.style.opacity = ""; }); }
      eyes.style.display = "";
      if (slow) {
        f.key({ squash: -0.05, wide: 0.5 }, 140, E.out).then(() => f.key({ squash: 0, wide: 0 }, 420, E.spring));
        await during((t) => {
          const k = clamp(t / 0.8, 0, 1);
          eyes.setAttribute("transform", `translate(193 366) scale(${Math.max(0.001, E.spring(k)).toFixed(3)}) translate(-193 -366)`);
          return k >= 1;
        });
        eyes.removeAttribute("transform");
        c.done = true;
        straws.forEach((n) => { n.style.opacity = ""; });
        await wait(180); await f.run("blink"); await wait(280);
      } else await wait(1100);
      const flown = fly(c);
      if (slow) await wait(1800);                          // his moment first: well up the arc before anything else moves
      aim(FRONT, 8, 0.82);
      const ready = again();
      await flown;
      gifted++;
      try { localStorage.hojichasGifted = gifted; } catch (e) { /* private window: counts until it closes */ }
      showCount();
      if (slow) count.animate([{ transform: "translateY(5px)", opacity: 0.2 }, { transform: "none", opacity: 1 }], { duration: 600, easing: "cubic-bezier(.22, 1, .36, 1)" });
      await ready;
      say("whisk");
    };

    // Up to the nav, like a slingshot. Lifted out of the page at exactly its
    // own size, he's drawn back and right up to us, so he grows (NEAR), slower
    // and slower as it tightens. The release starts before the drawing back has
    // quite finished, and builds up instead of kicking in, so he rolls out of
    // one into the other: down, round a tight turn to the left (slide, quickest at
    // the very bottom, where he would otherwise stop) and away. Then he's flung round and into
    // the bar, shrinking the way a thing does as it flies off (by distance,
    // not evenly). He is a full glass, so he stays level: 2.5 degrees at most.
    // (Tried and dropped: a loop, an arch, a toss, and one long swing with less
    // of him up front.)
    const plusOne = () => {
      const home = document.querySelector(".nav__logo");
      if (!home) return;
      const h = home.getBoundingClientRect(), n = document.createElement("span");
      n.className = "nav-plus"; n.textContent = "+1"; n.setAttribute("aria-hidden", "true");
      n.style.left = `${h.left - 24}px`; n.style.top = `${h.top + h.height / 2}px`;   // just outside the pill, on his side
      document.body.append(n);
      const at = (y, k, o, offset) => ({ transform: `translate(-100%, calc(-50% + ${slow ? y : 0}px)) scale(${slow ? k : 1})`, opacity: o, offset });
      n.animate([at(12, 0.5, 0, 0), at(0, 1.18, 1, 0.16), at(0, 1, 1, 0.3), at(-3, 1, 1, 0.7), at(-16, 1, 0, 1)], { duration: 2000, easing: "cubic-bezier(.33, 0, .3, 1)", fill: "both" }).finished.catch(() => {}).then(() => n.remove());
    };
    const fly = async (c) => {
      const f = c.f, svg = f.svg, home = document.querySelector(".nav__logo");
      if (!slow || !home) { svg.remove(); plusOne(); return; }
      document.documentElement.classList.remove("nav-tucked");   // phones tuck the nav away on the way down
      f.key({ squash: 0.05 }, 300, E.inOut); await wait(180);    // a dip that runs straight into it
      f.ground(false);
      f.key({ squash: -0.03, wide: 0.3, perk: 0.4 }, 420, E.inOut);
      const r = svg.getBoundingClientRect(), x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
      // how much bigger he gets, as far as the window has room. He's laid out at
      // that size and scaled down from it, so he's sharp right up at the front.
      const NEAR = Math.max(1.6, Math.min(4.2, innerWidth * 0.55 / r.width, innerHeight * 0.48 / r.height)), W = r.width * NEAR, H = r.height * NEAR;
      svg.classList.add("is-flying");
      Object.assign(svg.style, { left: `${x0 - W / 2}px`, top: `${y0 - H / 2}px`, width: `${W}px`, height: `${H}px`, transform: `scale(${1 / NEAR})`, transformOrigin: "50% 50%" });
      document.body.append(svg);
      // His glass is see-through, so white words behind it read as if they were
      // in front of him. While he's up here it has a solid back, the page's own
      // dark, there before he reaches any words and gone again by the bar.
      const solid = document.createElementNS("http://www.w3.org/2000/svg", "g");
      solid.setAttribute("fill", "#0B0C0F"); solid.setAttribute("stroke", "#0B0C0F"); solid.setAttribute("stroke-width", "4"); solid.setAttribute("opacity", "0");
      const wall = svg.querySelector("[data-body] > path").cloneNode();
      ["fill", "stroke", "stroke-opacity", "stroke-width"].forEach((n) => wall.removeAttribute(n));
      solid.append(wall, svg.querySelector("[data-body] > ellipse").cloneNode());
      ["fill", "fill-opacity"].forEach((n) => solid.lastChild.removeAttribute(n));
      svg.querySelector("[data-body]").prepend(solid);
      const DRAW = 1120, LET = 880, SNAP = 800, MS = LET + SNAP, RAMP = 0.55;   // drawing back; when it lets go; flying; how much of the flight he spends getting up to speed
      let t0 = 0, was = null, lean = 0, eased = false, going = [1, 0];
      await new Promise((done) => {
        const step = (now) => {
          if (!t0) t0 = now;
          const t = clamp((now - t0) / MS, 0, 1), go = clamp((now - t0 - LET) / SNAP, 0, 1);
          const drawn = glide(Math.pow(clamp((now - t0) / DRAW, 0, 1), 0.8)), up = Math.min(1, go / RAMP);
          const e = (RAMP * up * up * up * (1 - up / 2) + Math.max(0, go - RAMP)) / (1 - RAMP / 2);
          if (go > 0 && !eased) { eased = true; f.key({ squash: 0, wide: 0, perk: 0 }, 600, E.inOut); }
          const h = home.getBoundingClientRect(), k1 = h.width / r.width;       // read each frame: the page may scroll under him
          const x3 = h.left + h.width / 2, y3 = h.top + r.height * k1 / 2, dx = x3 - x0, dy = y3 - y0;
          const all = Math.hypot(dx, dy) || 1, back = Math.min(64, all * 0.12);
          const bx = Math.max(W / 2 + 2, x0 - Math.min(230, all * 0.36)), slide = glide((now - t0 - 160) / 1200), by = Math.min(y0 - dy / all * back, Math.max(y0, innerHeight - H * 0.5));   // where he's held, still on screen
          // the flight is a shallow sweep, only just rounder than a straight line: any more and it bulges
          const edge = r.width / 2 + 8, x1 = Math.max(edge, bx - all * 0.03), x2 = Math.max(edge, x3 - (x3 - bx) * 0.42);
          const P = (u) => {
            const v = 1 - u, A = v * v * v, B = 3 * v * v * u, C = 3 * v * u * u, D = u * u * u;
            return [A * bx + B * x1 + C * x2 + D * x3, A * by + B * (by + (y3 - by) * 0.36) + C * (y3 + (by - y3) * 0.27) + D * y3];
          };
          // the point e of the way along its length, so the bend never changes his speed
          const along = () => {
            const n = 60, L = [0]; let q = P(0);
            for (let i = 1; i <= n; i++) { const g = P(i / n); L.push(L[i - 1] + Math.hypot(g[0] - q[0], g[1] - q[1])); q = g; }
            const want = e * L[n]; let i = 1; while (i < n && L[i] < want) i++;
            return P((i - 1 + (want - L[i - 1]) / Math.max(0.01, L[i] - L[i - 1])) / n);
          };
          const at = along(), x = at[0] + (x0 - bx) * (1 - slide), y = at[1] + (y0 - by) * (1 - drawn);   // the end of one runs under the start of the other
          solid.setAttribute("opacity", Math.min(clamp((now - t0) / 260, 0, 1), clamp((1 - e) / 0.2, 0, 1)).toFixed(2));
          const size = 1 / (1 + (1 / NEAR - 1) * drawn + (1 / k1 - 1 / NEAR) * Math.pow(e, 1.2));
          const late = P(0.8), far = Math.hypot(x3 - late[0], y3 - late[1]) || 1;
          going = [(x3 - late[0]) / far, (y3 - late[1]) / far];
          if (was && now > was[1]) lean += (2.5 * Math.tanh((x - was[0]) / (now - was[1]) * 1.6) * (1 - e * e) - lean) * 0.09;
          was = [x, now];
          svg.style.transform = `translate3d(${(x - x0).toFixed(2)}px, ${(y - y0).toFixed(2)}px, 0) rotate(${lean.toFixed(2)}deg) scale(${(size / NEAR).toFixed(5)})`;
          if (t < 1) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      });
      svg.remove();
      plusOne();
      // The knock: the bar is thrown the way he was going, tips as it's hit on
      // its end, and rings down like a spring. Its own transforms are left
      // alone (these are the separate translate, rotate and scale).
      const bar = home.closest(".nav__island") || home, hit = innerWidth < 721 ? 18 : 30;
      const ring = (secs, hz, damp, at) => Array.from({ length: 49 }, (_, i) => { const q = i / 48, T = q * secs, a = Math.exp(-damp * T) * (1 - q * q * q); return at(a * Math.sin(T * hz * 6.283), a * Math.cos(T * hz * 6.283)); });
      bar.animate(ring(1.15, 3.1, 4.2, (s) => ({ translate: `${(hit * going[0] * s).toFixed(2)}px ${(hit * 0.8 * going[1] * s).toFixed(2)}px`, rotate: `${(4.5 * s).toFixed(2)}deg`, scale: `${(1 - 0.05 * s).toFixed(4)} ${(1 + 0.06 * s).toFixed(4)}` })), { duration: 1150 });
      home.animate(ring(0.95, 3.6, 5, (s) => ({ scale: `${(1 + 0.22 * s).toFixed(4)} ${(1 - 0.2 * s).toFixed(4)}` })), { duration: 950 });
    };

    const seat = () => {
      cup = newCup();
      stage.append(cup.f.svg);
      if (slow) return cup.f.svg.animate([{ transform: "translateX(44px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 1000, easing: "cubic-bezier(.22, 1, .36, 1)" }).finished.catch(() => {});
      return Promise.resolve();
    };
    const again = async () => {
      whipped = 0; pace = paceTo = ang = vel = 0;
      milk.on = false; milk.v = 0.62;                      // and a fresh carton
      V.mix.x = V.mix.to = 0; V.mix.v = 0;                  // an empty bowl: nothing to see change
      bar.setAttribute("aria-valuenow", 0);
      const seated = seat();
      await till(() => V.bs.x > 0.9);
      await refill();
      Object.assign(V.wy, { x: -118, v: 0 }); Object.assign(V.wo, { x: 0, v: 0 });
      aim({ wo: 1 }, 11, 1); aim({ wy: 0 }, 6, 1);
      await till(() => V.wy.x > -5);
      await seated;
    };

    const DO = { pourMilk: doPourMilk, straw: doStraw };
    // The whisk answers the press itself, straight away; the rest wait for the click. A press that began on one step never sets
    // off the next.
    stage.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      downOn = at;
      if (busy) return;
      if (at === "whisk") whisk();
      else if (at !== "straw") { V.cq.v += 1.3; wake(); }
    });
    stage.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { over = true; if (!busy) aim({ lift: 7 }, 16, 0.7); } });
    stage.addEventListener("pointerleave", () => { over = false; aim({ lift: 0 }, 14, 0.8); });
    stage.addEventListener("click", (e) => {
      const key = e.detail === 0;                          // Enter, Space or a screen reader
      if (busy || (!key && downOn !== at)) return;
      if (at === "whisk") { if (key) whisk(); return; }
      begin();
      DO[at]();
    });
    cup = newCup();
    stage.append(cup.f.svg);
    say("whisk"); draw();
    // awake whenever a good part of it is on screen: it ends level with the
    // photo, so on a short window it sits right at the foot of the page
    if (slow) new IntersectionObserver(([e]) => {
      const now = e.isIntersecting && e.intersectionRatio >= 0.35;
      if (now === seen) return;
      seen = now;
      if (!seen) return;
      if (at === "whisk" && !whipped) vel += 50;
      if (at === "pourMilk" && !busy) beat();
      wake();
    }, { threshold: [0, 0.35, 0.7] }).observe(stage);
  }

  // Intro: the home page when arriving from outside the site, or ?intro. The
  // <head> of each page adds .has-intro (which hides the page) only when the
  // intro should play, so this follows that decision, reduced motion included.
  // A big figure in the middle of a blank screen waits, blinking now and
  // then; the figure is the button, and hovering it draws on a hand-drawn
  // hand pointer that keeps nudging and tapping it. It moves the way Apple's
  // interfaces do (WWDC "Designing Fluid Interfaces" and "Animate with
  // springs"): everything runs on real springs set by duration and bounce,
  // with no keyframed easing; it responds to the press at once (it shrinks
  // under your finger and springs back); one continuous motion carries it
  // from where it is to where it ends up (a matched move into the nav logo,
  // no cartoon jump); and the page follows it in with Apple's staggered
  // fade-in: nav first, then the blocks on screen in reading order. No props.
  const root = document.documentElement;
  if (root.classList.contains("has-intro")) {
    const intro = document.createElement("div");
    intro.className = "intro";
    const fig = makeFigure("li", "intro__logo logo-live");
    fig.svg.setAttribute("aria-hidden", "true");
    // The figure itself is the button: it only jumps once you click it.
    const enter = document.createElement("button");
    enter.type = "button";
    enter.className = "intro__hit";
    enter.setAttribute("aria-label", "Enter the site");
    enter.append(fig.svg);
    // A hand pointer beside the cup (no words): it comes in after a moment
    // and keeps nudging towards the cup, tapping it, with a little ripple
    // where the fingertip lands, so it's clear the cup is the thing to
    // press. It
    // steps aside while the cup is hovered and goes once it's pressed.
    const hand = document.createElement("span");
    hand.className = "intro__hand";
    hand.setAttribute("aria-hidden", "true");
    // Flat 2D and white: no outlines and no gradients. Depth comes from
    // flat shapes only: a cast shadow (the same shape, offset), a pale grey
    // shade underneath and down the fingers' right sides, and slim creases.
    hand.innerHTML = `<span class="intro__ripple"></span><svg viewBox="0 0 48 48">
      <defs><clipPath id="ih-clip"><path d="M18 30V8a4 4 0 0 1 8 0V20a3.5 3.5 0 0 1 7 0v2a3.5 3.5 0 0 1 7 0v2a3 3 0 0 1 6 0V32c0 7-4 13-12 13h-4c-5 0-8-3-10-7l-7-9a2.8 2.8 0 0 1 4.5-3.3L18 30Z"/></clipPath></defs>
      <path d="M18 30V8a4 4 0 0 1 8 0V20a3.5 3.5 0 0 1 7 0v2a3.5 3.5 0 0 1 7 0v2a3 3 0 0 1 6 0V32c0 7-4 13-12 13h-4c-5 0-8-3-10-7l-7-9a2.8 2.8 0 0 1 4.5-3.3L18 30Z" fill="#1B3A5C" fill-opacity=".38" transform="translate(2 2.8)"/>
      <path d="M18 30V8a4 4 0 0 1 8 0V20a3.5 3.5 0 0 1 7 0v2a3.5 3.5 0 0 1 7 0v2a3 3 0 0 1 6 0V32c0 7-4 13-12 13h-4c-5 0-8-3-10-7l-7-9a2.8 2.8 0 0 1 4.5-3.3L18 30Z" fill="#FFFFFF"/>
      <g clip-path="url(#ih-clip)">
        <ellipse cx="33" cy="47" rx="17" ry="9.5" fill="#DDE4EC"/>
        <rect x="23.6" y="3" width="3" height="26" fill="#DDE4EC"/>
        <rect x="30.4" y="18" width="3" height="10" fill="#DDE4EC"/>
        <rect x="37.4" y="20" width="3" height="10" fill="#DDE4EC"/>
        <rect x="43.4" y="22" width="3" height="12" fill="#DDE4EC"/>
        <rect x="25.3" y="20.5" width="1.5" height="7" rx=".75" fill="#BCC7D3"/>
        <rect x="32.3" y="22.5" width="1.5" height="6" rx=".75" fill="#BCC7D3"/>
        <rect x="39.3" y="24.5" width="1.5" height="5" rx=".75" fill="#BCC7D3"/>
      </g></svg>`;
    enter.append(hand);
    // Cartoon timing: it pops in with an overshoot, winds up (pulls back,
    // stretching a touch), jabs at the cup (squashing against it, with a
    // splash at the fingertip), gives a second smaller jab, holds a beat,
    // then pops away. If the cup still hasn't been pressed it comes back a
    // few seconds later; it never plays while the cup is hovered.
    {
      const hsvg = hand.querySelector("svg"), ripple = hand.querySelector(".intro__ripple");
      const T = (y, sy, sx = sy) => ({ transform: `rotate(-35deg) translateY(${y}px) scale(${sx}, ${sy})` });
      const CYCLE = 2200;
      const point = () => {
        [hsvg, ripple].forEach((el) => el.getAnimations().forEach((x) => x.cancel()));   // last time's, held at its end
        const go = hsvg.animate([
          { ...T(18, 0), offset: 0 },
          { ...T(4, 1.15), offset: 0.12, easing: "ease-in-out" },      // pops in, overshooting
          { ...T(8, 0.95), offset: 0.2 },
          { ...T(8, 1), offset: 0.27, easing: "ease-in" },
          { ...T(15, 1.05, 0.95), offset: 0.38, easing: "ease-in" },   // winds up
          { ...T(-3, 0.92, 1.08), offset: 0.44, easing: "ease-out" },  // jab: squashes on the cup
          { ...T(6, 1), offset: 0.53, easing: "ease-in-out" },
          { ...T(11, 1), offset: 0.59, easing: "ease-in" },
          { ...T(-1, 0.96, 1.04), offset: 0.64, easing: "ease-out" },  // a smaller second jab
          { ...T(6, 1), offset: 0.72 },
          { ...T(6, 1), offset: 0.84, easing: "ease-in-out" },        // holds a beat
          { ...T(3, 1.12), offset: 0.9, easing: "ease-in" },
          { ...T(10, 0), offset: 1 },                                   // pops away
        ], { duration: CYCLE, fill: "both" });
        for (const [at, k] of [[0.44, 1], [0.64, 0.7]]) {
          ripple.animate([
            { opacity: 0, transform: "scale(.3)" },
            { opacity: 0.6 * k, transform: `scale(${0.6 * k})`, offset: 0.15 },
            { opacity: 0, transform: `scale(${1.5 * k})` },
          ], { duration: 520, delay: CYCLE * at, easing: "ease-out", fill: "both" });
        }
        return go.finished.catch(() => {});
      };
      (async () => {
        await wait(1000);
        hand.classList.add("is-shown");
        while (waiting && !sipping) {
          if (!hovered) await point();
          await wait(1400);                               // a short pause, then it tries again
        }
      })();
    }
    if (coarse) intro.classList.add("intro--touch");
    intro.append(enter);
    let waiting = true;
    root.classList.add("intro-wait");                   // keeps the page hidden past the <head> failsafe
    document.body.appendChild(intro);
    const home = document.querySelector(".nav__logo");    // where it ends up
    if (home) home.style.visibility = "hidden";

    // Apple-style springs (SwiftUI's spring(duration:bounce:)): a spring is
    // set by its perceived duration and how much it bounces (0 = settles
    // with no overshoot). This steps the real spring equation and returns
    // its progress every frame (60 a second), used as WAAPI keyframes and as
    // CSS linear() easing, so nothing uses a hand-drawn curve.
    const spring = (dur, bounce = 0) => {
      const w = (2 * Math.PI) / dur, z = 1 - bounce, h = 1 / 600, pts = [0];
      let x = 0, v = 0, t = 0;
      while (t < dur * 3) {
        for (let i = 0; i < 10; i++) { v += (w * w * (1 - x) - 2 * z * w * v) * h; x += v * h; t += h; }
        pts.push(x);
        if (Math.abs(1 - x) < 0.002 && Math.abs(v) < 0.03) break;
      }
      pts[pts.length - 1] = 1;
      return { pts, ms: Math.round(t * 1000), css: `linear(${pts.map((q) => q.toFixed(4)).join(", ")})` };
    };
    // Press feedback: the figure shrinks a little the moment it's pressed
    // and springs back with a touch of bounce when let go; it lifts slightly
    // under the pointer (styles.css sets the scales, this sets the spring).
    const pressSpring = spring(0.45, 0.3);
    enter.style.transition = "transform .4s cubic-bezier(.2, .8, .2, 1)";   // fallback where linear() is missing
    enter.style.transition = `transform ${pressSpring.ms}ms ${pressSpring.css}`;

    // The handoff to the page: the glass flies home over a clean stage
    // (the page is still hidden, so it never crosses the text); as it
    // settles, the page fades in using Apple's own staggered fade-in, with
    // the values read from apple.com's StaggeredFadeIn (7 Nov 2026): each
    // block rises 30px over 0.7s and fades in over 0.9s, both easeInOutQuad,
    // each starting 0.15s after the one before, in reading order. The rest
    // of the nav comes first, fading only; anything else on screen with no
    // block of its own fades with the first block. Nothing scales or blurs.
    const cascade = () => {
      const vh = innerHeight;
      const inView = (el) => { const rc = el.getBoundingClientRect(); return rc.height > 0 && rc.bottom > 0 && rc.top < vh; };
      const items = [...document.querySelectorAll("main .reveal")]
        .filter((el) => inView(el) && !el.parentElement.closest(".reveal"));
      const rest = [...document.body.children].filter((el) =>
        !el.matches(".intro, .cursor, .sky, script, .nav") && inView(el) && !items.some((it) => el.contains(it)));
      const navBits = !nav || nav.classList.contains("is-seed") ? [] : [...(nav.querySelector(".nav__island") || nav).children].filter((el) => !(home && el.contains(home)));
      const QUAD = "cubic-bezier(.455, .03, .515, .955)";   // easeInOutQuad
      const STEP = 100, FADE = 650, RISE = 550, Y = 30;   // 150 / 900 / 700 until 23 Dec 2026 (Jay: the loading animation is long)
      root.classList.remove("has-intro", "intro-wait");   // same frame as the animations below, so nothing flashes
      const anims = [];
      const fadeUp = (el, i, y) => {
        const delay = i * STEP;
        anims.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE, delay, easing: QUAD, fill: "backwards" }));
        if (y) anims.push(el.animate([{ transform: `translateY(${y}px)` }, { transform: "none" }], { duration: RISE, delay, easing: QUAD, fill: "backwards" }));
      };
      navBits.forEach((el) => fadeUp(el, 0, 0));
      rest.forEach((el) => fadeUp(el, 1, 0));
      // the home page's two top corners rise with the first block (23 Dec 2026, Jay: they just popped in)
      document.querySelectorAll(".home-top > *").forEach((el) => { if (inView(el)) fadeUp(el, 1, Y); });
      items.forEach((el, i) => fadeUp(el, i + 1, Y));
      return Promise.all(anims.map((x) => x.finished.catch(() => {})));
    };

    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      root.classList.remove("has-intro", "intro-wait", "intro-fade");
      if (home) home.style.visibility = "";
      intro.remove();
      // Hojicha is home in the middle of the seed island: now it stretches
      // out to its full width, carrying him to his spot, links fading in.
      if (nav && nav.classList.contains("is-seed")) {
        const grow = () => nav.classList.remove("is-seed", "is-formed");
        // phones only grow a little (logo plus menu button), so theirs is quicker
        const phone = matchMedia("(max-width: 720px)").matches;
        requestAnimationFrame(() => (nav._morph ? nav._morph(grow, phone ? 1150 : 1850, "is-unfurl") : grow()));
      }
      window.dispatchEvent(new Event("intro:done"));
    };
    const fadeIn = (ms) => {                              // the site appears around the figure
      root.style.setProperty("--intro-fade", `${ms}ms`);   // even in-out, so the site comes up gradually
      root.classList.add("intro-fade");
      root.classList.remove("has-intro", "intro-wait");
    };
    // start once the first frame is up, so nothing loading competes with it
    // Wait for a click or tap on the figure, or Enter/Space on it. Meanwhile the
    // figure blinks now and then, so it doesn't look frozen.
    // One click: a single long sip drains the glass, then it flies off.
    const SIPS = 1;
    let sips = 0, sipping = false, sipTok = 0, emptied;
    const clicked = new Promise((go) => { emptied = go; });
    // While it waits it keeps itself busy: every few seconds a blink or one
    // of the moves, at random and never the same twice in a row. While the
    // cursor is on it, it plays move after move, each one different from the
    // last, perking up between them. One move at a time.
    const moves = ["curious", "bounce", "shimmy", "doze", "chillOut"];
    const perked = { perk: 0.5, wide: 0.25, lift: -8 }, rest = { perk: 0, wide: 0, lift: 0 };
    let hovered = false, busy = false, prev = -1, looping = false;
    const play = async (fn) => {
      busy = true;
      await fn();
      busy = false;
      if (waiting && !sipping) fig.key(hovered ? perked : rest, 260, E.out);   // back to watching you, or to rest
    };
    const pick = () => {
      let i;
      do i = Math.floor(Math.random() * moves.length); while (i === prev);
      prev = i;
      return () => fig.run(moves[i]);
    };
    const hoverLoop = async () => {
      if (looping) return;
      looping = true;
      while (hovered && waiting) {
        if (busy || sipping) { await wait(80); continue; } // let a move or a sip finish
        fig.key(perked, 220, E.out);                       // a little perk-up between moves
        await play(async () => { await wait(240); if (hovered && waiting && !sipping) await pick()(); });
      }
      looping = false;
    };
    enter.addEventListener("mouseenter", () => { hovered = true; if (waiting) hoverLoop(); });
    enter.addEventListener("mouseleave", () => {
      hovered = false;
      if (waiting && !busy && !sipping) fig.key(rest, 300, E.inOut);
    });
    (async () => {
      while (waiting) {
        await wait(2200 + 1600 * Math.random());
        if (!waiting || busy || hovered || sipping) continue;   // while hovered, the hover loop runs it
        await play(Math.random() < 0.3 ? () => fig.run("blink") : pick());
      }
    })();
    // The sip: one long, smooth slurp that drains the glass, the straw
    // rattles round the bottom, then a content sigh. (Earlier it took four
    // clicks with a different feeling each; kept in
    // .verbose-backup/main-before-one-click.js.)
    const feelings = {
      last: async (k, from, to) => {
        await k({ lid: 0.6, perk: -0.45, sip: -22, squash: 0.06 }, 120, E.out);
        // one long steady draw: the level falls in a single smooth motion
        // while the body slowly sinks into the sip, no gulps or steps
        fig.kick(-0.5);
        k({ drain: to }, 650, E.inOut);
        await k({ squash: 0.09, lift: 3, lid: 0.7 }, 650, E.inOut);
        k({ wide: 0.3, lid: 0, perk: -0.5 }, 110, E.out);  // looks down: all gone?
        for (const straw of [4, -3, 0]) await k({ straw, sip: -26 }, 60, E.inOut);   // straw rattles round the bottom
        await k({ squash: -0.03, lift: -6, lid: 0.5, perk: 0, wide: 0, sip: 0 }, 140, E.inOut);   // content sigh
        await k({ lid: 1 }, 60, E.in);
        await k({ lid: 0 }, 90, E.out);                  // straight into the crouch from here
      },
    };
    const order = ["last"];
    enter.addEventListener("click", async () => {
      if (!waiting || sips >= SIPS) return;
      fig.stop();
      const from = sips / SIPS, feel = order[sips];
      sips++;
      sipping = true;
      intro.classList.add("is-sipping");                  // the hint has done its job
      const me = ++sipTok;
      const k = (p, ms, ease) => (me === sipTok ? fig.go(p, ms, ease) : Promise.resolve());
      // ease out of whatever he was doing (mid-hop, mid-lean, eyes shut)
      // rather than snapping, then the sip starts from a calm pose
      await k({ tilt: 0, look: 0, wide: 0, perk: 0, straw: 0, lift: 0, squash: 0, lid: 0, sip: 0 }, 120, E.inOut);
      await feelings[feel](k, from, sips / SIPS);
      if (me !== sipTok) return;                          // a newer click took over
      fig.go({ drain: sips / SIPS }, 200, E.out);        // in case a cut-short sip left it between steps
      if (sips >= SIPS) { emptied(); return; }
      await k({ lid: 0, wide: hovered ? 0.25 : 0, perk: hovered ? 0.5 : 0, look: 0, tilt: 0, squash: 0, lift: hovered ? -8 : 0, sip: 0, straw: 0 }, 320, E.spring);
      if (me === sipTok) sipping = false;
    });
    // No click needed (audit, 10 Nov 2026: a gate in front of the work cost
    // recruiters their first seconds): after a short beat he takes the sip on
    // his own. A click or tap before then just starts it sooner. The intro now
    // plays only on the home page; before: .verbose-backup/main-before-p0.js.
    setTimeout(() => { if (waiting && !sipping) enter.click(); }, 250);
    clicked.then(async () => {
      if (!waiting) return;
      waiting = false;
      fig.stop(); fig.halt();                             // whatever idle move was playing stops here
      setTimeout(end, 7000);                              // failsafe if animation stalls
      intro.classList.add("is-going");
      enter.dispatchEvent(new MouseEvent("mouseleave"));   // the cursor drops its label                    // the prompt fades away
      // He flies to the middle (3 Dec 2026, Jay): the island waits as a seed,
      // just his slot, centred at the top, its glass not yet there.
      if (nav && nav.querySelector(".nav__island")) nav.classList.add("is-seed");
      const a = fig.svg.getBoundingClientRect(), b = home && home.getBoundingClientRect();
      if (!b || !b.width) { fadeIn(450); await wait(450); return end(); }
      // It swoops home: one smooth arc that dips slightly, then rises into
      // the slot like a bird to a perch, on a gentle even in-out over 1.5s
      // (Jay picked it from the path study, 8 Nov 2026; straight before), shrinking evenly (log scale) and leaning a little into
      // the direction it travels: the lean follows its speed, so it tips as
      // it gets going and straightens as it docks. Over the bare sky, still
      // empty; the page follows (cascade), and once it has landed in its
      // spot it refills (Jay, 8 Nov 2026; it used to refill mid-flight).
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      // Straight up when home is right above him (3 Dec 2026): then it's a
      // jump, not a float (Jay: "looks like he's levitating").
      const up = Math.abs(dx) < Math.abs(dy) * 0.15;
      const s = b.height / a.height, DUR = up ? 1000 : 1200, N = 90;
      // cubic-bezier(x1, y1, x2, y2) as a function of time 0..1
      const bez = (x1, y1, x2, y2) => (t) => {
        let u = t;
        for (let i = 0; i < 10; i++) {
          const x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u - t;
          const d = 3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2);
          if (Math.abs(d) < 1e-6) break;
          u = clamp(u - x / d, 0, 1);
        }
        return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
      };
      const std = bez(0.4, 0, 0.2, 1), lead = bez(0.25, 0.1, 0.1, 1), lag = bez(0.6, 0, 0.2, 1);
      const lazy = bez(0.65, 0, 0.35, 1), emph = bez(0.2, 0, 0, 1);
      // Paths to try, from the path study (add ?path=name to the URL with
      // ?intro): each gives how far along x and y it is (0..1) and a bulge
      // off the straight line (share of the distance, + is to the left).
      let SW = 0.05;                                       // the swoop's bulge (share of the distance), capped below to stay on screen
      const PATHS = {
        straight: (t) => { const q = std(t); return [q, q, 0]; },        // the default until 8 Nov 2026
        rise: (t) => [lag(t), lead(t), 0],                               // up first, then over
        glide: (t) => [lead(t), lag(t), 0],                              // over first, then up
        // round without dipping: across first, then up (x leads, y lags), so
        // it never drops below where it set off; a small bow softens it
        swoop: (t) => { const q = lazy(t); return [1 - Math.pow(1 - q, 1.35), Math.pow(q, 1.35), -Math.sin(Math.PI * q) * SW]; },   // 1.35 (1.7 climbed too abruptly at the end)    // dips, then arcs up: Jay's pick, 8 Nov 2026 (bulge 0.18, then 0.3 for a rounder curve)
        magnet: (t) => { const q = emph(t); return [q, Math.pow(q, 0.85), 0]; },             // quick, then drawn in
      };
      const pick = new URLSearchParams(location.search).get("path");
      // Straight up when home is right above him (3 Dec 2026, Jay: since he
      // flies to the middle, "no need to sway"): no arc, no lean, no glance
      // or slosh to the side; just a calm rise that eases in and out.
      // A jump (3 Dec 2026, Jay: the eased rise "looks like he's
      // levitating"): he leaves the ground at full speed and gravity slows
      // him into the slot, arriving at the top of the jump (constant
      // deceleration, a touch stronger at the end so he settles in).
      // Real projectile motion (5 Dec 2026, Jay: "the big jump should be
      // fastest in the beginning and lose kinetic energy"): all the speeding
      // up happens on the ground, in the push-off below. Once he's in the
      // air only gravity acts, so his speed is highest at take-off and falls
      // by the same amount every instant (v = v0 - g t) to zero at the slot,
      // the top of his jump; height is the parabola v0 t - g t^2 / 2, which
      // over the flight is 1 - (1 - t)^2, and his kinetic energy (v^2) runs
      // out into height. (A same-day try sped him up in the air first, and
      // before that the end was a touch steeper, 1 - (1 - t)^2.2.)
      // With air resistance too (same day, Jay: "not enough initial
      // velocity ... faster in the beginning and slow down near the end"):
      // drag grows with the square of speed, so it brakes him hard while
      // he's fast and hardly at all near the top, where gravity alone eases
      // him in. The exact solution for a throw upwards with quadratic drag:
      // speed v = vt tan(TH (1 - t)), height ln(cos(TH (1 - t)) / cos TH),
      // normalised; TH = atan(v0 / vt) sets how much drag there is: 1.25
      // starts him about 1.6x faster than gravity alone (TH near 0).
      const TH = 1.25, lnSec = Math.log(1 / Math.cos(TH));
      const dragSpeed = (t) => Math.tan(TH * (1 - t)) / Math.tan(TH);   // speed as a share of take-off
      if (up) PATHS.up = (t) => { const q = 1 - Math.log(1 / Math.cos(TH * (1 - t))) / lnSec; return [q, q, 0]; };
      const path = up && !pick ? PATHS.up : PATHS[pick] || PATHS.swoop;
      const len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
      {
        // keep the glass fully on screen at the widest point of the arc (on
        // a tall phone a 0.3 bulge swung it off the left edge)
        const cx0 = a.left + a.width / 2 + dx / 2, cy0 = a.top + a.height / 2 + dy / 2;
        const ox = -nx * len, oy = -ny * len, m = a.width * 0.45 + 8;   // offset per unit of bulge, and the margin
        const room = (o, c, lo, hi) => (o > 0 ? (hi - c) / o : o < 0 ? (lo - c) / o : Infinity);
        SW = Math.max(0, Math.min(SW, room(ox, cx0, m, innerWidth - m), room(oy, cy0, m, innerHeight - m)));
      }
      const pts = Array.from({ length: N + 1 }, (_, i) => {
        const [px, py, bl] = path(i / N);
        return [dx * px + nx * bl * len, dy * py + ny * bl * len, (px + py) / 2];
      });
      const vx = pts.map((p, i) => (i ? p[0] - pts[i - 1][0] : 0)), vmax = Math.max(...vx.map(Math.abs)) || 1;
      const lean = up ? 0 : 16;                           // degrees at full sideways speed (7 until Jay asked for it to tilt into its direction, 8 Nov 2026)
      const frames = pts.map(([x, y, q], i) => ({
        transform: `translate(${x}px, ${y}px) rotate(${(lean * vx[i] / vmax).toFixed(2)}deg) scale(${Math.exp(Math.log(s) * q)})`,
      }));
      fig.svg.style.transformOrigin = "50% 50%";
      if (up) {
        // The wind-up (5 Dec 2026, Jay: more build-up for a big jump; it
        // was one 240ms crouch): he looks up at the slot and draws himself
        // up a touch, sinks slowly and deeply into his base, eyes narrowing
        // on the target, holds there coiled while he sinks a little more,
        // then pushes off. About 0.85s before he leaves the ground.
        await fig.go({ look: 0, wide: 0.3, perk: 0.5, lid: 0, straw: 0, sip: 0, squash: -0.035, lift: -10, tilt: 0 }, 180, E.inOut);   // draws himself up
        fig.kick(-0.5);                                    // the drink settles as he sinks
        await fig.go({ squash: 0.15, lift: 13, lid: 0.3, wide: 0, perk: 0.55, straw: -3 }, 280, E.inOut);
        await fig.go({ squash: 0.17, lift: 15 }, 100, E.out);   // coiled
        // The push-off, still on the ground: his legs drive him up out of
        // the crouch, speeding up all the way (ease-in), so he leaves the
        // floor at his fastest, already stretched; the flight starts the
        // moment it ends.
        fig.kick(-1.6);                                    // the drink is pressed down
        await fig.go({ squash: -0.07, lift: 0, lid: 0, wide: 0.35, straw: 3 }, 70, E.in);
        // In the air the stretch goes with his speed: largest at take-off,
        // easing off in step as gravity slows him, his own shape at the top.
        fig.go({ squash: 0, straw: 0 }, DUR, (t) => 1 - dragSpeed(t));
      } else fig.go({ look: dx < 0 ? -0.5 : 0.5, wide: 0.2, perk: 0.3, lid: 0, straw: 0, sip: 0, squash: 0, lift: 0, tilt: 0 }, 260, E.inOut);
      if (!up) fig.kick(dx < 0 ? 0.6 : -0.6);                      // the drink feels the start
      // Its shadow stays on the floor. The figure's own ground shadows are
      // swapped (same frame, same place) for two on an invisible floor in the
      // page: a dark contact shadow and a lighter cast one, as at rest. The
      // floor stays where he took off (receding only slightly), the shadow
      // follows him across it and shrinks with distance; as he climbs off it the contact shadow goes
      // first, the cast one spreads thinner, slides right (light from the top
      // left) and fades, and both have dissipated well before he lands.
      const u = a.width / 540;                            // figure units to screen pixels at the start
      const floorShadow = (cx, cy, rx, ry, op) => {
        const d = document.createElement("span");
        d.className = "intro__floor";
        d.style.cssText = `left:${a.left + cx * u}px;top:${a.top + cy * u}px;width:${2 * rx * u}px;height:${2 * ry * u}px;opacity:${op}`;
        intro.prepend(d);
        return d;
      };
      const castEl = floorShadow(332, 590, 262, 50, 0.14), contactEl = floorShadow(291, 592, 252, 58, 0.34);
      fig.ground(false, true);                           // the figure's own ones, swapped out in the same frame
      const floor0 = a.top + 592 * u, floor1 = b.top + 592 * (b.width / 540);
      const flight = fig.svg.animate(frames, { duration: DUR, easing: "linear", fill: "forwards" });
      // It moves the liquid as it goes, the same way a cursor dragged
      // through it does: the glass is the finger, so it leaves a wake in the
      // hojicha that refills behind it and dissolves back into the flow.
      (async () => {
        while (flight.playState === "running") {
          const r = fig.svg.getBoundingClientRect();
          skyFinger(r.left + r.width / 2, r.top + r.height / 2, r.width * 0.8);   // it cuts through the liquid like the cursor, a disc inside the cup
          {
            const sc = r.height / a.height;                       // how far away he is (1 at the start)
            const q = Math.log(sc) / Math.log(s);                 // 0 at the start, 1 home
            const floorY = floor0 + (floor1 - floor0) * q * 0.2;  // the floor stays put, receding only a little
            const h = Math.max(0, floorY - (r.top + r.height * (592 / 639)));   // his height off it
            const t = clamp((flight.currentTime || 0) / DUR, 0, 1);
            const fade = clamp(1 - t / 0.55, 0, 1);               // gone a little past halfway
            const kc = Math.max(0, 1 - h / (0.12 * a.height)), ks = Math.exp(-h / (0.8 * a.height));
            const ux = r.width / 540;
            const place = (el, cx, rx, ry, op) => {
              el.style.left = `${r.left + cx * ux - rx * ux}px`;
              el.style.top = `${floorY - ry * ux}px`;
              el.style.width = `${2 * rx * ux}px`; el.style.height = `${2 * ry * ux}px`;
              el.style.opacity = op.toFixed(3);
            };
            place(contactEl, 291, 252 * (0.85 + 0.15 * kc), 58, 0.34 * kc * fade);
            place(castEl, 332 + h / ux * 0.25, 262 * (0.7 + 0.3 * ks), 50 * (0.7 + 0.3 * ks), 0.14 * ks * fade);
          }
          await new Promise((res) => requestAnimationFrame(res));
        }
        skyFinger(null);
        contactEl.remove(); castEl.remove();
      })();
      await wait(DUR * 0.45);
      if (!up) fig.kick(dx < 0 ? -0.5 : 0.5);             // slowing down: the drink runs on a little
      fig.go({ look: 0, wide: 0, perk: 0 }, 400, E.inOut);   // eyes come home
      // the page starts following now, 0.45 of the way (0.6 until 23 Dec 2026, 0.75 until Jay asked
      // for it a bit earlier, 8 Nov 2026), so it's appearing as the cup settles
      const shown = cascade();
      await flight.finished;
      // In position (3 Dec 2026, Jay: "expand from the middle of the
      // hojicha when it gets into position"): only now does the glass open,
      // from a small drop behind his middle, swelling out round him; the
      // unfurl in end() then carries on from it.
      if (nav && nav.classList.contains("is-seed")) {
        const isl = nav.querySelector(".nav__island"), hr = home.getBoundingClientRect(), ir = isl.getBoundingClientRect();
        const k = ir.width / (isl.offsetWidth || ir.width || 1);   // the hidden seed is scaled down; measure in its own size
        if (ir.width) isl.style.setProperty("--bloom-o", `${((hr.left + hr.width / 2 - ir.left) / k).toFixed(1)}px ${((hr.top + hr.height / 2 - ir.top) / k).toFixed(1)}px`);
        if (isl.offsetWidth) isl.style.setProperty("--drop-x", (isl.offsetHeight / isl.offsetWidth).toFixed(3));   // squeezes the pill to a round drop
        nav.classList.add("is-formed");
      }
      const blown = wait(800);                            // the glass grows round him (0.8s) before the bar comes out of it
      // landed: its own shadows come back under it, and it fills back up,
      // the pour sloshing the drink (the drop spreads back out into it)
      fig.ground(true);
      fig.kick(0.5);
      await fig.go({ drain: 0 }, 650, E.inOut);
      await shown;
      await blown;
      end();
    });
  }

  /* ---------- Work link: an unhurried glide to Selected work ----------
     The browser's own smooth scroll is quick and fixed; this one takes
     longer the further it goes (0.8 to 1.4s), eases in and out, and lets go
     the moment you scroll yourself. Reduced motion: it jumps. */
  const workLink = document.querySelector('.nav__link[href="#work"]');
  const workSec = document.getElementById("work");
  // Every page arrives with the intro's staggered fade-in (Jay, 8 Nov 2026;
  // first just for Work, now all pages): instead of the browser's quick
  // cross-fade, the content on screen comes up block by block in reading
  // order, apple.com's values: each rises 30px over 0.7s and fades in over
  // 0.9s, easeInOutQuad, 0.15s apart. Blocks are the .reveal elements, and
  // any on-screen content without one counts as its own block, so nothing
  // pops in unanimated. The nav stays put. Arriving at index.html#work, it
  // settles on the section first. Not under reduced motion, and not while
  // the intro is up (the intro's handoff does this itself).
  // The outgoing page's half of a skipped cross-page transition rejects too.
  window.addEventListener("pageswap", (e) => {
    const vt = e.viewTransition;
    if (vt) [vt.ready, vt.finished, vt.updateCallbackDone].forEach((p) => p && p.catch(() => {}));
  });
  const html = document.documentElement;
  // Any incoming transition's promises are caught, whatever happens next.
  window.addEventListener("pagereveal", (e) => {
    const vt = e.viewTransition;
    if (vt) [vt.ready, vt.finished, vt.updateCallbackDone].forEach((p) => p && p.catch(() => {}));
  }, { once: true });
  if (!prefersReduced && !html.classList.contains("has-intro") && !html.classList.contains("intro-wait")) {
    window.addEventListener("pagereveal", (e) => {
      const vt = e.viewTransition;
      if (!vt) return;
      // Skipping rejects the transition's promises; catch them so the console stays clean.
      [vt.ready, vt.finished, vt.updateCallbackDone].forEach((p) => p && p.catch(() => {}));
      vt.skipTransition();
    }, { once: true });
    if (workSec && location.hash === "#work") {
      const margin = parseFloat(getComputedStyle(workSec).scrollMarginTop) || 0;
      window.scrollTo(0, workSec.getBoundingClientRect().top + window.scrollY - margin);
    }
    const vh = window.innerHeight;
    const shown = (el) => { const rc = el.getBoundingClientRect(); return rc.height > 0 && rc.width > 0 && rc.bottom > 0 && rc.top < vh; };
    const blocks = [];
    const walk = (el) => {                                // reading order: a .reveal is a block; otherwise look inside
      for (const c of el.children) {
        if (c.matches("script, style, template") || !shown(c)) continue;
        if (c.classList.contains("reveal") || !c.querySelector(".reveal")) blocks.push(c);
        else walk(c);
      }
    };
    const main = document.querySelector("main");
    if (main) walk(main);
    // anything else on screen outside main (the footer on a short page) joins the first block
    const rest = [...document.body.children].filter((el) =>
      !el.matches("main, .nav, .sky, .cursor, .cursor-trail, .intro, .cs-toc, .pdf-modal, .lamp-room, .lamp-key, script") && getComputedStyle(el).position !== "fixed" && shown(el));
    // Apple's StaggeredFadeIn values (Jay, 7 Nov 2026; briefly quicker on
    // 16 Nov, which Jay found too fast): rise 30px over 0.7s, fade over 0.9s,
    // easeInOutQuad, 0.15s apart.
    const QUAD = "cubic-bezier(.455, .03, .515, .955)";   // easeInOutQuad
    const fadeUp = (el, i, y) => {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: i * 150, easing: QUAD, fill: "backwards" });
      if (y) el.animate([{ transform: `translateY(${y}px)` }, { transform: "none" }], { duration: 700, delay: i * 150, easing: QUAD, fill: "backwards" });
    };
    // The Playground's room stays dark until its lamp lights (3 Dec 2026,
    // Jay: the heading was already there): its heading and strip wait for
    // .lamp-lit instead of the arrival fade.
    const dark = document.body.hasAttribute("data-secret") ? blocks.filter((el) => el.closest(".hero, section") || el.querySelector(".hero, .reel")) : [];
    // The side project pages too (3 Dec 2026, Jay: "match them"): the room
    // stays dark, and once the lamp has lit, the back link, title and what's
    // on screen rise in one after another (demo panels keep their own wait).
    const html = document.documentElement;
    // Lamp audit (3 Dec 2026, Jay: nothing may show before the lamp): on every
    // room page (the Playground too) nothing takes the normal arrival fade.
    // Blocks with their own CSS wait (the Playground's heading and strip, the
    // demo panels) are left to it; everything else on screen, the footer
    // included, rises in once the lamp has lit. Before, the demo panels got
    // the arrival fade as well, which showed them before the lamp and then
    // blinked them off again.
    const lampPage = document.body.matches(".page-side") && html.classList.contains("lamp-wait") && !html.classList.contains("lamp-lit");
    const ownWait = (el) => dark.includes(el) || el.matches(".side__demo") || !!el.querySelector(".side__demo");
    const held = lampPage ? [...blocks.filter((el) => !ownWait(el)), ...rest] : [];
    // Starts once the first frame is on screen and the main thread is
    // quiet (3 Dec 2026, Jay: page switches choppy on phones). Started at
    // once, its clock ran through the load work, so on a phone the first
    // frames were skipped and the blocks jumped partway in. Hidden until then.
    // No arrival fade on ordinary pages any more (17 Dec 2026, Jay: the slow
    // staggered appear felt like AI slop): the page is simply there. Only the
    // room pages still wait for their lamp (below).
    const fading = [];
    const restFading = [];
    [...fading, ...restFading].forEach((el) => { el.style.opacity = "0"; });
    const begin = () => {
      fading.forEach((el, i) => { fadeUp(el, i, 30); el.style.opacity = ""; });
      restFading.forEach((el) => { fadeUp(el, 0, 0); el.style.opacity = ""; });
    };
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if ("requestIdleCallback" in window) requestIdleCallback(begin, { timeout: 200 });
      else setTimeout(begin, 0);
    }));
    if (held.length) {
      held.forEach((el) => { el.style.opacity = "0"; });
      const go = () => held.forEach((el, i) => {
        el.animate([{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }],
          { duration: 900, delay: i * 120, easing: "cubic-bezier(0, 0, .5, 1)", fill: "backwards" });
        el.style.opacity = "";
      });
      if (html.classList.contains("lamp-lit")) go();
      else {
        const mo = new MutationObserver(() => { if (html.classList.contains("lamp-lit")) { mo.disconnect(); go(); } });
        mo.observe(html, { attributes: true, attributeFilter: ["class"] });
      }
    }
  }
  if (workLink && workSec) {
    let gliding = 0;
    const stopGlide = () => { cancelAnimationFrame(gliding); gliding = 0; };
    ["wheel", "touchstart", "keydown"].forEach((ev) => window.addEventListener(ev, stopGlide, { passive: true }));
    workLink.addEventListener("click", (e) => {
      e.preventDefault();
      history.replaceState(null, "", "#work");
      const margin = parseFloat(getComputedStyle(workSec).scrollMarginTop) || 0;
      const from = window.scrollY, to = workSec.getBoundingClientRect().top + from - margin, d = to - from;
      if (prefersReduced || Math.abs(d) < 2) { window.scrollTo(0, to); return; }
      const T = clamp(800 + Math.abs(d) * 0.4, 800, 1400), t0 = performance.now();
      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      stopGlide();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / T);
        window.scrollTo(0, from + d * ease(k));
        gliding = k < 1 ? requestAnimationFrame(step) : 0;
      };
      gliding = requestAnimationFrame(step);
    });
  }

  /* ---------- Menu button on narrow screens ----------
     Below 720px the nav links fold into a three-line button that opens them
     as a panel under the nav. The button is added here, so without JS the
     links simply stay visible. Closes on a link tap, Escape, a tap outside,
     or when the window widens again. */
  const links = nav && nav.querySelector(".nav__links");
  if (links) {
    links.id = "nav-menu";
    // The button is in each page's HTML since 3 Dec 2026 (so phones don't
    // flash the links before the script runs); older markup gets one here.
    let btn = nav.querySelector(".nav__toggle");
    if (!btn) {
      btn = document.createElement("button");
      btn.className = "nav__toggle";
      btn.type = "button";
      btn.setAttribute("aria-controls", "nav-menu");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Menu");
      btn.innerHTML = "<span></span><span></span><span></span>";
      links.parentNode.insertBefore(btn, links);
    }
    const setOpen = (open) => {
      nav.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? "Close menu" : "Menu");
    };
    btn.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
    links.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && nav.classList.contains("is-open")) { setOpen(false); btn.focus(); }
    });
    document.addEventListener("click", (e) => {
      if (nav.classList.contains("is-open") && !nav.contains(e.target)) setOpen(false);
    });
    window.matchMedia("(min-width: 721px)").addEventListener("change", (e) => { if (e.matches) setOpen(false); });
  }

  /* ---------- The nav as a frosted glass Dynamic Island (2 Dec 2026, Jay) ----------
     The logo, menu button and links move into one floating glass pill,
     centred at the top. It changes shape like the iPhone's Dynamic Island:
     - wide screens: scrolling down past 240px compacts it to the logo and
       where you are (the case study's current section, or the page's name);
       scrolling up, hovering or tabbing into it opens it again;
     - phones: a small pill of logo and menu button that grows into a card
       holding the links when the menu opens.
     Every change of shape is measured and animated (morph): its size goes
     from the old to the new on a soft spring, while the content fades in.
     Without JS the nav keeps its old full-width bar. */
  if (nav && links) {
    // Since 3 Dec 2026 every page's HTML already holds the island (so the
    // first frame is the final look when you switch pages); older markup
    // without it still gets wrapped here.
    const brand = nav.querySelector(".nav__brand");
    let island = nav.querySelector(".nav__island");
    if (!island) {
      island = document.createElement("div");
      island.className = "nav__island";
      [...nav.children].forEach((el) => island.appendChild(el));
      nav.appendChild(island);
      nav.classList.add("has-island");
    }
    // the page's name for the compact island (in the HTML since 3 Dec 2026)
    let now = island.querySelector(".nav__now");
    if (!now) {
      now = document.createElement("span");
      now.className = "nav__now";
      now.setAttribute("aria-hidden", "true");
      if (brand) brand.after(now);
    }
    // transitions only once the page has settled, so loading never animates the island
    const ready = () => requestAnimationFrame(() => requestAnimationFrame(() => nav.classList.add("is-ready")));
    if (document.readyState === "complete") ready(); else addEventListener("load", ready, { once: true });
    // ...but the moment someone reaches for the nav, its motion is on, so a
    // menu opened or closed while the page is still loading animates exactly
    // as it does afterwards (5 Dec 2026, Jay: opened and closed before the
    // content loaded, it snapped instead; a hover did the same on desktop).
    // Pointer over, pointer down and key down come before the hover or
    // click that opens it, so the class is there in time.
    const readyNow = () => nav.classList.add("is-ready");
    ["pointerover", "pointerdown", "touchstart", "keydown", "focusin"].forEach((t) => nav.addEventListener(t, readyNow, { capture: true, passive: true, once: true }));
    const name = island.querySelector(".nav__name");     // the handwritten "Hojicha" hangs under the island
    if (name) nav.appendChild(name);
    if (brand && name) {
      const show = (on) => nav.classList.toggle("is-naming", on);
      brand.addEventListener("mouseenter", () => show(true));
      brand.addEventListener("mouseleave", () => show(false));
      brand.addEventListener("focus", () => show(true));
      brand.addEventListener("blur", () => show(false));
    }

    // Content leaving the island is lifted out at the spot right after the
    // logo, so it fades in place while the glass reshapes.
    const setX0 = () => { if (brand) island.style.setProperty("--x0", `${brand.offsetLeft + brand.offsetWidth}px`); };
    setX0();
    addEventListener("resize", setX0);

    // The thumb is the pressed-in segment on the current page (none on Home).
    // .is-here marks the link it sits on.
    const thumb = document.createElement("span");
    thumb.className = "nav__thumb no-t";
    thumb.setAttribute("aria-hidden", "true");
    links.prepend(thumb);
    const linkEls = [...links.querySelectorAll(".nav__link")];
    let current = linkEls.find((l) => l.classList.contains("is-active") || l.hasAttribute("aria-current")) || null;
    const place = (l) => {
      linkEls.forEach((x) => x.classList.toggle("is-here", x === l));
      thumb.classList.toggle("is-on", !!l);
      if (!l) return;
      thumb.style.setProperty("--tw", `${l.offsetWidth}px`);
      thumb.style.setProperty("--tx", `${l.offsetLeft}px`);
    };
    place(current);
    requestAnimationFrame(() => requestAnimationFrame(() => thumb.classList.remove("no-t")));
    addEventListener("resize", () => { thumb.classList.add("no-t"); place(current); requestAnimationFrame(() => thumb.classList.remove("no-t")); });

    /* ---------- Liquid glass drop (3 Dec 2026, Jay pasted a Liquid Glass
       hover brief). Hover (mouse only) and keyboard focus. At rest it is the
       pressed-in segment on the current page; over the links it is one drop
       of clear glass that follows the cursor (details below). Wide screens
       only (the phone menu is a list). Reduced motion: it jumps and fades. */
    const dropApi = makeLiquidDrop(links, linkEls, {
      current, sel: ".nav__link", after: thumb, wide: matchMedia("(min-width: 721px)"),
      onCurrent: (l) => { current = l; place(l); },
    });
    // Home moves its "current" to Work while you're in Selected work (below)
    nav._setCurrent = dropApi.setCurrent;
    nav._holdDrop = dropApi.hold;

    // Adapts to what's behind it, as iOS glass does (3 Dec 2026, Jay: the
    // clear glass lost its links over the dark MEC video). On scroll it
    // looks at a few points across the island: a picture's or a video
    // poster's brightness there (from a 24 x 24 sample, cached per image),
    // or the first solid background colour, else the page's own. Dark
    // underneath sets data-tone="dark" (white links), light sets "light".
    const pageTone = document.body.matches(".page-side, .page-dark") ? "dark" : "light";
    if (!nav.dataset.tone) nav.dataset.tone = pageTone;
    const lumOf = (r, g, b) => {
      const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const N = 24, grids = new Map();          // image url -> {lum, alpha} grid, or "wait"
    const gridFor = (url) => {
      if (grids.has(url)) return grids.get(url);
      grids.set(url, "wait");
      const im = new Image();
      im.decoding = "async";
      im.onload = () => {
        try {
          const c = document.createElement("canvas"); c.width = c.height = N;
          const x = c.getContext("2d", { willReadFrequently: true });
          x.drawImage(im, 0, 0, N, N);
          const d = x.getImageData(0, 0, N, N).data, lum = new Float32Array(N * N), al = new Float32Array(N * N);
          for (let k = 0; k < N * N; k++) { lum[k] = lumOf(d[4 * k], d[4 * k + 1], d[4 * k + 2]); al[k] = d[4 * k + 3] / 255; }
          grids.set(url, { lum, al });
        } catch (e) { grids.set(url, null); }
        queueTone();
      };
      im.onerror = () => grids.set(url, null);
      im.src = url;
      return "wait";
    };
    const sampleAt = (x, y) => {
      for (const el of document.elementsFromPoint(x, y)) {
        if (nav.contains(el) || el.closest(".cursor, .peel, .intro, .sky, .lamp-room")) continue;
        const tag = el.tagName;
        if (tag === "IMG" || tag === "VIDEO") {
          const url = tag === "IMG" ? (el.currentSrc || el.src) : el.getAttribute("poster");
          if (!url) continue;
          const g = gridFor(new URL(url, location.href).href);
          if (!g || g === "wait") continue;
          const r = el.getBoundingClientRect();
          const u = Math.min(N - 1, Math.max(0, Math.floor(((x - r.left) / r.width) * N)));
          const v = Math.min(N - 1, Math.max(0, Math.floor(((y - r.top) / r.height) * N)));
          const k = v * N + u;
          if (g.al[k] < 0.5) continue;
          return g.lum[k];
        }
        if (tag === "CANVAS" || el instanceof SVGElement) continue;
        const bg = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
        if (bg && (bg.length < 4 || +bg[3] >= 0.6)) return lumOf(+bg[0], +bg[1], +bg[2]);
      }
      return pageTone === "dark" ? 0.01 : 1;
    };
    const setTone = () => {
      toneQ = false;
      const r = island.getBoundingClientRect();
      if (!r.width) return;
      const y = r.top + r.height / 2;
      let sum = 0, n = 0;
      for (let k = 0; k < 5; k++) { sum += sampleAt(r.left + r.width * (0.12 + 0.19 * k), y); n++; }
      const L = sum / n, cur = nav.dataset.tone;
      const next = L < 0.3 ? "dark" : L > 0.42 ? "light" : cur;   // a little hysteresis, so it doesn't flicker at the edge
      if (next !== cur) nav.dataset.tone = next;
    };
    let toneQ = false;
    const queueTone = () => { if (!toneQ) { toneQ = true; requestAnimationFrame(setTone); } };
    // Always smoked now (3 Dec 2026, Jay: "why don't we just make it the
    // smoked tint period"): the sampling above stays for later but is off.
    const ADAPT = false;
    if (ADAPT) {
      addEventListener("scroll", queueTone, { passive: true });
      addEventListener("resize", queueTone);
      addEventListener("load", queueTone);
      queueTone();
    } else {
      nav.dataset.tone = "dark";
    }

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const DUR = 520;
    let clearT = 0;
    let preT = 0, lastCls = "";
    const morph = (change, dur, cls) => {
      if (reduce) { change(); return; }
      // A resize of another kind takes over from one still running: the
      // old one's classes go now (5 Dec 2026), or a menu opened just after a
      // page arrived kept the arrival's "no fade" rules and its links popped
      // in instead of fading like every other time.
      if (lastCls && lastCls !== cls) {
        island.classList.remove(lastCls, `${lastCls}ing`);
        clearTimeout(preT);
      }
      // The intro's unfurl: its fade-in classes go on before the change, so
      // the menu button and links are never laid out visible for a frame
      // before their animation starts (they flickered on as they came out).
      if (cls) {                                          // is-unfurl -> is-unfurling, is-return -> is-returning
        island.classList.add(`${cls}ing`);
        clearTimeout(preT);
        preT = setTimeout(() => island.classList.remove(`${cls}ing`), (dur || DUR) + 1200);
      }
      const a = island.getBoundingClientRect();           // where it is now, mid-resize or not
      // Transitions off before the old size is cleared and the new one
      // measured (5 Dec 2026): mid-resize, clearing the inline height started
      // a fresh height transition, so the new size read back as the old
      // height and a menu closed while still opening shrank to a tall stick.
      island.style.transition = "none";
      lastCls = cls || "";
      island.style.width = island.style.height = "";
      change();
      const b = island.getBoundingClientRect();
      if (Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5) { island.style.transition = ""; return; }
      if (cls !== "is-unfurl") document.dispatchEvent(new Event("nav:morph"));   // Hojicha plays a move (not after the intro, he's just landed)
      island.classList.add("is-morphing");
      island.style.width = `${a.width}px`; island.style.height = `${a.height}px`;
      void island.offsetWidth;
      if (cls) island.classList.add(cls);                 // after the snap back, so only the growth uses it
      island.style.transition = "";
      island.style.width = `${b.width}px`; island.style.height = `${b.height}px`;
      clearTimeout(clearT);
      clearT = setTimeout(() => {
        island.style.width = island.style.height = "";
        island.classList.remove("is-morphing");
        if (cls) island.classList.remove(cls);
      }, (dur || DUR) + 40);
    };
    nav._morph = morph;                                   // the intro grows the island out from Hojicha with it

    // Phones: the menu opens by growing the island (the menu code above
    // toggles .is-open on the nav; watch for it and morph around it).
    let wasOpen = nav.classList.contains("is-open");
    new MutationObserver(() => {
      const open = nav.classList.contains("is-open");
      if (open === wasOpen) return;
      wasOpen = open;
      nav.classList.toggle("is-open", !open);             // measure from the old shape
      // Opening is softer (17 Dec 2026, Jay: "the info comes out too
      // abruptly"): its own slower, no-bounce growth and staggered links.
      morph(() => nav.classList.toggle("is-open", open), open ? 480 : undefined, open ? "is-menu" : undefined);
    }).observe(nav, { attributes: true, attributeFilter: ["class"] });

    // Leaving and arriving (3 Dec 2026, Jay: "when clicking to a new link it
    // should close fully before loading the next, and then the nav comes
    // back out after the site is loaded, smooth"). A click on a link (or
    // Hojicha) that goes to another page folds the island all the way to
    // Hojicha alone (.is-shut, menu card closed too), and the page changes
    // once it has folded. A short note (sessionStorage.navShut) makes the
    // next page's inline script start its nav shut before the first paint;
    // once that page has loaded it opens back out on a calm ease-out
    // (.is-return), its name, menu button or links fading in. Modified
    // clicks, new tabs, same-page links and reduced motion are left alone.
    const SHUT_MS = 510, LEAVE_MS = 470, MENU_MS = 240, QUICK = 300;   /* the menu card has all but closed by then; morph() takes over cleanly from there */   // the fold eases for 470ms; the page changes at 510 (280 and 410 felt too quick, Jay, 23 Dec 2026)               // the menu close morph ends at 560ms; the fold starts only after it
    let leaving = null, menuWasOpen = false;
    // whether the phone menu was open before this click (its own link-tap
    // handler closes it before the click reaches the island)
    island.addEventListener("click", () => { menuWasOpen = nav.classList.contains("is-open"); }, true);
    island.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]");
      if (!a || reduce || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      e.preventDefault();
      if (leaving) { leaving = url.href; return; }       // a second click just changes where it goes
      leaving = url.href;
      try { sessionStorage.navShut = String(Date.now()); } catch (err) {}
      // start fetching the next page now, so it's ready by the time the bar has folded
      fetch(url.href.split("#")[0], { credentials: "same-origin" }).catch(() => {});
      const quick = menuWasOpen;                         // from the phone menu both beats are shorter (24 Dec 2026)
      // From the open phone menu it plays the menu's own close first (the
      // card back to the pill), then the whole bar folds (3 Dec 2026, Jay:
      // folding both at once squeezed the card into a tall stick).
      const shut = () => {
        wasOpen = false;
        // the menu button fades where it is, not at the spot after Hojicha
        // where the name also goes (its lines crossed the name, 4 Dec 2026)
        const tg = island.querySelector(".nav__toggle");
        if (tg && tg.getClientRects().length) {
          const ir = island.getBoundingClientRect();
          island.style.setProperty("--tog-x", `${tg.getBoundingClientRect().left - ir.left - island.clientLeft}px`);
        }
        // no overshoot, and settled before the page changes, so the next page
        // starts at exactly this size (a spring left it mid-bounce, 4 Dec 2026)
        document.dispatchEvent(new CustomEvent("page:leave", { detail: "nav" }));   // the screen fades as it folds; the Playground's lamp goes up with it (540ms there)
        morph(() => { nav.classList.remove("is-open"); nav.classList.add("is-shut"); }, quick ? QUICK : LEAVE_MS, quick ? "is-leave-quick" : "is-leave");
        setTimeout(() => { location.href = leaving; }, quick ? QUICK + 30 : SHUT_MS);
      };
      if (menuWasOpen) {
        nav.classList.remove("is-open");                  // already closing if its tap handler ran
        setTimeout(shut, MENU_MS);
      } else shut();
    });
    const comeOut = () => {
      if (!nav.classList.contains("is-shut")) return;
      // gently, over 1.2s to Home's whole bar (10 Dec 2026, Jay: "slow down
      // all"), 0.9s to a page name, a shorter way ("a little bit too slow
      // for the sub pages")
      const short = nav.classList.contains("is-compact") || matchMedia("(max-width: 720px)").matches;
      morph(() => nav.classList.remove("is-shut"), short ? 950 : 1250, "is-return");
    };
    if (nav.classList.contains("is-shut")) {
      try { sessionStorage.removeItem("navShut"); } catch (err) {}
      if (reduce) nav.classList.remove("is-shut");
      else {
        // after load, once the page's first frames are on screen and transitions are on
        const go = () => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(comeOut, 60))));
        if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
      }
    }
    // Back to a page kept in memory while it was folding: open it back out
    addEventListener("pageshow", (e) => { if (e.persisted && nav.classList.contains("is-shut")) { leaving = null; requestAnimationFrame(comeOut); } });

    // Compact at rest (3 Dec 2026, Jay: "the nav should shrink to only
    // hojicha and the page name and when on hover it expands back out").
    // The island rests as Hojicha plus the page's name (.is-compact, set in
    // the HTML so the first frame is already right). On wide screens a
    // mouse over it, keyboard focus inside it, or a tap on it (touch) opens
    // it to all the links; it folds back a moment after the pointer leaves,
    // focus leaves, or you tap elsewhere. Phones keep Hojicha, the name and
    // the menu button; the menu opens as before.
    if (!now.textContent.trim()) {
      const t = document.title.split(" · ")[0].trim();
      now.textContent = /Product & Interaction/.test(document.title) ? "Home" : t;
    }
    // Home stays open (data-open, 3 Dec 2026, Jay: "on home page everything
    // should be open").
    // (A click no longer holds the next page open: 3 Dec 2026, Jay: the bar
    // folds away, then the next page opens out to just its name.)
    const wide = matchMedia("(min-width: 721px)");
    island.addEventListener("pointerdown", (e) => { island._ptr = e.pointerType; }, true);
    // Home is open, except inside Selected work, where it folds to Hojicha
    // and "Work" like the other pages (3 Dec 2026, Jay: "when in work section
    // minimize to work"), and the drop rests on Work there.
    const onHome = nav.hasAttribute("data-open");
    const workSec = onHome ? document.getElementById("work") : null;
    const workLink = onHome ? links.querySelector('a[href*="#work"]') : null;
    const inWork = () => {
      if (!workSec) return false;
      const r = workSec.getBoundingClientRect(), line = innerHeight * 0.3;
      return r.top <= line && r.bottom > line;
    };
    const pinned = () => onHome && !inWork();
    if (onHome) now.textContent = "Work";
    // The name rolls up into place like the underside of a block (4 Dec
    // 2026, Jay); it sits in its own span so it can turn on its own. (It
    // briefly had the word before it in the nav on the face rolling away;
    // Jay had that removed the same day.)
    {
      const nw = document.createElement("span");
      nw.className = "nav__now-new"; nw.textContent = now.textContent.trim();
      now.textContent = ""; now.append(nw);
    }
    {
      try { sessionStorage.removeItem("navHold"); } catch (err) {}   // a note left by the old hold-open click
      nav.classList.toggle("is-compact", !pinned());
      if (onHome && inWork() && nav._setCurrent) nav._setCurrent(workLink);
      let hover = false, touched = false, foldT = 0;
      const SOFT_MS = 760;
      const folded = () => nav.classList.contains("is-compact") && !nav.classList.contains("is-seed");
      const set = (compact) => {
        clearTimeout(foldT);
        if (nav.classList.contains("is-seed") || nav.classList.contains("is-compact") === compact) return;
        if (nav.classList.contains("is-shut")) { nav.classList.toggle("is-compact", compact); return; }   // folded away: just set it for when it comes out
        // opening, the highlight waits for the glass to grow, then eases in
        if (!compact && nav._holdDrop) nav._holdDrop(SOFT_MS * 0.58, 460);
        morph(() => nav.classList.toggle("is-compact", compact), SOFT_MS, "is-soft");   // hover, focus, tap: the gentle timing
      };
      const update = (delay) => {
        const want = !pinned() && !(wide.matches && (hover || touched || island.contains(document.activeElement) && island.querySelector(":focus-visible")));
        clearTimeout(foldT);
        if (want && delay) foldT = setTimeout(() => set(true), delay);
        else set(want);
      };
      // Arriving from a nav click (the island starts folded away), a mouse
      // that happens to rest where the small island comes out doesn't open
      // it: hover counts only once the pointer has been off the island
      // (3 Dec 2026, Jay: the next page shows just its name).
      let waitOut = nav.classList.contains("is-shut");
      if (waitOut) document.addEventListener("pointermove", (e) => {
        if (e.pointerType === "mouse" && !island.contains(e.target)) waitOut = false;
      }, { once: true, passive: true });
      island.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !waitOut) { hover = true; update(); } });
      island.addEventListener("pointerleave", (e) => {
        if (e.pointerType !== "mouse") return;
        if (waitOut) { waitOut = false; return; }
        hover = false; update(380);
      });
      island.addEventListener("focusin", () => update());
      island.addEventListener("focusout", () => setTimeout(() => update(), 0));
      // touch on a wide screen (a tablet): a tap on the folded island opens it
      island.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" || !wide.matches || !folded()) return;
        if (e.target.closest(".nav__brand")) return;
        touched = true; update();
      });
      document.addEventListener("pointerdown", (e) => {
        if (touched && !island.contains(e.target)) { touched = false; update(); }
      }, { passive: true });
      wide.addEventListener("change", () => { hover = touched = false; nav.classList.toggle("is-compact", !pinned()); });
      if (onHome) {
        let was = inWork(), sT = 0;
        addEventListener("scroll", () => {
          if (sT) return;
          sT = requestAnimationFrame(() => {
            sT = 0;
            const w = inWork();
            if (w === was) return;
            was = w;
            if (nav._setCurrent) nav._setCurrent(w ? workLink : null);
            update();
          });
        }, { passive: true });
      }
      // Back to a page kept in memory: it was left open under the pointer
      addEventListener("pageshow", (e) => { if (e.persisted) { hover = touched = false; update(); } });
    }
  }

  /* ---------- Cursor indicator (fine pointer only) ---------- */
  /* Elements carrying data-cursor-label swap the ring for a labelled pill.
     Dispatch a "cursor-label" event to change that text while hovering. */
  if (!coarse && !prefersReduced) {
    const dot = document.createElement("div");
    dot.className = "cursor";
    const dotLabel = document.createElement("span");
    dotLabel.className = "cursor__label";
    dot.appendChild(dotLabel);
    document.body.appendChild(dot);
    /* Comet (3 Dec 2026, Jay's pick, option 9 of 20 in cursor-study.html):
       the dot carries a short trail of eight fading dots, each easing 45% of
       the way to the one ahead every frame, so it streams behind a moving
       pointer and gathers back in when it stops. Over links the head grows
       and the comet turns coral (CSS). Hidden with the dot (labelled pill,
       videos, modals, leaving the window). */
    const trail = document.createElement("div");
    trail.className = "cursor-trail";
    trail.setAttribute("aria-hidden", "true");
    const tails = Array.from({ length: 8 }, (_, i) => {
      const t = document.createElement("i");
      const size = 8 - (i + 1) * 0.7;
      t.style.cssText = `width:${size}px;height:${size}px;opacity:${(1 - (i + 1) * 0.1).toFixed(2)}`;
      trail.appendChild(t);
      return { el: t, x: 0, y: 0, h: size / 2 };
    });
    document.body.appendChild(trail);
    let tailRun = false;
    const tailStep = () => {
      let hx = cx, hy = cy, moving = false;
      for (const t of tails) {
        t.x += (hx - t.x) * 0.45; t.y += (hy - t.y) * 0.45;
        if (Math.abs(hx - t.x) + Math.abs(hy - t.y) > 0.2) moving = true; else { t.x = hx; t.y = hy; }
        t.el.style.transform = `translate3d(${t.x - t.h}px, ${t.y - t.h}px, 0)`;
        hx = t.x; hy = t.y;
      }
      const shown = dot.classList.contains("is-active") && !dot.classList.contains("has-label") && !dot.classList.contains("is-off");
      trail.classList.toggle("is-shown", shown);
      trail.classList.toggle("is-link", dot.classList.contains("is-link"));
      tailRun = moving;
      if (moving) requestAnimationFrame(tailStep);
    };
    let cx = 0, cy = 0;
    const tailGo = (x, y, jump) => {
      cx = x; cy = y;
      if (jump) tails.forEach((t) => { t.x = x; t.y = y; });
      if (!tailRun) { tailRun = true; requestAnimationFrame(tailStep); }
    };
    /* Tells the stylesheet the pointer is carrying labels, so elements can
       drop their own static hover hints. */
    document.documentElement.classList.add("has-cursor");

    const label = (text) => {
      dot.classList.toggle("has-label", Boolean(text));
      if (!text) return;
      dotLabel.textContent = text;
      // Width has to be a number for the pill to animate out of the dot;
      // 11px mono advances ~7.3px per character, plus the pill's padding.
      dot.style.setProperty("--cursor-label-w", `${Math.round(text.length * 7.3 + 30)}px`);
    };
    document.addEventListener("cursor-label", (e) => label(e.detail));

    // A high-Hz mouse fires many move events per frame, and a real mouse fires
    // pointermove *and* mousemove — so writing transform per event meant
    // several style invalidations for a single painted frame. Record the
    // position on every event but write it once, in rAF, right before paint.
    let px = 0;
    let py = 0;
    let queued = false;
    const paint = () => {
      queued = false;
      dot.style.transform =
        `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
      tailGo(px, py);
    };
    // The dot shows only once the pointer has moved on this page, and hides
    // again when the pointer leaves the window, the tab is hidden, or Back
    // restores the page from the back/forward cache. Otherwise a stale dot
    // sits next to the system arrow the browser shows until the first move.
    const hide = () => { dot.classList.remove("is-active"); trail.classList.remove("is-shown"); };
    document.documentElement.addEventListener("mouseleave", hide);
    document.addEventListener("visibilitychange", () => { if (document.hidden) hide(); });
    window.addEventListener("pageshow", (e) => { if (e.persisted) hide(); });
    // Another app: hidden too, so on return it appears where the pointer is
    // instead of flying over from where it left (24 Dec 2026, Jay).
    window.addEventListener("blur", hide);
    window.addEventListener("focus", hide);
    let moved = 0;

    const apply = (e) => {
      if (e.timeStamp - moved > 200 && Math.hypot(e.clientX - px, e.clientY - py) > 80) hide();   // a jump after a pause is a return
      moved = e.timeStamp;
      px = e.clientX;
      py = e.clientY;
      if (!dot.classList.contains("is-active")) {
        // Jump to the pointer before fading in, so it doesn't fade in elsewhere.
        dot.style.transform = `translate3d(${px}px, ${py}px, 0) translate(-50%, -50%)`;
        dot.classList.add("is-active");
        tailGo(px, py, true);
      }
      if (queued) return;
      queued = true;
      requestAnimationFrame(paint);
    };
    // One source of truth: pointermove covers mice everywhere it exists.
    if (window.PointerEvent) {
      document.addEventListener("pointermove", apply, { passive: true });
    } else {
      document.addEventListener("mousemove", apply, { passive: true });
    }

    const enter = (e) => {
      dot.classList.add("is-link");
      label(e.currentTarget.dataset.cursorLabel);
      tailGo(cx, cy);
    };
    const leave = () => {
      dot.classList.remove("is-link");
      label("");
      tailGo(cx, cy);
    };
    document
      .querySelectorAll('a, button, [role="button"], .work__item, .cs-next')
      .forEach((el) => {
        el.addEventListener("mouseenter", enter);
        el.addEventListener("mouseleave", leave);
      });

    // Over a video the system pointer takes over (see styles.css).
    document.querySelectorAll("video[controls]").forEach((el) => {
      el.addEventListener("mouseenter", () => dot.classList.add("is-off"));
      el.addEventListener("mouseleave", () => dot.classList.remove("is-off"));
    });
  }

  /* ---------- MEC's home card rests off screen ----------
     Its drifting glows and grain hold still while the card is out of sight
     and carry on from the same spot (25 Dec 2026, Jay: less graphics load). */
  const mecCard = document.querySelector(".mec-live");
  if (mecCard && "IntersectionObserver" in window) {
    new IntersectionObserver((es) => mecCard.classList.toggle("is-away", !es[es.length - 1].isIntersecting), { rootMargin: "120px 0px" }).observe(mecCard);
  }

  /* ---------- Looping hover clips ----------
     Muted autoplay loops stand in for GIFs. With reduced motion they hold
     on their poster (the still of the same screen) instead. */
  if (prefersReduced) {
    document.querySelectorAll("video[autoplay][loop], video[data-loop]").forEach((v) => {
      v.removeAttribute("autoplay");
      v.pause();
      if (v.dataset.src && !v.getAttribute("src")) { v.preload = "none"; v.src = v.dataset.src; }
    });
  } else if ("IntersectionObserver" in window) {
    // Smoother pages (25 Nov 2026): clips further down (video[data-loop],
    // their file in data-src) load only when about a screen away, and every
    // looping clip pauses while it's off screen, so nothing decodes unseen.
    // Loading no longer starts them (24 Dec 2026: they were set to autoplay as
    // they loaded, so they were part way through when you got there).
    const clips = document.querySelectorAll("video[autoplay][loop], video[data-loop]");
    // The page's own pictures come first: clips start downloading once it has loaded.
    const loaded = document.readyState === "complete" ? null : new Promise((r) => addEventListener("load", r, { once: true }));
    const near = new IntersectionObserver((es) => es.forEach(async (e) => {
      if (!e.isIntersecting) return;
      const v = e.target;
      if (loaded) await loaded;
      if (v.dataset.src && !v.getAttribute("src")) { v.preload = "auto"; v.src = v.dataset.src; if (v._seen) go(v); }
      near.unobserve(v);
    }), { rootMargin: "100% 0px" });
    const go = (v) => { const p = v.play(); return p ? p.catch(() => {}) : Promise.resolve(); };
    const seen = new IntersectionObserver((es) => es.forEach((e) => {
      const v = e.target;
      v._seen = e.isIntersecting;
      if (!v.getAttribute("src")) return;
      if (e.isIntersecting) go(v); else v.pause();
    }));
    const study = document.body.classList.contains("has-toc");
    clips.forEach((v) => {
      near.observe(v);
      if (!study) { seen.observe(v); return; }
      // On the case studies a clip rests on its still until you reach it, then
      // fades through the red behind it and plays from its first frame.
      v.removeAttribute("autoplay");
      v.pause();
      whenReached(v, async () => {
        const run = v._run = {};
        if (v.dataset.src && !v.getAttribute("src")) v.src = v.dataset.src;
        const out = v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out", fill: "forwards" });
        await out.finished.catch(() => {});
        if (v._run === run) { if (v.currentTime) v.currentTime = 0; await go(v); }
        v.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-in" });
        out.cancel();
      }, () => { v._run = null; v.pause(); });
    });
  }

  /* ---------- DDA's card: crisp grid lines ----------
     (24 Dec 2026, Jay: some lines looked grey and uneven on ordinary screens.)
     A 1px line in the 2560px video lands at about half a pixel on the card, so
     where it fell between two pixels it turned grey. The video now has no lines;
     data-lines holds where they are on every frame (recorded from the page the
     video is made from), and they're drawn here on whole screen pixels, all one
     thickness, at any size. If the list can't load, the old video plays. */
  const lined = document.querySelector("video[data-lines]");
  if (lined && !prefersReduced) {
    const SW = 1440, SH = 1024, SX = 560, SY = 162;   // the site's place in the 2560 x 1348 picture
    const CUR = [[4, 2], [4, 24], [9.6, 18.8], [13.2, 27.2], [17, 25.6], [13.4, 17.4], [21, 17.4]];
    const box = lined.parentElement;
    const cv = document.createElement("canvas");
    cv.className = "proj__lines";
    cv.setAttribute("aria-hidden", "true");
    lined.after(cv);
    const c = cv.getContext("2d");
    let data = null, at = [], geo = null, drawn = "", last = -1;
    const measure = () => {
      const d = window.devicePixelRatio || 1;
      const b = box.getBoundingClientRect(), v = lined.getBoundingClientRect();
      // the canvas itself starts on a whole screen pixel
      const px = (b.left + window.scrollX) * d, py = (b.top + window.scrollY) * d;
      const ox = Math.ceil(px - 0.01) - px, oy = Math.ceil(py - 0.01) - py;
      const w = Math.floor(b.width * d - ox), h = Math.floor(b.height * d - oy);
      if (w < 2 || h < 2) { geo = null; return; }
      if (cv.width !== w) cv.width = w;
      if (cv.height !== h) cv.height = h;
      cv.style.cssText = `left:${ox / d}px;top:${oy / d}px;width:${w / d}px;height:${h / d}px`;
      const k = Math.max(v.width / 2560, v.height / 1348) * d;   // object-fit: cover
      geo = {
        k, lw: Math.max(1, Math.round(k)),
        x: (v.left + v.width / 2 - b.left) * d - ox + (SX - 1280) * k,
        y: (v.top + v.height / 2 - b.top) * d - oy + (SY - 674) * k,
      };
      drawn = "";
    };
    const paint = (n) => {
      if (!data || !geo) return;
      n = Math.max(0, Math.min(at.length - 1, n));
      last = n;
      const cur = data.k[n], id = at[n] + "|" + cur;
      if (id === drawn) return;
      drawn = id;
      const [segs, cards, labs] = data.s[at[n]];
      const { k, lw } = geo;
      const X = (v) => Math.floor(geo.x + v * k), Y = (v) => Math.floor(geo.y + v * k);
      // an edge that meets a line shares that line's exact pixel
      const ups = [], flats = [];
      segs.forEach((s) => (s[0] ? ups : flats).push(s[1]));
      const near = (v, set) => { for (const q of set) if (Math.abs(q - v) < 1.6) return q; return v; };
      const nx = (v) => X(near(v, ups)), ny = (v) => Y(near(v, flats));
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, cv.width, cv.height);
      c.save();
      c.beginPath();
      const ex = Math.round(geo.x), ey = Math.round(geo.y);
      c.rect(ex, ey, Math.round(geo.x + SW * k) - ex, Math.round(geo.y + SH * k) - ey);
      c.clip();
      c.fillStyle = "#a7f0e3";
      // a line that has only just started growing would show as a stray dot, so it
      // comes in over its first few pixels (settled lines are all longer than this)
      const grown = (len) => Math.min(1, Math.max(0, (len - 4) / 14));
      segs.forEach(([up, q, lo, hi, a]) => {
        const g = grown(hi - lo);
        if (!g) return;
        c.globalAlpha = a * g;
        if (up) { const y = ny(lo); c.fillRect(X(q), y, lw, ny(hi) + lw - y); }
        else { const x = nx(lo); c.fillRect(x, Y(q), nx(hi) + lw - x, lw); }
      });
      // cards and labels cover the lines behind them, then draw their own edge;
      // t: how much of that edge is traced, from the top left corner both ways round
      const frame = (x0, y0, x1, y1, t, fill, edge) => {
        const w = x1 - x0, h = y1 - y0, L = (w + h) * t, g = grown(L / k);
        if (!g) return;
        c.globalCompositeOperation = "destination-out";
        c.globalAlpha = fill;
        c.save();
        c.beginPath(); c.rect(x0, y0, w + lw, h + lw); c.clip();
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + L + 2 * lw, y0); c.lineTo(x0, y0 + L + 2 * lw); c.fill();
        c.restore();
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = edge * g;
        const a = Math.round(Math.min(L, w)), b = Math.round(Math.min(L, h));
        c.fillRect(x0, y0, a + lw, lw);
        c.fillRect(x0, y0 + lw, lw, b);
        const r = Math.round(L - w), m = Math.round(L - h);
        if (r > 0) c.fillRect(x1, y0 + lw, lw, Math.min(r, h - lw));
        if (m > 0) c.fillRect(x0 + lw, y1, Math.min(m, w), lw);
      };
      cards.forEach(([x, y, w, h, t, f, e]) => frame(nx(x + 0.5), ny(y + 0.5), nx(x + w - 0.5), ny(y + h - 0.5), t, f, e));
      labs.forEach(([x, y, w, h, a]) => frame(nx(x + 0.5), ny(y + 0.5), nx(x + w - 0.5), ny(y + h - 0.5), 1, a, a));
      c.restore();
      if (cur) {   // the pointer in the video passes over the lines
        const [px, py, s, a] = cur;
        c.globalCompositeOperation = "destination-out";
        c.globalAlpha = a;
        c.lineJoin = "round";
        c.lineWidth = 1.6 * s * k;
        c.beginPath();
        CUR.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](geo.x + (px + (x - 4) * s) * k, geo.y + (py + (y - 2) * s) * k));
        c.closePath(); c.fill(); c.stroke();
        c.globalCompositeOperation = "source-over";
      }
    };
    const frameOf = (t) => Math.round(t * 60);
    const follow = () => {
      if (lined.requestVideoFrameCallback) {
        const f = (_, m) => { paint(frameOf(m.mediaTime)); lined.requestVideoFrameCallback(f); };
        lined.requestVideoFrameCallback(f);
      } else {
        const f = () => { if (!lined.paused || last < 0) paint(Math.floor(lined.currentTime * 60 + 0.01)); requestAnimationFrame(f); };
        requestAnimationFrame(f);
      }
    };
    const again = () => { measure(); if (last >= 0) paint(last); };
    const get = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      get.disconnect();
      fetch(lined.dataset.lines).then((r) => { if (!r.ok) throw 0; return r.json(); }).then((j) => {
        j.f.forEach(([s, len]) => { for (let i = 0; i < len; i++) at.push(s); });
        data = j;
        measure();
        if (lined.readyState > 1) paint(frameOf(lined.currentTime));
        follow();
        new ResizeObserver(again).observe(box);
        window.addEventListener("resize", again);
      }).catch(() => {
        cv.remove();
        lined.dataset.src = lined.dataset.lined;
        if (lined.getAttribute("src")) { lined.src = lined.dataset.lined; if (lined._seen) lined.play().catch(() => {}); }
      });
    }, { rootMargin: "100% 0px" });
    get.observe(box);
  }

  /* ---------- Magnetic effect on primary CTAs ---------- */
  if (!coarse && !prefersReduced) {
    const magnets = document.querySelectorAll("[data-magnet]");
    magnets.forEach((el) => {
      const strength = parseFloat(el.dataset.magnet || "0.2");
      let rect = null;
      let mx = 0;
      let my = 0;
      let queued = false;
      const paint = () => {
        queued = false;
        el.style.transform = `translate(${mx}px, ${my}px)`;
      };
      // Measured once per hover. Reading it on every move forced a synchronous
      // reflow in the middle of the frame, and read-back the element's own
      // translation, so the pull damped itself as it moved.
      el.addEventListener("mouseenter", () => {
        rect = el.getBoundingClientRect();
      });
      el.addEventListener("mousemove", (e) => {
        if (!rect) rect = el.getBoundingClientRect();
        mx = (e.clientX - (rect.left + rect.width / 2)) * strength;
        my = (e.clientY - (rect.top + rect.height / 2)) * strength;
        if (queued) return;
        queued = true;
        requestAnimationFrame(paint);
      });
      el.addEventListener("mouseleave", () => {
        rect = null;
        el.style.transform = "translate(0,0)";
      });
    });
  }

  /* Page-to-page transitions are native now (`@view-transition` in styles.css). */

  /* ---------- Copy-to-clipboard buttons ---------- */
  /* Only meaningful while the pointer is still on the button — otherwise the
     cursor has moved on and its label belongs to whatever it is over now. */
  const tellCursor = (btn, text) => {
    if (btn.dataset.cursorLabel && btn.matches(":hover")) {
      document.dispatchEvent(new CustomEvent("cursor-label", { detail: text }));
    }
  };

  /* A clear "copied" confirmation (Jay found the cursor's word swap too
     subtle, 16 Nov 2026): a small dark notice with a check rises from the
     bottom of the screen for about two seconds, like a macOS/iOS HUD, and the
     email itself gives a soft press. The notice is a live region, so screen
     readers announce it too. */
  let toast, toastTimer;
  const showToast = (text) => {
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      toast.innerHTML = '<span class="toast__tick" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M4 8.5l2.5 2.5L12 5.5"/></svg></span><span class="toast__text"></span>';
      document.body.appendChild(toast);
    }
    toast.querySelector(".toast__text").textContent = text;
    toast.classList.remove("is-on");
    void toast.offsetWidth;                       // restart the entrance if it's already showing
    toast.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-on"), 2200);
  };

  document.querySelectorAll("[data-copy]").forEach((btn) => {
    const original = btn.querySelector("[data-copy-label]")?.textContent ?? btn.textContent;
    /* In-app browsers (LinkedIn, Instagram) can block the Clipboard API. Fall
       back to the legacy copy command, and if that fails too, open a mail draft
       so the click never does nothing. */
    const legacyCopy = (text) => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      ta.remove();
      return ok;
    };
    btn.addEventListener("click", async () => {
      try {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
        } catch {
          if (!legacyCopy(btn.dataset.copy)) throw new Error("copy blocked");
        }
        btn.setAttribute("data-state", "copied");
        const label = btn.querySelector("[data-copy-label]");
        if (label) label.textContent = "Copied";
        tellCursor(btn, "Copied");
        showToast("Email copied");
        if (!prefersReduced) {
          btn.animate([{ transform: "scale(1)" }, { transform: "scale(0.97)" }, { transform: "scale(1)" }],
            { duration: 400, easing: "cubic-bezier(0, 0, 0.5, 1)" });
        }
        setTimeout(() => {
          btn.removeAttribute("data-state");
          if (label) label.textContent = original;
          tellCursor(btn, btn.dataset.cursorLabel);
        }, 2200);
      } catch {
        window.location.href = `mailto:${btn.dataset.copy}`;
      }
    });
  });

  /* ---------- Role swap (hero headline, typewriter) ---------- */
  const roleSwap = document.querySelector(".role-swap");
  if (roleSwap && !prefersReduced) {
    const roles = (roleSwap.dataset.roles || "").split("|").map((s) => s.trim()).filter(Boolean);
    const textEl = roleSwap.querySelector(".role-swap__text");
    if (roles.length > 1 && textEl) {
      const HOLD_MS = 1200;
      const TYPE_MS = 42;
      const DELETE_MS = 26;
      const RETYPE_MS = 500;
      let i = 0;

      // Reserve width for the widest role so the rest of the headline
      // doesn't follow the caret as the text types/erases. The probe is
      // appended inside the actual heading so it inherits the real
      // cascade (font-size clamp, letter-spacing, etc.) instead of
      // relying on a copied `font` shorthand, which Safari can return empty.
      const reserveWidth = () => {
        const probe = document.createElement("span");
        probe.className = textEl.className;
        probe.style.position = "absolute";
        probe.style.visibility = "hidden";
        probe.style.whiteSpace = "pre";
        roleSwap.parentElement.appendChild(probe);
        let widest = 0;
        roles.forEach((r) => {
          probe.textContent = r;
          widest = Math.max(widest, probe.offsetWidth);
        });
        probe.remove();
        roleSwap.style.minWidth = `${widest}px`;
      };
      reserveWidth();
      window.addEventListener("resize", reserveWidth);

      const type = (str, pos, done) => {
        textEl.textContent = str.slice(0, pos);
        if (pos < str.length) {
          setTimeout(() => type(str, pos + 1, done), TYPE_MS);
        } else {
          done();
        }
      };

      const erase = (str, pos, done) => {
        textEl.textContent = str.slice(0, pos);
        if (pos > 0) {
          setTimeout(() => erase(str, pos - 1, done), DELETE_MS);
        } else {
          done();
        }
      };

      // Out of sight it holds on the finished title, caret still, and carries on
      // when you scroll back (25 Dec 2026, lighter).
      let near = true, held = null;
      if ("IntersectionObserver" in window) new IntersectionObserver((es) => {
        near = es[es.length - 1].isIntersecting;
        roleSwap.classList.toggle("is-away", !near);
        if (near && held) { const go = held; held = null; go(); }
      }, { rootMargin: "120px 0px" }).observe(roleSwap);
      const advance = () => {
        if (!near) { held = advance; return; }
        setTimeout(() => {
          if (!near) { held = advance; return; }
          erase(roles[i], roles[i].length, () => {
            i = (i + 1) % roles.length;
            // Beat on the empty line before the next title starts typing.
            setTimeout(() => type(roles[i], 0, advance), RETYPE_MS);
          });
        }, HOLD_MS);
      };

      // under the intro, start once the page is in, so it begins on its first title
      if (document.documentElement.classList.contains("has-intro")) window.addEventListener("intro:done", advance, { once: true });
      else advance();
    }
  }

  /* ---------- Deferred-source modals (in-page, no new tab) ----------
     The heavy asset inside carries data-src and only loads on first open, so
     a page that merely links to a PDF or a poster doesn't pay for it upfront.
     Used by the resume PDF and the MEC ethnography poster. */
  const bindModal = (modalId, openSel, closeSel) => {
    const modal = document.getElementById(modalId);
    const openers = [...document.querySelectorAll(openSel)];
    if (!modal || !openers.length) return;
    const media = modal.querySelector("[data-src]");
    const scroller = modal.querySelector(".pdf-modal__scroll");
    let lastFocused = null, behind = [];

    /* The modal stays laid out but invisible and inert while closed (rather
       than display:none), so the PDF viewer or poster can render ahead of time
       and the open is a pure opacity/transform transition. `hidden` in the
       markup is only the no-JS fallback. */
    modal.hidden = false;
    modal.inert = true;

    /* Load the heavy asset before it's needed. Chrome's PDF viewer spinning up
       at click time was the visible stall, so the resume loads once the page
       is idle; anything marked otherwise warms up on hover or focus. */
    const load = () => {
      if (media && !media.src) media.src = media.dataset.src;
    };
    openers.forEach((o) => ["pointerenter", "pointerdown", "focus"].forEach((t) => o.addEventListener(t, load, { once: true })));

    const open = (from) => {
      load();
      lastFocused = from;
      modal.inert = false;
      behind = [...document.body.children].filter((el) => el !== modal && !el.inert && !el.contains(modal));
      behind.forEach((el) => { el.inert = true; });       // Tab stays in the window
      modal.classList.add("is-open");
      document.body.style.overflow = "hidden";
      document.documentElement.classList.add("has-modal");
      // The backdrop also carries closeSel but can't take focus; aim for the button.
      modal.querySelector(`button${closeSel}`)?.focus({ preventScroll: true });
    };
    const close = () => {
      modal.classList.remove("is-open");
      modal.inert = true;
      behind.forEach((el) => { el.inert = false; });
      behind = [];
      document.body.style.overflow = "";
      document.documentElement.classList.remove("has-modal");
      media?.classList.remove("is-zoomed");
      if (scroller) scroller.scrollTo(0, 0);
      lastFocused?.focus({ preventScroll: true });
    };

    /* Click-to-zoom and drag-to-pan. A dense poster or a resume fitted to a
       laptop viewport is hard to read, and browser zoom scales the whole page
       instead. Clicking toggles the image to its own pixel width inside the
       scroller, keeping the clicked point under the pointer; dragging moves the
       page around like a sheet on a desk. The zoom is an instant swap, not a
       width transition: animating the width of a ~2000px image relayouts every
       frame, which is what made it feel heavy. */
    if (scroller && media && media.tagName === "IMG") {
      let drag = null;
      let dragged = false;

      scroller.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "mouse" || e.button !== 0) return;
        drag = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
        dragged = false;
      });
      scroller.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!dragged && Math.hypot(dx, dy) < 4) return;
        if (!dragged) {
          dragged = true;
          scroller.setPointerCapture(e.pointerId);
          scroller.classList.add("is-dragging");
        }
        scroller.scrollLeft = drag.left - dx;
        scroller.scrollTop = drag.top - dy;
      });
      const endDrag = () => {
        drag = null;
        scroller.classList.remove("is-dragging");
      };
      scroller.addEventListener("pointerup", endDrag);
      scroller.addEventListener("pointercancel", endDrag);

      media.addEventListener("click", (e) => {
        // The click that ends a drag is a pan, not a zoom.
        if (dragged) { dragged = false; return; }
        const rect = media.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / rect.width;
        const fy = (e.clientY - rect.top) / rect.height;
        // Where the pointer sits within the scroller's visible area.
        const box = scroller.getBoundingClientRect();
        const px = e.clientX - box.left;
        const py = e.clientY - box.top;
        media.classList.toggle("is-zoomed");
        // One layout read after the swap; no transition, so these are final.
        scroller.scrollLeft = media.offsetLeft + fx * media.offsetWidth - px;
        scroller.scrollTop = media.offsetTop + fy * media.offsetHeight - py;
      });
    }

    openers.forEach((o) => o.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab still gets the file itself
      e.preventDefault();
      open(o);
    }));
    modal.querySelectorAll(closeSel).forEach((el) => el.addEventListener("click", close));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("is-open")) close();
    });
  };
  /* The résumé's window (24 Dec 2026, Jay: "just open a window that shows the
     resume and downloadable"). Every [data-pdf-open] link points at the PDF, so
     it still works without this; with it, the link opens the page as a picture
     with a Download button. Tap or click the page to zoom, drag to move it. */
  const pdfLink = document.querySelector("[data-pdf-open]");
  if (pdfLink) {
    const file = pdfLink.href, win = document.createElement("div");
    win.className = "pdf-modal";
    win.id = "pdf-modal";
    win.innerHTML = `<div class="pdf-modal__backdrop" data-pdf-close></div>
      <div class="pdf-modal__panel" role="dialog" aria-modal="true" aria-labelledby="pdf-modal-title">
        <div class="pdf-modal__bar"><h2 class="pdf-modal__title" id="pdf-modal-title">Resume<span class="pdf-modal__hint">Tap to zoom</span></h2>
          <a class="pdf-modal__get" href="${file}" download="Jay-Ho-Resume.pdf">Download <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7.5L8 11l3.5-3.5M3 13.5h10"/></svg></a>
          <button type="button" class="pdf-modal__close" data-pdf-close aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg></button></div>
        <div class="pdf-modal__scroll pdf-modal__scroll--page"><img class="pdf-modal__img pdf-modal__page" draggable="false" width="1970" height="2550"
          data-src="${file.replace("resume.pdf", "resume-page.webp")}"
          alt="Jay Ho's resume: a BA in Interactive Arts and Technology at Simon Fraser University, projects Costco CarePath and MEC Connect, experience at World Duty Free Group and Extreme Air Park, and design, operations and language skills. Download it for a version with selectable text."></div>
      </div>`;
    document.body.append(win);
  }
  bindModal("pdf-modal", "[data-pdf-open]", "[data-pdf-close]");
  bindModal("poster-modal", "[data-poster-open]", "[data-poster-close]");

  /* ---------- Enlarge an image (mobile audit, 10 Nov 2026) ----------
     Research visuals and before/after screens shrank to a fifth of their size
     on phones. Any img[data-zoom] gets a small enlarge button in its corner;
     the button or the image opens it full screen. On wide screens it fits the
     window; on narrow ones it shows at a readable width you can pan, and
     pinch-zoom still works. Escape, the close button or the backdrop close it. */
  // Every content picture can be enlarged (Jay, 17 Nov 2026), not only the
  // ones marked by hand: case-study frames and figures, side project figures.
  // Cards, logos and portraits stay as they are (they're links or tiny).
  document.querySelectorAll("main .cs-frame > img, main .cs-figure img, main .cs-image img, main .cs-poster img, main .side-fig img, main .side__shot img")
    .forEach((img) => {
      if (img.closest("a, .cs-swipe, .persona") || img.hasAttribute("data-zoom")) return;
      img.setAttribute("data-zoom", "");
      if (!img.hasAttribute("data-cursor-label")) img.setAttribute("data-cursor-label", "Enlarge");
    });
  const zoomImgs = [...document.querySelectorAll("img[data-zoom]")];
  if (zoomImgs.length) {
    const box = document.createElement("div");
    box.className = "zoom";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Enlarged image");
    box.inert = true;
    box.innerHTML = '<button type="button" class="zoom__close" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/></svg></button><div class="zoom__scroll"><img class="zoom__img" alt=""></div>';
    document.body.appendChild(box);
    const big = box.querySelector(".zoom__img"), scroller = box.querySelector(".zoom__scroll");
    const closeBtn = box.querySelector(".zoom__close");
    /* Zoom inside the viewer (Jay, 17 Nov 2026): click or tap the picture to
       zoom in at that point (again to fit), pinch on a trackpad or phone,
       Ctrl + scroll, the - % + bar, or the + - 0 keys; drag to pan when
       zoomed. Width changes are instant, as in the résumé viewer, because
       animating a large image's width relayouts every frame. */
    const bar = document.createElement("div");
    bar.className = "zoom__bar";
    bar.innerHTML = '<button type="button" data-z="out" aria-label="Zoom out"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9"/></svg></button><button type="button" data-z="fit" class="zoom__pct" aria-label="Fit to screen">100%</button><button type="button" data-z="in" aria-label="Zoom in"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h9M8 3.5v9"/></svg></button>';
    box.appendChild(bar);
    const [outBtn, pctBtn, inBtn] = bar.querySelectorAll("button");
    const STEP = 1.5;
    let back = null, base = 0, z = 1, ZMAX = 4, ZMIN = 1, strip = false;
    const apply = () => {
      big.style.width = `${base * z}px`;
      pctBtn.textContent = `${Math.round(z * 100)}%`;
      box.classList.toggle("is-zoomed", z > 1.01);
      outBtn.disabled = z <= ZMIN + 0.001;
      inBtn.disabled = z >= ZMAX - 0.001;
    };
    // Zoom to nz keeping the point (cx, cy) on screen where it was.
    const zoomTo = (nz, cx, cy) => {
      nz = Math.min(ZMAX, Math.max(ZMIN, nz));
      const sr = scroller.getBoundingClientRect();
      if (cx == null) { cx = sr.left + sr.width / 2; cy = sr.top + sr.height / 2; }
      const ir = big.getBoundingClientRect();
      const fx = Math.min(1, Math.max(0, (cx - ir.left) / ir.width));
      const fy = Math.min(1, Math.max(0, (cy - ir.top) / ir.height));
      z = nz;
      apply();
      scroller.scrollLeft = big.offsetLeft + fx * big.offsetWidth - (cx - sr.left);
      scroller.scrollTop = big.offsetTop + fy * big.offsetHeight - (cy - sr.top);
    };
    const size = () => {
      const nat = big.naturalWidth || 1200;
      const vw = window.innerWidth;
      // Retina exports (3000px and up) are shown at half their pixels.
      const css = nat > 2400 ? nat / 2 : nat;
      // Under 1000px wide it opens fitted, the whole picture on screen
      // (4 Dec 2026, Jay: on a phone it opened zoomed in, up to 1400px wide,
      // with no way below 100%); zooming in still reaches the old size.
      ZMIN = 1;
      if (vw >= 1000) { base = Math.min(css, vw - 96); ZMAX = 4; }
      else {
        const ratio = (big.naturalHeight || nat) / nat;
        const roomH = window.innerHeight - 152;            // the close button above, the zoom bar below
        base = Math.max(120, Math.min(css, vw - 32, roomH / ratio));
        ZMAX = Math.max(4, Math.min(css, 1400) / base);
        // A row of phone screens (the strips you swipe on the page) fitted to
        // the width came out smaller than on the page (108px tall, from 300).
        // It opens nearly as tall as the screen and swipes sideways; that is
        // its 100%, and - goes down to the whole row (24 Dec 2026).
        const tall = (roomH * 0.86) / ratio;
        if (strip && tall > base * 1.15) { ZMIN = base / tall; base = tall; ZMAX = 2.5; }
      }
      z = Math.min(z, ZMAX);
      apply();
    };
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      zoomTo(b.dataset.z === "in" ? z * STEP : b.dataset.z === "out" ? z / STEP : 1);
    });
    // Mouse: drag to pan; a click without a drag toggles zoom at the pointer.
    let drag = null, dragged = false;
    scroller.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || e.target !== big) return;
      drag = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
      dragged = false;
    });
    scroller.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) { dragged = true; scroller.setPointerCapture(e.pointerId); scroller.classList.add("is-dragging"); }
      scroller.scrollLeft = drag.left - dx;
      scroller.scrollTop = drag.top - dy;
    });
    const endDrag = () => { drag = null; scroller.classList.remove("is-dragging"); };
    scroller.addEventListener("pointerup", endDrag);
    scroller.addEventListener("pointercancel", endDrag);
    big.addEventListener("click", (e) => {
      if (dragged) return;
      zoomTo(z > 1.01 ? 1 : 2.5, e.clientX, e.clientY);
    });
    // Trackpad pinch (Chrome, Firefox: ctrl + wheel) and Ctrl + scroll.
    scroller.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(z * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
    }, { passive: false });
    // Trackpad pinch in Safari.
    let gz = 1;
    box.addEventListener("gesturestart", (e) => { e.preventDefault(); gz = z; });
    box.addEventListener("gesturechange", (e) => { e.preventDefault(); zoomTo(gz * e.scale, e.clientX, e.clientY); });
    // Two-finger pinch on touch screens; one finger still scrolls natively.
    let pinch = null;
    const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) });
    scroller.addEventListener("touchstart", (e) => { if (e.touches.length === 2) pinch = { z, d: mid(e.touches).d }; }, { passive: true });
    scroller.addEventListener("touchmove", (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const m = mid(e.touches);
      zoomTo(pinch.z * m.d / pinch.d, m.x, m.y);
    }, { passive: false });
    scroller.addEventListener("touchend", (e) => { if (e.touches.length < 2) pinch = null; });
    document.addEventListener("keydown", (e) => {
      if (!box.classList.contains("is-open") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "+" || e.key === "=") zoomTo(z * STEP);
      else if (e.key === "-" || e.key === "_") zoomTo(z / STEP);
      else if (e.key === "0") zoomTo(1);
    });
    const open = (img) => {
      back = document.activeElement;
      z = 1;
      big.src = img.currentSrc || img.src;
      big.alt = img.alt;
      strip = Boolean(img.closest(".cs-swipe, .side-swipe"));
      // transparent pictures marked data-zoom-bare (MEC's screen strip) show
      // straight on the dark backdrop, without the usual white backing
      big.classList.toggle("zoom__img--bare", img.hasAttribute("data-zoom-bare"));
      if (big.complete) size(); else big.onload = size;
      box.inert = false;
      box.classList.add("is-open");
      document.body.style.overflow = "hidden";
      document.documentElement.classList.add("has-modal");
      scroller.scrollTo(0, 0);
      closeBtn.focus({ preventScroll: true });
    };
    const close = () => {
      if (!box.classList.contains("is-open")) return;
      box.classList.remove("is-open");
      box.inert = true;
      document.body.style.overflow = "";
      document.documentElement.classList.remove("has-modal");
      back?.focus({ preventScroll: true });
    };
    zoomImgs.forEach((img) => {
      const host = img.closest(".cs-frame, .cs-swipe, figure") || img.parentElement;
      host.classList.add("has-zoom");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "zoom-btn";
      btn.setAttribute("aria-label", `Enlarge image${img.alt ? `: ${img.alt.split(/[.:]/)[0]}` : ""}`);
      btn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg>';
      btn.addEventListener("click", () => open(img));
      host.appendChild(btn);
      img.addEventListener("click", () => open(img));
    });
    closeBtn.addEventListener("click", close);
    // The click that ends a drag over the backdrop is a pan, not a close.
    box.addEventListener("click", (e) => { if (dragged) { dragged = false; return; } if (e.target === box || e.target === scroller) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    window.addEventListener("resize", () => { if (box.classList.contains("is-open")) size(); });
  }

  /* ---------- Case-study section rail (sub-navigation) ----------
     Wide screens: fixed vertical rail. Narrow: sticky chip bar.
     Active item is derived from scroll position, not click state, so it
     stays honest whether the user scrolls, jumps, or lands on a #hash. */
  const toc = document.querySelector(".cs-toc");
  if (toc) {
    const list = toc.querySelector(".cs-toc__list");
    const items = Array.from(toc.querySelectorAll(".cs-toc__link"))
      .map((link) => {
        const id = (link.getAttribute("href") || "").slice(1);
        return { link, target: id ? document.getElementById(id) : null };
      })
      .filter((it) => it.target);

    if (items.length) {
      const wide = window.matchMedia("(min-width: 768px)");
      const root = document.documentElement;

      // Native smooth anchor scrolling — paired with scroll-margin-top in CSS.
      if (!prefersReduced) root.style.scrollBehavior = "smooth";

      /* Measure the sticky chrome so scroll-margin-top and the sticky
         offset track the real nav height instead of a guessed constant. */
      const measure = () => {
        const navH = document.querySelector(".nav")?.offsetHeight;
        if (navH) root.style.setProperty("--nav-h", `${Math.round(navH)}px`);
        if (!wide.matches) {
          root.style.setProperty("--toc-bar-h", `${Math.round(toc.offsetHeight)}px`);
        }
      };

      const centerChip = (link) => {
        if (!list || wide.matches) return;
        const left = link.offsetLeft - (list.clientWidth - link.offsetWidth) / 2;
        list.scrollTo({ left, behavior: prefersReduced ? "auto" : "smooth" });
      };

      let active = -1;
      const setActive = (idx) => {
        if (idx === active || idx < 0) return;
        active = idx;
        items.forEach((it, i) => {
          const on = i === idx;
          it.link.classList.toggle("is-active", on);
          if (on) it.link.setAttribute("aria-current", "true");
          else it.link.removeAttribute("aria-current");
        });
        centerChip(items[idx].link);
      };

      let jumpTo = -1, jumpTimer = 0;
      const update = () => {
        const y = window.scrollY;
        // The "reading line" sits about a third of the way down the viewport.
        const line = y + window.innerHeight * 0.32;
        let idx = 0;
        for (let i = 0; i < items.length; i++) {
          if (items[i].target.getBoundingClientRect().top + y <= line) idx = i;
        }
        // Bottom of the document always resolves to the final section.
        if (y + window.innerHeight >= root.scrollHeight - 4) idx = items.length - 1;
        setActive(jumpTo >= 0 ? jumpTo : idx);

        // The rail starts hidden (class set in the HTML, so it never flashes on
        // load) and fades in once the first section reaches the reading line.
        if (wide.matches) {
          const firstTop = items[0].target.getBoundingClientRect().top + y;
          toc.classList.toggle("is-hidden", firstTop > line);
        } else {
          toc.classList.remove("is-hidden");
        }
      };

      let ticking = false;
      const onScroll = () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          update();
        });
      };

      // Clicking sets the state immediately; the scroll pass confirms it.
      // The jump replaces the URL hash instead of adding a history entry, so
      // Back leaves the case study rather than stepping through sections.
      // While a clicked jump is scrolling, the highlight stays on the clicked
      // section instead of ticking through every section it passes.
      const release = () => { jumpTo = -1; update(); };
      window.addEventListener("scrollend", release);
      items.forEach((it, i) => {
        it.link.addEventListener("click", (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          jumpTo = i;
          clearTimeout(jumpTimer);
          jumpTimer = setTimeout(release, 1500);
          setActive(i);
          it.target.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
          history.replaceState(history.state, "", it.link.getAttribute("href"));
        });
      });

      const refresh = () => {
        measure();
        active = -1;
        update();
      };

      measure();
      update();
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", refresh, { passive: true });
      if (typeof wide.addEventListener === "function") {
        wide.addEventListener("change", refresh);
      }
      window.addEventListener("load", refresh);
    }
  }

  /* ---------- Local time stamp (hero ticker) ---------- */
  const clockEl = document.querySelector("[data-clock]");
  if (clockEl) {
    const tz = clockEl.dataset.clock || undefined;
    const update = () => {
      const now = new Date();
      const fmt = new Intl.DateTimeFormat("en-US", {
        hour: "numeric", minute: "2-digit", hour12: false,
        timeZone: tz,
      });
      clockEl.textContent = fmt.format(now);
    };
    update();
    setInterval(update, 15000);
  }
})();

/* ---------- Case-study diagrams and showcase grids: play when (nearly) fully in view ----------
   (18 Nov 2026, Jay: "only start the animation when the whole of the grey
   card is visible on their screen". Earlier the same day they played on
   entry, then scrubbed with the scroll: .verbose-backup/main-before-whole-card.js.)
   Each diagram's grey card (.cs-diagram__vp) and each MEC Solution tile's
   picture (.cs-frame) waits until it is entirely on screen, then plays its
   timed entrance once. Reduced motion: everything shows finished and still. */
(() => {
  const figs = [...document.querySelectorAll(".cs-diagram")];
  // Showcase grids on all three case studies share one entrance: each item
  // rises in once its picture (the trigger) is fully on screen; a picture
  // in a frame settles from 1.07x; its text follows. [items, trigger].
  const SHOWCASE = [
    [".cs-features > li", ".cs-frame"],                       // MEC Solution
    [".cs-rows > .cs-row", null],                             // CarePath Highlights
    [".cs-insights--changes > .cs-insight", ".cs-pair"],      // CarePath before/after
    [".cs-posters > .cs-poster", "img"],                      // DDA posters
    [".cs-compare > .cs-figure", "img"],                      // DDA functional vs expressive
    [".cs-interactions > .cs-poster", ".cs-frame"],           // DDA interaction clips
    // Story units (1 Dec 2026): the text block and the tile rise on their own,
    // so a heading never waits, hidden, for a picture still below the fold.
    [".cs-story__text", null],
    [".cs-tile", null],
  ];
  const items = [];
  SHOWCASE.forEach(([sel, trig]) => document.querySelectorAll(sel).forEach((el) => items.push([el, (trig && el.querySelector(trig)) || el])));
  if (!figs.length && !items.length) return;
  const W = 880, H = 495, MIN = 0.62, MAX = 1.1;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const fit = (fig) => {
    const vp = fig.querySelector(".cs-diagram__vp");
    const sizer = fig.querySelector(".cs-diagram__sizer");
    const dg = fig.querySelector(".dg");
    // Phones get their own stacked layout at full size instead of a shrunken
    // or sideways-scrolling stage ("Diagrams on phones" in styles.css).
    const narrow = vp.clientWidth < 600;
    if (fig.classList.contains("dg-narrow") !== narrow) {
      fig.classList.toggle("dg-narrow", narrow);
      if (fig._ready) drawLinks(dg);
    }
    if (narrow) {
      dg.style.removeProperty("--dg-s");
      sizer.style.width = sizer.style.height = "";
      fig.classList.remove("is-scroll");
      return;
    }
    const s = Math.min(MAX, Math.max(MIN, vp.clientWidth / W));
    dg.style.setProperty("--dg-s", s.toFixed(4));
    sizer.style.width = `${W * s}px`;
    sizer.style.height = `${H * s}px`;
    fig.classList.toggle("is-scroll", W * s > vp.clientWidth + 1);
  };

  // Staggers: data-stagger="start,step" gives each child its own delay;
  // data-kids adds the motion class to children that don't carry one.
  document.querySelectorAll(".dg [data-stagger]").forEach((el) => {
    const [start, step] = el.dataset.stagger.split(",").map(Number);
    [...el.children].forEach((c, i) => {
      if (c.tagName === "EM") { c.style.setProperty("--d", `${(start + 5 * step + 0.1).toFixed(2)}s`); return; }
      if (el.dataset.kids) c.classList.add(el.dataset.kids);
      c.style.setProperty("--d", `${(start + i * step).toFixed(2)}s`);
    });
  });

  // Connector lines from each workshop quote to the feature it became,
  // measured in the stage's own (unscaled) coordinates.
  const drawLinks = (dg) => {
    const svg = dg.querySelector("svg.links");
    if (!svg) return;
    const map = svg.parentElement;
    const NS = "http://www.w3.org/2000/svg";
    svg.innerHTML = "";
    svg.setAttribute("viewBox", `0 0 ${map.offsetWidth} ${map.offsetHeight}`);
    ["1", "2", "3"].forEach((k, i) => {
      const a = dg.querySelector(`.quote[data-k="${k}"]`), b = dg.querySelector(`.feat[data-k="${k}"]`);
      if (!a || !b) return;
      const x1 = a.offsetLeft + a.offsetWidth, y1 = a.offsetTop + a.offsetHeight / 2;
      const x2 = b.offsetLeft, y2 = b.offsetTop + b.offsetHeight / 2, mx = (x1 + x2) / 2;
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`);
      p.setAttribute("fill", "none"); p.setAttribute("stroke", "#2f6b45"); p.setAttribute("stroke-width", "1.6");
      p.setAttribute("stroke-linecap", "round"); p.setAttribute("pathLength", "1"); p.setAttribute("class", "draw");
      p.setAttribute("style", `--d:${(0.85 + i * 0.15).toFixed(2)}s;--t:.7s`);
      svg.appendChild(p);
      [[x1, y1, 0.8], [x2, y2, 1.5]].forEach(([x, y, d]) => {
        const c = document.createElementNS(NS, "circle");
        c.setAttribute("cx", x); c.setAttribute("cy", y); c.setAttribute("r", 3.5); c.setAttribute("fill", "#2f6b45");
        c.setAttribute("class", "p"); c.setAttribute("style", `--d:${(d + i * 0.15).toFixed(2)}s`);
        svg.appendChild(c);
      });
    });
  };

  // Chart pills hug their contents: 12px, red dot, 7px, words, 14px,
  // centred on the x given in data-pill.
  const fitPills = (dg) => dg.querySelectorAll("[data-pill]").forEach((p) => {
    const rect = p.querySelector("rect"), dot = p.querySelector("circle"), text = p.querySelector("text");
    const total = text.getBBox().width + 40, x = +p.dataset.pill - total / 2;
    rect.setAttribute("x", x); rect.setAttribute("width", total);
    dot.setAttribute("cx", x + 15.5); text.setAttribute("x", x + 26);
  });

  // "Nearly the whole card on screen" (26 Nov 2026, Jay: "a tad before"):
  // it plays once all but its last quarter is showing, at most 160px still
  // hidden (a card taller than the window counts as the window's height).
  // Before, it waited for the whole card: main-before-earlier-play.js. The
  // observer can't measure this reliably, so: check on scroll instead.
  const pending = new Set();
  const inView = (el) => {
    const r = el.getBoundingClientRect(), vh = innerHeight;
    const full = Math.min(r.height, vh), shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    // Story units' text and tiles go sooner, a third in (1 Dec 2026), so a
    // tall tile never leaves an empty gap while you scroll up to it.
    if (el._frac) return r.height > 0 && shown >= full * el._frac;
    return r.height > 0 && shown >= full - Math.min(0.25 * full, 160) - 2;
  };
  let queued = false;
  const check = () => {
    queued = false;
    pending.forEach((el) => { if (inView(el)) { el._play(); pending.delete(el); } });
    if (!pending.size) { removeEventListener("scroll", onScroll); removeEventListener("resize", onScroll); }
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  const watch = (el) => {
    if (!pending.size) { addEventListener("scroll", onScroll, { passive: true }); addEventListener("resize", onScroll); }
    pending.add(el);
    onScroll();
  };

  figs.forEach(fit);
  if (figs.length) {
    const ro = new ResizeObserver((entries) => entries.forEach((e) => fit(e.target.closest(".cs-diagram"))));
    figs.forEach((f) => ro.observe(f.querySelector(".cs-diagram__vp")));
  }

  // Arm the showcase items: hide instantly (no fade-out), give items that
  // share a row a 0.15s beat each (--i), mark pictures and text, and play
  // each item once its trigger is wholly on screen.
  if (!reduce && items.length) {
    const rows = new Map();
    items.forEach(([el]) => {
      const key = el.parentElement;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push(el);
    });
    rows.forEach((list) => {
      let rowTop = null, n = 0;
      list.forEach((el) => {
        const t = el.offsetTop;
        if (rowTop === null || Math.abs(t - rowTop) > 4) { rowTop = t; n = 0; }
        el.style.setProperty("--i", n++);
      });
    });
    items.forEach(([el, trigger]) => {
      el.classList.add("mo", "mo-off");
      el.querySelectorAll(".cs-frame > img, :scope.cs-tile > img, :scope.cs-tile > figure > img").forEach((m) => m.classList.add("mo-zoom"));
      // The second unit of a side-by-side pair trails the first by a beat.
      const st = el.closest(".cs-story-pair > .cs-story");
      if (st && st.previousElementSibling) el.style.setProperty("--i", 1);
      const texts = el.matches(".cs-row")
        ? el.querySelectorAll(".cs-row__text > *")
        : el.querySelectorAll(":scope > h3, :scope > p, :scope > figcaption > *, :scope > figcaption:not(:has(*))");
      texts.forEach((t) => t.classList.add("mo-t", ...(t.classList.contains("cs-why") ? ["mo-t2"] : [])));
      trigger._play = () => el.classList.add("is-in");
      if (el.matches(".cs-story__text, .cs-tile")) trigger._frac = 0.33;
    });
    void document.body.offsetWidth;
    items.forEach(([el, trigger]) => { el.classList.remove("mo-off"); watch(trigger); });
  }

  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    figs.forEach((f) => {
      const dg = f.querySelector(".dg"), vp = f.querySelector(".cs-diagram__vp");
      drawLinks(dg);
      fitPills(dg);
      f._ready = true;
      if (reduce) { dg.classList.add("is-in"); return; }
      vp._play = () => { dg.classList.add("is-in"); f.classList.add("is-played"); };
      setTimeout(() => watch(vp), 60);
      // Replay (4 Dec 2026, Jay: "a replay button in every animated graph"):
      // .dg-reset turns every transition and animation off, so taking .is-in
      // away snaps the diagram back to its first frame; a frame later the
      // transitions come back on and .is-in plays the entrance again.
      // CarePath's timelines (data-anim) reset and replay with the class.
      const btn = f.querySelector(".cs-diagram__replay");
      if (btn) {
        btn.hidden = false;
        btn.addEventListener("click", () => {
          btn.classList.remove("is-spin"); void btn.offsetWidth; btn.classList.add("is-spin");
          dg.classList.add("dg-reset");
          dg.classList.remove("is-in");
          void dg.offsetWidth;
          requestAnimationFrame(() => requestAnimationFrame(() => {
            dg.classList.remove("dg-reset");
            void dg.offsetWidth;
            dg.classList.add("is-in");
            f.classList.add("is-played");
          }));
        });
      }
    });
  });
})();

/* ---------- Side projects: film strips (24 Nov 2026, Jay) ----------
   makeReel() runs each category's strip. It sizes and dims every card by its
   distance from the middle, and adds what native sideways scrolling lacks:
   mouse drag that keeps its momentum (a critically damped spring starting at
   the release speed, landing on the card the throw would reach), dots, and
   arrows. It loops endlessly (copies of the set either side). Clicking a
   neighbour brings it to the middle; the middle one opens.
   Touch and trackpad use the browser's own scrolling and snapping. Reduced
   motion jumps instead of gliding. It opens on the first project. Styles: "Side projects as film strips". */
(() => {
  const reels = [...document.querySelectorAll(".reel")];
  if (!reels.length) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const makeReel = (reel) => {
    const strip = reel.querySelector(".reel__strip");
    const real = [...strip.children];
    const n = real.length;
    // Endless loop (26 Nov 2026, Jay): a full copy of the set on each side,
    // hidden from screen readers and the tab order. Whenever the view drifts
    // more than half a set from the real cards it jumps by exactly one set,
    // which lands on an identical picture, so the jump can't be seen.
    const copies = () => real.map((li) => {
      const c = li.cloneNode(true);
      c.setAttribute("aria-hidden", "true");
      c.querySelectorAll("a, button").forEach((el) => el.setAttribute("tabindex", "-1"));
      return c;
    });
    strip.prepend(...copies());
    strip.append(...copies());
    const items = [...strip.children];
    const links = items.map((li) => li.querySelector("a"));
    // the lamp reveal staggers outward from the first card, copies included
    items.forEach((li, i) => (li.style.transitionDelay = `${Math.min(3, Math.abs(i - n)) * 0.15}s`));
    const nav = document.createElement("div");
    nav.className = "reel__nav";
    nav.innerHTML = `<button type="button" class="reel__arrow" aria-label="Previous project">&larr;</button>${real.map((li) =>
      `<button type="button" class="reel__dot" aria-label="Show ${li.querySelector(".proj__title").textContent}"></button>`).join("")}<button type="button" class="reel__arrow" aria-label="Next project">&rarr;</button>`;
    reel.appendChild(nav);
    const dots = [...nav.querySelectorAll(".reel__dot")];
    const [prev, next] = nav.querySelectorAll(".reel__arrow");
    let cur = -1, raf = 0, queued = false;

    const spot = (i) => items[i].offsetLeft + items[i].offsetWidth / 2 - strip.clientWidth / 2;
    /* Turning a phone changes every card's width while the strip still holds
       its old scroll position (an iPhone can even write the old one back a
       moment later), so it drifted to another project or sat half off the
       screen. The project in the middle is remembered and put back in the
       middle for 0.7s after the width changes; touching the strip lets go. */
    let W = strip.clientWidth, keep = -1, aim = -1, holds = [];
    const letGo = () => { keep = -1; holds.forEach(clearTimeout); holds = []; };
    const centre = () => { if (keep >= 0 && Math.abs(strip.scrollLeft - spot(keep)) > 1) strip.scrollLeft = spot(keep); };
    const resized = () => {
      if (strip.clientWidth === W || !strip.clientWidth) return;
      W = strip.clientWidth;
      if (keep < 0) { const c = raf ? aim : cur < 0 ? n : cur; keep = n + (((c % n) + n) % n); }
      if (raf) { stop(); strip.style.scrollSnapType = ""; strip.classList.remove("is-moving"); }
      touching = down = false;
      const k = keep;
      letGo();
      keep = k;
      centre();
      ask();
      holds = [60, 160, 320, 500].map((ms) => setTimeout(() => { centre(); ask(); }, ms));
      holds.push(setTimeout(() => { centre(); letGo(); ask(); }, 700));
    };
    const paint = () => {
      queued = false;
      resized();
      centre();
      const mid = strip.scrollLeft + strip.clientWidth / 2;
      let best = 0, near = Infinity;
      items.forEach((li, i) => {
        const d = Math.abs(li.offsetLeft + li.offsetWidth / 2 - mid) / li.offsetWidth, f = Math.min(1, d);
        links[i].style.setProperty("--s", (1 - 0.18 * f).toFixed(3));
        links[i].style.setProperty("--o", (1 - 0.6 * f).toFixed(3));
        links[i].style.setProperty("--c", clamp(1 - 2.4 * f, 0, 1).toFixed(3));
        if (d < near) { near = d; best = i; }
      });
      if (best === cur) return;
      cur = best;
      dots.forEach((b, i) => (i === cur % n ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
    };
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };

    // How far to jump to stay within half a set of the real cards (0 if no need).
    const shiftFor = (x) => {
      const w = items[n].offsetLeft - items[0].offsetLeft, c = (spot(n) + spot(2 * n - 1)) / 2;
      return x < c - w / 2 ? w : x > c + w / 2 ? -w : 0;
    };
    let down = false, touching = false, idle = 0;
    const settle = () => {
      clearTimeout(idle);
      if (raf || down || touching || keep >= 0) return;
      const s = shiftFor(strip.scrollLeft);
      if (s) strip.scrollLeft += s;
    };
    const later = () => { clearTimeout(idle); idle = setTimeout(settle, 140); };

    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const rest = () => { stop(); strip.classList.remove("is-moving"); };
    const glide = (i, v = 0) => {
      letGo();
      aim = clamp(i, 0, items.length - 1);
      let to = spot(aim);
      stop();
      if (reduce) { strip.scrollLeft = to; rest(); settle(); return; }
      strip.classList.add("is-moving");
      strip.style.scrollSnapType = "none";
      let x = strip.scrollLeft, last = 0;
      const step = (now) => {
        const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60);
        last = now;
        for (let k = 0; k < 4; k++) { const h = dt / 4; v += (-110 * (x - to) - 21 * v) * h; x += v * h; }
        const s = shiftFor(x);
        if (s) { x += s; to += s; }
        strip.scrollLeft = x;
        if (Math.abs(x - to) < 0.5 && Math.abs(v) < 8) { strip.scrollLeft = to; strip.style.scrollSnapType = ""; rest(); return; }
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const halt = () => { if (raf) { strip.style.scrollSnapType = ""; rest(); } };

    strip.addEventListener("scroll", () => { ask(); later(); }, { passive: true });
    strip.addEventListener("scrollend", settle);
    strip.addEventListener("wheel", () => { letGo(); halt(); }, { passive: true });
    strip.addEventListener("touchstart", () => { touching = true; letGo(); halt(); }, { passive: true });
    const lift = () => { touching = false; later(); };
    strip.addEventListener("touchend", lift, { passive: true });
    strip.addEventListener("touchcancel", lift, { passive: true });
    new ResizeObserver(resized).observe(strip);

    // dots take the shorter way round to their project
    dots.forEach((b, i) => b.addEventListener("click", () => {
      let d = (((i - cur) % n) + n) % n;
      if (d > n / 2) d -= n;
      glide(cur + d);
    }));
    prev.addEventListener("click", () => glide(cur - 1));
    next.addEventListener("click", () => glide(cur + 1));

    let moved = false, x0 = 0, left0 = 0, lx = 0, lt = 0, v = 0;
    strip.addEventListener("pointerdown", (e) => {
      moved = false;
      if (e.pointerType !== "mouse" || e.button) return;
      letGo();
      stop();
      down = true; x0 = lx = e.clientX; left0 = strip.scrollLeft; lt = e.timeStamp; v = 0;
    });
    addEventListener("pointermove", (e) => {
      if (!down) return;
      if (!moved && Math.abs(e.clientX - x0) > 5) { moved = true; strip.classList.add("is-moving"); strip.style.scrollSnapType = "none"; }
      if (!moved) return;
      const s = shiftFor(left0 - (e.clientX - x0));
      left0 += s;
      strip.scrollLeft = left0 - (e.clientX - x0);
      const dt = Math.max(1, e.timeStamp - lt) / 1000;
      v = 0.7 * v + 0.3 * ((lx - e.clientX) / dt);
      lx = e.clientX; lt = e.timeStamp;
    });
    const up = (e) => {
      if (!down) return;
      down = false;
      if (!moved) { if (Math.abs(strip.scrollLeft - spot(cur)) > 1) glide(cur); return; }
      if (e.timeStamp - lt > 90) v = 0;                       // held still before letting go
      const land = strip.scrollLeft + v * 0.22;
      let best = 0;
      items.forEach((_, i) => { if (Math.abs(spot(i) - land) < Math.abs(spot(best) - land)) best = i; });
      glide(best, clamp(v, -4000, 4000));
    };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    links.forEach((a, i) => {
      a.addEventListener("click", (e) => {
        if (moved && e.detail) { e.preventDefault(); return; }
        if (i !== cur && e.detail && !e.metaKey && !e.ctrlKey) { e.preventDefault(); glide(i); }
      });
      a.addEventListener("focus", () => { if (a.matches(":focus-visible")) glide(i); });
      a.addEventListener("dragstart", (e) => e.preventDefault());
    });

    reel.classList.add("is-ready");
    strip.scrollLeft = spot(n);   // opens on the first project (the real one, after the copies)
    paint();
  };
  reels.forEach(makeReel);
})();

/* ---------- Peel corner: removed 13 Dec 2026 ----------
   Switched off on 3 Dec 2026 (no page has data-peel any more), its 650 lines
   were still parsed on every page. The whole script is kept in
   .verbose-backup/main-with-peel.js. */

/* ---------- Magnetic sections (26 Nov 2026, Jay) ----------
   When you stop scrolling near a marked block, the page glides it to the
   middle of the screen (the part under the nav). Home: the lead project,
   then the row of the other two ([data-snap-rows]: its children, grouped by
   row, so on phones, where they stack, each is its own stop); Side
   projects: the film strip had one too ([data-snap]), until 26 Dec 2026 (Jay). Done here rather than with CSS
   scroll snapping, which can hold you short of the footer and fights the
   Work link's own glide: this only pulls when you've stopped within reach
   (a quarter of the screen) after scrolling yourself, never at the very
   top or bottom, and lets go the moment you scroll again. Reduced motion:
   off. */
(() => {
  const rowsHosts = [...document.querySelectorAll("[data-snap-rows]")];
  const singles = [...document.querySelectorAll("[data-snap]")];
  // Off on phones and touch screens (3 Dec 2026, Jay: "turn off auto
  // snapping for mobile"): a swipe goes where you sent it.
  if ((!rowsHosts.length && !singles.length) || matchMedia("(prefers-reduced-motion: reduce)").matches
    || matchMedia("(max-width: 720px), (hover: none) and (pointer: coarse)").matches) return;
  const nav = document.querySelector(".nav");
  const root = document.documentElement;

  // Each stop: a top and bottom on the page.
  const stops = () => {
    const y = scrollY, out = [];
    rowsHosts.forEach((host) => {
      const rows = new Map();
      [...host.children].forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.height) return;
        const key = Math.round(r.top);
        const row = rows.get(key) || { top: Infinity, bottom: -Infinity };
        row.top = Math.min(row.top, r.top + y); row.bottom = Math.max(row.bottom, r.bottom + y);
        rows.set(key, row);
      });
      out.push(...rows.values());
    });
    singles.forEach((el) => { const r = el.getBoundingClientRect(); if (r.height) out.push({ top: r.top + y, bottom: r.bottom + y }); });
    return out;
  };

  let user = false, touching = false, gliding = 0, idle = 0;
  const stop = () => { cancelAnimationFrame(gliding); gliding = 0; };
  const input = () => { user = true; stop(); };
  addEventListener("wheel", input, { passive: true });
  addEventListener("touchstart", () => { touching = true; input(); }, { passive: true });
  addEventListener("touchend", () => { touching = false; later(); }, { passive: true });
  addEventListener("touchcancel", () => { touching = false; later(); }, { passive: true });
  addEventListener("keydown", (e) => { if ([" ", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(e.key)) input(); });
  addEventListener("pointerdown", (e) => { if (e.target === root || e.clientX >= root.clientWidth) input(); });   // the scrollbar

  const settle = () => {
    clearTimeout(idle);
    if (!user || touching || gliding || root.classList.contains("has-modal") || document.querySelector(".peel.is-peeling")) return;
    user = false;
    const max = root.scrollHeight - innerHeight;
    if (scrollY < 8 || scrollY > max - 8) return;                 // the very top or bottom stays put
    const navH = nav ? Math.max(0, nav.getBoundingClientRect().bottom) : 0;
    const area = innerHeight - navH, mid = scrollY + navH + area / 2;
    let best = null;
    stops().forEach((s) => {
      if (s.bottom - s.top > area * 1.02) return;                  // taller than the screen: leave it
      const d = (s.top + s.bottom) / 2 - mid;
      if (Math.abs(d) < area * 0.25 && (!best || Math.abs(d) < Math.abs(best))) best = d;
    });
    if (best === null || Math.abs(best) < 2) return;
    const from = scrollY, to = Math.min(max, Math.max(0, from + best)), dist = to - from;
    if (Math.abs(dist) < 2) return;
    // apple.com's unhurried ease, 450 to 700ms depending on how far
    const T = Math.min(700, 450 + Math.abs(dist) * 0.8), t0 = performance.now();
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / T);
      scrollTo(0, from + dist * ease(k));
      gliding = k < 1 ? requestAnimationFrame(step) : 0;
    };
    gliding = requestAnimationFrame(step);
  };
  const later = () => { clearTimeout(idle); idle = setTimeout(settle, 160); };
  addEventListener("scroll", () => { if (!gliding) later(); }, { passive: true });
  if ("onscrollend" in window) addEventListener("scrollend", () => { if (!gliding) settle(); });
})();

/* ---------- Play / pause on the looping animations (8 Dec 2026, Jay: "for all
   the automatic replay animations reduce time that it takes to replay but also
   add play pause round button, style of button should be the same as the nav
   but lighter grey"). A round glass button in the tile's top-right corner;
   pause freezes the animation where it is and stops the loop, play starts it
   again from the top. Made by the two loop engines below. */
const loopToggle = (host, onPause, onPlay) => {
  if (!host || host.querySelector(":scope > .loop-btn")) return null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "loop-btn";
  const PAUSE = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="3" width="2.6" height="10" rx="1"/><rect x="9.4" y="3" width="2.6" height="10" rx="1"/></svg>';
  const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6a.8.8 0 0 0 1.2.7l7.6-4.8a.8.8 0 0 0 0-1.4L6.2 2.5A.8.8 0 0 0 5 3.2z"/></svg>';
  const show = (paused) => {
    b.innerHTML = paused ? PLAY : PAUSE;
    b.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
    b.classList.toggle("is-paused", paused);
  };
  show(false);
  b.addEventListener("click", () => {
    const paused = !b.classList.contains("is-paused");
    show(paused);
    (paused ? onPause : onPlay)();
  });
  host.append(b);
  requestAnimationFrame(() => b.classList.add("is-shown"));
  return b;
};

/* ---------- MEC Solution tiles as live app components (1 Dec 2026, Jay) ----------
   Four .ui stages rebuilt from the Figma components (see the matching block
   at the end of styles.css). Each is a 400px square scaled to its tile; it is
   armed (start states) at load and plays once the tile is nearly all on
   screen, like the diagrams, a beat after the tile itself has risen in, then
   loops every 6s while on screen. The badge count steps 1, 2, 3 as each
   badge lands. Reduced motion or no JS:
   everything shows finished. */
(() => {
  const uis = [...document.querySelectorAll(".ui")];
  if (!uis.length) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fit = (u) => u.style.setProperty("--ui-s", (u.clientWidth / 400).toFixed(4));
  uis.forEach(fit);
  const ro = new ResizeObserver((es) => es.forEach((e) => fit(e.target)));
  uis.forEach((u) => ro.observe(u));

  // Words of the About text read in one after another.
  document.querySelectorAll(".ui [data-words]").forEach((p) => {
    const words = p.textContent.trim().split(/\s+/);
    p.textContent = "";
    words.forEach((w, i) => {
      const s = document.createElement("span");
      s.className = "w"; s.style.setProperty("--w", i); s.textContent = w;
      p.append(s, i < words.length - 1 ? " " : "");
    });
  });
  if (reduce) return;

  // Continuous (1 Dec 2026, Jay: "make it continuous"): each plays, holds
  // its finished state, fades out, resets unseen and plays again, every
  // CYCLE seconds, only while it's on screen. Off screen it stops on the
  // finished state; back on screen it picks up with a fresh run.
  // A count starts at 0 and steps up (MEC's badges), or follows its own
  // data-seq, first value at the start (CarePath's tablets left, 4 then 3).
  const first = (n) => (n.dataset.seq ? n.dataset.seq.split(",")[0] : "0");
  const CYCLE = 7000, FADE = 450;                  // 7s a cycle (8 Dec 2026, Jay: quicker replays; was 10s, before that 6s)
  // Timers that can be frozen and picked up again where they were (the
  // carousel's pause button freezes a run mid-way and play resumes it).
  const later = (u, fn, ms) => {
    const o = { fn, due: performance.now() + ms };
    o.id = setTimeout(() => { u._t = u._t.filter((x) => x !== o); fn(); }, ms);
    u._t.push(o);
  };
  // Only what's moving pauses, and only what's paused plays on: play() on a
  // finished animation starts it over (the badge arc emptied, 21 Dec 2026).
  const hold = (u) => u.getAnimations({ subtree: true }).forEach((a) => { if (a.playState === "running") a.pause(); });
  const release = (u) => u.getAnimations({ subtree: true }).forEach((a) => { if (a.playState === "paused") a.play(); });
  const clearAll = (u) => { u._t.forEach((o) => clearTimeout(o.id)); u._t = []; };
  // run, held (played once in a paused carousel), idle (off screen), frozen
  const state = (u, st) => { u._state = st; u.dispatchEvent(new CustomEvent("ui:state", { bubbles: true })); };
  const counts = (u) => u.querySelectorAll("[data-count]").forEach((n) => {
    n.dataset.at.split(",").map(Number).forEach((t, i) => later(u, () => {
      n.textContent = n.dataset.seq ? n.dataset.seq.split(",")[i + 1] : i + 1;
      const unit = n.parentElement.querySelector(".ui-rw__u");
      if (unit) unit.textContent = i === 0 ? "Badge" : "Badges";
      n.classList.remove("tick"); void n.offsetWidth; n.classList.add("tick");
    }, t * 1000));
  });
  const run = (u) => {
    clearAll(u);
    u.classList.add("is-on");
    counts(u);
    state(u, "run");
    later(u, () => {
      if (u._paused) return;
      if (!u._seen) { u._idle = true; state(u, "idle"); return; }
      // In a paused carousel a slide plays once and holds (8 Dec 2026, Jay).
      if (u.closest(".cs-carousel.is-paused")) { u._held = true; state(u, "held"); return; }
      u.classList.add("is-fading");
      later(u, () => restart(u), FADE);
    }, CYCLE - FADE);
  };
  const restart = (u) => {
    u.classList.add("no-t");
    u.classList.remove("is-on");
    u.querySelectorAll("[data-count]").forEach((n) => { n.textContent = first(n); n.classList.remove("tick"); });
    u.querySelectorAll(".ui-rw__u").forEach((x) => { x.textContent = "Badges"; });
    void u.offsetWidth;
    u.classList.remove("no-t", "is-fading");
    later(u, () => run(u), 350);
  };
  // Reached: play from the start. Gone from the screen: settle on the finished
  // state, so coming back always shows a fresh run, never the middle of one.
  const reached = (u) => {
    u._seen = true;
    if (!u._began) {
      const first = () => { if (u._seen && !u._began) { u._began = true; play(u); } };
      if (u.closest(".cs-carousel__slide")) first(); else setTimeout(first, 250);
      return;
    }
    if (u._paused || u._frozen) return;
    clearAll(u);
    u._idle = u._held = false;
    state(u, "run");
    u.classList.add("is-fading");
    later(u, () => restart(u), FADE);
  };
  const left = (u) => {
    u._seen = false;
    if (!u._began || u._paused || u._frozen || u._held) return;
    clearAll(u);
    u.classList.remove("no-t", "is-fading");
    u.classList.add("is-on");
    settle(u);
    u._idle = true;
    state(u, "idle");
  };
  // The carousel's play button: a slide holding after its one run plays again and loops.
  uis.forEach((u) => u.addEventListener("ui:resume", () => {
    if (!u._held || u._paused || u._frozen) return;
    u._held = false;
    state(u, "run");
    u.classList.add("is-fading");
    later(u, () => restart(u), FADE);
  }));
  // Freeze a run where it is (every transition and timer), and thaw it to
  // carry on from that exact point.
  uis.forEach((u) => {
    u.addEventListener("ui:freeze", () => {
      if (u._frozen || !u._t) return;
      const now = performance.now();
      u._frozen = u._t.map((o) => ({ fn: o.fn, left: Math.max(0, o.due - now) }));
      clearAll(u);
      hold(u);
      u._was = u._state;
      state(u, "frozen");
    });
    u.addEventListener("ui:thaw", () => {
      if (!u._frozen) return;
      const f = u._frozen;
      u._frozen = null;
      release(u);
      f.forEach((o) => later(u, o.fn, o.left));
      state(u, u._was === "frozen" ? "run" : (u._was || "run"));
    });
  });
  const settle = (u) => u.querySelectorAll("[data-count]").forEach((n) => {
    const k = n.dataset.at.split(",").length;
    n.textContent = n.dataset.seq ? n.dataset.seq.split(",")[k] : k;
  });
  const play = (u) => {
    run(u);
    loopToggle(u.closest("figure"), () => {
      u._paused = true;
      clearAll(u);
      if (!u.classList.contains("is-on")) {
        // Paused in the beat between two runs: show the finished state, not the blank start.
        u.classList.add("no-t", "is-on");
        settle(u);
        void u.offsetWidth;
        u.classList.remove("no-t");
        u.getAnimations({ subtree: true }).forEach((a) => {
          if (a.effect.getComputedTiming().endTime !== Infinity) a.finish();
        });
      }
      hold(u);
      u.classList.remove("is-fading");   // paused mid-fade: come back to the finished state, not half faded
    }, () => {
      u._paused = false; u._idle = false;
      release(u);
      u.classList.add("is-fading");
      later(u, () => restart(u), FADE);
    });
  };
  uis.forEach((u) => {
    u._t = [];
    u.classList.add("is-armed");
    u.querySelectorAll("[data-count]").forEach((n) => { n.textContent = first(n); });
  });
  uis.forEach((u) => whenReached(u, () => reached(u), () => left(u)));
})();


/* ---------- Section rail: dealt-down entrance (3 Dec 2026, Jay picked "Dealt down", option 25 in rail-study.html, replacing Decode) ----------
   Each time the rail appears (its .is-hidden comes off) on wide screens,
   all four names start as one at the top: the first drops in, then each
   slides out from under the one above it, like cards dealt from a deck.
   While they slide, each name wears the page colour behind it and sits
   under the ones above, so overlapping words never show through.
   Replaced Decode (main-before-rail-dealt.js). Reduced motion: it just
   appears. */
(() => {
  const toc = document.querySelector(".cs-toc");
  const list = toc && toc.querySelector(".cs-toc__list");
  if (!list || !Element.prototype.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const wide = matchMedia("(min-width: 768px)");
  const items = [...list.querySelectorAll(".cs-toc__item")];
  let running = [];
  const stop = () => { running.forEach((a) => a.cancel()); running = []; list.classList.remove("is-dealing"); };
  const play = () => {
    stop();
    list.classList.add("is-dealing");
    items.forEach((li, i) => {
      li.style.zIndex = String(items.length - i);
      if (!i) {
        running.push(li.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }],
          { duration: 420, delay: 40, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }));
        return;
      }
      const from = items[i - 1].offsetTop - li.offsetTop;
      running.push(li.animate([
        { opacity: 0, transform: `translateY(${from}px)` },
        { opacity: 1, offset: 0.2 },
        { opacity: 1, transform: "none" },
      ], { duration: 520, delay: 160 + (i - 1) * 260, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }));
    });
    Promise.all(running.map((a) => a.finished.catch(() => {}))).then(() => list.classList.remove("is-dealing"));
  };
  let hidden = toc.classList.contains("is-hidden");
  new MutationObserver(() => {
    const now = toc.classList.contains("is-hidden");
    if (now === hidden) return;
    hidden = now;
    if (!now && wide.matches) play(); else stop();
  }).observe(toc, { attributes: true, attributeFilter: ["class"] });
  if (!hidden && wide.matches) play();
})();

/* ---------- Flow cards: one step at a time (20 Dec 2026, Jay: "completely
   remake them into a clean minimal and concise animation that doesn't take so
   much space ... step by step continuity") ----------
   MEC's and CarePath's four diagrams. The figure's data-step says which step
   shows; CSS moves the same few objects from one step's place to the next.
   Each step's own motion is CSS animations that start with its data-step;
   data-ms is each step's length. [data-burst] gets that many particles.
   Plays while on screen and loops: the picture fades,
   resets unseen and fades back in. The bars jump to a step (and pause).
   Reduced motion: no autoplay, the bars still step through it. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".flow").forEach((f) => {
    const caps = [...f.querySelectorAll(".flow__cap > li")];
    const ms = (f.dataset.ms || "3400").split(",").map(Number);
    f.querySelectorAll("[data-burst]").forEach((h) => {
      const n = +h.dataset.burst, far = +h.dataset.far;
      for (let k = 0; k < n; k++) {
        const s = document.createElement("s");
        s.style.cssText = `--a:${Math.round((k + Math.random() * .7) / n * 360)}deg;--r:${Math.round(far * (.55 + Math.random() * .45))}px;--z:${(2 + Math.random() * 3).toFixed(1)}px;--h:${k % 3}`;
        h.append(s);
      }
    });
    const nav = document.createElement("div");
    nav.className = "flow__nav";
    let i = 0, paused = reduce, timers = [], btn = null;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const later = (fn, t) => timers.push(setTimeout(fn, t));
    const bars = caps.map((li, k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", "Step " + (k + 1) + ": " + li.querySelector("b").textContent);
      b.addEventListener("click", () => {
        if (!paused && btn) btn.click();
        clear(); f.classList.remove("is-reset");
        show(k); restart(); f.classList.remove("is-frozen");
      });
      nav.append(b);
      return b;
    });
    const show = (k) => {
      i = k;
      f.dataset.step = k + 1;
      f.style.setProperty("--ms", (ms[k] || ms[0]) + "ms");
      caps.forEach((c, n) => c.classList.toggle("is-on", n === k));
      bars.forEach((b, n) => {
        b.classList.toggle("is-on", n === k);
        if (n === k) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
    };
    const restart = () => { f.classList.add("no-t"); void f.offsetWidth; f.classList.remove("no-t"); };
    const run = () => {
      clear();
      f.classList.remove("is-reset", "is-frozen");
      f.classList.add("is-playing");
      later(() => {
        if (i < caps.length - 1) { show(i + 1); run(); return; }
        f.classList.add("is-reset");                       // fade the picture out
        later(() => {
          show(0); restart();                              // back to the start, unseen
          run();
        }, 380);
      }, ms[i] || ms[0]);
    };
    const halt = () => { clear(); f.classList.remove("is-playing", "is-reset"); f.classList.add("is-frozen"); };
    show(0);
    if (!reduce) f.classList.add("is-frozen");            // hold the first frame until it plays
    f.querySelector(".flow__in").append(nav);
    f.classList.add("is-ready");
    if (reduce) return;
    whenReached(f, () => {
      if (!btn) btn = loopToggle(f, () => { paused = true; halt(); },
        () => { paused = false; show(i); restart(); run(); });
      if (!paused) { show(0); restart(); run(); }          // always from step one
    }, () => { if (!paused) { halt(); show(0); restart(); } });
  });
})();

/* ---------- CarePath Outcomes: old screen becomes new (5 Dec 2026, Jay:
   "make the whole of the old screen and the new screen pixel perfect and
   animate it transforming from old to new") ----------
   Each [data-scr] phone holds the Week 3 screen and the final one, rebuilt
   in HTML at Figma's coordinates (CSS block of the same name at the end of
   styles.css). Built once fonts are in, then played like the other live
   components: when the tile is nearly all on screen, looping every CYCLE
   while it stays there. A run: the old screen for HOLD (a time is picked,
   a button pressed), then over MORPH the parts both screens share (data-k)
   fly to where they land while crossfading, boxes that grow into new parts
   (data-from "x,y,w,h,radius,colour") are drawn as ghosts that reshape and
   recolour, the old rest fades and the new rest rises in (data-in, data-d
   seconds later, data-dy px). Reduced motion or no JS: the final screen. */
(() => {
  const scrs = [...document.querySelectorAll("[data-scr]")];
  if (!scrs.length) return;
  const fit = (sc) => sc.style.setProperty("--scr-s", (sc.clientWidth / 402).toFixed(4));
  scrs.forEach(fit);
  const ro = new ResizeObserver((es) => es.forEach((e) => fit(e.target)));
  scrs.forEach((sc) => ro.observe(sc));
  // Before / After buttons on the rebuild phones (5 Dec 2026, Jay: "add a
  // before and after button for those two"). While it plays by itself the
  // pressed button follows the screen; a click takes over: Before goes back
  // to the Week 3 screen, After plays the rebuild (skipping the hold) and
  // stays on the final screen, and the loop stops. Without the player
  // (reduced motion) they just switch screens.
  const setBA = (sc, which) => {
    sc._state = which;
    sc.closest("figure").querySelectorAll("[data-ba]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ba === which)));
  };
  scrs.forEach((sc) => {
    const btns = sc.closest("figure").querySelectorAll("[data-ba]");
    if (!btns.length) return;
    sc._ba = true;
    sc.closest("figure").classList.add("has-ba");
    setBA(sc, "after");
    btns.forEach((b) => b.addEventListener("click", () => {
      if (sc._go) sc._go(b.dataset.ba);
      else { sc.classList.toggle("is-before", b.dataset.ba === "before"); setBA(sc, b.dataset.ba); }
    }));
  });
  if (!Element.prototype.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const HOLD = 1600, MORPH = 1100, CYCLE = 7500, FADE = 800, FADE_IN = 750;   // 7.5s a loop (8 Dec 2026, was 10s); gentler fades between loops (8 Dec 2026, Jay; were 450 out, 350 in)
  const SOFT = "cubic-bezier(.45,0,.55,1)";   // ease in-out sine: the screen eases out and eases back in
  const EASE = "cubic-bezier(.65,0,.35,1)", OUT = "cubic-bezier(.22,1,.36,1)";
  const rect = (el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });

  // Rebuild (5 Dec 2026, Jay: "make it a rebuild animation", for the
  // medications and Pal pairs, data-mode="rebuild"): the old screen is
  // stripped back to a wireframe (outlined boxes for anything with a fill,
  // border or picture, bars for each line of text, wiped in top to bottom
  // as the real pieces fade), then the wireframe is rebuilt: boxes the two
  // screens share (data-k, or a data-from box) slide and reshape into their
  // new place, the rest drop away, the new screen's own wireframe draws in
  // on its background, and finally each new piece fills in over its frame,
  // top to bottom. Times after the hold, in ms:
  const REB = { strip: 0, move: 900, fill: 1900 };
  const SK_BOX = "border:1.5px solid rgba(0,50,160,.4);background:rgba(0,91,174,.06)";
  const SK_BAR = "background:rgba(0,50,160,.2)";
  const rebuild = (sc, old, neu, add, M) => {
    const scr = sc.querySelector(".scr__screen"), S = scr.getBoundingClientRect(), k = S.width / 402 || 1;
    const box = (r) => ({ x: (r.left - S.left) / k, y: (r.top - S.top) / k, w: r.width / k, h: r.height / k });
    const shown = (cs) => cs.backgroundColor !== "rgba(0, 0, 0, 0)" || cs.backgroundImage !== "none" || parseFloat(cs.borderTopWidth) > 0;
    // The wireframe of one piece: its own box (own: true) if it has one, then its children's, two levels down.
    const parts = (el, depth = 0, out = []) => {
      const r = box(el.getBoundingClientRect());
      if (r.w < 2 || r.h < 2 || r.y > 874 || r.y + r.h < 0) return out;
      if (el.matches("p, span")) {
        const rg = document.createRange();
        rg.selectNodeContents(el);
        const lines = [];
        [...rg.getClientRects()].map(box).forEach((q) => {
          if (q.w < 2) return;
          const l = lines.find((m) => Math.abs(m.y + m.h / 2 - (q.y + q.h / 2)) < 4);
          if (l) { const x2 = Math.max(l.x + l.w, q.x + q.w); l.x = Math.min(l.x, q.x); l.w = x2 - l.x; }
          else lines.push({ ...q });
        });
        const fs = parseFloat(getComputedStyle(el).fontSize);
        lines.forEach((l, i) => {
          const h = Math.max(4, Math.min(l.h * 0.62, fs * 0.72));
          out.push({ x: l.x, y: l.y + (l.h - h) / 2, w: l.w, h, bar: true, own: depth === 0 && i === 0 });
        });
        return out;
      }
      const cs = getComputedStyle(el);
      // A box drawn with only some of its edges (the Week 3 tab bar's top
      // line) keeps just those edges in its wireframe too (Jay, 5 Dec 2026).
      const ed = ["Top", "Right", "Bottom", "Left"].map((k) => parseFloat(cs["border" + k + "Width"]) > 0);
      const bw = ed.some(Boolean) && !ed.every(Boolean) ? ed.map((e) => (e ? "1.5px" : "0")).join(" ") : "1.5px";
      if (el.tagName === "IMG" || shown(cs)) out.push({ ...r, rad: parseFloat(cs.borderTopLeftRadius) || 4, bw, own: depth === 0 });
      if (depth < 2) [...el.children].forEach((c) => parts(c, depth + 1, out));
      return out;
    };
    const geo = (p) => ({ left: p.x + "px", top: p.y + "px", width: p.w + "px", height: p.h + "px",
      borderRadius: (p.bar ? Math.min(p.h / 2, 4) : p.rad) + "px", ...(p.bar ? {} : { borderWidth: p.bw || "1.5px" }) });
    const first = [...neu.children].find((c) => !c.hasAttribute("data-bg"));
    const mk = (p) => {
      const d = document.createElement("div");
      d.className = "s-sk";
      d.style.cssText = p.bar ? SK_BAR : SK_BOX;
      Object.assign(d.style, geo(p));
      neu.insertBefore(d, first);
      return d;
    };
    const stag = (y, span) => Math.max(0, Math.min(1, y / 874)) * span;
    const WIPE = [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }];
    const oldTop = [...old.children].filter((el) => !el.hasAttribute("data-bg"));
    const newTop = [...neu.children].filter((el) => !el.hasAttribute("data-bg") && !el.hasAttribute("data-show"));

    // Which old piece becomes which new one: a shared key, or the box a data-from names.
    const pairs = new Map();
    newTop.forEach((b) => {
      let a = b.dataset.k && oldTop.find((o) => o.dataset.k === b.dataset.k);
      if (!a && b.dataset.from) {
        const [x, y, w, h] = b.dataset.from.split(",").map(Number);
        a = oldTop.find((o) => { const r = box(o.getBoundingClientRect());
          return Math.abs(r.x - x) < 3 && Math.abs(r.y - y) < 3 && Math.abs(r.w - w) < 3 && Math.abs(r.h - h) < 3; });
      }
      if (a && !pairs.has(a)) pairs.set(a, b);
    });
    const newParts = new Map(newTop.map((b) => [b, parts(b)]));
    const frames = new Map(newTop.map((b) => [b, []]));   // each new piece's frames, faded as it fills in

    // 1. Strip the old screen to its wireframe.
    const T1 = M + REB.strip, T2 = M + REB.move, T3 = M + REB.fill;
    oldTop.forEach((a) => {
      const ps = parts(a), r0 = box(a.getBoundingClientRect());
      add(a, [{ opacity: 1 }, { opacity: 0 }], T1 + stag(r0.y, 420) + 140, 300, "ease");
      const b = pairs.get(a), own = b && ps.find((p) => p.own);
      ps.forEach((p) => {
        const d = mk(p);
        add(d, WIPE, T1 + stag(p.y, 420), 340, OUT);
        if (p === own) {
          // 2a. A shared box slides and reshapes into its new place.
          const t = newParts.get(b).find((q) => q.own) || { ...box(b.getBoundingClientRect()), rad: p.rad, bw: "1.5px" };
          if (!t.bar) t.rad = t.rad > 4 ? t.rad : Math.max(p.rad, 12);
          d.style.cssText = (t.bar ? SK_BAR : SK_BOX);
          Object.assign(d.style, geo(p));
          add(d, [geo(p), geo(t)], T2 + stag(t.y, 200), 700, EASE);
          t.taken = true;
          frames.get(b).push(d);
        } else {
          // 2b. Everything else drops away.
          add(d, [{ opacity: 1, translate: "0 0", scale: "1" }, { opacity: 0, translate: "0 18px", scale: ".96" }],
            T2 + stag(p.y, 260), 380, EASE);
        }
      });
    });

    // 2c. The new background comes in and the new screen's own wireframe draws in on it.
    neu.querySelectorAll(":scope > [data-bg]").forEach((el) => add(el, [{ opacity: 0 }, { opacity: 1 }], T2, 700, "ease"));
    newTop.forEach((b) => newParts.get(b).forEach((p) => {
      if (p.taken) return;
      const d = mk(p);
      add(d, WIPE, T2 + 250 + stag(p.y, 450), 340, OUT);
      frames.get(b).push(d);
    }));

    // 3. Each new piece fills in over its frame, top to bottom.
    newTop.forEach((b) => {
      const f = T3 + stag(box(b.getBoundingClientRect()).y, 520);
      add(b, [{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], f, 460, OUT);
      frames.get(b).forEach((d) => add(d, [{ opacity: 1 }, { opacity: 0 }], f + 80, 380, "ease"));
    });
  };
  const build = (sc) => {
    const M = +sc.dataset.hold || HOLD;   // the booking screen holds longer: a day, a time, then Confirm
    const old = sc.querySelector(".s-old"), neu = sc.querySelector(".s-new");
    const fig = sc.closest("figure");
    const A = [];
    const add = (el, kf, delay, duration, easing = EASE, fill = "both") =>
      A.push(el.animate(kf, { delay, duration, easing, fill }));

    // The label above the phone swaps with the morph.
    const tb = fig.querySelector(".scr-tag__b"), ta = fig.querySelector(".scr-tag__a");
    if (tb && ta) {
      const at = sc.dataset.mode === "rebuild" ? M + REB.fill : M + 100;
      add(tb, [{ opacity: 1 }, { opacity: 0 }], at, 300, "ease");
      add(ta, [{ opacity: 0 }, { opacity: 1 }], at + 200, 400, "ease");
    }

    // The old screen: a day and a time get picked, a button pressed, then it goes.
    const pickAt = old.querySelector("[data-pickday]") ? 1150 : 450;
    old.querySelectorAll("[data-unpick]").forEach((el) => {
      add(el, [{ backgroundColor: "#0032a0" }, { backgroundColor: "rgba(0,50,160,0)" }], 500, 260, "ease");
      el.querySelectorAll(".s-d").forEach((t) => add(t, [{ color: "#f2f8fc" }, { color: "#0f2552" }], 500, 260, "ease"));
    });
    old.querySelectorAll("[data-pickday]").forEach((el) => {
      el.style.transformOrigin = "50% 50%";
      add(el, [{ backgroundColor: "rgba(0,50,160,0)", transform: "none" }, { transform: "scale(1.15)", offset: 0.45 }, { backgroundColor: "#0032a0", transform: "none" }], 500, 360, "ease");
      el.querySelectorAll(".s-d").forEach((t) => add(t, [{ color: "#0f2552" }, { color: "#f2f8fc" }], 500, 260, "ease"));
    });
    old.querySelectorAll("[data-pick]").forEach((el) => {
      add(el, [{ backgroundColor: "#fff", borderColor: "#e0e0e0" }, { backgroundColor: "#0032a0", borderColor: "#0032a0" }], pickAt, 260, "ease");
      el.querySelectorAll(".s-t").forEach((t) => add(t, [{ color: "#212121" }, { color: "#fff" }], pickAt, 260, "ease"));
    });
    old.querySelectorAll("[data-tap]").forEach((el) => {
      el.style.transformOrigin = "50% 50%";
      add(el, [{ transform: "none" }, { transform: "scale(.96)", offset: 0.35 }, { transform: "none" }], M - 550, 360, "ease", "none");
    });
    if (sc.dataset.mode === "rebuild") rebuild(sc, old, neu, add, M); else {
    const keys = new Set([...neu.children].map((b) => b.dataset.k).filter(Boolean));
    // The booking pair is a confirmation, as apps do it (5 Dec 2026, Jay: "use
    // a commonly used app confirmation animation"; a slide to the left came
    // first): Confirm booking is pressed, the button shrinks to a circle with
    // a spinner, turns green with a check, then the booking screen fades and
    // the Booked card pops up with a slight overshoot and its check draws.
    // The tab bar and background stay put.
    if (sc.dataset.mode === "confirm") {
      const btn = old.querySelector("[data-tap]"), spin = old.querySelector("[data-spin]");
      const label = btn.querySelector(".s-t"), ring = spin.querySelector(".s-ring"), ok = spin.querySelector(".s-ok path");
      const R = M + 1850, POP = "cubic-bezier(.34,1.45,.64,1)";
      add(label, [{ opacity: 1 }, { opacity: 0 }], M, 140, "ease");
      add(btn, [{ left: "25px", width: "354px", backgroundColor: "#0032a0" }, { left: "175px", width: "54px", backgroundColor: "#0032a0", offset: 0.38 },
        { left: "175px", width: "54px", backgroundColor: "#0032a0", offset: 0.85 }, { left: "175px", width: "54px", backgroundColor: "#1f9d55" }], M, 1250, "cubic-bezier(.4,0,.2,1)");
      add(btn, [{ transform: "none" }, { transform: "scale(1.12)", offset: 0.4 }, { transform: "none" }], M + 1080, 380, "ease", "none");
      const SD = R + 280 - (M + 320);
      add(spin, [{ opacity: 0 }, { opacity: 1, offset: 160 / SD }, { opacity: 1, offset: 1 - 280 / SD }, { opacity: 0 }], M + 320, SD, "ease");
      add(ring, [{ transform: "rotate(0deg)", opacity: 1 }, { transform: "rotate(560deg)", opacity: 1, offset: 0.92 }, { transform: "rotate(600deg)", opacity: 0 }], M + 320, 820, "linear");
      ring.style.transformOrigin = "27px 27px";
      add(ok, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], M + 1150, 360, OUT);
      [...old.children].filter((el) => !keys.has(el.dataset.k) && el !== spin).forEach((el) => add(el, [{ opacity: 1 }, { opacity: 0 }], R, 280, "ease"));
      const okeys = new Set([...old.children].map((o) => o.dataset.k).filter(Boolean));
      [...neu.children].filter((el) => !el.hasAttribute("data-bg") && !okeys.has(el.dataset.k)).forEach((el) => {
        el.style.transformOrigin = "50% 50%";
        add(el, [{ opacity: 0, transform: "scale(.9)" }, { opacity: 1, transform: "none" }], R + 230, 560, POP);
        el.querySelectorAll("[data-pop]").forEach((x) =>
          add(x, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "none" }], R + 480, 480, POP));
        el.querySelectorAll(".s-ck path").forEach((p) =>
          add(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], R + 720, 420, OUT));
      });
    } else
    [...old.children].filter((el) => !keys.has(el.dataset.k)).forEach((el) => {
      if (!el.style.transformOrigin) el.style.transformOrigin = "50% 50%";
      add(el, [{ opacity: 1 }, { opacity: 0 }], M, 460, "ease");
    });

    // Shared parts fly from the old place to the new one, crossfading.
    [...neu.children].filter((b) => b.dataset.k).forEach((b) => {
      const a = [...old.children].find((o) => o.dataset.k === b.dataset.k);
      if (!a) return;
      const ra = rect(a), rb = rect(b);
      // A part that stays put (the booking screens' nav) is left alone, so it never dims.
      if (Math.abs(ra.x - rb.x) < 1 && Math.abs(ra.y - rb.y) < 1 && Math.abs(ra.w - rb.w) < 1 && Math.abs(ra.h - rb.h) < 1) return;
      const sy = rb.h / ra.h, sx = b.hasAttribute("data-stretch") ? rb.w / ra.w : sy;
      a.style.transformOrigin = b.style.transformOrigin = "0 0";
      add(a, [{ transform: "none", opacity: 1 }, { opacity: 0, offset: 0.55 },
        { transform: `translate(${rb.x - ra.x}px,${rb.y - ra.y}px) scale(${sx},${sy})`, opacity: 0 }], M, MORPH);
      add(b, [{ transform: `translate(${ra.x - rb.x}px,${ra.y - rb.y}px) scale(${1 / sx},${1 / sy})`, opacity: 0 },
        { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.8 }, { transform: "none", opacity: 1 }], M, MORPH);
    });

    // A box grows into a new part: a ghost reshapes and recolours, then the
    // part fades in over it and its own contents rise in.
    [...neu.children].filter((b) => b.dataset.from).forEach((b) => {
      const [x, y, w, h, r, bg] = b.dataset.from.split(",");
      const rb = rect(b), cs = getComputedStyle(b);
      const g = document.createElement("div");
      g.className = "s-ghost";
      neu.insertBefore(g, b);
      const D = MORPH + 700, at = (MORPH * 0.85) / D;
      const from = { left: x + "px", top: y + "px", width: w + "px", height: h + "px", borderRadius: r + "px", backgroundColor: bg };
      const to = { left: rb.x + "px", top: rb.y + "px", width: rb.w + "px", height: rb.h + "px",
        borderRadius: cs.borderTopLeftRadius, backgroundColor: cs.backgroundColor === "rgba(0, 0, 0, 0)" ? bg : cs.backgroundColor };
      add(g, [{ ...from, opacity: 0 }, { ...from, opacity: 1, offset: 0.1 },
        { ...to, opacity: 1, offset: at }, { ...to, opacity: 1, offset: 0.9 }, { ...to, opacity: 0 }], M, D);
      add(b, [{ opacity: 0 }, { opacity: 1 }], M + MORPH * 0.82, 380, "ease");
      b.querySelectorAll("[data-in]").forEach((el) => {
        const dy = +(el.dataset.dy || 0);
        const kf = el.hasAttribute("data-pop")
          ? [{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }]
          : [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: "none" }];
        add(el, kf, M + MORPH * 0.86 + (+el.dataset.d || 0) * 1000, 520, OUT);
      });
      b.querySelectorAll(".s-ck path").forEach((p) =>
        add(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], M + MORPH * 0.86 + 260, 420, OUT));
    });

    // The new background washes in; the rest of the new screen rises in.
    [...neu.children].filter((el) => el.hasAttribute("data-in")).forEach((el) => {
      if (el.hasAttribute("data-bg")) { add(el, [{ opacity: 0 }, { opacity: 1 }], M, MORPH * 0.8); return; }
      const dy = +(el.dataset.dy || 0);
      add(el, [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: "none" }],
        M + MORPH * 0.3 + (+el.dataset.d || 0) * 1000, 600, OUT);
    });

    }

    // Once the new screen has settled, point at what matters (CarePath's
    // pattern note): a spotlight and labels fade in at data-show ms, marker
    // highlights sweep across their words at data-mark ms.
    neu.querySelectorAll("[data-show]").forEach((el) =>
      add(el, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], +el.dataset.show, 500, OUT));
    neu.querySelectorAll("[data-mark]").forEach((el) =>
      add(el, [{ backgroundSize: "0% 40%" }, { backgroundSize: "100% 40%" }], +el.dataset.mark, 650, EASE));

    // The spotlit card pops out of the phone so it can be read (8 Dec 2026,
    // Jay: "this component should zoom out / pop out so its easier to read").
    // The card and its labels move into a layer over the phone that the
    // screen's squircle mask doesn't clip, drawn exactly where they were, and
    // that layer grows about the card's centre as the spotlight comes on.
    const spot = neu.querySelector(".s-spot[data-pop]");
    const card = spot && [...neu.children].find((el) => el !== spot && el.classList.contains("s-b")
      && el.style.left === spot.style.left && el.style.top === spot.style.top);
    if (card) {
      const pop = document.createElement("div"), inner = document.createElement("div"), g = document.createElement("div");
      pop.className = "scr__pop";
      inner.className = "scr__pop-in";
      g.className = "scr__pop-g s-new";
      inner.append(g);
      pop.append(inner);
      sc.append(pop);
      g.append(card, ...neu.querySelectorAll(":scope > .s-lab"));
      const L = parseFloat(spot.style.left), T = parseFloat(spot.style.top);
      g.style.transformOrigin = `${L + parseFloat(spot.style.width) / 2}px ${T + parseFloat(spot.style.height) / 2}px`;
      const S = +spot.dataset.pop || 1.3, at = +spot.dataset.show;
      add(g, [{ scale: "1" }, { scale: String(S) }], at, 700, "cubic-bezier(.34,1.3,.64,1)");
      add(card, [{ boxShadow: "0 0 0 rgba(6,22,60,0)" }, { boxShadow: "0 18px 40px rgba(6,22,60,.35)" }], at, 700, OUT);
    }

    A.forEach((a) => a.pause());
    sc._A = A;
    sc._M = M;
    if (sc._ba) {
      sc.classList.remove("is-before");
      setBA(sc, "before");
      // Before plays the whole thing backwards (5 Dec 2026, Jay: "when
      // switching back to the before the animation should be reversed"), at
      // twice the speed; After plays it forwards from wherever it is. Every
      // animation is padded (endDelay, its last frame held) to end at the same
      // moment, so they all share one clock: otherwise one that ended early
      // would start its reverse at once (play() in reverse clamps a later time
      // back to the animation's own end, and Chrome's compositor kept that
      // clamped time, so old text came back mid-wireframe).
      const end = (a) => a.effect.getComputedTiming().endTime;
      const T = Math.max(...A.map(end));
      A.forEach((a) => a.effect.updateTiming({ endDelay: T - end(a) }));
      const last = A[0];
      const run = (rate, time) => A.forEach((a) => { a.pause(); a.playbackRate = rate; a.currentTime = time; a.play(); });
      sc._go = (which) => {
        const was = sc._state;
        if (which === was && (sc._man || which === "after")) return;   // already there
        sc._man = true;
        sc._idle = false;
        clearTimeout(sc._t);
        clearTimeout(sc._bt);
        setBA(sc, which);
        sc.querySelector(".scr__fit").getAnimations().forEach((x) => x.cancel());   // a loop's fade-out in progress
        const now = +last.currentTime || 0;
        // From the Week 3 screen After starts the rebuild at once, skipping the hold.
        if (which === "after") run(1, Math.max(now, M));
        else run(-2, now);
      };
    }
    sc._fit = sc.querySelector(".scr__fit");
    sc.classList.add("is-armed");
  };

  const rewind = (sc) => sc._A.forEach((a) => { a.pause(); a.playbackRate = 1; a.currentTime = 0; });
  const cycle = (sc) => {
    if (sc._man || sc._paused) return;
    clearTimeout(sc._t);
    if (sc._ba) {
      clearTimeout(sc._bt);
      setBA(sc, "before");
      sc._bt = setTimeout(() => setBA(sc, "after"), sc._M + REB.fill);
    }
    sc._A.forEach((a) => { a.currentTime = 0; a.play(); });
    // The Before / After phones play once and stay on the final screen
    // (5 Dec 2026, Jay: "after it turns into after screens don't switch
    // back"); Before brings the Week 3 screen back.
    if (sc._ba) return;
    sc._t = setTimeout(() => {
      if (sc._paused) return;
      if (!sc._seen) { sc._idle = true; return; }
      again(sc);
    }, CYCLE - FADE);
  };
  const again = (sc) => {
    const out = sc._fit.animate([{ opacity: 1, scale: "1" }, { opacity: 0, scale: ".985" }], { duration: FADE, easing: SOFT, fill: "forwards" });
    out.onfinish = () => {
      if (sc._man || sc._paused) { out.cancel(); return; }
      rewind(sc);
      out.cancel();
      // a short empty beat, then the first screen eases back in
      sc._fit.animate([{ opacity: 0, scale: ".985" }, { opacity: 0, scale: ".985", offset: 0.12 }, { opacity: 1, scale: "1" }], { duration: FADE_IN, easing: SOFT });
      sc._t = setTimeout(() => cycle(sc), FADE_IN * 0.5);
    };
  };
  const reached = (sc) => {
    sc._seen = true;
    if (!sc._began) {
      sc._began = true;
      // Only the phones that loop get play / pause (Before / After ones play once).
      if (!sc._ba) loopToggle(sc.closest("figure"), () => {
        sc._paused = true;
        clearTimeout(sc._t);
        sc._A.forEach((a) => a.pause());
        sc._fit.getAnimations().forEach((a) => a.cancel());   // paused mid-fade: back to full view
      }, () => {
        sc._paused = false; sc._idle = false;
        again(sc);
      });
    } else if (!sc._idle) return;                            // Before / After: played, stays on its final screen
    if (sc._paused || sc._man) return;
    sc._idle = false;
    clearTimeout(sc._t);
    sc._t = setTimeout(() => cycle(sc), 250);
  };
  // Off screen: back to the first screen, unless it's done (Before / After),
  // paused or in the person's hands. It plays from the top next time.
  const left = (sc) => {
    sc._seen = false;
    if (sc._man || sc._paused || (sc._ba && sc._A[0].playState === "finished")) return;
    clearTimeout(sc._t);
    clearTimeout(sc._bt);
    sc._fit.getAnimations().forEach((a) => a.cancel());
    rewind(sc);
    if (sc._ba) setBA(sc, "before");
    sc._idle = true;
  };

  document.fonts.ready.then(() => {
    // One at a time, in spare moments (25 Dec 2026, Jay: smoother site):
    // building all three at once held a phone up for about a third of a second.
    const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 120);
    const queue = [...scrs];
    const next = () => {
      const sc = queue.shift();
      if (!sc) return;
      build(sc);
      whenReached(sc, () => reached(sc), () => left(sc));
      idle(next);
    };
    idle(next);
  });
})();

/* ---------- CarePath Highlights as a carousel (8 Dec 2026, Jay: "make these 3 a
   carousel") ----------
   The three Highlights (each one grey card: title, line, live component) sit
   in one row that scrolls sideways a slide at a time (native scroll
   snapping, so touch and trackpad swipes work). Slides out of view are
   .is-off: their components wait (the component engine skips them) and pause
   their loop (its IntersectionObserver sees them clipped), then play from the
   top when shown. Controls, by data-nav on the carousel (or ?cnav= to try
   one; Jay asked for options without arrows, 8 Dec 2026):
     arrows  dots in a capsule, arrow pair on the right (the first version)
     dots    the dot capsule alone, centred
     tabs    a segmented control of the three short names above the cards
     bars    story-style progress bars under the cards that fill while a slide
             plays and move on by themselves; hover holds them
     peek    the next card peeks in at the side, a click on it moves on; dots
   No JS: the row still scrolls, without controls. */
(() => {
  const want = new URLSearchParams(location.search).get("cnav");
  document.querySelectorAll("[data-carousel]").forEach((c) => {
    const track = c.querySelector(".cs-carousel__track");
    const slides = [...track.children];
    if (slides.length < 2) return;
    const mode = ["arrows", "dots", "story", "tabs", "bars", "peek"].includes(want) ? want : (c.dataset.nav || "arrows");
    c.dataset.nav = mode;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const title = (sl, i) => { const h = sl.querySelector("h3"); return h ? h.textContent.replace(/\.$/, "") : "slide " + (i + 1); };
    const btn = (cls, label) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; if (label) b.setAttribute("aria-label", label); return b; };
    const nav = document.createElement("div");
    nav.className = "cs-carousel__nav";
    let prev, next, marks = [], bars = [];
    let playBtn = null, fills = [];

    if (mode === "tabs") {
      const tabs = document.createElement("div");
      tabs.className = "cs-carousel__tabs";
      const thumb = document.createElement("span");
      thumb.className = "cs-carousel__thumb";
      tabs.append(thumb);
      marks = slides.map((sl, i) => {
        const b = btn("cs-carousel__tab");
        b.textContent = sl.dataset.tab || title(sl, i);
        b.addEventListener("click", () => go(i));
        tabs.append(b);
        return b;
      });
      nav.append(tabs);
      nav.classList.add("cs-carousel__nav--top");
      c.insertBefore(nav, track);
      c._thumb = thumb;
    } else if (mode === "bars") {
      const row = document.createElement("div");
      row.className = "cs-carousel__bars";
      marks = slides.map((sl, i) => {
        const b = btn("cs-carousel__bar", `Show ${title(sl, i)}`);
        const fill = document.createElement("i");
        b.append(fill);
        bars.push(fill);
        b.addEventListener("click", () => go(i));
        row.append(b);
        return b;
      });
      nav.append(row);
      c.append(nav);
    } else {
      const dots = document.createElement("div");
      dots.className = "cs-carousel__dots";
      marks = slides.map((sl, i) => {
        const d = btn("cs-carousel__dot", `Show ${title(sl, i)}`);
        d.addEventListener("click", () => go(i));
        dots.append(d);
        return d;
      });
      nav.append(dots);
      if (mode === "story") {
        // Apple's highlights gallery: each dot holds a track and a fill; the
        // current one stretches into a pill that fills while its slide plays.
        marks.forEach((d) => {
          const tr = document.createElement("i");
          tr.className = "cs-carousel__track-pill";
          const f = document.createElement("b");
          f.className = "cs-carousel__fill";
          tr.append(f);
          d.append(tr);
          fills.push(f);
        });
        if (!reduce) {
          playBtn = btn("cs-carousel__play");
          playBtn.addEventListener("click", () => (playBtn._running ? freeze() : start()));
          nav.append(playBtn);
        }
      }
      if (mode === "arrows") {
        const ARROW = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        prev = btn("cs-carousel__arrow", "Previous highlight");
        next = btn("cs-carousel__arrow", "Next highlight");
        prev.innerHTML = ARROW("M9.5 4 5.5 8l4 4");
        next.innerHTML = ARROW("M6.5 4l4 4-4 4");
        prev.addEventListener("click", () => go(cur - 1));
        next.addEventListener("click", () => go(cur + 1));
        const arrows = document.createElement("div");
        arrows.className = "cs-carousel__arrows";
        arrows.append(prev, next);
        nav.append(arrows);
      }
      c.append(nav);
    }
    c.classList.add("is-ready");

    // Peek: a click on the card peeking in at the side moves to it.
    if (mode === "peek") {
      slides.forEach((sl, k) => sl.addEventListener("click", (e) => {
        if (k !== cur) { e.preventDefault(); e.stopPropagation(); go(k); }
      }, true));
    }

    // Bars: the current bar fills while its slide plays, then the next slide comes in.
    const SLIDE_MS = 7000;
    let fillAnim = null;
    const runBar = () => {
      if (mode !== "bars") return;
      if (fillAnim) fillAnim.cancel();
      bars.forEach((f, k) => { f.style.transform = k < cur ? "scaleX(1)" : "scaleX(0)"; });
      if (reduce) { bars[cur].style.transform = "scaleX(1)"; return; }
      fillAnim = bars[cur].animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: SLIDE_MS, easing: "linear", fill: "forwards" });
      if (c.matches(":hover")) fillAnim.pause();
      fillAnim.onfinish = () => go(cur === slides.length - 1 ? 0 : cur + 1);
    };
    if (mode === "bars") {
      c.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && fillAnim) fillAnim.pause(); });
      c.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && fillAnim && fillAnim.playState === "paused") fillAnim.play(); });
      // Only start once the carousel is on screen.
      c._barsOn = false;
      new IntersectionObserver((es) => es.forEach((e) => {
        if (!fillAnim) { if (e.isIntersecting && e.intersectionRatio > 0.6) runBar(); return; }
        if (!e.isIntersecting) fillAnim.pause(); else if (!c.matches(":hover")) fillAnim.play();
      }), { threshold: [0, 0.6] }).observe(c);
    }

    /* Two steps to a slide change: mark() moves the dots at once (cheap, so it
       can follow a swipe or drag live), commit() switches the slides
       themselves (inert, components, the story fill), only once the strip has
       come to rest on one. A move the page makes itself (a dot, autoplay, a
       released drag) is committed straight away and the strip ignores the
       slides it glides past on the way, so nothing in between flickers. */
    let cur = -1, shown = -1;
    const mark = (i) => {
      if (i === shown) return;
      shown = i;
      marks.forEach((d, k) => d.setAttribute("aria-current", k === i ? "true" : "false"));
      if (prev) { prev.disabled = i === 0; next.disabled = i === slides.length - 1; }
      if (c._thumb) {
        const t = marks[i];
        c._thumb.style.width = t.offsetWidth + "px";
        c._thumb.style.transform = `translateX(${t.offsetLeft}px)`;
      }
    };
    const set = (i) => {
      mark(i);
      if (i === cur) return;
      cur = i;
      slides.forEach((sl, k) => {
        const off = k !== i;
        sl.classList.toggle("is-off", off);
        if (mode !== "peek") sl.inert = off;
      });
      if (fillAnim) runBar();
      if (mode === "story") {
        // A slide left frozen carries on off screen (and replays when it's back).
        slides.forEach((sl, k) => { if (k !== i) sl.querySelectorAll(".ui").forEach((u) => { if (u._frozen) u.dispatchEvent(new Event("ui:thaw")); }); });
        if (sAnim || !auto) startFill();
        showBtn();
      }
      dispatchEvent(new Event("scroll"));   // let the component engine start the slide now in view
    };
    /* Story mode: plays through the slides by itself (SLIDE_MS each, round
       again after the last) while the carousel is on screen. The round button
       pauses and plays it; a swipe,
       a trackpad flick or an arrow key pauses it too (the person has taken
       over), a dot click jumps and keeps going. Reduced motion: no autoplay. */
    const STORY_MS = 7000;
    const EMPTY = "translateX(-101%)", FULL = "none";
    let auto = mode === "story" && !reduce, sAnim = null, sVisible = false;
    const PAUSE_I = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="3.8" width="3.6" height="12.4" rx="1.4"/><rect x="11.4" y="3.8" width="3.6" height="12.4" rx="1.4"/></svg>';
    const PLAY_I = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.4 4.6v10.8c0 .9 1 1.5 1.8 1l8.5-5.4c.7-.5.7-1.5 0-2L8.2 3.6c-.8-.5-1.8.1-1.8 1z"/></svg>';
    /* The button follows what's on screen (8 Dec 2026, Jay: "make it
       dynamic"): pause while anything plays (autoplay, or a slide running its
       one pass after a swipe), play once it has stopped or holds. Pause
       freezes the slide's animation and the fill exactly where they are;
       play picks both up from there (or replays a slide that has finished)
       and autoplay carries on. */
    const curUi = () => (slides[cur] ? slides[cur].querySelector(".ui") : null);
    const showBtn = () => {
      if (!playBtn) return;
      const u = curUi();
      const running = auto || !!(u && u._state === "run");
      if (playBtn._running === running) return;
      playBtn._running = running;
      playBtn.innerHTML = running ? PAUSE_I : PLAY_I;
      playBtn.setAttribute("aria-label", running ? "Pause highlights" : "Play highlights");
    };
    const startFill = () => {
      if (mode !== "story") return;
      if (sAnim) { sAnim.onfinish = null; sAnim.cancel(); sAnim = null; }
      fills.forEach((f) => { f.style.transform = EMPTY; });
      if (!auto) return;
      sAnim = fills[cur].animate([{ transform: EMPTY }, { transform: FULL }], { duration: STORY_MS, easing: "linear", fill: "forwards" });
      if (!sVisible) sAnim.pause();
      sAnim.onfinish = () => { if (auto) go(cur === slides.length - 1 ? 0 : cur + 1); };
    };
    // Paused (the button, a swipe, a drag or a key), each slide's component
    // plays once when it comes in and holds; play loops them again.
    function stop() {
      if (!auto) return;
      auto = false;
      if (sAnim) sAnim.pause();
      c.classList.add("is-paused");   // the fill only shows while it plays
      showBtn();
    }
    function freeze() {
      stop();
      const u = curUi();
      if (u) u.dispatchEvent(new Event("ui:freeze"));
      showBtn();
    }
    function start() {
      auto = true;
      c.classList.remove("is-paused");
      const u = curUi();
      if (u && u._frozen) u.dispatchEvent(new Event("ui:thaw"));
      if (u && u._held) u.dispatchEvent(new Event("ui:resume"));
      if (sAnim && sAnim.playState === "paused") { if (sVisible) sAnim.play(); }
      else startFill();
      showBtn();
    }
    if (mode === "story") {
      showBtn();
      c.classList.toggle("is-paused", !auto);
      c.addEventListener("ui:state", showBtn);
      // The person takes over: a touch on the strip, a sideways trackpad flick.
      track.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") stop(); }, { passive: true });
      track.addEventListener("touchstart", () => stop(), { passive: true });
      track.addEventListener("wheel", (e) => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 2) stop(); }, { passive: true });
      whenReached(c, () => { sVisible = true; if (auto) startFill(); }, () => { sVisible = false; if (sAnim) sAnim.pause(); });
    }

    const maxX = () => track.scrollWidth - track.clientWidth;
    const nearest = () => {
      const x = Math.min(track.scrollLeft, maxX()), max = maxX();
      let best = 0;
      slides.forEach((sl, k) => {
        if (Math.abs(Math.min(sl.offsetLeft, max) - x) < Math.abs(Math.min(slides[best].offsetLeft, max) - x)) best = k;
      });
      return best;
    };
    let gliding = false, glideT = 0, settleT = 0, glideX = 0;
    const settled = (force) => {
      if (drag) return;
      if (gliding && force !== true && Math.abs(track.scrollLeft - glideX) > 2) return;   // a stray end before the glide got there
      clearTimeout(settleT);
      clearTimeout(glideT);
      gliding = false;
      c.classList.remove("no-snap");
      const k = nearest();
      set(k);
    };
    const go = (i) => {
      i = Math.max(0, Math.min(slides.length - 1, i));
      const x = Math.min(slides[i].offsetLeft, maxX());
      set(i);
      if (Math.abs(track.scrollLeft - x) < 1) { c.classList.remove("no-snap"); return; }
      gliding = true;
      clearTimeout(glideT);
      glideX = x;
      glideT = setTimeout(() => settled(true), 1400);   // in case no scrollend comes
      track.scrollTo({ left: x, behavior: reduce ? "auto" : "smooth" });
    };
    c.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); if (mode === "story") stop(); go(cur - 1); }
      if (e.key === "ArrowRight") { e.preventDefault(); if (mode === "story") stop(); go(cur + 1); }
    });
    const hasEnd = "onscrollend" in window;
    let raf = 0;
    track.addEventListener("scroll", () => {
      if (!hasEnd) { clearTimeout(settleT); settleT = setTimeout(() => settled(), 140); }
      if (gliding || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (gliding) return;
        const k = nearest();
        mark(k);
        // A swipe that has all but landed on a slide commits it now, without
        // waiting for the snap to finish, so its animation starts sooner.
        if (!drag && k !== cur && Math.abs(track.scrollLeft - Math.min(slides[k].offsetLeft, maxX())) < track.clientWidth * 0.12) set(k);
      });
    }, { passive: true });
    if (hasEnd) track.addEventListener("scrollend", () => settled());

    /* Click, hold and drag with a mouse (no trackpad on most PCs): the strip
       follows the pointer 1:1 with snapping off, a little resistance past
       the ends; on release a flick or a drag past a fifth of a slide moves
       on one (or more for a hard throw), else it glides back. A drag
       pauses autoplay and swallows the click that ends it. */
    let drag = null, swallow = false;
    track.addEventListener("dragstart", (e) => e.preventDefault());
    // A mouse press on the strip doesn't start selecting the card's words.
    track.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.target.closest("button, a, input, textarea")) e.preventDefault(); });
    track.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag = { id: e.pointerId, x0: e.clientX, l0: track.scrollLeft, moved: false, from: cur, v: 0, lx: e.clientX, lt: e.timeStamp };
    });
    track.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x0;
      if (!drag.moved) {
        if (Math.abs(dx) < 5) return;
        drag.moved = true;
        try { track.setPointerCapture(drag.id); } catch (_) {}
        clearTimeout(glideT);
        gliding = false;
        track.scrollTo({ left: track.scrollLeft, behavior: "auto" });   // stop any glide where it is
        drag.l0 = track.scrollLeft + dx;
        drag.from = nearest();   // measured from where the strip is, not where a glide was headed
        c.classList.add("no-snap", "is-dragging");
        if (mode === "story") stop();
      }
      const dt = Math.max(1, e.timeStamp - drag.lt);
      drag.v = 0.7 * ((e.clientX - drag.lx) / dt) + 0.3 * drag.v;   // px/ms, smoothed
      drag.lx = e.clientX; drag.lt = e.timeStamp;
      let x = drag.l0 - dx;
      const max = maxX();
      if (x < 0) x = -Math.pow(-x, 0.7);            // resistance past the ends
      else if (x > max) x = max + Math.pow(x - max, 0.7);
      track.scrollLeft = Math.max(0, Math.min(max, x));
      mark(nearest());
    });
    const release = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      if (!d.moved) return;
      swallow = true;
      setTimeout(() => { swallow = false; }, 0);
      c.classList.remove("is-dragging");
      const w = slides[1].offsetLeft - slides[0].offsetLeft;
      const moved = (track.scrollLeft - Math.min(slides[d.from].offsetLeft, maxX())) / w;   // slides moved, + is forward
      const v = (e.timeStamp - d.lt > 80) ? 0 : -d.v;   // px/ms forward; a held stop is no flick
      let to = d.from;
      if (Math.abs(v) > 0.35) to = d.from + Math.sign(v) * Math.max(1, Math.round(Math.abs(moved) + Math.abs(v) * 0.6 - 0.4));
      else if (Math.abs(moved) > 0.2) to = d.from + Math.sign(moved) * Math.max(1, Math.round(Math.abs(moved)));
      cur = -2;   // let go() recommit even if it lands on the same slide
      go(to);
    };
    track.addEventListener("pointerup", release);
    track.addEventListener("pointercancel", release);
    track.addEventListener("click", (e) => { if (swallow) { e.preventDefault(); e.stopPropagation(); } }, true);
    if (c._thumb) new ResizeObserver(() => { const k = cur; cur = -1; set(k); }).observe(nav);
    set(0);
  });
})();

/* ---------- Home headline fills its column (20 Dec 2026, Jay: "make sure the
   padding of the sides are equal") ----------
   From 901px wide the headline's longest line should end on the page's right
   edge, like the cards. CSS gives a close size (cq units); this finds the
   largest size (by halving) that keeps it on three lines (data-fit-lines),
   re-measuring the role's reserved width at each size, so its longest line
   reaches the edge whatever the font. Below 901px the CSS size stands.
   Before: .verbose-backup/main-before-headline-fit.js */
(() => {
  const lead = document.querySelector("body.page-home .hero > .hero__lead");
  if (!lead) return;
  const role = lead.querySelector(".role-swap");
  const wide = matchMedia("(min-width: 901px)");
  // lines and the widest one, from the text's own boxes
  const measure = () => {
    const rg = document.createRange();
    rg.selectNodeContents(lead);
    const left = lead.getBoundingClientRect().left;
    const half = parseFloat(getComputedStyle(lead).fontSize) / 2;
    const tops = [];
    let max = 0;
    for (const r of rg.getClientRects()) {
      if (!r.width) continue;
      max = Math.max(max, r.right - left);
      if (!tops.some((t) => Math.abs(t - r.top) < half)) tops.push(r.top);
    }
    return { lines: tops.length, max };
  };
  // the role's reserved width, measured at the current size (as the typing code does)
  const reserve = () => {
    const text = role && role.querySelector(".role-swap__text");
    if (!text) return;
    const probe = document.createElement("span");
    probe.className = text.className;
    probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre";
    lead.appendChild(probe);
    let w = 0;
    (role.dataset.roles || "").split("|").forEach((r) => { probe.textContent = r.trim(); w = Math.max(w, probe.offsetWidth); });
    probe.remove();
    if (w) role.style.minWidth = w + "px";
  };
  const LINES = +lead.dataset.fitLines || 3;
  // a share of the full-width size (data-fit-scale, 1 = fills the column)
  const SCALE = +lead.dataset.fitScale || 1;
  const at = (fs) => { lead.style.setProperty("font-size", fs + "px", "important"); lead.parentElement.style.setProperty("--lead-fs", fs + "px"); reserve(); return measure(); };
  // the largest size that keeps the headline on LINES lines: at that size
  // its longest line reaches the column's right edge
  const fit = () => {
    lead.style.removeProperty("font-size");
    reserve();
    if (!wide.matches) return;
    const base = parseFloat(getComputedStyle(lead).fontSize);
    let lo = base * 0.5, hi = base * 1.5;
    if (at(lo).lines > LINES) { lead.style.removeProperty("font-size"); reserve(); return; }
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (at(mid).lines <= LINES) lo = mid; else hi = mid;
    }
    at(Math.floor(lo * SCALE * 100) / 100);
  };
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
  addEventListener("resize", later);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  addEventListener("load", later);
  fit();
})();

/* "Open for work – Dec": the current month, three letters (20 Dec 2026, Jay). */
document.querySelectorAll("[data-month]").forEach((el) => {
  const d = new Date();
  el.textContent = d.toLocaleString("en", { month: "short" });
  el.dateTime = d.toISOString().slice(0, 7);
});

/* Page changes: fade out on leaving, fade in at once on arriving (20 Dec 2026, Jay).
   The nav's own links already wait 0.46s for the island to fold; any other
   link to another page here waits 0.16s for the fade. Modified clicks, new
   tabs, downloads, other sites, same-page links and reduced motion are left alone. */
(() => {
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lamp = document.body.matches(".page-side");   // the Playground and its projects: the lamp goes up first
  const OUT = lamp ? 340 : 140;
  let going = false;
  document.addEventListener("page:leave", (e) => root.classList.add("pt-out", ...(e.detail === "nav" ? ["pt-nav"] : [])));
  document.addEventListener("click", (e) => {
    if (reduce || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a[href]");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname === location.pathname) return;
    if (/\.(pdf|png|jpe?g|webp|mp4)$/i.test(url.pathname)) return;   // files open as they are
    const inNav = a.closest(".nav");
    if (e.defaultPrevented && !inNav) return;              // something else handled this click (a viewer, a modal)
    try { sessionStorage.ptNav = String(Date.now()); } catch (err) {}
    if (inNav && e.defaultPrevented) return;               // the nav fades the screen and changes page itself, as it folds (page:leave)
    e.preventDefault();
    if (going) return;
    going = true;
    document.dispatchEvent(new Event("page:leave"));
    setTimeout(() => { location.href = url.href; }, OUT);
  });
  // Fetch the next page as soon as a link is pointed at, touched or focused
  // (25 Dec 2026, Jay: smoother site), so it's here by the time the click lands.
  const ahead = new Set([location.pathname]);
  const saving = navigator.connection && navigator.connection.saveData;
  const early = (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || saving) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || ahead.has(url.pathname) || !/(\/|\.html)$/.test(url.pathname)) return;
    ahead.add(url.pathname);
    fetch(url.pathname, { credentials: "same-origin" }).catch(() => {});
  };
  ["pointerover", "touchstart", "focusin"].forEach((t) => document.addEventListener(t, early, { passive: true }));

  // Start only once the page is drawing smoothly: building the sky can hold a
  // fresh page up for a moment, and a fade begun before that was over by the
  // time anything showed (a pop). Three quick frames in a row, or 1.5s at most.
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    const t0 = performance.now();
    let last = t0, good = 0;
    const wait = () => {
      const now = performance.now();
      good = now - last < 40 ? good + 1 : 0;
      last = now;
      if (good < 3 && now - t0 < 1500) { requestAnimationFrame(wait); return; }
      root.classList.add("pt-ready");
      setTimeout(() => { root.classList.remove("pt-in", "pt-ready", "pt-cold"); shown = false; }, 550);
    };
    requestAnimationFrame(wait);
  };
  // back to a page kept in memory: fade it in again
  addEventListener("pageshow", (e) => {
    going = false;
    const was = root.classList.contains("pt-out");
    root.classList.remove("pt-out", "pt-nav");
    if (e.persisted && was && !reduce) { root.classList.add("pt-in"); show(); }
  });
  window.ptRuns = true;                                    // the head script's failsafe stands down: this takes over
  if (root.classList.contains("pt-in")) {
    // a lamp page starts at once: its room comes up dark, and what's in it
    // waits for the lamp,
    // not for every picture; nor does a page opened directly (pt-cold)
    if (document.readyState === "complete" || root.classList.contains("lamp-wait") || root.classList.contains("pt-cold")) show();
    else { addEventListener("load", show, { once: true }); setTimeout(() => { if (root.classList.contains("pt-in")) show(); }, 4000); }
  }
})();
