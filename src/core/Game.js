import * as THREE from 'three';
import { buildWorld, buildSkyline, mulberry32, LABEL_LAYER } from '../world/MapBuilder.js';
import { installShadowDepth } from '../graphics/ShadowFix.js';
import { installVisibleMatrices } from '../graphics/VisibleMatrices.js';
import { Vehicle, sameLevel, bodyGap } from '../entities/Vehicles.js';
import { Traffic, Peds } from '../entities/NPC.js';
import { Trains } from '../entities/Trains.js';
import { buildRailway } from '../world/Railway.js';
import { Player, CameraRig } from '../entities/Player.js';
import { Input } from './Input.js';
import { Audio, loadSettings, saveSettings } from '../systems/AudioSystem.js';
import {
  buildInteriors,
  imFootprint,
  sacTrimmedPts,
  MCD_SPEC,
  GUARD_SPECS,
  guardFootprint,
  mainGateLawn,
  mainGateKeep,
  MAIN_GATE,
  IM_SPEC,
  YH_SPEC,
  yhFootprint,
  yhOutline,
} from '../world/Interiors.js';
import {
  zoneDrops,
  zoneOwnSigns,
  zonesFix,
  zonesAdd,
  zonesLook,
  zoneFootprints,
  zonesTerrain,
  zoneTrees,
  zoneVegHide,
  zoneTreeHide,
} from '../world/zones/Zones.js';
import { GD_SPEC, gordonOutline } from '../world/buildings/GordonShop.js';
import { HUD } from '../ui/HUD.js';
import { Missions, SPEECH } from '../systems/MissionSystem.js';
import { createCharacter, randomStudent } from '../entities/Character.js';
import { loadTerrain, surfaceAt } from '../world/Terrain.js';
import { SkySystem } from '../graphics/SkySystem.js';
import { PostFX } from '../graphics/PostFX.js';
import { installOpaqueSort } from '../graphics/RenderSort.js';
import { setSurfaceDetail } from '../graphics/Textures.js';
import { AimGlow } from '../graphics/AimGlow.js';
import { Phone } from '../ui/phone/Phone.js';
import { GateDuty } from '../systems/minigames/GateDuty.js';
import { McShift } from '../systems/minigames/McShift.js';
import { Massage } from '../systems/minigames/Massage.js';
import { Prompts, dual } from '../ui/Prompts.js';
import { writeSave } from '../systems/SaveSystem.js';
import { PC } from '../ui/PC.js';
import { Detective } from '../systems/minigames/Detective.js';
import { AutoSolve } from '../systems/AutoSolve.js';
import { Sunday } from '../systems/minigames/Sunday.js';
import { CustomNpcs } from '../entities/npcs/CustomNPCs.js';
import { Wardrobe } from '../ui/Wardrobe.js';
import { Nav } from '../systems/Navigation.js';
import { Airdrop } from '../systems/minigames/Airdrop.js';
import { Drone } from '../entities/Drone.js';
import { PhotoMode } from '../ui/PhotoMode.js';
import { Market } from '../systems/StockMarket.js';
import { Race } from '../systems/minigames/Race.js';
import { Friends } from '../ui/phone/Friends.js';
import { TeaShop } from '../systems/minigames/TeaShop.js';
import { garryOutline } from '../world/buildings/GarryHome.js';
import { clubFootprint } from '../world/buildings/ClubRoom.js';
import { ClubMembers } from '../entities/npcs/ClubMembers.js';
import { XmasPudding } from '../entities/XmasPudding.js';
import { Concerts } from '../systems/minigames/Concert.js';
import { Garry } from '../entities/npcs/Garry.js';
import { Jianyu } from '../entities/npcs/Jianyu.js';
import { Houshe } from '../entities/npcs/Houshe.js';
import { Zz } from '../entities/npcs/Zz.js';
import { ZzInjury } from '../systems/quests/ZzInjury.js';
import { DormMahjong } from '../systems/mahjong/Mahjong.js';
import { TzuyuWagyu } from '../systems/quests/TzuyuWagyu.js';
import { YuluTea } from '../systems/quests/YuluTea.js';
import { Yulu } from '../entities/npcs/Yulu.js';
import { Richard } from '../entities/npcs/Richard.js';
import { Howard } from '../entities/npcs/Howard.js';
import { HowardTwoSum } from '../systems/quests/HowardTwoSum.js';
import { PinHan } from '../entities/npcs/PinHan.js';
import { PinHanCar } from '../systems/quests/PinHanCar.js';
import { PinHanRide } from '../systems/minigames/PinHanRide.js';
import { Ruizhe } from '../entities/npcs/Ruizhe.js';
import { serviceTick, serviceName } from '../entities/npcs/Service.js';
import { Mingshan } from '../entities/npcs/Mingshan.js';
import { YeeMing } from '../entities/npcs/Yeeming.js';
import { Gordon } from '../entities/npcs/Gordon.js';
import { LibraryLink } from '../world/buildings/Library.js';
import { Hank } from '../entities/npcs/Hank.js';
import { FirstPerson } from '../entities/FirstPerson.js';
import { NewsDesk } from '../ui/phone/NewsUI.js';
import { SecretBook } from '../systems/Secrets.js';
import { initKernels } from '../graphics/wasm/kernels.js';
import { Physics, G } from '../physics/Physics.js';
import { solvePersonImpact, solvePersonPersonImpact } from '../physics/ImpactPhysics.js';
import { Chassis } from '../physics/VehPhysics.js';
import { Ragdoll } from '../physics/Ragdoll.js';
import { Walker } from '../entities/Walker.js';
import { buildPhysicsWorld } from '../physics/PhysWorld.js';
import { spawnWorldCones, spawnWorldCrates } from '../world/WorldProps.js';
import { isLunarNewYear, seasonDate } from '../world/Season.js';
import { buildNewYearDecor } from '../world/Festive.js';
import { Firecrackers } from '../systems/Firecrackers.js';

import { GameLoop, resolveQuality } from './GameLoop.js';
import {
  resolveGraphics,
  parseUrlFlags,
  diffFromPreset,
  mergeOverrides,
  reloadPending,
  CROWD_SPEC,
} from './GraphicsConfig.js';
import { MenuManager, lockPointer } from './MenuManager.js';
import { resolveRuntimeProfile } from './PerfProfile.js';
import { createBootDiag } from './BootDiag.js';
import {
  configureGpuMem,
  releaseAtlasSources,
  flushShared,
  gcNudge,
} from '../graphics/GpuMemLifecycle.js';
import { TEX, setKitMaterialMode } from '../world/Kit.js';
import { createLiteMaterials, liteMode } from '../graphics/LiteMaterials.js';
import { PerfHud } from './PerfHud.js';
import { Benchmark } from '../systems/Benchmark.js';
import { VehicleSpawner } from './VehicleSpawner.js';
import { ParkedScooters } from './ParkedScooters.js';
import { Buses } from '../systems/Buses.js';
import { BusRide } from '../systems/BusRide.js';
import { tennisP } from '../world/Tennis.js';
import { COURTS } from '../world/Court.js';
// src/graphics/LiteMaterials.js: how often to look for later-built meshes (a pass only runs when the renderer's
// geometry / program count moved, or every LITE_FULL_MS anyway: a full pass is ~4 ms on a slow CPU)
const LITE_PASS_MS = 2000,
  LITE_FULL_MS = 30000;

const TENNIS_MID = tennisP(18, 7); // the middle of the tennis courts (src/world/Tennis.js)
const BALL_SITES = [COURTS[0].c, COURTS[4].c]; // the east and west basketball / volleyball courts (src/world/Court.js)

const $ = (id) => document.getElementById(id);
const onClick = (id, fn) => {
  const el = $(id);
  if (el) el.onclick = fn;
  else console.warn(`missing #${id}`);
};
const setLoad = (p, t) => {
  const f = $('loadFill');
  if (f) f.style.width = `${p * 100}%`;
  const tx = $('loadText');
  if (tx) tx.textContent = `${t || '載入中 LOADING'} · ${Math.round(p * 100)}%`;
};
// resolves after the browser has painted: an await on a bare requestAnimationFrame resumes inside that frame's
// callbacks, before the paint, so the long synchronous step stage() starts next (buildWorld, buildInteriors) would
// keep the previous loading text on screen for its whole run
const nextFrame = () =>
  new Promise((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
  });
// the same between two zones of build-interiors (#464), but back right after the paint: scheduler.yield()'s
// continuation goes before the page's other waiting tasks (a timer, Chrome tearing down the previous document's
// compositor, which waits for the GPU process to catch up with every texture uploaded so far: seconds on a phone),
// so those run where they always did, after the zones; without scheduler.yield (Safari) a timer as in nextFrame
// ms of zone work between two of those frames; ?zoneyield=<ms> overrides it, ?zoneyield=0 never waits (#464)
const ZONE_YIELD_MS = (() => {
  const v = Number.parseFloat(new URLSearchParams(location.search).get('zoneyield') ?? '');
  return Number.isFinite(v) && v >= 0 ? v : 200;
})();
const zoneFrame = () =>
  new Promise((r) => {
    requestAnimationFrame(() => {
      const y = globalThis.scheduler?.yield;
      if (typeof y === 'function') y.call(globalThis.scheduler).then(r, r);
      else setTimeout(r, 0);
    });
  });

class Game {
  async init() {
    this.gameLoop = new GameLoop(this);
    this.menuManager = new MenuManager(this);
    this.vehicleSpawner = new VehicleSpawner(this);
    this.settings = loadSettings();
    this.perfProfile = resolveRuntimeProfile(this.settings);
    this.bootDiag = createBootDiag({
      diagMode: this.perfProfile.diagMode,
    });
    await this.bootDiag.begin();

    const stage = async (key, p, t) => {
      setLoad(p, t);
      this.bootDiag.checkpoint(key, p, t);
      await nextFrame();
    };

    await stage('fetch-and-wasm', 0.02, '載入地圖資料');
    this.physics = new Physics();
    this.physics.onSound = (kind, mag, x, z) => this.audio?.physImpact?.(kind, mag, x, z);
    const [data, terrain] = await Promise.all([
      fetch(`data/cycu.json${window.__q || ''}`).then((r) => r.json()),
      fetch(`data/terrain.json${window.__q || ''}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      initKernels(),
      this.physics.init(),
    ]);
    loadTerrain(terrain);
    this.data = data;
    this.quality = resolveQuality(this.settings.quality, this.settings, this.perfProfile);
    // display settings (src/core/GraphicsConfig.js): preset < player overrides < URL flags
    this._gfxOpts = { url: parseUrlFlags(location.search) };
    this.gfx = this.resolveGfx();
    this.gfxBuilt = { ...this.gfx }; // the reload-only settings this world is built with
    // crowd / world density (people, traffic, skyline, lighter 補建 rows): read once at load (GraphicsConfig CROWD_SPEC)
    const crowd = (this.crowdSpec = CROWD_SPEC[this.gfx.crowdTier]);

    const keepSyn = (o) => !o.synthetic || (this.gfx.fill && !(crowd.lean && o.lod));
    for (const k of ['buildings', 'areas', 'barriers']) data[k] = data[k].filter(keepSyn);

    const DROP = new Set(zoneDrops());
    data.buildings = data.buildings.filter((b) => !DROP.has(b.id));
    zonesFix(data.buildings);
    zonesAdd(data.buildings);

    for (const b of data.buildings) {
      if (b.name === '資訊管理學系') {
        b.skip = true;
        b.labelH = 13.5;
      }
      if (b.name === '警衛室') b.skip = true;
      if (b.name === '學生活動中心') b.pts = sacTrimmedPts();
      zonesLook(b);
      if (b.id === YH_SPEC.id) {
        b.skip = true;
        b.pts = yhOutline();
      }
      if (b.id === YH_SPEC.next) {
        const c = Math.cos(YH_SPEC.ang),
          s = Math.sin(YH_SPEC.ang),
          ext = YH_SPEC.W * (YH_SPEC.k - 1);
        b.pts = b.pts.map(([x, z]) =>
          (x - YH_SPEC.ox) * c + (z - YH_SPEC.oz) * s < YH_SPEC.W + 0.5
            ? [x + c * ext, z + s * ext]
            : [x, z]
        );
      }
    }

    for (const w of data.barriers) {
      if (
        w.type === 'wall' &&
        w.pts.length < 8 &&
        w.pts.some(([x, z]) => Math.abs(x + 62) < 1.5 && Math.abs(z - 271) < 1.5)
      ) {
        w.skin = 'cycu-brick';
      }
    }
    data.buildings.push({
      id: 'gordon',
      name: '戈登肉鋪',
      kind: 'commercial',
      pts: gordonOutline(),
      h: GD_SPEC.FH + 1.9,
      floors: 1,
      skip: true,
    });

    const OWN_SIGN = new Set([
      '孫師傅牛肉拉麵',
      '茶學苑 Tea Arts',
      '早啊早餐店',
      '新時代眼鏡',
      '得正',
      'mymyfood麥麥屋 24H無人拉麵',
      '天一打字行',
      '經典數位印刷',
      '麻友趣',
      '藍色美而美',
      '陽光煎匙',
      '吉野烤肉飯',
      '原泰阿杜 音樂餐酒館',
      '餡實餃色',
      '桃園中壢大三元麻將會館',
      "丸冰 maru's ice",
      '薰衣草-韓式海苔飯捲',
      '瑞麟美而美',
      '沐樂食堂',
      '墨爾漢堡',
      '晨食司控',
      '8 Code鬆餅',
      '功夫温泉',
      '桌弄',
      'Carousel旋轉木馬兒童服飾',
      '川督極品麻辣臭豆腐',
      '享玩桌遊',
      'AS艾拾金耳采耳專門店',
      '州味涼麵',
      '福祿壽囍鯛魚燒',
      '德式披薩',
      '六季鮮魚湯',
      '熊樂火鍋',
      '一起開丼&Ms.mo 奶酪小姐',
      '漢堡邦',
      '宜珍快餐',
      '艾修通訊',
      '中福鍋燒麵',
      'Master Of Tea 花茶大師',
      '艾尚豆花',
      '食麪',
      '找個地方cafe',
      '咖喱就好啦',
      '全家便利商店',
      '星巴克',
    ]);
    for (const n of zoneOwnSigns()) OWN_SIGN.add(n);
    for (const p of data.pois) if (OWN_SIGN.has(p.name)) p.noSign = true;

    const M = MCD_SPEC;
    const reserved = [
      imFootprint(),
      yhFootprint(),
      garryOutline(YH_SPEC),
      clubFootprint(),
      [
        [M.x0, M.z0],
        [M.x1 + 5, M.z0],
        [M.x1 + 5, M.z1 + 2],
        [M.x0, M.z1 + 2],
      ],
      ...GUARD_SPECS(data).map(guardFootprint),
      mainGateLawn(),
      MAIN_GATE.forecourt,
    ];
    reserved.push(...zoneFootprints(data));
    zonesTerrain(data);

    const keep = [];
    for (const s of GUARD_SPECS(data)) {
      if (s.main) {
        keep.push(...mainGateKeep());
        continue;
      }
      const c = Math.cos(s.ang),
        sn = Math.sin(s.ang),
        w = (x, z) => ({ x: s.x + x * c - z * sn, z: s.z + x * sn + z * c });
      keep.push({ ...w(4.2, 3.6), r: 3 }, { ...w(6.7, 3.6), r: 4.5 });
    }
    {
      const g = data.pois.find((p) => p.name === '舊校門') || { x: -231, z: 39 };
      keep.push({ x: g.x, z: g.z, r: 18 });
    }

    await stage('renderer-and-sky', 0.05, '初始化渲染管線');
    // no stencil buffer (nothing uses one; three r160 asks for it by default), an opaque canvas
    const r = (this.renderer = new THREE.WebGLRenderer({
      antialias: this.gfx.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    }));
    // reading back every shader's compile log is a synchronous GPU round trip: only in development and ?diag
    r.debug.checkShaderErrors = import.meta.env.DEV || this.perfProfile.diagEnabled;
    r.setPixelRatio(this._pixelRatio());
    r.setSize(innerWidth, innerHeight);
    // sun shadows follow gfx.shadows (off on low / xlow): GameLoop.applyQuality switches them live
    r.shadowMap.enabled = this.gfx.shadows !== 'off';
    r.shadowMap.type =
      this.gfx.shadows === 'off' || this.gfx.shadows === 'low'
        ? THREE.PCFShadowMap
        : THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    // gfx.shadowRate 2 draws the sun's shadow map every other frame (GameLoop.loop / applyDisplay switch it live),
    // and every level sorts opaque draws by shader program (src/graphics/RenderSort.js)
    r.shadowMap.autoUpdate = this.gfx.shadowRate === 1;
    installOpaqueSort(r);
    r.domElement.id = 'game';
    this.bootDiag.attachCanvas(r.domElement);
    // canvas textures (src/graphics/GpuMemLifecycle.js): phones store them at texScale, atlas sheets go to the GPU as
    // soon as they are drawn and lose their canvases. Desktops draw the same pixels as before.
    configureGpuMem(this.perfProfile, r);
    // materialMode 'lambert' (low / xlow): walls and ground are Lambert, their textures skip the normal and roughness maps
    setSurfaceDetail(this.gfx.materialMode === 'standard');
    // released canvases cannot be uploaded again after a lost context: start over (the game saves on unload)
    r.domElement.addEventListener('webglcontextrestored', () => location.reload());
    document.getElementById('app').prepend(r.domElement);
    this.scene = new THREE.Scene();
    installShadowDepth(r, this.scene, () => this.gfx.shadows !== 'high');
    this.scene.matrixAutoUpdate = false;
    installVisibleMatrices(this.scene); // world matrices only for visible subtrees (src/graphics/VisibleMatrices.js)
    this.camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.2, 2600);
    this.camera.layers.enable(LABEL_LAYER); // floating name labels (hidden in photo mode)

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.audio?.setEngine(false, 0);
    });
    addEventListener('resize', () => {
      r.setSize(innerWidth, innerHeight);
      this.post?.setSize(innerWidth, innerHeight);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.menuManager.checkRotate();
    });

    this._sky();
    this.post = new PostFX(r, this.scene, this.camera, this.gfx.postFx);
    await stage('build-world', 0.08, '搭建中原大學');

    const featureTrees = (() => {
      const { ox, oz, ang, D } = IM_SPEC,
        c = Math.cos(ang),
        s = Math.sin(ang);
      return [
        [5, D + 13, 'rain', 0.85],
        [41, D + 14, 'rain', 0.8],
        [15, D + 7.5, 'palm', 0.9],
        [31, D + 7.5, 'palm', 0.95],
        [-3, D + 9, 'pine', 0.8],
      ].map(([x, z, kind, sc]) => ({ x: ox + x * c - z * s, z: oz + x * s + z * c, kind, s: sc }));
    })();
    featureTrees.push(...zoneTrees());
    this.world = buildWorld(this.scene, data, (p) => setLoad(0.08 + p * 0.17, '搭建中原大學'), {
      reserved,
      keep,
      low: crowd.lean,
      // world density follows the crowd tier; walls / ground shading follows materialMode
      quality: crowd.world,
      materialMode: this.gfx.materialMode,
      nightLamps: this.gfx.nightLamps,
      featureTrees,
      mainGate: GUARD_SPECS(data)[0],
      vegHide: zoneVegHide(data),
      treeHide: zoneTreeHide(data),
    });
    // 縱貫線的平交道與鐵道圍籬（圍籬的碰撞要在 build-physics 之前加進 world.collision）
    this.railway = buildRailway(this.scene, this.world, data, { low: crowd.lean });
    this.skyline = buildSkyline(this.scene, crowd.skyline);
    this._applyQuality();
    await stage('build-interiors', 0.25, '蓋資管系館、麥當勞、警衛室');
    // low / xlow: the merged building and shop-row surfaces are Lambert too (src/world/Kit.js setKitMaterialMode)
    setKitMaterialMode(this.gfx.materialMode, this.world.lambertSky);
    const interiorStart = this.scene.children.length;
    this.interiors = await buildInteriors(this.scene, data, this.world.collision, {
      createCharacter,
      // the zones are over half of the load (#464): the bar goes 25% -> 78% zone by zone, painted every
      // ZONE_YIELD_MS of work; the frames it waits for stay out of the stage's time (BootDiag waited, I.zoneTimes)
      onProgress: (p, label) => {
        const pct = 0.25 + p * 0.53;
        setLoad(pct, label || '蓋資管系館、麥當勞、警衛室');
        this.bootDiag.progress(pct, label);
      },
      frame: ZONE_YIELD_MS > 0 ? zoneFrame : null,
      yieldMs: ZONE_YIELD_MS,
      onWait: (ms) => this.bootDiag.waited(ms),
      // batch-release one-off shop sign canvases during buildZones while keeping cross-street shared kit textures
      afterZone: () =>
        releaseAtlasSources(this.scene, TEX, {
          minBatch: 80,
          keepReusable: true,
          fromChild: interiorStart,
        }),
    });
    releaseAtlasSources(this.scene, TEX, { fromChild: interiorStart });
    gcNudge(); // Apple WebKit: collect the build's garbage now (GpuMemLifecycle)

    // 市區公車路線（src/systems/Buses.js）：路線與站牌；OSM 沒有的站牌在這裡補（碰撞要在 build-physics 之前、
    // 室內與停放車輛都排好之後加，才不會讓它們重排）
    this.buses = new Buses(this);
    this.buses.stopProps(this.scene, this.world.collision);
    await stage('build-physics', 0.78, '建立物理碰撞世界');
    try {
      this.physStats = buildPhysicsWorld(this.physics, this.world.collision, this.interiors);
    } catch (e) {
      console.warn('物理世界建立失敗，遊戲改用原本的碰撞', e);
      try {
        this.physics.world?.free();
      } catch (_e2) {}
      this.physics.world = null;
    }
    this.railway?.gateCollision(this.world.collision, this.physics); // 平交道柵欄桿：要在 Rapier 牆做完之後才加
    this.worldCones = spawnWorldCones(this.scene, this.physics, this.interiors.cones);
    this.worldCrates = spawnWorldCrates(this.scene, this.physics, this.interiors.crates);
    await stage('spawn-entities', 0.81, '召喚同學與機車');
    this.input = new Input(this.renderer.domElement);
    this.audio = new Audio(this.settings);
    this.hud = new HUD(this.world);
    this.player = new Player(this.scene);
    this.rig = new CameraRig(this.camera);
    this.fpv = new FirstPerson(this);
    this.rig.fpv = this.fpv;
    this.aimGlow = new AimGlow(this.scene); // golden halo on what the crosshair picked for E
    this._aimRay = { o: this.camera.position, d: new THREE.Vector3(), floor: 0 };
    this.traffic = new Traffic(this.scene, this.world, crowd.traffic);
    this.peds = new Peds(this.scene, this.world, crowd.peds);
    this.traffic.viewK = this.peds.viewK = this.viewK;

    {
      const cf = new THREE.Vector3();
      this.traffic.inView = (p) => {
        const c = this.camera.position,
          dx = p.x - c.x,
          dz = p.z - c.z,
          d = Math.hypot(dx, dz);
        if (d > 150) return false;
        if (d < 4) return true;
        this.camera.getWorldDirection(cf);
        const l = Math.hypot(cf.x, cf.z) || 1;
        return (dx * cf.x + dz * cf.z) / (d * l) > Math.cos(1.22);
      };
    }
    this.peds.inView = this.traffic.inView;
    this.traffic.peds = this.peds;
    // 火車照台鐵班表開過（src/entities/Trains.js）；平交道關著時車流停在停止線前
    {
      const date = seasonDate(),
        day = date.getDay();
      this.trains = new Trains(this.scene, this.railway, {
        weekend: day === 0 || day === 6,
        low: crowd.lean,
        day: date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate(), // 今天哪幾班是貨物列車
      });
      this.traffic.gates = this.peds.gates = this.railway.gates;
    }
    this.vehicles = [];
    this.npcs = [];
    this.votes = 0;
    this.ballotsTaken = 0;
    this.clock = 17 * 60 + 20;
    this.playTime = 0;
    this.money = 200;
    this.ledger = [{ what: '媽媽給的零用錢', n: 200, at: this.clock }];
    this.hud.setMoney(this.money);

    this.phone = new Phone(this);
    this.job = new McShift(this);
    this.gate = new GateDuty(this);
    this.race = new Race(this);
    this.pc = new PC(this);
    this.detective = new Detective(this);
    this.autoSolve = new AutoSolve(this); // 一鍵通關 for the SQL cases and Two Sum (src/systems/AutoSolve.js)
    this.wardrobe = new Wardrobe(this);
    this.nav = new Nav(this);
    this.airdrop = new Airdrop(this);
    this.drone = new Drone(this);
    this.photo = new PhotoMode(this);
    this.market = new Market(this);
    this.news = new NewsDesk(this);
    this.secrets = new SecretBook(this); // 🏆 隱藏成就 (src/systems/Secrets.js)
    this.library = new LibraryLink(this);
    this.gordon = new Gordon(this);
    this.friends = new Friends(this);
    this.customNpcs = new CustomNpcs(this);
    this.hank = new Hank(this);
    this.concerts = new Concerts(this);
    this.tea = new TeaShop(this);
    this.massage = new Massage(this); // 涼韌足體養生（新中北路）：付錢按摩，走路跑步加速一段時間

    this.hud.onPin = (p) => {
      if (p) this.nav.set(p.x, p.z);
      else this.nav.clear();
      $('bmClear')?.classList.toggle('hidden', !this.nav.target);
    };
    onClick('bmClose', () => this.closeMap());
    // 手機沒有 M 鍵：點小地圖打開大地圖（跟按 M 一樣）
    onClick('minimapWrap', () => {
      if (this.state === 'play' && !this.phone.open && !this.hud.bigOpen) this.openMap('minimap');
    });
    onClick('bmClear', () => {
      this.nav.clear();
      $('bmClear').classList.add('hidden');
    });

    this.input.padDriving = () => !!this.player.vehicle;
    this.input.padContext = () =>
      this.race.state === 'results' || this.race.state === 'pick'
        ? 'race'
        : this.hud.bigOpen
          ? 'map'
          : this.phone.open
            ? 'phone'
            : this.gate.active
              ? 'gate'
              : this.job.active
                ? 'job'
                : this.mahjong?.playing
                  ? 'mahjong'
                  : 'play';
    this.prompts = new Prompts(this.input, () => ({
      ctx: this.input.padContext(),
      vehicle: !!this.player.vehicle,
    }));
    this.hud.keyLabel = (kb, pad) => (this.prompts.pad ? this.prompts.label(pad) : kb);
    this.input.onDevice = (d, id) => this.prompts.setPad(d === 'pad', id);
    this.input.onPad = (on, id) => {
      if (on) {
        this.prompts.setPad(true, id);
        this.hud.toast(
          `🎮 搖桿已連線：左搖桿移動、右搖桿視角、${this.prompts.label('A')} 互動／對話`,
          'good',
          3200
        );
      } else {
        this.input._use('kb');
        this.hud.toast('🎮 搖桿已中斷', 'bad', 3200);
      }
    };

    this.eggs = (this.data.eggs || []).map((e) => ({ ...e, found: false }));
    for (const n of ['資訊管理學系', '鐘塔', '學生活動中心', '張靜愚紀念圖書館', '全人教育村']) {
      const it = this.world.named[n];
      if (!it) continue;
      const rp = this.world.nearestRoadPoint(it.x, it.z);
      if (!rp) continue;
      const half = (rp.road.w || 4) / 2 + 3.5;
      for (const side of [1, -1]) {
        const x = rp.x + Math.cos(rp.dir) * half * side,
          z = rp.z - Math.sin(rp.dir) * half * side;
        if (this.world.isFree(x, z, 3.2)) {
          this.world.addBoard(
            x,
            z,
            rp.dir + (side > 0 ? -Math.PI / 2 : Math.PI / 2) + Math.PI,
            0.8
          );
          break;
        }
      }
    }
    {
      const nm = this.world.nightMarket;
      if (this.world.isFree(nm.x + 4, nm.z, 3)) this.world.addBoard(nm.x + 4, nm.z, 0, 0.8);
    }

    this.vehicleSpawner.spawnParked();
    this.parkedScooters = new ParkedScooters(this);
    this.peds.parked = this.parkedScooters; // walkers step round kerbside rows of parked bikes (src/entities/NPC.js)
    Vehicle.knock = (o, by, nx, nz, impact) =>
      this.vehicleSpawner.knockVehicle(o, by, nx, nz, impact);
    Vehicle.knockTraffic = (o, by, nx, nz, impact) =>
      this.vehicleSpawner.knockTraffic(o, by, nx, nz, impact);

    const rag = /[?&]noragdoll\b/.test(location.search)
      ? null
      : (ch, vel, spin, opt) => Ragdoll.start(this.physics, ch, vel, spin, opt);
    this.player.ragdoll = this.peds.ragdoll = this.traffic.ragdoll = rag;
    this.player.walker = /[?&]oldwalk\b/.test(location.search) ? null : Walker.attach(this.physics);
    Vehicle.onRide = (v, on) => {
      if (on && this.physics.ready && !/[?&]arcadecar\b/.test(location.search) && !v.body) {
        this.physics.dropMover(v);
        this.physics.dropMover(this.player);
        Chassis.attach(this.physics, v);
      } else if (!on && v.body) v.body.remove();
    };

    this._ballots();
    this._beam();
    // 過年（1、2 月）：店家、校內建築掛燈籠和春聯，路人放鞭炮（src/world/Festive.js、src/systems/Firecrackers.js）
    if (isLunarNewYear()) {
      this.interiors.updaters.push(
        buildNewYearDecor(this.scene, this.world, {
          max: crowd.festive,
        })
      );
      const fc = (this.firecrackers = new Firecrackers(this.scene));
      this.interiors.updaters.push((dt, g) => fc.update(dt, g));
    }

    const gate = data.pois.find((p) => p.name === '舊校門') || { x: -231, z: 39 };
    const im = this.world.named['資訊管理學系'];
    const near = this.world.nearestRoadPoint(gate.x + 6, gate.z + 2);
    const sx = near ? near.x : gate.x + 6,
      sz = near ? near.z : gate.z;
    this.player.place(sx, sz, Math.atan2(im.x - sx, im.z - sz));
    this.startPos = { x: sx, z: sz, h: this.player.heading };
    this.rig.yaw = this.player.heading;
    this.myScooter = this.spawnScooterNear(sx, sz, false, true);

    await stage('init-npcs', 0.86, '準備出發');
    this.missions = new Missions(this);
    this.sunday = new Sunday(this);
    this.clubMembers = new ClubMembers(this);
    this.xmasPudding = new XmasPudding(this); // 12 月 21:00–23:00 力行天井的聖誕布丁事件（🏆 隱藏成就）
    this.garry = new Garry(this);
    this.jianyu = new Jianyu(this);
    this.mingshan = new Mingshan(this);
    this.yeeming = new YeeMing(this);
    this.serviceName = serviceName; // 義務役 name prefix, for the phone (src/world/Locate.js)
    // the three developers in 力行 (src/entities/npcs/DevNPC.js)
    this.houshe = new Houshe(this);
    this.richard = new Richard(this);
    this.howardQuest = new HowardTwoSum(this); // 支線 Two Sum → his 忍 400 (src/systems/quests/HowardTwoSum.js)
    this.howard = new Howard(this);
    // 品漢堡 in 278 (劍玉's roommate) and his car errand (src/entities/npcs/PinHan.js, src/systems/quests/PinHanCar.js)
    this.pinhan = new PinHan(this);
    this.pinhanCar = new PinHanCar(this);
    this.pinhanRide = new PinHanRide(this); // 漢堡車: his free ride once a day (src/systems/minigames/PinHanRide.js)
    this.ride = new BusRide(this, this.buses); // 搭公車：站牌按 E (src/systems/BusRide.js)
    this.ruizhe = new Ruizhe(this); // 瑞哲 in 278 (bed 5, the middle desk on the left; src/entities/npcs/Ruizhe.js)
    // 吱吱's day in 力行 276 / the two 大A, and the 武嶺 side quest (src/entities/npcs/Zz.js, src/systems/quests/ZzInjury.js)
    this.zzQuest = new ZzInjury(this);
    this.tzuyuQuest = new TzuyuWagyu(this); // 支線「幫 Winter 帶和牛」(src/systems/quests/TzuyuWagyu.js)
    this.zz = new Zz(this);
    // 吱吱's girlfriend Yulu (商設館 / after-dinner walks) and her errand (src/entities/npcs/Yulu.js, src/systems/quests/YuluTea.js)
    this.yulu = new Yulu(this);
    this.yuluQuest = new YuluTea(this);
    // 力行 277 寢的迷你麻將桌：揪力行的人打台式麻將（src/systems/mahjong/Mahjong.js）
    this.mahjong = new DormMahjong(this);

    // #472 experiment (low / xlow, materialMode 'lambert'): the PBR props / furniture / vehicles left after #443 are
    // drawn with Lambert too (src/graphics/LiteMaterials.js); things built later (spawned vehicles, interiors built on
    // approach) are picked up by a later pass (LITE_PASS_MS). ?litemat=0 turns it off for A/B runs
    if (this.gfx.materialMode === 'lambert') {
      this.liteMats = createLiteMaterials({
        mode: liteMode(location.search),
        lambertSky: this.world.lambertSky,
      });
      if (this.liteMats.mode !== 'off') {
        this.liteMats.apply(this.scene);
        let sig = '',
          lastFull = performance.now();
        setInterval(() => {
          const info = this.renderer.info,
            now = performance.now(),
            s = `${info.memory.geometries}/${info.programs?.length ?? 0}`;
          if (s === sig && now - lastFull < LITE_FULL_MS) return;
          sig = s;
          lastFull = now;
          this.liteMats.apply(this.scene);
        }, LITE_PASS_MS);
      }
    }
    await stage('compile-shaders', 0.88, '預編譯著色器');
    // bake the sky environment map before precompiling: setting scene.environment changes the program key of every
    // MeshStandardMaterial, so compiling first would build ~56 programs that are thrown away on the first frame
    this.gameLoop.updateSky(0);
    try {
      await this.renderer.compileAsync(this.scene, this.camera);
    } catch (_e) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.menuManager.setup();
    // 設定 → 效能顯示; ?perf forces the developer level for this session
    this.perfHud = new PerfHud(this);
    this.perfHud.setLevel(
      /[?&]perf\b/.test(location.search) ? 'dev' : this.settings.perfHud || 'off'
    );
    if (/[?&]physdebug\b/.test(location.search)) this.physics.enableDebug(this.scene);
    this.bench = new Benchmark(this); // 標題 → 📊 效能測試 (src/systems/Benchmark.js)

    // static canvas textures: on the GPU now, their canvases released (src/graphics/GpuMemLifecycle.js)
    flushShared(this.scene);
    gcNudge();
    this.last = performance.now();
    this.state = 'title';
    this.titleT = 0;
    setLoad(1, '完成');
    this.bootDiag.complete();
    $('loading').classList.add('hidden');
    $('title').classList.remove('hidden');
    this.gameLoop.start();
    // ?bench: run the benchmark straight away (?bench=low picks the quality for the run)
    const bq = location.search.match(/[?&]bench(?:=(\w+))?/);
    if (bq) this.bench.start(bq[1], { headless: /[?&]headless\b/.test(location.search) });
  }

  // ---------- delegations ----------
  _pixelRatio() {
    return this.gameLoop.pixelRatio();
  }
  _applyQuality() {
    this.gameLoop.applyQuality();
  }
  setQuality(q) {
    this.gameLoop.setQuality(q);
  }
  // the effective display configuration for the current quality level (src/core/GraphicsConfig.js)
  resolveGfx() {
    return resolveGraphics(this.quality, { overrides: this.settings.gfx, ...this._gfxOpts });
  }
  // change display settings: patch = { dprCap, shadows, envLight, postFx, nightLamps, materialMode, ... }; a key set to
  // null goes back to the preset. Live settings switch at once; returns the reload-only keys still waiting for a reload.
  // save: false for experiments (the automated --sweep) that must not touch the player's saved settings
  applyDisplaySettings(patch = {}, { save = true } = {}) {
    const s = this.settings;
    if (save) {
      const gfx = diffFromPreset(this.quality, mergeOverrides(s.gfx, patch));
      if (Object.keys(gfx).length) s.gfx = gfx;
      else delete s.gfx;
      saveSettings(s);
    } else this._gfxOpts = { ...this._gfxOpts, url: mergeOverrides(this._gfxOpts.url, patch) };
    const prev = this.gfx;
    this.gfx = this.resolveGfx();
    this.gameLoop.applyDisplay(prev);
    return reloadPending(this.gfxBuilt, this.gfx);
  }
  modal(title, html, sub = '') {
    this.menuManager.modal(title, html, sub);
  }
  closeModal() {
    this.menuManager.closeModal();
  }
  showControls(fromPause = false) {
    this.menuManager.showControls(fromPause);
  }
  pause() {
    this.menuManager.pause();
  }
  resume() {
    this.menuManager.resume();
  }
  openSettings() {
    this.menuManager.openSettings();
  }
  openVideo() {
    this.menuManager.openVideo();
  }
  closeVideo() {
    this.menuManager.closeVideo();
  }
  toGate() {
    this.menuManager.toGate();
  }
  bringMyScooter(x, z) {
    return this.vehicleSpawner.bringMyScooter(x, z);
  }
  spawnScooterNear(x, z, highlight, jet = false) {
    return this.vehicleSpawner.spawnScooterNear(x, z, highlight, jet);
  }
  _addVehicle(kind, x, z, h, rnd, opt) {
    return this.vehicleSpawner.addVehicle(kind, x, z, h, rnd, opt);
  }
  addVehicle(kind, x, z, h, rnd, opt) {
    return this.vehicleSpawner.addVehicle(kind, x, z, h, rnd, opt);
  }
  _nearestVehicle(r) {
    return this.vehicleSpawner.nearestVehicle(r);
  }
  _throwOff(v) {
    return this.vehicleSpawner.throwOff(v);
  }
  _knockVehicle(o, by, nx, nz, impact) {
    return this.vehicleSpawner.knockVehicle(o, by, nx, nz, impact);
  }
  _knockTraffic(o, by, nx, nz, impact) {
    return this.vehicleSpawner.knockTraffic(o, by, nx, nz, impact);
  }
  _throwVehicle(o, vx, vz, dv, done) {
    return this.vehicleSpawner.throwVehicle(o, vx, vz, dv, done);
  }

  // ---------- sky & lighting ----------
  _sky() {
    this.skySys = new SkySystem(this.scene, this.renderer, this.gfx.shadows);
    this.skySys.setEnvMode(this.gfx.envLight);
    this.sun = this.skySys.sun;
    this.hemi = this.skySys.hemi;
    this.headlight = new THREE.SpotLight('#fff1d0', 0, 60, 0.55, 0.5, 1.2);
    this.scene.add(this.headlight, this.headlight.target);
    this.playerLight = new THREE.PointLight('#ffd9a0', 0, 18, 1.5);
    this.scene.add(this.playerLight);
  }

  _ballots() {
    const rnd = mulberry32(34),
      w = this.world;
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 80;
    const g = cv.getContext('2d');
    // 過年（1、2 月，src/world/Season.js）換成紅包的樣子，但還是選票（中間的字照樣是「票」）
    const cny = isLunarNewYear();
    if (cny) {
      g.fillStyle = '#c8101e';
      g.fillRect(0, 0, 64, 80);
      // envelope flap
      g.fillStyle = '#a50c18';
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(64, 0);
      g.lineTo(64, 14);
      g.quadraticCurveTo(32, 34, 0, 14);
      g.closePath();
      g.fill();
      g.strokeStyle = '#f2c14e';
      g.lineWidth = 3;
      g.strokeRect(3, 3, 58, 74);
      // gold seal with the 票
      g.fillStyle = '#f2c14e';
      g.beginPath();
      g.arc(32, 46, 19, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#b30d1a';
      g.font = '900 28px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('票', 32, 47);
    } else {
      g.fillStyle = '#ffcc33';
      g.fillRect(0, 0, 64, 80);
      g.strokeStyle = '#a66b00';
      g.lineWidth = 6;
      g.strokeRect(3, 3, 58, 74);
      g.fillStyle = '#7a3d00';
      g.font = '900 40px "Noto Sans TC","Microsoft JhengHei",sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('票', 32, 42);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: cny ? '#ff2a1a' : '#ffb300',
      emissiveIntensity: 0.5,
      metalness: 0.3,
      roughness: 0.4,
    });
    const geo = new THREE.BoxGeometry(0.7, 0.9, 0.1);
    this.ballotList = [];
    const spots = [];
    for (const [_n, it] of Object.entries(w.named)) {
      if (it.b && !['campus', 'dorm', 'church'].includes(it.b.kind)) continue;
      const p = w.nearestRoadPoint(it.x, it.z);
      if (p) spots.push([p.x, p.z]);
    }
    spots.push([w.nightMarket.x, w.nightMarket.z]);
    while (spots.length < 34) {
      const n = w.walkNodes[Math.floor(rnd() * w.walkNodes.length)];
      if (Math.hypot(n.x, n.z - 60) > 520) continue;
      if (spots.some((s) => Math.hypot(s[0] - n.x, s[1] - n.z) < 40)) continue;
      spots.push([n.x, n.z]);
    }
    const final = [];
    for (const s of spots)
      if (!final.some((f) => Math.hypot(f[0] - s[0], f[1] - s[1]) < 12)) final.push(s);
    while (final.length < 34) {
      const n = w.walkNodes[Math.floor(rnd() * w.walkNodes.length)];
      if (
        Math.hypot(n.x, n.z - 60) < 600 &&
        !final.some((f) => Math.hypot(f[0] - n.x, f[1] - n.z) < 25)
      )
        final.push([n.x, n.z]);
    }
    final.slice(0, 34).forEach(([x, z], i) => {
      const y0 = surfaceAt(x, z) + 1.3;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y0, z);
      m.castShadow = true;
      this.scene.add(m);
      this.ballotList.push({ x, z, y0, mesh: m, taken: false, ph: i });
    });
  }

  _beam() {
    const g = new THREE.CylinderGeometry(1, 1, 80, 24, 1, true);
    g.translate(0, 40, 0);
    const m = new THREE.MeshBasicMaterial({
      color: '#ffd23f',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.beams = [];
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(g, m);
      b.visible = false;
      this.scene.add(b);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: '#ffd23f',
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      ring.position.y = 0.25;
      b.add(ring);
      this.beams.push(b);
    }
  }

  setBeam(target, radius = 7, extra = []) {
    const list = target ? [target, ...extra] : [];
    this.beams.forEach((b, i) => {
      const t = list[i];
      b.visible = !!t;
      if (t) {
        b.position.set(t.x, surfaceAt(t.x, t.z), t.z);
        b.scale.set(radius * (i ? 0.6 : 1), 1, radius * (i ? 0.6 : 1));
      }
    });
  }

  // ---------- gameplay helpers ----------
  after(fn, ms) {
    (this.timers || (this.timers = [])).push({ t: ms / 1000, fn });
  }

  _tickTimers(dt) {
    if (!this.timers || !this.timers.length) return;
    const due = [];
    this.timers = this.timers.filter((tm) => {
      tm.t -= dt;
      if (tm.t <= 0) {
        due.push(tm.fn);
        return false;
      }
      return true;
    });
    due.forEach((f) => f());
  }

  // 網球場（src/systems/minigames/tennis/）: its own chunk, loaded the first time you come within 160 m of the courts
  _tennisTick(dt, inp) {
    if (!this.tennis) {
      const p = this.player.pos;
      if (this._tennisLoading || Math.hypot(p.x - TENNIS_MID[0], p.z - TENNIS_MID[1]) > 160) return;
      this._tennisLoading = true;
      import('../systems/minigames/tennis/TennisCourts.js')
        .then((m) => {
          this.tennis = new m.TennisCourts(this);
        })
        .catch((e) => console.warn('tennis', e));
      return;
    }
    this.tennis.update(dt, inp);
  }
  // 體育園區的籃球、排球場（src/systems/minigames/ballcourts/）: its own chunk too, loaded within 160 m of the courts
  _ballTick(dt, inp) {
    if (!this.balls) {
      const p = this.player.pos;
      if (this._ballsLoading || !BALL_SITES.some((c) => Math.hypot(p.x - c[0], p.z - c[1]) < 160))
        return;
      this._ballsLoading = true;
      import('../systems/minigames/ballcourts/BallCourts.js')
        .then((m) => {
          this.balls = new m.BallCourts(this);
        })
        .catch((e) => console.warn('ballcourts', e));
      return;
    }
    this.balls.update(dt, inp);
  }
  addVotes(n, msg) {
    this.votes = Math.max(0, this.votes + n);
    this.hud.setVotes(this.votes);
    if (msg) this.hud.toast(msg, n >= 0 ? 'good' : 'bad');
    if (n > 0) this.audio.vote();
    else this.audio.bad();
    const el = $('voteNum');
    if (el) {
      el.style.transform = 'scale(1.35)';
      setTimeout(() => (el.style.transform = ''), 150);
    }
  }

  dialog(lines, cb, opts) {
    this.hud.dialog(lines, cb, opts);
  }

  earn(n, what) {
    this.money += n;
    this.ledger.push({ what, n, at: this.clock });
    this.hud.setMoney(this.money);
    this.audio.coin();
    const el = $('moneyNum');
    if (el) {
      el.style.transform = 'scale(1.3)';
      setTimeout(() => (el.style.transform = ''), 160);
    }
  }

  // like spend(), but the wallet may go below zero (277 麻將 losses, src/systems/mahjong/Mahjong.js)
  pay(n, what) {
    this.money -= n;
    this.ledger.push({ what, n: -n, at: this.clock });
    this.hud.setMoney(this.money);
    this.audio.pay();
  }

  spend(n, what) {
    if (this.money < n) return false;
    this.money -= n;
    this.ledger.push({ what, n: -n, at: this.clock });
    this.hud.setMoney(this.money);
    this.audio.pay();
    return true;
  }

  setMusic(v) {
    this.settings.music = v;
    saveSettings(this.settings);
    this.audio.init();
    this.audio.applyMusic();
  }

  capture(cb) {
    this._shot = cb;
  }

  lockPointer() {
    if (this.state === 'play') lockPointer(this.renderer.domElement);
  }

  // a screen that freed the mouse on purpose is up (results, shops, PC, phone...): losing the pointer lock then is not
  // the player pressing Esc, so it must not pause, and a click on the page must not grab the mouse back. A new screen
  // that calls document.exitPointerLock() and is not a g.modal() belongs in this list.
  mouseOwnedByUI() {
    return (
      this.hud.bigOpen ||
      this._modalOpen ||
      this._overlay ||
      this.videoOpen ||
      this.phone?.open ||
      this.photo?.on ||
      this.job?.active ||
      this.pc?.isOpen ||
      this.wardrobe?.isOpen ||
      this.mahjong?.playing ||
      this.race?.state === 'results' ||
      this.race?.state === 'pick'
    );
  }

  openMap(src = 'key') {
    this.mapSrc = src;
    this.hud.toggleBig(true);
    document.exitPointerLock?.();
    $('bmClear')?.classList.toggle('hidden', !this.nav.target);
    this.audio.blip?.();
  }

  closeMap() {
    if (!this.hud.bigOpen) return;
    this.hud.toggleBig(false);
    if (this.mapSrc === 'phone') this.openPhone();
    else if (!this.input.touch && this.state === 'play') lockPointer(this.renderer.domElement);
    this.mapSrc = null;
  }

  canSleep() {
    const m = ((this.clock % 1440) + 1440) % 1440;
    return m >= 21 * 60 || m < 5 * 60;
  }

  sleep() {
    if (this._sleeping || !this.canSleep()) return;
    this._sleeping = true;
    this.audio.setEngine(false, 0);
    let el = $('sleepFade');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sleepFade';
      document.body.appendChild(el);
    }
    el.textContent = '💤 Zzz…';
    el.classList.add('on');
    setTimeout(() => {
      const m = ((this.clock % 1440) + 1440) % 1440,
        day = Math.floor(this.clock / 1440);
      this.clock = (m >= 21 * 60 ? day + 1 : day) * 1440 + 6 * 60;
      this.hud.setClock(this.clock);
      el.textContent = '☀️ 隔天早上 06:00';
      setTimeout(() => {
        el.classList.remove('on');
        this._sleeping = false;
        this.hud.toast('睡飽了！新的一天開始 ☀️', 'good', 2600);
        writeSave(this);
      }, 1700);
    }, 1300);
  }

  openPhone() {
    this.phone.show();
    document.exitPointerLock?.();
  }

  startSpeech(at, cb) {
    const rnd = mulberry32(19);
    const crowd = [];
    const p = this.player.worldPos();
    if (this.player.vehicle) this.player.exit(this.scene, this.world.collision, this.interiors);
    this.audio.setEngine(false, 0);
    this.player.frozen = true;
    const face = Math.atan2(at.x - p.x, at.z - p.z);
    for (let i = 0; i < 22; i++) {
      const a = face + Math.PI + (rnd() - 0.5) * 2.2,
        r = 4 + rnd() * 6;
      const x = this.player.pos.x + Math.sin(a) * r,
        z = this.player.pos.z + Math.cos(a) * r;
      if (!this.world.isFree(x, z, 0.4)) continue;
      const ch = createCharacter(randomStudent(rnd));
      ch.cheerPose = rnd() < 0.5 ? 'cheer' : 'wave';
      ch.root.position.set(x, surfaceAt(x, z), z);
      ch.root.rotation.y = Math.atan2(this.player.pos.x - x, this.player.pos.z - z);
      this.scene.add(ch.root);
      crowd.push(ch);
    }
    this.crowd = crowd;
    {
      const m = ((this.clock % 1440) + 1440) % 1440;
      if (m < 19 * 60) this.clock += 19 * 60 - m;
    }
    this.speechOn = true;
    this.player.heading = face + Math.PI;
    this.rig.yaw = face;
    this.rig.pitch = 0.15;
    this.hud.bigToast('政見發表會', '資管要贏　票投彥霖', 2200);
    this.after(() => {
      this.dialog(SPEECH, () => {
        this.player.setPose('peace', 3);
        this.audio.fanfare();
        this.audio.cheer();
        this.addVotes(20, '全場歡呼！+20 票');
        this.after(() => {
          this.speechOn = false;
          this.player.frozen = false;
          cb();
        }, 2600);
      });
    }, 2200);
  }

  _clearCrowd() {
    if (!this.crowd) return;
    for (const c of this.crowd) this.scene.remove(c.root);
    this.crowd = null;
  }

  showEnding() {
    this.state = 'ending';
    writeSave(this);
    this.audio.setEngine(false, 0);
    this.audio.ending();
    document.exitPointerLock?.();
    const t = Math.floor(this.playTime);
    $('endStats').innerHTML =
      `得票數 <b style="color:#ffd23f;font-size:24px">${this.votes}</b> 票<br>金色選票 ${this.ballotsTaken} / 34　·　遊玩時間 ${Math.floor(t / 60)} 分 ${t % 60} 秒`;
    $('ending').classList.remove('hidden');
  }

  // 準心 (settings.aim, on by default)
  _aim() {
    const el = this._aimEl || (this._aimEl = $('aim'));
    if (!el) return;
    const fp = this.fpv.active,
      dr = !!this.drone?.flying,
      pl = this.player;
    const show =
      this.settings.aim !== 'off' &&
      this.state === 'play' &&
      !this.hud.inDialog &&
      !this.hud.bigOpen &&
      !this._modalOpen &&
      !this._overlay &&
      !this.phone?.open &&
      !this.photo?.on &&
      !this.pc?.isOpen &&
      !this.videoOpen &&
      !this.airdrop.cinema &&
      !this.drone?.cinema &&
      !this.mingshan?.cinema &&
      !this.pinhanRide?.cinema &&
      !this.ride?.bus &&
      !this.zzQuest?.busy &&
      !this.mahjong?.playing &&
      !this.job.active &&
      !this.gate.active &&
      !this.massage?.busy &&
      !this._sleeping &&
      (dr || fp || !pl.vehicle);
    el.classList.toggle('hidden', !show);
    el.classList.toggle('tp', show && !fp && !dr);
    el.classList.toggle('drone', show && dr);
  }

  _bump() {
    return (
      this._onBump ||
      (this._onBump = (imp) => {
        this.audio.bump(imp / 3, this.player.vehicle?.kind);
        this.rig.cur.y += Math.min(0.3, imp * 0.02);
      })
    );
  }

  _stepPhysics(dt, inp) {
    const ch = this.state === 'play' ? this.player.vehicle?.body : null;
    if (ch) ch.latch(inp);
    if (this.state === 'play') this._physMovers(dt);
    this.physics.update(dt);
    if (ch) ch.frame(dt, this._bump());
    this._physStepped = true;
  }

  _physMovers(dt) {
    const P = this.physics;
    if (!P.ready) return;
    const pl = this.player,
      wp = pl.worldPos(),
      list = [],
      pv = pl.vehicle;
    const veh = (v) =>
      list.push({
        key: v,
        x: v.pos.x,
        y: v.mesh.position.y,
        z: v.pos.z,
        yaw: v.heading,
        r: v.hw,
        hl: v.hl,
        ...(v.kind === 'scooter'
          ? { cy: 0.5, hh: 0.45 }
          : v.bus
            ? { cy: 1.65, hh: 1.55 }
            : { cy: 0.8, hh: 0.75 }),
      });
    if (pv) {
      if (!pv.body) veh(pv);
    } else if (!pl.seat && !pl.aboard)
      list.push({
        key: pl,
        x: pl.pos.x,
        y: pl.pos.y,
        z: pl.pos.z,
        yaw: 0,
        r: 0.3,
        hl: 0,
        cy: 0.9,
        group: G.CHAR,
      });
    for (const v of [...this.traffic.vehicles(), ...this.race.vehicles()]) {
      if (
        v !== pv &&
        !v.knocked &&
        Math.abs(v.pos.x - wp.x) < 60 &&
        Math.abs(v.pos.z - wp.z) < 60 &&
        v.mesh.visible !== false
      )
        veh(v);
    }
    // Keep nearby parked vehicles & roadside slots active as Rapier movers both while driving AND
    // whenever any dynamic knocked vehicle/ragdoll is moving, so falling scooters never clip through neighbors
    // 火車車廂（src/entities/Trains.js）：推開開著的車、被撞飛的東西
    this.trains?.movers(list, wp.x, wp.z, 80);
    if (pv?.body || P.knocked.size > 0 || P.rags.size > 0) {
      const near = [];
      for (const o of this.vehicles) {
        if (o === pv || o.driver || o.knocked || o.ai || o.racer || o === this.airdrop.run?.v)
          continue;
        const d = Math.hypot(o.pos.x - wp.x, o.pos.z - wp.z);
        if (d < 20) near.push([d, o]);
      }
      near.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < Math.min(12, near.length); i++) veh(near[i][1]);
      const py = pv?.mesh?.position?.y ?? wp.y ?? 0;
      this.parkedScooters?.appendMovers(list, wp.x, wp.z, py);
    }
    P.movers(list, dt);
    P.focus = wp;
  }

  // 火車：照班表移動、平交道、音效，然後處理撞到的東西（火車不會停：被撞的都被推開或撞飛）
  _trainTick(dt) {
    const T = this.trains;
    if (!T) return;
    T.night = this.night;
    T.update(dt, this.clock, { audio: this.audio, focus: this.player.worldPos() });
    if (!T.cars.length) return;
    const pl = this.player,
      v = pl.vehicle,
      hud = this.hud;
    const fling = (h, side, along, up) => [
      h.nx * side + h.car.dirX * along,
      h.nz * side + h.car.dirZ * along,
      up,
    ];
    if (v) {
      const h = T.hit(v.pos.x, v.pos.z, v.mesh.position.y, v.hw + 0.15);
      if (h && !v.crash) {
        if (!v.body) {
          v.pos.x += h.nx * h.depth;
          v.pos.z += h.nz * h.depth;
          v.speed = 0;
        }
        this.audio.bump(3, v.kind);
        if (v.kind === 'scooter') {
          v.crash = {
            impact: h.car.speed,
            speed: Math.abs(v.speed),
            nx: h.nx,
            nz: h.nz,
            pushed: true,
          };
          hud.toast('被火車撞飛了！🚆😵', 'bad', 2500);
          this._throwOff(v);
        } else if (!this._trainBumpT || this.time - this._trainBumpT > 2) {
          this._trainBumpT = this.time;
          hud.toast('被火車擦撞了！🚆', 'bad', 2000);
        }
      }
    } else if (!pl.rag && !pl.tumble && !pl.aboard) {
      const h = T.hit(pl.pos.x, pl.pos.z, pl.pos.y, 0.35);
      if (h) {
        pl.pos.x += h.nx * h.depth;
        pl.pos.z += h.nz * h.depth;
        this.audio.hitPed();
        pl.throwOff(...fling(h, 6, h.car.speed * 0.45, 4.2), 2.2);
        hud.toast('被火車撞飛了！🚆😵', 'bad', 2500);
      }
    }
    // 車流、停放的車：撞飛（交給 Rapier，落地後車流照常開走：Traffic.landed）
    const throwV = (o, done) => {
      const h = T.hit(o.pos.x, o.pos.z, o.mesh.position.y, o.hw ?? 0.6);
      if (!h) return;
      const [vx, vz] = fling(h, 8, h.car.speed * 0.5, 0);
      this.vehicleSpawner.throwVehicle(o, vx, vz, 11, done);
      this.audio.at?.(o.pos.x, o.pos.z, 60, () => this.audio.bump(3, o.kind));
    };
    for (const o of this.traffic.vehicles())
      if (o !== v && !o.knocked && !o.ai?.dormant)
        throwV(o, (p, up) => this.traffic.landed(o, p, up));
    for (const o of this.vehicles) if (o !== v && !o.knocked && !o.driver && !o.ai) throwV(o, null);
    for (const p of this.peds.active()) {
      if (p.state === 'fly' || p.state === 'down') continue;
      const h = T.hit(p.pos.x, p.pos.z, p.y ?? 0, 0.3);
      if (h) this.peds.knock(p, h.nx, h.nz, h.car.speed * 0.6);
    }
  }

  _nearestPed(r) {
    const p = this.player.pos;
    let best = null,
      bd = r;
    for (const q of this.peds.active()) {
      if (q.state === 'down' || !sameLevel(q.y, p.y)) continue;
      const d = Math.hypot(q.pos.x - p.x, q.pos.z - p.z);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    return best;
  }

  _flyer() {
    const p = this._nearestPed(3.5);
    this.player.setPose('give', 0.5);
    this.audio.paper();
    if (!p) {
      this.hud.toast('附近沒有同學可以發傳單', 'bad', 1000);
      return;
    }
    p.heading = Math.atan2(this.player.pos.x - p.pos.x, this.player.pos.z - p.pos.z);
    this.player.heading = Math.atan2(p.pos.x - this.player.pos.x, p.pos.z - this.player.pos.z);
    const r = this.peds.giveFlyer(p);
    if (r.ok) {
      this.flyerVotes = (this.flyerVotes || 0) + 1;
      this.addVotes(1, `「${r.text}」 +1 票`);
    } else {
      this.hud.toast(`「${r.text}」`, 'bad', 1500);
    }
  }

  _update(dt) {
    const inp = this.input,
      pl = this.player,
      hud = this.hud,
      w = this.world;
    this.playTime += dt;
    if ((this._saveT = (this._saveT || 0) + dt) > 10) {
      this._saveT = 0;
      writeSave(this);
    }
    this.clock += dt / 4;
    this._tickTimers(dt);
    this.phone.tick();
    this.news.tick();
    this.hank.update(dt);
    this.jianyu?.update(dt);
    this.mingshan?.update(dt);
    this.yeeming?.update(dt);
    serviceTick(dt); // 義務役: uniforms on weekdays (src/entities/npcs/Service.js)
    this.houshe?.update(dt);
    this.richard?.update(dt);
    this.howard?.update(dt);
    this.pinhan?.update(dt);
    this.pinhanCar?.update(dt);
    this.ruizhe?.update(dt);
    this.zz?.update(dt);
    this.zzQuest?.update(dt);
    this.tzuyuQuest?.update(dt);
    this.yulu?.update(dt);
    this.yuluQuest?.update(dt);
    this.mahjong?.update(dt);
    hud.update(dt);
    const inDialog = hud.inDialog;
    this.photo.update(dt, inp); // 📷 holding the phone up: eats the shutter / back keys before anything else sees them
    // T: into the box to say something back (勞大's greeting, src/ui/HUD.js reply)
    if (inDialog && hud.replyOn && inp.hit('KeyT')) {
      hud.focusReply();
      inp.pressed.clear();
    }
    if (inDialog && inp.hit('KeyE', 'Enter', 'NumpadEnter', 'Space', 'Mouse0', 'Tap')) {
      if (hud.advanceDialog()) this.audio.talk();
      inp.pressed.clear();
    }
    if (!this.job.active) this.job.update(dt, inp);
    if (this.job.active && !inDialog) {
      this.job.update(dt, inp);
      inp.pressed.clear();
    } else if (this.gate.active && !inDialog) {
      this.gate.update(dt, inp);
      inp.pressed.clear();
    } else if (this.phone.open) {
      if (this.phone.update(dt, inp) === 'closed' && !this.input.touch && !hud.bigOpen)
        lockPointer(this.renderer.domElement);
      inp.pressed.clear();
    }
    if (inp.hit('KeyM') && !this.phone.open) {
      if (hud.bigOpen) this.closeMap();
      else this.openMap('key');
    }
    if (hud.bigOpen) {
      const v = (420 * dt) / (hud._bigK || 1),
        bv = hud.bigView;
      if (inp.down('KeyA', 'ArrowLeft')) bv.cx -= v;
      if (inp.down('KeyD', 'ArrowRight')) bv.cx += v;
      if (inp.down('KeyW', 'ArrowUp')) bv.cz -= v;
      if (inp.down('KeyS', 'ArrowDown')) bv.cz += v;
      if (inp.hit('Enter', 'NumpadEnter')) {
        const t = this.nav.target,
          k = hud._bigK || 1;
        hud.onPin(
          t && Math.hypot((t.x - bv.cx) * k, (t.z - bv.cz) * k) < 14 ? null : { x: bv.cx, z: bv.cz }
        );
      }
    }
    if (this.mahjong?.playing) {
      // 277 麻將: the table has the keys (its own Esc to leave)
      this.mahjong.play(dt, inp);
      inp.pressed.clear();
    } else if (this.pinhanRide?.cinema) {
      // 漢堡車 (Esc / E skips to the place)
      this.pinhanRide.update(dt, inp);
      inp.pressed.clear();
    } else if (this.ride?.busy) {
      // 公車站牌的面板、坐公車（src/systems/BusRide.js）
      this.ride.update(dt, inp);
      inp.pressed.clear();
    } else if (this.zzQuest?.busy) {
      // 吱吱's 武嶺 film (Esc / E skips it) or the bath mini-game (its own keys): nothing else reacts
      if (this.zzQuest.film.active) this.zzQuest.film.update(dt, inp);
      inp.pressed.clear();
    } else if (this.videoOpen) {
      if (inp.hit('Escape', 'KeyE')) this.closeVideo();
      inp.pressed.clear();
    } else if (inp.hit('Escape')) {
      if (hud.bigOpen) this.closeMap();
      // Esc in a tennis match leaves it
      else if (this.tennis?.playing) this.tennis.quit('你離開了比賽');
      // and a basketball / volleyball game (or getting one together)
      else if (this.balls?.playing) this.balls.quit('你離開了球場');
      // Esc on the race results = 繼續, not the pause menu
      else if (this.race.state === 'results') this.race.close(false);
      // Esc while choosing your bike for the race = 取消
      else if (this.race.state === 'pick') this.race.cancelPick();
      else if (!this._modalOpen) {
        document.exitPointerLock?.();
        this.pause();
        return;
      }
    }
    const busy =
      inDialog ||
      this._sleeping ||
      this.airdrop.cinema ||
      this.drone.active ||
      this.mingshan?.cinema ||
      this.pinhanRide?.cinema ||
      this.ride?.busy ||
      this.zzQuest?.busy ||
      this.massage?.busy || // 涼韌足體養生: from paying until you stand up again
      this.mahjong?.playing ||
      this.speechOn ||
      hud.bigOpen ||
      this.videoOpen ||
      this.job.active ||
      this.gate.active ||
      this.race.locked ||
      this.pc.isOpen ||
      this.wardrobe.isOpen ||
      this._modalOpen;
    this.uiBusy = busy; // (勞大 waits with his elbow while any of these is on, src/entities/Pilot.js)
    pl.frozen = busy || this.phone.open;
    const phoneDrive =
      this.phone.open &&
      !busy &&
      !!pl.vehicle &&
      !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
    this.drone.doors(dt);

    // E target: among the reachable actions, the one nearest the crosshair (src/world/Kit.js actionAt)
    const ray = this._aimRay;
    this.camera.getWorldDirection(ray.d);
    ray.floor = pl.pos.y - pl.y;
    const act =
      !pl.vehicle && !inDialog ? this.interiors.actionAt(pl.pos.x, pl.pos.z, pl.y, ray) : null;
    this.aimGlow.update(act && !pl.frozen ? this.interiors.aimPt : null, dt);
    if (act && !pl.frozen && inp.hit('KeyE')) {
      this.audio.interact();
      act.fn(this);
      inp.pressed.delete('KeyE');
    }
    if (pl.seat && !act && !pl.frozen && inp.hit('KeyE')) {
      pl.standUp();
      this.audio.interact();
    } else if (!act && !pl.seat && !inDialog && !pl.frozen && inp.hit('KeyE')) {
      this.openPhone();
      inp.pressed.delete('KeyE');
    }

    if (
      !pl.frozen &&
      !pl.seat &&
      !pl.tumble &&
      (pl.vehicle || pl.y - (pl.ground || 0) < 1) &&
      inp.hit('KeyF')
    ) {
      if (pl.vehicle) {
        if (Math.abs(pl.vehicle.speed) < 6) {
          this.audio.engineStop(pl.vehicle.kind);
          pl.exit(this.scene, w.collision, this.interiors);
          this.audio.setEngine(false, 0);
          this.audio.mount();
        } else hud.toast('先減速才能下車！', 'bad');
      } else {
        let v = this._nearestVehicle(3.2);
        const locked = v?.lock?.();
        if (locked) hud.toast(locked, 'bad', 2800);
        else if (v) {
          if (v.isParkedSpot) {
            v = this.parkedScooters.claimAsVehicle(v.spot);
            if (!v) return;
          }
          if (v.ai !== null && v.ai !== undefined) {
            this.traffic.hijack(v);
            this.vehicles.push(v);
            hud.toast(
              v.kind === 'scooter'
                ? '同學，機車借一下！'
                : v.model
                  ? '這台超跑是劍玉借給同學的……借一下！'
                  : '不好意思，借一下車！',
              'bad'
            );
          }
          pl.enter(v);
          this.audio.mount();
          this.audio.engineStart(v.kind);
          if (v.hint) {
            v.mesh.remove(v.hint);
            v.hint = null;
          }
          hud.setTip(
            v.kind === 'scooter' ? '🛵 騎車' : '🚗 開車',
            dual(
              '<kbd>W</kbd> 油門 <kbd>S</kbd> 煞車/倒車 <kbd>A</kbd><kbd>D</kbd> 轉向<br><kbd>Space</kbd> 甩尾 <kbd>H</kbd> 喇叭 <kbd>F</kbd> 下車',
              '{RT} 油門 {LT} 煞車/倒車 {L} 轉向<br>{RB} 甩尾 {LB} 喇叭 {B} 下車'
            )
          );
        }
      }
    }

    if (pl.vehicle) {
      const v = pl.vehicle;
      const a = phoneDrive
        ? {
            x: (inp.down('KeyD') ? 1 : 0) - (inp.down('KeyA') ? 1 : 0),
            y: (inp.down('KeyW') ? 1 : 0) - (inp.down('KeyS') ? 1 : 0),
          }
        : pl.frozen
          ? { x: 0, y: 0 }
          : inp.axis();
      const others = [
        ...this.traffic.vehicles(),
        ...this.race.vehicles(),
        ...this.vehicles.filter(
          (o) => o !== v && Math.hypot(o.pos.x - v.pos.x, o.pos.z - v.pos.z) < 10
        ),
      ];
      const vin = { throttle: a.y, steer: -a.x, handbrake: !pl.frozen && inp.down('Space') };
      if (v.body) this._stepPhysics(dt, vin);
      else v.drive(dt, vin, w.collision, others, this._bump());
      pl.ch.update(dt, { mode: v.kind === 'scooter' ? 'ride' : 'drive' });
      const sp = Math.abs(v.speed);
      if (sp > 0.3) {
        const [fx, fz] = v.forward(),
          sg = Math.sign(v.speed) || 1;
        for (const p of this.peds.active()) {
          const b = bodyGap(v, p.pos.x, p.pos.z);
          if (b.gap < 0.35 && sameLevel(p.y, v.mesh.position.y)) {
            const ox = p.pos.x - b.qx,
              oz = p.pos.z - b.qz,
              ol = Math.hypot(ox, oz) || 1;
            const nx = ox / ol,
              nz = oz / ol;
            let dx = fx * sg + nx * 0.35,
              dz = fz * sg + nz * 0.35;
            const dl = Math.hypot(dx, dz) || 1;
            dx /= dl;
            dz /= dl;
            // closing speed against the pedestrian's own stumble (Peds.shove), so a shove is not repeated
            const vRel = Math.max(
              0,
              (fx * v.speed - (p.shove?.x || 0)) * dx + (fz * v.speed - (p.shove?.z || 0)) * dz
            );
            const sol = solvePersonImpact({
              vehicleKind: v.kind,
              riderOnVehicle: true,
              riderMass: pl.ch?.weight,
              personMass: p.ch?.weight,
              personHeight: p.ch?.height,
              vRel,
            });
            if (
              sol.knockDown &&
              this.peds.knock(p, dx, dz, vRel, { dv: sol.dvPerson, vy: sol.vyPerson })
            ) {
              this.audio.hitPed();
              this.addVotes(-1, '撞到同學了！-1 票 😵');
              // the reaction -d * J / m1 on your velocity f * speed (Newton's 3rd law), not a ratio of all of it
              v.speed -= (fx * dx + fz * dz) * sol.dvVehicle;
              if (sol.ejectRider1 && !v.crash)
                v.crash = { impact: vRel, speed: sp, nx: -dx, nz: -dz };
            } else if (b.gap < 0.3) {
              // too slow to knock them down: they are shoved aside out of your body instead of you
              // driving through them, and take the impulse as a stumble (you lose its reaction)
              p.pos.x += nx * (0.3 - b.gap);
              p.pos.z += nz * (0.3 - b.gap);
              if (
                !sol.knockDown &&
                sol.dvTotal > 0 &&
                this.peds.shove?.(p, dx * sol.dvTotal, dz * sol.dvTotal)
              )
                v.speed -= (fx * dx + fz * dz) * sol.dvVehicle;
            }
          }
        }
      }
      if (v.crash && v.kind === 'scooter') {
        this._throwOff(v);
        return;
      }
      if (!pl.frozen && inp.hit('KeyH')) {
        this.audio.horn(v.kind === 'scooter' ? 1.3 : 1);
        this.peds.scare(v.pos.x, v.pos.z, 14);
      }
      this.audio.setEngine(true, Math.min(1, sp / v.maxSpeed), v.kind);
      this.audio.skid(v.drifting ? Math.min(1, sp / 14) : 0);
      hud.setSpeed(sp * 3.6);
      const [fx, fz] = v.forward();
      this.headlight.intensity = this.night * 60;
      this.headlight.position.set(v.pos.x + fx * 1.2, v.mesh.position.y + 1.1, v.pos.z + fz * 1.2);
      this.headlight.target.position.set(
        v.pos.x + fx * 15,
        surfaceAt(v.pos.x + fx * 15, v.pos.z + fz * 15),
        v.pos.z + fz * 15
      );
    } else {
      if (!pl.aboard) pl.updateFoot(dt, inp, this.rig.yaw, w.collision, this.interiors); // 坐公車時跟著車（src/systems/BusRide.js）
      this._tennisTick(dt, inp); // after your walk animation: the racket arm goes on top of it
      this._ballTick(dt, inp); // (the same for your arms in a basketball / volleyball game)
      if (pl.sfx) {
        const k = pl.sfx;
        pl.sfx = null;
        if (k === 'step')
          pl.y > 0.3 || this.interiors.zoneAt(pl.pos.x, pl.pos.z, pl.y)
            ? this.audio.step('in', pl.speed > 6)
            : this.audio.step(w.greenAt?.(pl.pos.x, pl.pos.z) ? 'grass' : 'out', pl.speed > 6);
        else if (k === 'jump') this.audio.jump();
        else if (k === 'land') this.audio.land(pl.landImpact);
      }
      if (!pl.rag && !pl.tumble && !pl.aboard) {
        let movedFoot = !!this.parkedScooters?.resolveFoot(pl.pos, 0.35);
        for (const v of [...this.vehicles, ...this.traffic.vehicles(), ...this.race.vehicles()]) {
          if (Math.abs(pl.pos.x - v.pos.x) > v.hl + 1 || Math.abs(pl.pos.z - v.pos.z) > v.hl + 1)
            continue;
          if (!sameLevel(pl.pos.y, v.mesh.position.y)) continue;
          const b = bodyGap(v, pl.pos.x, pl.pos.z),
            rr = v.hw + 0.35;
          if (b.gap < 0.35) {
            const dx = pl.pos.x - b.qx,
              dz = pl.pos.z - b.qz,
              d = Math.hypot(dx, dz);
            const nx = d > 1e-4 ? dx / d : Math.sin(v.heading),
              nz = d > 1e-4 ? dz / d : Math.cos(v.heading);
            if (d > 1e-4) {
              pl.pos.x = b.qx + nx * rr;
              pl.pos.z = b.qz + nz * rr;
              movedFoot = true;
            }
            // Newtonian vehicle-vs-walking-player collision: fast vehicles knock the player down
            const [vfx, vfz] = v.forward();
            const vvx = vfx * (v.speed || 0),
              vvz = vfz * (v.speed || 0);
            const vRel = (vvx - pl.vel.x) * nx + (vvz - pl.vel.y) * nz;
            if (vRel > 0.8 && Math.abs(v.speed || 0) > 0.8) {
              const sol = solvePersonImpact({
                vehicleKind: v.kind,
                riderOnVehicle: !!(v.driver || v.rider || v.ai || v.racer),
                riderMass: v.rider?.weight,
                personMass: pl.ch?.weight,
                personHeight: pl.ch?.height,
                vRel,
              });
              if (v.ai) v.ai.stunned = 2;
              // the reaction -n * J / m1 on its velocity along its heading (a glancing touch barely slows it)
              v.speed -= (vfx * nx + vfz * nz) * sol.dvVehicle;
              if (sol.knockDown) {
                this.audio.hitPed();
                pl.throwOff(nx * sol.dvPerson, nz * sol.dvPerson, sol.vyPerson, 1.8);
                hud.toast(`被車撞倒了！😵（${Math.round(vRel * 3.6)} km/h）`, 'bad', 2200);
                break;
              } else if (sol.dvPerson > 0.2) {
                pl.vel.x += nx * sol.dvPerson;
                pl.vel.y += nz * sol.dvPerson;
              }
            }
          }
        }
        // Person-vs-person collision (equal mass 70 kg vs 70 kg): solid separation + sprint tackle physics
        if (!pl.rag && !pl.tumble) {
          for (const p of this.peds.active()) {
            if (p.state === 'fly' || p.state === 'down' || !sameLevel(pl.pos.y, p.y)) continue;
            const dx = p.pos.x - pl.pos.x,
              dz = p.pos.z - pl.pos.z;
            const d = Math.hypot(dx, dz);
            const minD = 0.68;
            if (d < minD && d > 1e-4) {
              // the overlap is shared by mass: the lighter one gives way more (m2 / (m1 + m2) for you)
              const m1 = pl.ch?.weight || 70,
                m2 = p.ch?.weight || 70;
              const nx = dx / d,
                nz = dz / d,
                over = minD - d;
              pl.pos.x -= nx * over * (m2 / (m1 + m2));
              pl.pos.z -= nz * over * (m2 / (m1 + m2));
              p.pos.x += nx * over * (m1 / (m1 + m2));
              p.pos.z += nz * over * (m1 / (m1 + m2));
              movedFoot = true;
              const pvx =
                (p.state === 'walk' ? Math.sin(p.heading) * (p.speed || 0) : 0) + (p.shove?.x || 0);
              const pvz =
                (p.state === 'walk' ? Math.cos(p.heading) * (p.speed || 0) : 0) + (p.shove?.z || 0);
              const vRel = (pl.vel.x - pvx) * nx + (pl.vel.y - pvz) * nz;
              if (vRel > 1.2) {
                const sol = solvePersonPersonImpact(vRel, pl.ch?.weight, p.ch?.weight);
                pl.vel.x -= nx * sol.dv1;
                pl.vel.y -= nz * sol.dv1;
                if (
                  sol.knockDown &&
                  this.peds.knock(p, nx, nz, vRel, { dv: sol.dv2, vy: sol.vy2 })
                ) {
                  this.audio.hitPed();
                  this.addVotes(-1, '撞倒同學了！-1 票 😵');
                } else if (!sol.knockDown) this.peds.shove?.(p, nx * sol.dv2, nz * sol.dv2); // equal and opposite
              }
            }
          }
        }
        if (movedFoot && pl.ch?.root) pl.ch.root.position.set(pl.pos.x, pl.pos.y, pl.pos.z);
      }
      hud.setSpeed(null);
      this.headlight.intensity = 0;
      if (
        !pl.frozen &&
        !pl.seat &&
        !pl.tumble &&
        !this.tennis?.playing &&
        !this.balls?.playing &&
        inp.hit('Mouse0')
      )
        this._flyer();
      if (this.concerts?.player && inp.hit('KeyU')) this.concerts.toggleMute();
      if (!pl.frozen && inp.hit('KeyG')) {
        pl.setPose('peace', 1.6);
        this.audio.pop();
      }
    }
    this.playerLight.intensity = this.night * 6;
    const wp = pl.worldPos();
    this.playerLight.position.set(
      wp.x,
      (pl.vehicle ? pl.vehicle.mesh.position.y : surfaceAt(wp.x, wp.z) + pl.y) + 3,
      wp.z
    );

    if (!pl.vehicle && !pl.frozen && !pl.tumble) {
      const v = pl.y - (pl.ground || 0) < 1 && !pl.seat ? this._nearestVehicle(3.2) : null;
      const p = this._nearestPed(3.5);
      if (act) hud.setPrompt(act.label(this));
      else if (v)
        hud.setPrompt(
          v.lock?.()
            ? `🔒 ${v.label}`
            : `按 <kbd>F</kbd> ${v.ai ? '借用' : v.kind === 'scooter' ? '騎上' : '開'}${v.label}`
        );
      else if (p && !p.voted)
        hud.setPrompt(`${this.input.touch ? '按 📄' : '<kbd>左鍵</kbd>'} 發傳單給同學`);
      else hud.setPrompt(null);
    } else hud.setPrompt(null);

    const fw = this.drone.flying ? this.drone.pos : wp;
    const info = {
      pos: fw,
      vehicle: pl.vehicle,
      aboard: pl.aboard, // 坐在公車上：車流不把你當成路上的障礙
      // parked / left vehicles traffic stops or steers for (not only the ones by you: #302)
      extraObstacles: [
        ...Traffic.parkedObstacles(this.vehicles, pl.vehicle, wp),
        ...this.race.vehicles(),
      ],
    };
    this.buses?.update(dt);
    this.traffic.update(dt, info, this.audio);
    this._trainTick(dt);
    this.peds.update(dt, { pos: fw, vehicle: pl.vehicle }, w.collision);
    this.race.update(dt);
    if (pl.vehicle) this._tennisTick(dt, inp);
    if (pl.vehicle) this._ballTick(dt, inp);
    const inZn = !pl.vehicle ? this.interiors.zoneAt(pl.pos.x, pl.pos.z, pl.y) : null;
    if (!this._showerSpot && this.interiors.lixing?.bathW) {
      const L = this.interiors.lixing,
        bw = L.bathW,
        [sx, sz] = L.W((bw.x0 + bw.x1) / 2, (bw.z0 + bw.z1) / 2);
      this._showerSpot = { x: sx, z: sz, y: L.FL?.[1] ?? 3.4 };
    }
    const shower = this._showerSpot
      ? {
          ...this._showerSpot,
          active: !!this.zzQuest?.bathActive || this.hank?.mode === 'brush', // 漢克用蓮蓬頭刷牙 (src/entities/npcs/Hank.js)
        }
      : null;
    this.audio.ambient(dt, {
      x: wp.x,
      y: pl.y,
      z: wp.z,
      yaw: this.rig.yaw,
      night: this.night,
      indoor: !!inZn,
      indoorZone: inZn?.name || '',
      market: w.nightMarket,
      fountain: w.fountain,
      clockTower: w.named?.['鐘塔'],
      clock: this.clock,
      shower,
      crowd: this.speechOn,
      job: this.job.active,
      timed: this.missions.timer !== null || this.race.active,
    });
    for (const n of this.npcs) {
      n.ch.update(dt, { speed: 0, pose: n.pose });
      n.mark.position.y = 2.75 + Math.sin(this.time * 3) * 0.08;
    }
    if (this.crowd)
      for (const c of this.crowd)
        c.update(dt, { speed: 0, pose: this.speechOn ? c.cheerPose : null });

    for (const b of this.ballotList) {
      if (b.taken) {
        b.respawn -= dt;
        if (b.respawn <= 0) {
          b.taken = false;
          b.mesh.visible = true;
          b.mesh.scale.setScalar(0.01);
          b.grow = 0;
        }
        continue;
      }
      if (b.grow !== undefined && b.grow < 1) {
        b.grow = Math.min(1, b.grow + dt * 2.5);
        b.mesh.scale.setScalar(Math.max(0.01, b.grow));
      }
      if (Math.hypot(b.x - wp.x, b.z - wp.z) < (pl.vehicle ? 2.6 : 1.6) && pl.y < 2) {
        b.taken = true;
        b.mesh.visible = false;
        b.respawn = 120;
        this.audio.pickup();
        if (!b.got) {
          b.got = true;
          this.ballotsTaken++;
          hud.setBallots(this.ballotsTaken);
          this.addVotes(1, `金色選票 ${this.ballotsTaken}/34 +1 票`);
          if (this.ballotsTaken === 34) {
            hud.bigToast('全部收集！', '34 張金色選票 → 資管要贏 票投彥霖！');
            this.audio.fanfare();
            this.addVotes(34);
          }
        } else this.addVotes(1, '金色選票 +1 票');
      }
    }
    if (!this.race.active) this.missions.update(dt);
    this.sunday.update(inp);
    this.nav.update(dt);
    this.airdrop.update(dt);
    this.market.update();

    const btBusy = !$('bigToast').classList.contains('hidden');
    for (const e of this.eggs) {
      if (e.found || btBusy || Math.hypot(e.x - wp.x, e.z - wp.z) > e.r) continue;
      e.found = true;
      hud.bigToast(e.title, e.text, 4200);
      this.audio.pickup();
    }

    this.parkedScooters?.update(dt);
    if (inp.hit('KeyV') && !this.phone.open && !hud.inDialog && !hud.bigOpen && !this._modalOpen)
      this.fpv.toggle();
    this.rig.update(
      dt,
      hud.bigOpen ? { mdx: 0, mdy: 0 } : inp,
      pl,
      w.collision,
      this.settings.sens,
      this.interiors
    );
    this.fpv.update(dt);
    if (this.job.active) this.job.camera(this.camera, dt);
    else if (this.gate.active) this.gate.camera(this.camera, dt);
    if (this.airdrop.cinema) this.airdrop.camera(this.camera, dt);
    this.drone.update(dt, inp);
    this.drone.camera(this.camera, dt);
    this.mingshan?.camera(this.camera, dt);
    this.pinhanRide?.camera(this.camera, dt);
    this.ride?.camera(this.camera, dt);
    this.massage?.camera(this.camera, dt);
    this._aim();
    hud.setClock(this.clock);
    const markers = [...this.missions.markers, ...this.race.markers()];
    if (this.interiors.yh && this.missions.showHome) {
      const d = this.interiors.yh.door;
      markers.push({
        x: d[0],
        z: d[1],
        icon: '🏠',
        color: '#ff8fb1',
        label: '彥霖的家',
        near: 120,
      });
    }
    if (this.interiors.gordon) {
      const d = this.interiors.gordon.door;
      markers.push({
        x: d[0],
        z: d[1],
        icon: '🥩',
        color: '#c9a24e',
        label: '戈登肉鋪',
        near: 120,
      });
    }
    if (!this.gate.active) {
      for (const gq of Object.values(this.interiors.gates || {})) {
        const [gx, gz] = gq.k.w(gq.W / 2, gq.D / 2);
        markers.push({ x: gx, z: gz, icon: '🚧', color: '#ff9f0a' });
      }
    }
    const range = pl.vehicle ? 170 : 110;
    const dn = this.drone.flying ? this.drone : null;
    hud.drawMinimap(
      fw.x,
      fw.z,
      dn ? dn.yaw : this.rig.yaw,
      dn ? dn.yaw : pl.worldHeading(),
      dn ? 220 : range,
      markers,
      this.ballotList
    );
    hud.drawBig(fw.x, fw.z, dn ? dn.yaw : pl.worldHeading(), markers, this.ballotList);
    if ((this._locT = (this._locT || 0) - dt) <= 0) {
      this._locT = 0.5;
      const zn = !pl.vehicle && this.interiors.zoneAt(pl.pos.x, pl.pos.z, pl.y);
      if (zn?.name === '彥霖以前住的地方') this.missions.discoverHome();
      hud.setLocation(
        dn
          ? `🛸 ${hud.locationName(fw.x, fw.z)}`
          : zn
            ? zn.floorOf
              ? `${zn.name} ${zn.floorOf(pl.y)}F`
              : zn.name
            : hud.locationName(wp.x, wp.z)
      );
      for (const v of this.vehicles)
        v.mesh.visible =
          v === pl.vehicle ||
          Math.hypot(v.pos.x - fw.x, v.pos.z - fw.z) < (dn ? 260 : 160) * (this.viewK ?? 1);
    }
    if (!pl.vehicle && !this.job.active && this._tipMode !== 'foot') {
      this._tipMode = 'foot';
      hud.setTip(
        '🎮 移動',
        dual(
          '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 走路 · 滑鼠 視角 · <kbd>Shift</kbd> 衝刺 · <kbd>Space</kbd> 跳<br><kbd>F</kbd> 上車 · <kbd>E</kbd> 互動／📱手機 · <kbd>左鍵</kbd> 發傳單 · <kbd>G</kbd> ✌ · <kbd>M</kbd> 地圖 · <kbd>Esc</kbd> 設定',
          '{L} 走路 · {R} 視角 · {LS} 衝刺 · {RB} 跳<br>{B} 上車 · {A} 互動／📱手機 · {X} 發傳單 · {Y} ✌ · {View} 地圖 · {Menu} 設定'
        )
      );
    }
    if (pl.vehicle) this._tipMode = 'car';
  }
}

window.game = new Game();
window.game.init().catch((e) => {
  console.error(e);
  window.game?.bootDiag?.fail(e);
  $('loadText').textContent = `載入失敗：${e.message}`;
});
