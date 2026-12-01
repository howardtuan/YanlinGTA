import * as THREE from 'three';
import { surfaceAt } from '../world/Terrain.js';
import { Nano } from '../ui/phone/Nano.js';
import { QUALITY, Q_NAME, AUTO_TUNING } from './GraphicsConfig.js';
import { deferredSheets, stepDeferredAtlas } from '../world/Kit.js';

const lerp = (a, b, t) => a + (b - a) * t;

// quality setting: 'xlow' | 'low' | 'medium' | 'high' | 'ultra', the level the player last picked (settings.quality);
// unset, an old 'auto' or anything else means the device's default (PerfProfile defaultQuality: mobile low, desktop
// medium). The level never changes by itself in play (#473): switching it mid-game rebuilds shaders, the sky
// environment and the post pipeline (a visible hitch), and materials / MSAA / crowds only apply after a restart
// anyway. Instead, lowFpsHint suggests a lower level once a session when open-world play keeps dropping frames.
// What each level draws is declared in src/core/GraphicsConfig.js (PRESETS, the display settings SSOT); the player
// can override single settings on top (game.applyDisplaySettings). game.gfx is the resolved configuration.
export { QUALITY, Q_NAME };

const tuning = (device) => AUTO_TUNING[device] || AUTO_TUNING.desktop;
const qIdx = (q) => QUALITY.indexOf(q);

// low-FPS hint state machine (pure, unit-tested: tests/unit/low-fps-hint.test.js)
export const HINT_WARM_MS = 3000, // after a (re)start of sampling, ignore the first frames
  HINT_WINDOW_MS = 3000,
  HINT_SLOW_MS = 12000; // this long in a row under the device's hintFps -> suggest a lower level
export const newLowFps = () => ({ warm: 0, t: 0, sum: 0, n: 0, slowMs: 0, slowSum: 0, slowN: 0 });
// forget the slow streak (paused sampling, a level change, dynamic resolution still above its floor)
export const lowFpsReset = (H) => {
  H.warm = H.t = H.sum = H.n = H.slowMs = H.slowSum = H.slowN = 0;
};
// feed one frame; returns the average fps of the slow streak once it has lasted HINT_SLOW_MS (null otherwise)
export function lowFpsStep(H, frameMs, hintFps) {
  if (!(frameMs > 0) || frameMs > 250) return null; // tab was in the background
  if ((H.warm += frameMs) < HINT_WARM_MS) return null;
  H.t += frameMs;
  H.sum += frameMs;
  H.n++;
  if (H.t < HINT_WINDOW_MS) return null;
  const win = H.t,
    fps = 1000 / (H.sum / H.n);
  H.slowSum += H.sum;
  H.slowN += H.n;
  H.t = H.sum = H.n = 0;
  if (fps >= hintFps) {
    H.slowMs = H.slowSum = H.slowN = 0;
    return null;
  }
  if ((H.slowMs += win) < HINT_SLOW_MS) return null;
  const avg = 1000 / (H.slowSum / H.slowN);
  H.slowMs = H.slowSum = H.slowN = 0;
  return avg;
}
// the level to suggest from q: the device's highest recommended level when q is above the 手機建議 / 電腦建議 box,
// else one level down; null at 超低 (nothing lower to suggest)
export function lowFpsTarget(q, profile = {}) {
  const i = qIdx(q);
  if (i <= 0) return null;
  const rec = (profile.recommended || []).filter((x) => QUALITY.includes(x));
  const top = rec.length ? Math.max(...rec.map(qIdx)) : -1;
  return QUALITY[top >= 0 && i > top ? top : i - 1];
}
// normal open-world play only: not on the computer / a video, the phone, a dialogue, a cut-scene or any other busy
// UI, the mahjong table or 吱吱's film (their own little scenes), and not while Gemini Nano slows the drawing down
export const lowFpsPaused = (game) =>
  game.state !== 'play' ||
  (typeof document !== 'undefined' && document.hidden) ||
  !!game.pc?.isOpen ||
  !!game.videoOpen ||
  !!game.phone?.open ||
  !!game.hud?.inDialog ||
  !!game.uiBusy ||
  !!game.mahjong?.playing ||
  !!game.zzQuest?.film?.active ||
  Nano.active > 0;

// dynamic resolution state machine (pure, unit-tested: tests/unit/auto-quality.test.js)
export const DRS_WARM_MS = 3000,
  DRS_WINDOW_MS = 2000,
  DRS_DOWN = 0.1,
  DRS_UP = 0.05,
  DRS_UP_HOLD_MS = 6000; // after any change, wait this long before stepping up again (no see-sawing)
export const newDrs = (cap) => ({ cap, scale: cap, t: 0, sum: 0, n: 0, warm: 0, since: 0 });
// dynamic resolution runs when the level asks for it and the player hasn't fixed 清晰度倍率 (nor ?dpr=)
export const drsActive = (game) =>
  !!game.gfx?.dynRes &&
  game.state === 'play' &&
  !(game.settings?.gfx && 'dprCap' in game.settings.gfx) &&
  !(game._gfxOpts?.url && 'dprCap' in game._gfxOpts.url);
// feed one frame; returns the new scale when it changes (null otherwise)
export function drsStep(D, frameMs, min, cap, tune = AUTO_TUNING.desktop) {
  if (!(frameMs > 0) || frameMs > 250) return null;
  D.since += frameMs;
  if ((D.warm += frameMs) < DRS_WARM_MS) return null;
  D.t += frameMs;
  D.sum += frameMs;
  D.n++;
  if (D.t < DRS_WINDOW_MS) return null;
  const fps = 1000 / (D.sum / D.n);
  D.t = D.sum = D.n = 0;
  let next = D.scale;
  if (fps < tune.drsDownFps) next = Math.max(min, D.scale - DRS_DOWN);
  else if (fps >= tune.drsUpFps && D.since >= DRS_UP_HOLD_MS)
    next = Math.min(cap, D.scale + DRS_UP);
  next = Math.round(next * 100) / 100;
  if (next === D.scale) return null;
  D.since = 0;
  return next;
}

// the level to start with: the player's last pick, else the device's default (an old 'auto' or a broken value too)
export function resolveQuality(q, _s, profile = {}) {
  if (QUALITY.includes(q)) return q;
  return QUALITY.includes(profile.defaultQuality) ? profile.defaultQuality : 'low';
}

export class GameLoop {
  constructor(game) {
    this.game = game;
    this.running = false;
    this.rafId = null;
    this._lodT = 0;
  }

  start() {
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  // the pixel ratio actually drawn: dprCap, or the dynamic resolution scale while it runs (drsStep)
  pixelRatio() {
    const G = this.game.gfx,
      s = this.game._drs?.scale;
    return Math.min(devicePixelRatio, s != null && drsActive(this.game) ? s : G.dprCap);
  }

  // dynamic resolution (low / xlow, #438): every DRS_WINDOW_MS of play the average frame decides whether the pixel
  // ratio steps down (frames too long) or creeps back up (plenty of headroom) between gfx.dprMin and gfx.dprCap
  dynamicResolution(frameMs) {
    const game = this.game;
    if (!drsActive(game) || document.hidden) return;
    const G = game.gfx;
    const D = game._drs && game._drs.cap === G.dprCap ? game._drs : (game._drs = newDrs(G.dprCap));
    const next = drsStep(D, frameMs, G.dprMin, G.dprCap, tuning(game.perfProfile?.device));
    if (next == null) return;
    const before = this.game.renderer.getPixelRatio();
    D.scale = next;
    const pr = this.pixelRatio();
    if (pr === before) return;
    game.renderer.setPixelRatio(pr);
    game.renderer.setSize(innerWidth, innerHeight);
    game.post.setSize(innerWidth, innerHeight);
  }

  // view distance, fog, shadows and the distant skyline follow the display settings (game.gfx)
  applyQuality() {
    const game = this.game;
    const G = game.gfx;
    game.camera.far = G.far;
    game.camera.updateProjectionMatrix();
    game.skySys.fogK = G.fogScale;
    game.viewK = G.viewScale;
    if (game.traffic) game.traffic.viewK = G.viewScale;
    if (game.peds) game.peds.viewK = G.viewScale;
    if (game.world?.vegetation) game.world.vegetation.viewDist = 700 * G.viewScale; // tree chunks
    // outer fill buildings (src/world/MapBuilder.js Geo.routed) are not drawn where the fog hides them: the camera
    if (game.world) game.world.viewer = game.camera;
    if (game.skyline) game.skyline.scale.setScalar(Math.min(1, (G.far * 0.92) / 2000)); // the backdrop sits 1.5-2 km out
    const sh = game.renderer.shadowMap,
      on = G.shadows !== 'off',
      type = G.shadows === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    if (sh.enabled !== on || (on && sh.type !== type)) {
      sh.enabled = on;
      sh.type = type;
      game.skySys.sun.castShadow = on;
      this.recompile();
    }
  }

  // every material builds its shader again on its next draw (shadow / environment on-off changes their defines)
  recompile() {
    this.game.scene.traverse((o) => {
      const m = o.material;
      if (m)
        (Array.isArray(m) ? m : [m]).forEach((x) => {
          x.needsUpdate = true;
        });
    });
  }

  // live display settings (src/core/GraphicsConfig.js LIVE_KEYS): pixel ratio, sun shadows, sky environment light,
  // post-processing, lamp lights, view distance and fog. prev: the configuration before the change (or null)
  applyDisplay(prev) {
    const game = this.game,
      G = game.gfx;
    if (!prev || prev.dprCap !== G.dprCap) {
      game.renderer.setPixelRatio(this.pixelRatio());
      game.renderer.setSize(innerWidth, innerHeight);
    }
    game.skySys.setShadowQuality(G.shadows);
    game.renderer.shadowMap.autoUpdate = G.shadowRate === 1;
    game.post.setQuality(G.postFx);
    game.post.setSize(innerWidth, innerHeight);
    game.world?.setLampLights?.(G.nightLamps);
    if (!prev || prev.envLight !== G.envLight) {
      game.skySys.setEnvMode(G.envLight);
      if (prev) this.recompile();
    }
    this.applyQuality();
  }

  // 低 FPS 建議 (#473), instead of switching the level by itself: in normal open-world play only (lowFpsPaused), above
  // 超低, and with dynamic resolution (low / xlow) already at its floor, 12 s in a row under the device's hintFps
  // (GraphicsConfig AUTO_TUNING: phones 20 fps, desktops 25) shows one toast suggesting a lower level. Once a
  // session; any level change (the player picking one in 設定) starts the count again.
  lowFpsHint(frameMs) {
    const game = this.game;
    if (this._hintShown) return;
    const H = this._hint || (this._hint = newLowFps());
    if (lowFpsPaused(game) || qIdx(game.quality) <= 0) return lowFpsReset(H);
    if (drsActive(game) && !(game._drs && game._drs.scale <= game.gfx.dprMin + 1e-3))
      return lowFpsReset(H);
    const fps = lowFpsStep(H, frameMs, tuning(game.perfProfile?.device).hintFps);
    if (fps == null) return;
    const to = lowFpsTarget(game.quality, game.perfProfile);
    if (!to) return;
    this._hintShown = true;
    game.hud.toast(
      `畫面偏卡（${Math.round(fps)} fps），建議到「設定 → 畫質」調成「${Q_NAME[to]}」`,
      'bad',
      6000
    );
  }

  // live quality switch: the level's preset (plus the player's overrides) for every live display setting
  setQuality(q) {
    const game = this.game;
    if (!QUALITY.includes(q) || q === game.quality) return;
    const prev = game.gfx;
    game.quality = q;
    if (this._hint) lowFpsReset(this._hint); // a new level: the low-FPS count starts again
    game.gfx = game.resolveGfx();
    this.applyDisplay(prev);
  }

  updateSky(dt) {
    const game = this.game;
    const t =
      (game.state === 'title' || game.state === 'bench') && game._titlePos
        ? game._titlePos
        : game.player.worldPos();
    const p = { x: t.x, y: surfaceAt(t.x, t.z), z: t.z };
    game.skySys.update(dt, game.clock, p, game.time || 0);
    game.night = game.skySys.night;
    game.renderer.toneMappingExposure = lerp(1.0, 1.12, game.night);
    if (game.skyline) {
      const cp = game.camera.position,
        gy0 = surfaceAt(cp.x, cp.z);
      // backdrop only reads right from street height; from high above it floats
      game.skyline.visible = cp.y - gy0 < 80;
      if (game.skyline.visible) {
        game.skyline.position.set(cp.x, gy0, cp.z);
        game.skyline.userData.update(game.scene.fog.color);
      }
    }
  }

  // far vehicles (> ~30 m from the camera) draw one baked mesh instead of their parts (src/entities/Vehicles.js lod)
  vehicleLod(dt) {
    const game = this.game;
    if ((this._lodT = (this._lodT || 0) + dt) < 0.25 || !game.traffic) return;
    this._lodT = 0;
    const c = game.camera.position,
      night = game.night || 0;
    const each = (list) => {
      for (const v of list)
        v.lod?.(
          Math.hypot(v.mesh.position.x - c.x, v.mesh.position.y - c.y, v.mesh.position.z - c.z),
          night
        );
    };
    each(game.vehicles);
    each(game.traffic.agents);
    if (game.race) each(game.race.vehicles());
  }

  titleCam(dt) {
    const game = this.game;
    game.titleT += dt;
    const t = game.world.named['鐘塔'] || { x: 0, z: 100 };
    const a = game.titleT * 0.06,
      ty = t.base ?? surfaceAt(t.x, t.z);
    game.camera.position.set(
      t.x + Math.sin(a) * 60,
      ty + 26 + Math.sin(a * 0.7) * 6,
      t.z + Math.cos(a) * 60
    );
    game.camera.lookAt(t.x - 10, ty + 14, t.z);
    game._titlePos = { x: t.x, z: t.z };
    game.clock = 17 * 60 + 35;
    game.traffic.update(dt, { pos: new THREE.Vector3(t.x, 0, t.z), vehicle: null }, null);
    game.peds.update(dt, { pos: new THREE.Vector3(t.x, 0, t.z) }, game.world.collision);
  }

  loop() {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(() => this.loop());
    const game = this.game;
    const now = performance.now();
    const perf = game.perfHud?.level !== 'off' ? game.perfHud : null; // 設定 → 效能顯示 (src/core/PerfHud.js)
    perf?.frameStart(now);
    // 效能測試 (src/systems/Benchmark.js) measures every frame of its run
    const bench = game.state === 'bench' ? game.bench : null;
    bench?.frameStart(now);
    if (game.state === 'play') {
      this.dynamicResolution(now - game.last);
      this.lowFpsHint(now - game.last);
    }
    const dt = Math.min(0.05, (now - game.last) / 1000);
    game.last = now;
    game.time = (game.time || 0) + dt;
    if (game.input) {
      game.input.pollPad(dt);
      game.menuManager?.padMenus();
      game.prompts?.tick();
    }
    if (game.state === 'title') this.titleCam(dt);
    else if (game.state === 'bench') game.bench.update(dt);
    // title / benchmark: furniture culling and night window glow run too (no gameplay side effects), so the
    // benchmark measures the same scene the player sees
    if (game.state === 'title' || game.state === 'bench') {
      game.interiors?.updateVisual?.(dt, game);
      game.parkedScooters?.updateVisual(); // parked scooters' distance cull / LOD follow the camera (#471)
    } else if (game.state === 'play') {
      game._update(dt);
    } else if (game.state === 'ending') {
      game.rig.yaw += dt * 0.1;
      game.rig.update(dt, { mdx: 0, mdy: 0 }, game.player, game.world.collision, 1, game.interiors);
    }
    // physics (unless _update already stepped it for the vehicle you ride, see _stepPhysics)
    if (!game._physStepped)
      game._stepPhysics(
        game.state === 'play' || game.state === 'title' || game.state === 'bench' ? dt : 0,
        null
      );
    game._physStepped = false;
    this.updateSky(dt);
    this.vehicleLod(dt);
    // shop-row atlas sheets not drawn yet (#486, src/world/Kit.js): a few ms a frame from the title screen on, nearest
    // first (to where the player starts while the title screen is up, then to the camera), anything within 80 m of that
    // first and with up to 40 ms a frame; all of them before the benchmark measures anything
    if (deferredSheets())
      stepDeferredAtlas(
        game.scene,
        game.state === 'title' ? game.player.worldPos() : game.camera.position,
        {
          // the title screen's camera circles the clock tower; what matters when you press start is the gate
          view: game.state === 'title' ? game.player.worldPos() : game.camera.position,
          budgetMs: game.state === 'title' ? 12 : 6,
          nearCapMs: 40,
          all: game.state === 'bench',
        }
      );
    game.world.update(
      game.time,
      game.night,
      game.clock,
      game.state === 'title' || game.state === 'bench' ? game._titlePos : game.player.worldPos()
    );
    for (const b of game.ballotList) {
      if (!b.taken) {
        b.mesh.rotation.y = game.time * 2 + b.ph;
        b.mesh.position.y = b.y0 + Math.sin(game.time * 3 + b.ph) * 0.15;
      }
    }
    for (const b of game.beams) {
      if (b.visible) b.material.opacity = 0.22 + Math.sin(game.time * 4) * 0.06;
    }
    // gfx.shadowRate 2 draws the sun's shadow map every other frame (30 Hz at 60 fps; shadowMap.autoUpdate is off
    // then, see applyDisplay): the shadow map and its matrix are kept as a pair, so nothing shifts
    if (game.gfx.shadowRate === 2) {
      this._shadowTick = !this._shadowTick;
      if (this._shadowTick) game.renderer.shadowMap.needsUpdate = true;
    }
    perf?.renderStart();
    bench?.renderStart();
    // while the phone's on-device AI (Gemini Nano, on the same GPU) writes a reply, draw ~6 frames a second: the player
    // is frozen with the phone open anyway, and the model answers much sooner
    const yieldGpu =
      Nano.active > 0 &&
      game.phone?.open &&
      !game.player.vehicle &&
      !game._shot &&
      now - (game._drawnAt || 0) < 160;
    // the computer (src/ui/PC.js) and the PYL video cover the whole screen: don't draw the 3D scene behind them at all, so typing
    // in the terminal / notes stays smooth (drawing the campus took ~20 ms a frame and made the keys lag)
    const covered = (game.pc?.isOpen || game.videoOpen) && !game._shot;
    if (!yieldGpu && !covered) {
      game._drawnAt = now;
      game.concerts?.frame(); // YouTube player over the arena's main screen, after the camera has moved
      game.fpv?.renderMirrors(game.renderer); // rear view for the cockpit mirrors
      if (game.mahjong?.playing)
        game.mahjong.render(game.renderer); // 277 麻將: its own little scene (src/systems/mahjong/MahjongScene.js)
      else if (game.zzQuest?.film.active)
        game.zzQuest.film.render(game.renderer); // 吱吱's 武嶺 film: its own little scene
      else {
        // back from the mahjong table (it draws sharper, src/systems/mahjong/MahjongScene.js): the quality's pixel ratio
        const pr = this.pixelRatio();
        if (game.renderer.getPixelRatio() !== pr) {
          game.renderer.setPixelRatio(pr);
          game.post.setSize(innerWidth, innerHeight);
        }
        // 火車經過鐵道旁：地面輕微震動，鏡頭只在這一幀畫的時候微晃，畫完放回去（src/entities/Trains.js shake）
        const sh = game.state === 'play' ? game.trains?.shake || 0 : 0,
          cp = game.camera.position;
        let ox = 0,
          oy = 0;
        if (sh > 0.01) {
          const t = game.time * 60;
          ox = Math.sin(t * 1.7) * 0.024 * sh; // 鐵軌旁約 2.5 cm、249 巷 11 弄約 1 cm
          oy = Math.sin(t * 2.3 + 1) * 0.035 * sh;
          cp.x += ox;
          cp.y += oy;
          game.camera.updateMatrixWorld();
        }
        game.post.render(dt, { night: game.night, sunset: game.skySys.sunset });
        if (ox || oy) {
          cp.x -= ox;
          cp.y -= oy;
          game.camera.updateMatrixWorld();
        }
      }
    }
    perf?.frameEnd(now);
    bench?.frameEnd(now);
    if (game._shot) {
      const cb = game._shot;
      game._shot = null;
      cb(game.renderer.domElement.toDataURL('image/jpeg', 0.85));
    }
    game.input.endFrame();
  }
}
