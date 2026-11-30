// Continuous skinned body (the taipei-rush.app way): torso + neck, both arms and both legs are swept from
// cross-sections into ONE SkinnedMesh. Its bones are the character's existing pivots (hips, torso, head,
// shoulder / elbow, hip / knee / foot), so animate() in src/entities/Character.js drives it unchanged. Skin weights blend
// across the joints — elbows and knees bend like one sleeve, shoulders and hips melt into the torso — so
// there are no ball joints any more. Clothes are vertex colours (shirt with a sleeve hem, trousers or shorts
// with socks); the head, hands and shoes stay rigid parts on their pivots. One draw call per body.
import * as THREE from 'three';
import { tinyCaster } from '../graphics/ShadowFix.js';

// Roughness and metalness per vertex (attribute surf = [roughness, metalness]): the rigid parts merged into a body
// (mergeRigidParts: hair 0.45, shoes 0.6, a leather jacket 0.32 / 0.12, a zip 0.22 / 0.9 …) keep their own surface
// while sharing this one material with the body's own vertices (0.82 / 0). Chained after the material's onBeforeCompile,
// with a program of its own.
function surfaceMat(m) {
  const prev = m.onBeforeCompile,
    key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 surf;\nvarying vec2 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSurf = surf;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurf;')
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n\troughnessFactor = vSurf.x;'
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\n\tmetalnessFactor = vSurf.y;'
      );
  };
  m.customProgramCacheKey = () => `${key.call(m)}|surf`;
  return m;
}
const MAT = surfaceMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
const surfAttr = (n, rough, metal) => {
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    a[i * 2] = rough;
    a[i * 2 + 1] = metal;
  }
  return new THREE.Float32BufferAttribute(a, 2);
};
const N = 14; // segments around every section

// rings: [{ y, rx, rz, cx, cz, e, w: [[bone, weight], …], col }] in ascending y; caps close both ends
function sweep(rings0, M, out) {
  // sharp clothing edges: where the colour changes, add a ring just below the upper one in the lower colour,
  // shaped like the narrower of the two — so a hem's lip belongs to the outer cloth (sleeve, tee, shorts) and
  // a neckline still slopes in — and the colour switches within half a millimetre instead of smearing
  const rings = [];
  rings0.forEach((r, j) => {
    const p = rings0[j - 1];
    if (p && !p.col.equals(r.col))
      rings.push({ ...(p.rx < r.rx ? p : r), y: r.y - 0.0006, col: p.col, w: r.w, cap: undefined });
    rings.push(r);
  });
  const base = out.pos.length / 3,
    v = new THREE.Vector3();
  const push = (x, y, z, r, sa = 0, ca = 1, ring = false) => {
    v.set(x, y, z).applyMatrix4(M);
    out.pos.push(v.x, v.y, v.z);
    out.ref.push(r.colAt && ring ? r.colAt(sa, ca) : r.col); // colAt: a colour per vertex round the ring
    out.ao.push(r.ao ? r.ao(sa, ca) : 1);
    const w = r.w.slice(0, 4);
    while (w.length < 4) w.push([0, 0]);
    for (const [b, k] of w) {
      out.si.push(b);
      out.sw.push(k);
    }
  };
  for (const r of rings) {
    const e = r.e || 2,
      p = (t) => Math.sign(t) * Math.pow(Math.abs(t), 2 / e);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2,
        sa = Math.sin(a),
        ca = Math.cos(a);
      push((r.cx || 0) + r.rx * p(sa), r.y, (r.cz || 0) + r.rz * p(ca), r, sa, ca, true);
    }
  }
  for (let j = 0; j + 1 < rings.length; j++)
    for (let i = 0; i < N; i++) {
      const a = base + j * N + i,
        b = base + j * N + ((i + 1) % N),
        c = a + N,
        d = b + N;
      out.idx.push(a, b, c, b, d, c);
    }
  const lo = rings[0],
    hi = rings[rings.length - 1];
  const cb = out.pos.length / 3;
  push(lo.cx || 0, lo.y - (lo.cap ?? 0.01), lo.cz || 0, lo);
  for (let i = 0; i < N; i++) out.idx.push(cb, base + ((i + 1) % N), base + i);
  const ct = out.pos.length / 3,
    top = base + (rings.length - 1) * N;
  push(hi.cx || 0, hi.y + (hi.cap ?? 0.01), hi.cz || 0, hi);
  for (let i = 0; i < N; i++) out.idx.push(ct, top + i, top + ((i + 1) % N));
}
// piecewise-linear bone weights along a limb: keys [[y, [[bone, w], …]], …] (descending y)
function wAt(keys, y) {
  if (y >= keys[0][0]) return keys[0][1];
  for (let i = 0; i + 1 < keys.length; i++) {
    const [y0, a] = keys[i],
      [y1, b] = keys[i + 1];
    if (y <= y0 && y >= y1) {
      const t = (y0 - y) / (y0 - y1),
        m = new Map();
      for (const [bn, k] of a) m.set(bn, (m.get(bn) || 0) + k * (1 - t));
      for (const [bn, k] of b) m.set(bn, (m.get(bn) || 0) + k * t);
      return [...m].filter(([, k]) => k > 1e-4);
    }
  }
  return keys[keys.length - 1][1];
}

// torso cross-sections in the root frame (bind pose): [y, half width, half depth, z offset]; f = 1 for the female build.
// Exported so clothes worn over the body (src/ui/Jersey.js) can follow it; widths scale by build, depths by (0.5 + build / 2).
export const torsoProfile = (f) => [
  [0.83, 0.1, 0.08, 0],
  [0.88, 0.165 + 0.01 * f, 0.115, 0],
  [0.925, 0.188 + 0.012 * f, 0.126, -0.004],
  [0.97, 0.19 + 0.012 * f, 0.127, -0.005],
  [1.06, 0.168 - 0.022 * f, 0.112 - 0.008 * f, 0],
  [1.18, 0.178 - 0.015 * f, 0.12, 0.005],
  [1.3, 0.195 - 0.018 * f, 0.13 + 0.008 * f, 0.012],
  [1.4, 0.212 - 0.02 * f, 0.125, 0.004],
  [1.46, 0.212 - 0.02 * f, 0.112, -0.006],
  [1.5, 0.18 - 0.015 * f, 0.096, -0.01],
  [1.525, 0.13 - 0.012 * f, 0.084, -0.01],
  [1.548, 0.072, 0.062, -0.002],
  [1.6, 0.056, 0.054, 0.004],
  [1.66, 0.05, 0.048, 0.008],
];
// leg radius along the hip-pivot frame: [y, r] ascending (shorts add a loose offset on top)
export const LEG_PROF = [
  [-0.88, 0.04],
  [-0.83, 0.043],
  [-0.77, 0.047],
  [-0.66, 0.06],
  [-0.56, 0.066],
  [-0.48, 0.062],
  [-0.43, 0.064],
  [-0.37, 0.07],
  [-0.28, 0.08],
  [-0.15, 0.09],
  [-0.06, 0.096],
  [0.0, 0.085],
  [0.05, 0.06],
  [0.09, 0.03], // top stays inside the pelvis
];

// ch: the rig from createCharacter; o: { shirt, bottom, skin, sock, pants, female, build, hem (shorts length, e.g. -0.4
//   for knee-length basketball shorts; default -0.3), arm (upper-arm thickness, 1 = default),
//   belly (0..1: a round tummy and fuller hips and thighs, for a chubby build), longTee (an oversized tee: the hem down over
//   the hips, flared, sleeves to the elbow), wash (the shirt mottled like acid-washed cotton), lower (trousers: another colour
//   below split, default -0.45 m in the hip frame — jorts over jeans), wide (wide-leg trousers down over the shoes) }
export function buildSkinnedBody(ch, o) {
  const { root, hips, torso, head, arms, legs } = ch;
  root.updateMatrixWorld(true);
  const toRoot = (obj) => obj.matrixWorld.clone().premultiply(root.matrixWorld.clone().invert());
  const bones = [
    hips,
    torso,
    head,
    arms[0].sh,
    arms[0].el,
    arms[1].sh,
    arms[1].el,
    legs[0].hp,
    legs[0].kn,
    legs[0].ft,
    legs[1].hp,
    legs[1].kn,
    legs[1].ft,
  ];
  const B = { hips: 0, torso: 1, head: 2 };
  const C = (c) => new THREE.Color(c);
  const shirt = C(o.shirt),
    bottom = C(o.bottom),
    lower = C(o.lower || o.bottom),
    skin = C(o.skin),
    sock = C(o.sock || '#fafafa'),
    shirt2 = C(o.pattern?.color || o.shirt), // the pattern's second colour (o.pattern)
    pants2 = C(o.bottomPattern?.color || o.bottom); // the trousers' second colour (o.bottomPattern)
  // o.bottomPattern { kind, color }: track (a stripe down the outer side of each leg), cuff (trousers turned up at the
  // ankle, the inside showing in color), ripped (jeans torn open at the knees), camo (woodland camouflage, trousers only)
  const bk = o.bottomPattern?.kind;
  // o.pattern { kind, color, w }: the shirt isn't one plain colour —
  //   stripes: horizontal bands w apart (default 0.045 m) from the neckline down, sleeves too
  //   block: a wide band across the chest; ringer: the collar and the sleeve cuffs; raglan: both sleeves
  const pk = o.pattern?.kind,
    sw = o.pattern?.w || 0.045;
  const stripeOdd = (d) => Math.floor(d / sw + 1e-6) % 2 === 1;
  const torsoCol = (y) =>
    (pk === 'stripes' && stripeOdd(1.52 - y)) ||
    (pk === 'block' && y >= 1.18 && y < 1.34) ||
    (pk === 'ringer' && y >= 1.515)
      ? shirt2
      : shirt;
  const torsoCuts =
    pk === 'stripes'
      ? Array.from({ length: 16 }, (_, k) => 1.52 - (k + 1) * sw).filter((y) => y > 0.89)
      : pk === 'block'
        ? [1.18, 1.34]
        : pk === 'ringer'
          ? [1.515]
          : [];
  const out = { pos: [], ref: [], ao: [], si: [], sw: [], idx: [] };
  const f = o.female ? 1 : 0,
    bw = o.build || 1, // build: 1 = default, >1 broader
    gk = o.girth || 1; // girth (from the BMI): thicker limbs and a deeper torso, 1 = as before
  // baked ambient occlusion (vertex shade): armpits, crotch, inner arms and thighs, backs of the knees
  const bump = (y, c, wd) => Math.exp(-(((y - c) / wd) ** 2));
  const bel = o.belly || 0;
  const tum = (y) => bel * bump(y, 1.12, 0.17); // how much the tummy pushes out at this height (0 away from the waist)
  // oversized tee: hangs off the body below the waist, widest at the hem (0.87 m, over the hips) instead of 0.95
  const lt = o.longTee,
    teeHem = lt ? 0.87 : 0.95,
    drape = (y) => (lt && y >= teeHem ? Math.min(1, Math.max(0, (1.04 - y) / 0.16)) : 0);

  // ---- torso + neck (root frame) ----
  const prof = torsoProfile(f);
  // the pattern's edges need rings of their own (sweep() makes the colour switch sharp there)
  for (const yc of torsoCuts) {
    if (prof.some((q) => Math.abs(q[0] - yc) < 0.004)) continue;
    const j = prof.findIndex((q) => q[0] > yc);
    if (j <= 0) continue;
    const a = prof[j - 1],
      b = prof[j],
      t = (yc - a[0]) / (b[0] - a[0]);
    prof.splice(j, 0, [yc, ...[1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t)]);
  }
  const tw = [
    [1.6, [[B.head, 1]]],
    [
      1.548,
      [
        [B.torso, 0.65],
        [B.head, 0.35],
      ],
    ],
    [1.5, [[B.torso, 1]]],
    [1.1, [[B.torso, 1]]],
    [0.98, [[B.hips, 1]]],
  ];
  const rings = [];
  for (const [y, rx, rz, cz] of prof) {
    const col = y >= 1.54 ? skin : y >= teeHem ? torsoCol(y + 1e-4) : bottom;
    const ao = (sa, ca) =>
      1 -
      0.26 * bump(y, 1.37, 0.07) * Math.abs(sa) ** 6 -
      0.16 * bump(y, 0.86, 0.05) * Math.max(0, -ca * 0.5 + 0.5) -
      (y > 1.548 ? 0.12 * bump(y, 1.56, 0.02) : 0);
    rings.push({
      y,
      rx: (rx + 0.035 * tum(y) + 0.04 * drape(y)) * bw,
      rz: (rz + 0.06 * tum(y) + 0.02 * drape(y)) * (0.5 + bw / 2) * (y < 1.54 ? gk : 1),
      cz: cz + 0.035 * tum(y),
      e: y < 1.54 ? 2.5 : 2,
      w: wAt(tw, y),
      col,
      ao,
    });
    if (lt && y === 0.88)
      rings.push({
        y: 0.872,
        rx: (rx + 0.042) * bw,
        rz: (rz + 0.022) * (0.5 + bw / 2) * gk,
        cz,
        e: 2.5,
        w: wAt(tw, 0.872),
        col: torsoCol(0.872),
      }); // the hem's edge (below it the colour snaps to the trousers, sweep())
    if (y === 0.925 && !lt)
      rings.push(
        {
          y: 0.94,
          rx: (rx + 0.004 + 0.035 * tum(0.94)) * bw,
          rz: (rz + 0.004 + 0.06 * tum(0.94)) * (0.5 + bw / 2) * gk,
          cz: cz + 0.035 * tum(0.94),
          e: 2.5,
          w: wAt(tw, 0.94),
          col: bottom,
        },
        {
          y: 0.95,
          rx: (rx + 0.014 + 0.035 * tum(0.95)) * bw,
          rz: (rz + 0.012 + 0.06 * tum(0.95)) * (0.5 + bw / 2) * gk,
          cz: cz + 0.035 * tum(0.95),
          e: 2.5,
          w: wAt(tw, 0.95),
          col: torsoCol(0.95),
        }
      ); // tee hem over the waistband
  }
  rings.sort((a, b) => a.y - b.y);
  rings[0].cap = 0.03;
  rings[rings.length - 1].cap = 0.01;
  sweep(rings, new THREE.Matrix4(), out);

  // ---- arms (shoulder-pivot frame, hanging along -y) ----
  arms.forEach((a, i) => {
    const sh = 3 + i * 2,
      el = sh + 1;
    const keys = [
      [
        0.04,
        [
          [B.torso, 0.45],
          [sh, 0.55],
        ],
      ],
      [-0.06, [[sh, 1]]],
      [-0.215, [[sh, 1]]],
      [
        -0.26,
        [
          [sh, 0.5],
          [el, 0.5],
        ],
      ],
      [-0.305, [[el, 1]]],
    ];
    const prof = [
      // y, r, sleeve?
      [-0.475, 0.034, 0],
      [-0.44, 0.04, 0],
      [-0.37, 0.049, 0],
      [-0.31, 0.052, 0],
      [-0.27, 0.051, 0],
      [-0.225, 0.055, 0],
      [-0.172, 0.058, 0],
      [-0.168, 0.065, 1],
      [-0.1, 0.064, 1],
      [-0.03, 0.065, 1],
      [0.015, 0.056, 1],
      [0.045, 0.038, 1],
      [0.062, 0.016, 1],
    ];
    // pattern edges on the sleeve (shoulder-pivot frame): stripes, or the ringer's cuff band
    const cuffY = o.longSleeve ? -0.43 : -0.15;
    const armCuts =
      pk === 'stripes'
        ? Array.from({ length: 12 }, (_, k) => 0.04 - (k + 1) * sw).filter((y) => y > -0.46)
        : pk === 'ringer'
          ? [cuffY]
          : [];
    for (const yc of armCuts) {
      if (prof.some((q) => Math.abs(q[0] - yc) < 0.004)) continue;
      const j = prof.findIndex((q) => q[0] > yc);
      if (j <= 0) continue;
      const qa = prof[j - 1],
        qb = prof[j],
        t = (yc - qa[0]) / (qb[0] - qa[0]);
      prof.splice(j, 0, [yc, qa[1] + (qb[1] - qa[1]) * t, qa[2] && qb[2] ? 1 : 0]);
    }
    const sleeveCol = (y) =>
      pk === 'raglan' || (pk === 'stripes' && stripeOdd(0.04 - y)) || (pk === 'ringer' && y < cuffY)
        ? shirt2
        : shirt;
    const side = a.s; // the inner side of the arm faces the torso (-side in x)
    const ak = (o.arm || 1) * gk;
    const kA = (y) => 1 + (ak - 1) * Math.min(1, Math.max(0.15, (y + 0.48) / 0.26)); // thicker upper arm, wrist nearly as is
    // o.longSleeve (jackets): the sleeve runs down to a cuff at the wrist and sits a little off the arm
    // o.longTee: wide sleeves down to just above the elbow
    const sleeve = (y, sl) => sl || (o.longSleeve && y > -0.45) || (lt && y > -0.235);
    const off = (y, sl) =>
      o.longSleeve && sleeve(y, sl) ? 0.007 : lt && sleeve(y, sl) && y < 0 ? 0.013 : 0; // (not the shoulder cap: no puff)
    const r = prof.map(([y, rr, sl]) => ({
      y,
      rx: (rr * kA(y) * (1 - 0.1 * f) + off(y, sl)) * bw,
      rz: rr * kA(y) * (1 - 0.1 * f) + off(y, sl),
      w: wAt(keys, y),
      col: sleeve(y, sl) ? sleeveCol(y + 1e-4) : skin,
      ao: (sa) => 1 - (0.1 + 0.22 * bump(y, -0.05, 0.07)) * Math.max(0, -side * sa) ** 2,
    }));
    r[0].cap = 0.012;
    r[r.length - 1].cap = 0.012;
    sweep(r, toRoot(a.sh), out);
  });
  // ---- legs (hip-pivot frame) ----
  legs.forEach((l, i) => {
    const hp = 7 + i * 3,
      kn = hp + 1,
      ft = hp + 2;
    const keys = [
      [
        0.06,
        [
          [B.hips, 0.5],
          [hp, 0.5],
        ],
      ],
      [-0.03, [[hp, 1]]],
      [-0.37, [[hp, 1]]],
      [
        -0.43,
        [
          [hp, 0.5],
          [kn, 0.5],
        ],
      ],
      [-0.49, [[kn, 1]]],
      [-0.8, [[kn, 1]]],
      [
        -0.86,
        [
          [kn, 0.4],
          [ft, 0.6],
        ],
      ],
    ];
    let rr = LEG_PROF.map(([y, r]) => ({ y, r }));
    const hem = !o.pants && o.hem ? o.hem : null; // longer shorts (basketball): hem rings added below
    if (hem) {
      const base = rr; // ascending y
      const rAt = (y) => {
        for (let j = 0; j + 1 < base.length; j++)
          if (y >= base[j].y && y <= base[j + 1].y)
            return (
              base[j].r +
              ((base[j + 1].r - base[j].r) * (y - base[j].y)) / (base[j + 1].y - base[j].y)
            );
        return base[0].r;
      };
      rr = base.filter((q) => Math.abs(q.y - hem) > 0.012);
      for (const y of [hem - 0.01, hem]) rr.push({ y, r: rAt(y) });
      rr.sort((a, b) => a.y - b.y);
    }
    // jorts over jeans (o.lower): a rolled hem at the split, sitting off the leg
    const split = o.lower ? (o.split ?? -0.45) : null;
    if (split != null) {
      rr = rr.filter((q) => Math.abs(q.y - split) > 0.012);
      for (const y of [split, split + 0.008, split - 0.004]) rr.push({ y, r: 0.064 });
      rr.sort((a, b) => a.y - b.y);
    }
    const cuff = bk === 'cuff' && o.pants && !o.wide && split == null;
    if (cuff) {
      rr = rr.filter((q) => Math.abs(q.y - -0.775) > 0.012);
      rr.push({ y: -0.775, r: 0.047 }, { y: -0.77, r: 0.047 });
      rr.sort((a, b) => a.y - b.y);
    }
    const pantsCol = (y) =>
      cuff && y > -0.845 && y <= -0.775
        ? pants2
        : o.pants
          ? y > -0.845 || o.wide
            ? split != null && y < split - 0.001
              ? lower
              : bottom
            : sock
          : y > (hem ?? -0.3) - (hem ? 0.0005 : 0)
            ? bottom
            : y < -0.775
              ? sock
              : skin;
    const cuffOff = (y) => (cuff && y > -0.845 && y <= -0.775 ? 0.008 : 0); // the turned-up cuff sits off the leg
    // per-vertex colours on a ring of the trouser leg (sa > 0 is +x in the hip frame; side = l.s points outwards)
    const legColAt = (y, c, side) => {
      const cloth = c === bottom || c === lower;
      if (bk === 'track' && cloth && y < 0.03) return (sa) => (sa * side > 0.88 ? pants2 : c);
      if (bk === 'ripped' && o.pants && !o.wide && cloth && y < -0.4 && y > -0.46)
        return (sa, ca) => (ca > 0.8 ? skin : c);
      return null;
    };
    const ringsL = [];
    for (const { y, r: r0 } of rr) {
      // belly: fuller thighs; girth: the whole leg thicker, most at the thigh, least at the ankle
      const r =
        r0 *
        (1 + 0.22 * bel * Math.min(1, Math.max(0, (y + 0.6) / 0.5))) *
        (1 + (gk - 1) * Math.min(1, Math.max(0.35, (y + 0.85) / 0.6)));
      const loose = o.wide
        ? y > -0.05
          ? 0
          : split != null && y >= split
            ? 0.034 * Math.min(1, (-0.05 - y) / 0.15) + (y - split < 0.01 ? 0.008 : 0) // jorts, the hem's lip
            : 0.026 + 0.03 * Math.min(1, Math.max(0, (split ?? -0.45) - y) / 0.4) // jeans flaring to the hem
        : y > -0.02
          ? 0
          : hem
            ? y >= hem
              ? 0.024
              : 0
            : !o.pants && y > -0.3
              ? 0.014
              : o.pants
                ? 0.006
                : 0; // shorts / trousers sit a little off the leg
      const side = l.s,
        ao = (sa, ca) =>
          1 -
          0.13 * Math.max(0, -side * sa) ** 2 * (y > -0.4 ? 1 : 0.4) -
          0.16 * Math.max(0, -ca) ** 2 * bump(y, -0.43, 0.06);
      ringsL.push({
        y,
        rx: (r + loose + cuffOff(y)) * (1 + 0.04 * f) * bw,
        rz: r + loose + cuffOff(y),
        w: wAt(keys, y),
        col: pantsCol(y),
        colAt: legColAt(y, pantsCol(y), side),
        ao,
      });
      if (!hem && !o.pants && y === -0.28)
        ringsL.splice(ringsL.length - 1, 0, {
          y: -0.29,
          rx: (r + 0.002) * bw,
          rz: r + 0.002,
          w: wAt(keys, -0.29),
          col: skin,
        }); // shorts hem
    }
    ringsL.sort((a, b) => a.y - b.y);
    ringsL[0].cap = 0.012;
    ringsL[ringsL.length - 1].cap = 0.02;
    sweep(ringsL, toRoot(l.hp), out);
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(new Float32Array(out.ref.length * 3), 3)
  );
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(out.sw, 4));
  g.setIndex(out.idx);
  g.computeVertexNormals();
  g.setAttribute('surf', surfAttr(out.ref.length, MAT.roughness, MAT.metalness));
  // THREE.Color already holds linear values, as vertex colours expect. body: the geometry drawn now (mergeRigidParts
  // swaps in a bigger one) and, per vertex, the colour it was made in (ref: a recolour looks these up) and its baked shade
  const body = { g, ref: out.ref, ao: out.ao };
  // o.camo (YeeMing's army uniform, src/entities/npcs/Yeeming.js): the shirt and trousers become woodland camouflage — blotches from
  // a smooth noise of the bind-pose vertex position, in four colours (the vertex colours blend into soft patches)
  const camoBottom = bk === 'camo';
  const CAMO =
    o.camo || camoBottom
      ? ['#56643a', '#3b4528', '#7d6c47', '#2b2b22'].map((c) => new THREE.Color(c))
      : null;
  const camoAt = (i) => {
    const x = out.pos[i * 3],
      y = out.pos[i * 3 + 1],
      z = out.pos[i * 3 + 2];
    const n =
      Math.sin(x * 21 + Math.sin(y * 13) * 2.1) +
      Math.sin(y * 17 + Math.sin(z * 19) * 1.7) +
      Math.sin(z * 23 + x * 9 + 1.3);
    return CAMO[n > 1.0 ? 2 : n > 0.1 ? 0 : n > -0.9 ? 1 : 3];
  };
  // o.wash (瑞哲's tee, src/entities/npcs/Ruizhe.js): acid-washed cotton — the shirt lightened in soft blotches
  const washed = o.wash ? shirt.clone().offsetHSL(0, 0, 0.11) : null,
    _w = new THREE.Color();
  const washAt = (i) => {
    const x = out.pos[i * 3],
      y = out.pos[i * 3 + 1],
      z = out.pos[i * 3 + 2];
    const n =
      Math.sin(x * 31 + Math.sin(y * 23) * 2) +
      Math.sin(y * 29 + z * 17) +
      Math.sin(z * 37 + x * 13 + 0.7);
    return _w.copy(shirt).lerp(washed, Math.min(1, Math.max(0, (n + 0.6) / 2.2)));
  };
  const paint = (over) => {
    const col = body.g.attributes.color,
      { ref, ao } = body;
    for (let i = 0; i < ref.length; i++) {
      let c = over.get(ref[i]) || ref[i];
      const k = ao[i];
      if (washed && !over.has(shirt) && ref[i] === shirt) c = washAt(i);
      if (CAMO && !over.has(ref[i]) && ((ref[i] === shirt && !camoBottom) || ref[i] === bottom))
        c = camoAt(i);
      col.setXYZ(i, c.r * k, c.g * k, c.b * k);
    }
    col.needsUpdate = true;
  };
  paint(new Map());
  const mesh = new THREE.SkinnedMesh(g, MAT);
  mesh.castShadow = true;
  root.add(mesh);
  // bind with the mesh's real world matrix (it includes root.scale, the height): with a stale identity matrix the
  // skinned torso, arms and legs ignored the height and only the rigid head, hands and shoes were scaled — a tall
  // person got a long neck, a short one a head sunk into the shoulders
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  mesh.userData.body = body;
  // recolour (e.g. a crew shirt): map = { shirt, bottom }; {} restores the original clothes
  mesh.userData.recolor = (map) => {
    const over = new Map();
    if (map.shirt) {
      over.set(shirt, new THREE.Color(map.shirt));
      over.set(shirt2, new THREE.Color(map.shirt)); // a uniform covers the pattern too
    }
    if (map.bottom) {
      over.set(bottom, new THREE.Color(map.bottom));
      over.set(pants2, new THREE.Color(map.bottom)); // a uniform covers the pattern too
    }
    paint(over);
  };
  return mesh;
}

// ---- the rigid parts into the skinned body (#483) ----
// A figure's head (merged per material by mergeHead in src/entities/Character.js), hands, shoes, bag, jacket, hat … are
// plain meshes hanging off its joints, each drawn on its own: 10–25 draws per person, many of them again in the sun's
// shadow. Here every plain part (one opaque untextured MeshStandardMaterial) becomes skinned geometry with all its weight
// on the object it hangs from (its parent: a joint the skeleton didn't have yet — a finger, a hat — becomes a bone), so
// it moves exactly as before in any pose, animation or ragdoll, but is drawn with the body. Its colour goes into the
// vertex colours, its roughness / metalness into `surf` (surfaceMat). They come out as the parts were drawn: with the
// body (casts a shadow), as one mesh of the small casters (shoes, soles, hands …: below high quality the shadow pass
// skips casters that small, src/graphics/ShadowFix.js tinyCaster — merged into the body they would suddenly cast), as
// one details mesh (no shadow, hidden at distance by ch.setDetail) and as one more without a shadow (a hat).
// Everything else stays as it is: textured or see-through parts (prints, logos, lenses), skip (the eyelids: they
// blink), hidden ones, meshes with things hanging off them.
const BASE_COMPILE = THREE.Material.prototype.onBeforeCompile;
const BASE_RENDER = THREE.Object3D.prototype.onBeforeRender;
const NO_MAPS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
  'lightMap',
  'bumpMap',
  'displacementMap',
  'envMap',
];
function plainPart(o, body) {
  const m = o.material,
    g = o.geometry;
  return (
    o.isMesh &&
    !o.isSkinnedMesh &&
    !o.isInstancedMesh &&
    !Array.isArray(m) &&
    m.type === 'MeshStandardMaterial' &&
    !m.vertexColors &&
    NO_MAPS.every((k) => !m[k]) &&
    (m.emissive.getHex() === 0 || m.emissiveIntensity === 0) &&
    !m.transparent &&
    m.opacity === 1 &&
    m.alphaTest === 0 &&
    m.side === THREE.FrontSide &&
    !m.flatShading &&
    !m.wireframe &&
    m.depthTest &&
    m.depthWrite &&
    m.colorWrite &&
    !m.polygonOffset &&
    m.blending === THREE.NormalBlending &&
    m.toneMapped &&
    m.fog &&
    m.envMapIntensity === MAT.envMapIntensity &&
    m.onBeforeCompile === BASE_COMPILE &&
    o.onBeforeRender === BASE_RENDER &&
    o.renderOrder === 0 &&
    o.receiveShadow === body.receiveShadow &&
    o.layers.mask === body.layers.mask &&
    // a mirrored part (negative scale) is drawn with its faces flipped by three.js; baked into the body it would not be
    o.matrixWorld.determinant() > 0 &&
    !o.children.length &&
    !g.morphAttributes.position &&
    g.drawRange.start === 0 &&
    g.drawRange.count === Infinity &&
    !!g.attributes.position &&
    !!g.attributes.normal
  );
}
const _m = new THREE.Matrix4(),
  _n = new THREE.Matrix3(),
  _p = new THREE.Vector3();
// parts -> arrays in the body's bind space (the figure still stands in the pose it was bound in)
function bake(parts, toBind, boneOf) {
  const a = { pos: [], nor: [], col: [], surf: [], si: [], sw: [], idx: [] };
  for (const o of parts) {
    const g = o.geometry,
      pos = g.attributes.position,
      nor = g.attributes.normal,
      m = o.material,
      bone = boneOf(o),
      base = a.pos.length / 3;
    _m.multiplyMatrices(toBind, o.matrixWorld);
    _n.getNormalMatrix(_m);
    const c = m.color;
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(_m);
      a.pos.push(_p.x, _p.y, _p.z);
      _p.fromBufferAttribute(nor, i).applyMatrix3(_n).normalize();
      a.nor.push(_p.x, _p.y, _p.z);
      a.col.push(c.r, c.g, c.b);
      a.surf.push(m.roughness, m.metalness);
      a.si.push(bone, 0, 0, 0);
      a.sw.push(1, 0, 0, 0);
    }
    const n = g.index ? g.index.count : pos.count;
    for (let i = 0; i < n; i++) a.idx.push(base + (g.index ? g.index.getX(i) : i));
  }
  return a;
}
// 0..1 values as normalized 16-bit integers (half the bytes of floats; the step, 1/65535, is far below what shows on
// screen). sumTo1: skin weights — the largest of each four takes the rounding so they still add up to exactly 1
function unorm16(values, itemSize, sumTo1 = false) {
  const q = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) q[i] = Math.round(values[i] * 65535);
  if (sumTo1)
    for (let i = 0; i < q.length; i += itemSize) {
      let sum = 0,
        top = i;
      for (let k = i; k < i + itemSize; k++) {
        sum += q[k];
        if (q[k] > q[top]) top = k;
      }
      q[top] += 65535 - sum;
    }
  return new THREE.Uint16BufferAttribute(q, itemSize, true);
}
// a merged figure's geometry, compact: position and normal as floats, colour, surface and skin weights as 16-bit
// fractions, bone indices as bytes — about 46 bytes a vertex instead of 64
function geometryOf(a) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3));
  g.setAttribute('color', unorm16(a.col, 3));
  g.setAttribute('surf', unorm16(a.surf, 2));
  // bone indices fit a byte (a figure has 13 joints, the hero's fingers make it ~40)
  let top = 0;
  for (const b of a.si) if (b > top) top = b;
  g.setAttribute(
    'skinIndex',
    top < 256 ? new THREE.Uint8BufferAttribute(a.si, 4) : new THREE.Uint16BufferAttribute(a.si, 4)
  );
  g.setAttribute('skinWeight', unorm16(a.sw, 4, true));
  g.setIndex(a.idx);
  g.computeBoundingSphere();
  return g;
}
// the body's own arrays followed by the parts'
function appendTo(g, a) {
  const out = { pos: [], nor: [], col: [], surf: [], si: [], sw: [], idx: [] };
  const take = (name, key) => {
    const at = g.attributes[name],
      n = at.count * at.itemSize;
    for (let i = 0; i < n; i++)
      out[key].push(
        at.normalized ? THREE.MathUtils.denormalize(at.array[i], at.array) : at.array[i]
      );
    for (const v of a[key]) out[key].push(v);
  };
  take('position', 'pos');
  take('normal', 'nor');
  take('color', 'col');
  take('surf', 'surf');
  take('skinIndex', 'si');
  take('skinWeight', 'sw');
  const n = g.attributes.position.count;
  for (const i of g.index.array) out.idx.push(i);
  for (const i of a.idx) out.idx.push(i + n);
  return geometryOf(out);
}

// ch: { root, bodyMesh, details } (details is the figure's own array: ch.setDetail shows / hides what is in it);
// skip: meshes that must stay as they are
export function mergeRigidParts(ch, skip = new Set()) {
  const mesh = ch.bodyMesh,
    body = mesh?.userData.body;
  if (!body) return;
  const { root, details } = ch;
  root.updateMatrixWorld(true);
  const isDetail = new Set(details);
  const lists = { body: [], tiny: [], detail: [], flat: [] };
  root.traverse((o) => {
    if (o === mesh || skip.has(o) || !plainPart(o, mesh)) return;
    for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return;
    if (isDetail.has(o)) {
      if (!o.castShadow) lists.detail.push(o);
    } else if (!o.castShadow) lists.flat.push(o);
    else lists[tinyCaster(o) ? 'tiny' : 'body'].push(o);
  });
  for (const k of ['tiny', 'detail', 'flat']) if (lists[k].length < 2) lists[k].length = 0; // one for one: no gain
  const all = [...lists.body, ...lists.tiny, ...lists.detail, ...lists.flat];
  if (!all.length) return;
  // a part moves with what it hangs from: that is its bone
  const bones = mesh.skeleton.bones.slice(),
    index = new Map(bones.map((b, i) => [b, i]));
  for (const o of all)
    if (!index.has(o.parent)) {
      index.set(o.parent, bones.length);
      bones.push(o.parent);
    }
  const old = mesh.skeleton;
  const skeleton = new THREE.Skeleton(bones); // inverses from the bones as they stand: the pose the body was bound in
  const toBind = new THREE.Matrix4().copy(mesh.matrixWorld).invert(),
    boneOf = (o) => index.get(o.parent);
  if (lists.body.length) {
    const a = bake(lists.body, toBind, boneOf);
    const g = appendTo(body.g, a);
    body.g.dispose();
    body.g = mesh.geometry = g; // a recolour repaints the body's own vertices (body.ref); the parts keep their colours
  }
  mesh.bind(skeleton, mesh.matrixWorld);
  mesh.boundingSphere = mesh.boundingBox = null;
  old.dispose();
  for (const [list, kind] of [
    [lists.tiny, 'tiny'],
    [lists.detail, 'detail'],
    [lists.flat, 'flat'],
  ]) {
    if (!list.length) continue;
    const sm = new THREE.SkinnedMesh(geometryOf(bake(list, toBind, boneOf)), MAT);
    sm.castShadow = kind === 'tiny';
    sm.userData.tinyCaster = kind === 'tiny';
    sm.userData.merged = true; // its own geometry: Character.js ch.dispose frees it
    root.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    if (kind === 'detail') details.push(sm);
  }
  for (const o of all) {
    o.parent.remove(o);
    if (o.userData.merged) o.geometry.dispose(); // a merged head part's own geometry; shared ones stay
    const i = details.indexOf(o);
    if (i >= 0) details.splice(i, 1);
  }
}
