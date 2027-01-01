import RAPIER from '@dimforge/rapier3d-compat';
import { OctahedronGeometry, MathUtils, PointLight,
  CustomToneMapping, Color, CylinderGeometry, Fog, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera,
  Quaternion, Scene, Vector2, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { QUALITY, TOUCH, host } from './core/device';
import { choicesIn, TouchControls } from './ui/touch';
import { Thinner } from './world/thin';
import { CrashFeel } from './core/crashFeel';
import { ChaseCamera, FlyCamera, FollowCamera, TalkCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { DOOR, Living } from './life/home';
import { Work, PLACES } from './life/work';
import { Downtown } from './downtown';
import { RACES, clock } from './life/gigs';
import { DROP, Mission } from './mission/mission';
import { CrowdHelper, NavMeshHelper } from '@recast-navigation/three';
import { buildCityMesh } from './nav/navmesh';
import { streamCity } from './nav/stream';
import { Stage } from './mission/stage';
import { GARAGE, MEET, VINCENT } from './mission/story';
import { HOSPITAL, STANDS } from './world/places';
import { Drink } from './player/drink';
import { Waypoints, type Way } from './ui/waypoints';
import { clearSave, readSave, writeSave } from './core/save';
import { loadSettings, settings } from './core/settings';
import { pulse } from './player/wounds';
import { PauseMenu, type Paused } from './ui/pauseMenu';
import { Phone } from './ui/phone';
import { placeName, type Blip } from './ui/cityMap';
import { Vigor } from './player/vigor';
import { restoreStats, stats } from './core/stats';
import { showProgress } from './ui/warning';
import { onRoad, route } from './police/streets';
import { TICK, createWorld, groups } from './core/physics';
import { Blood } from './effects/blood';
import { CrashEffects } from './effects/crashEffects';
import { Gunfire } from './effects/gunfire';
import { LooseParts } from './effects/looseParts';
import { HelicopterView } from './effects/helicopterView';
import { LightBars } from './effects/lightBars';
import { Sound } from './audio/sound';
import { TEMPO } from './audio/noises';
import { Radar } from './ui/radar';
import { loadBodies } from './player/bodies';
import { Figure, armory } from './player/figure';
import { GunWheel } from './ui/gunWheel';
import { photograph, single } from './ui/pictures';
import { counterOf, homeCounter } from './ui/counters';
import { ShopMenu } from './ui/shopMenu';
import { Wardrobe } from './player/wardrobe';
import { ClubLights } from './world/clubLights';
import { GUNS, SPECS } from './weapons/arsenal';
import { GANG, PLAYER_LOOK, SPECIAL, officerLook, strangerLook, FARES } from './people/looks';
import type { Command, Player, Trigger } from './player/player';
import { Simulation } from './simulation';
import { SignalLights } from './traffic/signalLights';
import { TrafficModel } from './traffic/trafficModel';
import { addHud } from './ui/hud';
import { Car, RIDE, type Pedals } from './vehicle/car';
import { NAMES, Ride, SIZES } from './vehicle/ride';
import { Garage } from './vehicle/carBody';
import { CarModel } from './vehicle/carModel';
import { SkidMarks } from './vehicle/skidMarks';
import { createBlock } from './world/block';
import { loadLook } from './world/look';
import { IRREDEEMABLE } from './player/reputation';
import { SOLID, THIN } from './world/solids';
import { Sunlight } from './world/sunlight';
import { Climate, WEATHER_NAMES } from './world/climate';
import { teachMaterials } from './world/cityShader';
import { NightLights } from './effects/nightLights';
import { Random } from './world/random';

const SEED = 1987;
const MAX_PIXEL_RATIO = QUALITY.pixels; // full Retina (2x) nearly doubles the pixels to fill
const SPAWN = new Vector3(62, 0.2, 25.4);
const FACING_WEST = Math.PI / 2;
const CAR_SPAWN = { x: 61, z: 29.4, heading: Math.PI / 2 }; // at the curb, nose toward the avenue
const STOPPED = 3; // metres per second
const SUN = 0.38; // where the sun stands, as an angle from east toward south
const SHADOW_EVERY = 3; // frames between shadow redraws while something is tumbling

export async function startGame(root: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  teachMaterials();
  renderer.toneMapping = CustomToneMapping;
  renderer.toneMappingExposure = 0.72;

  loadSettings();
  showProgress(0.15);
  const [look] = await Promise.all([loadLook(renderer, SUN), loadBodies(renderer)]);
  showProgress(0.6);
  const scene = new Scene();
  scene.environment = look.light;
  scene.environmentRotation.copy(look.turn);
  scene.environmentIntensity = 1.9;
  scene.fog = new Fog(new Color(0xc3cfdc), 130, 1500);

  const sun = new Sunlight(scene, look.sun);
  const block = createBlock(SEED, look);
  scene.add(block.group);
  // The city doesn't move, so where its pieces are has to be worked out only once.
  block.group.updateMatrixWorld(true);
  block.group.matrixWorldAutoUpdate = false;
  const thinner = new Thinner(block.group, QUALITY.reach, block.moved, TOUCH);

  const [world, nav] = await Promise.all([createWorld(block.solids), buildCityMesh(block)]);
  const sim = new Simulation(world, block, { spawn: SPAWN, car: CAR_SPAWN }, { nav, meshes: block.looseMeshes, size: QUALITY.traffic });
  const { props, player, car, traffic, people, arsenal } = sim;
  const walkable = streamCity(nav, block);
  for (const gun of GUNS) armory.set(gun, single(look, `gun_${gun}`));
  const pictures = photograph(renderer, look);
  const garage = new Garage(look.light);
  player.heading = FACING_WEST + Math.PI;
  const figure = new Figure(PLAYER_LOOK);
  /** Everyone else on foot, each with a figure for every look they have had so far. */
  Figure.stage = scene;
  const others = [
    ...sim.everyone.map((who) => ({ who, lookOf: strangerLook, looks: new Map<object, Figure>() })),
    ...sim.police.officers.map((who) => ({ who, lookOf: officerLook, looks: new Map<object, Figure>() })),
  ];
  const trafficModel = new TrafficModel(traffic.cars, garage);
  const signalLights = new SignalLights(block.lampMesh, props.all, traffic.signals);
  const carModel = new CarModel(garage);
  const skidMarks = new SkidMarks();
  const effects = new CrashEffects();
  const climate = new Climate(scene, renderer, sun, new Random(Date.now() & 0xffff), sim.shops.map(({ plan: { door, inside } }) => [door.x, (inside.back + inside.front) / 2, inside.half, (inside.front - inside.back) / 2] as const).map((r) => [...r]));
  const nightLights = new NightLights(block.glows.map((g) => ({ ...g, prop: g.prop === undefined ? undefined : props.all[g.prop] })), traffic.cars);
  scene.add(climate.group, nightLights.group);
  const looseParts = new LooseParts();
  const feel = new CrashFeel();
  const club = sim.shops.find((s) => s.plan.kind === 'club')!.plan;
  const clubLights = new ClubLights(club, 3.36);
  const crew = sim.shops.find((s) => s.plan.kind === 'club')!.guests.filter((_, i) => club.guests[i]!.does === 'hiphop');
  /** One lamp serves all the rooms: it is always in the one nearest to the camera. */
  const roomLamp = new PointLight(0xffe0b4, 0, 12, 1.3);
  const DAYLIGHT = { garage: new Color(0xe8f2ff), guns: new Color(0xffe0b4), clothes: new Color(0xfff0dc), market: new Color(0xe6f4ff) };
  scene.add(clubLights.group, roomLamp);
  const blood = new Blood();
  const gunfire = new Gunfire();
  const lightBars = new LightBars(traffic.patrols);
  const copters = sim.police.helicopters.map((h) => new HelicopterView(h, single(look, 'heli'), single(look, 'heli_rotor'), single(look, 'heli_tail')));
  const sound = new Sound();
  scene.add(figure.root, figure.shadow, garage.group, carModel.root, carModel.shadow, skidMarks.mesh, effects.group, looseParts.group, trafficModel.group, blood.mesh, gunfire.group, lightBars.group, ...copters.map((c) => c.group));

  // The mission: a contact on the sidewalk and a drop-off, both marked with a glowing ring.
  const mission = new Mission(new Stage(sim));
  const marker = (at: { x: number; z: number }, color: number): Mesh => {
    const ring = new Mesh(
      new CylinderGeometry(1.4, 1.4, 4, 16, 1, true),
      new MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    ring.position.set(at.x, 2, at.z);
    return ring;
  };
  /** Turns slowly over Dana's head while she has work. */
  const meetRing = new Mesh(new OctahedronGeometry(0.13).scale(1, 1.5, 1), new MeshBasicMaterial({ color: 0xf4c430 }));
  const dropRing = marker(DROP, 0x4fc3f7);
  scene.add(meetRing, dropRing);
  let shownResult: typeof mission.result = null;
  let startedShown = 0;
  let shownLine = '';
  const heard: { who: string; line: string }[] = [];
  let pain = 0;
  let wasWell = 1;

  const camera = new PerspectiveCamera(62, 1, 0.15, 1700);

  const input = new Input(renderer.domElement);
  const follow = new FollowCamera(camera, world, FACING_WEST);
  const chase = new ChaseCamera(camera, world);
  const talkCamera = new TalkCamera(camera, world);
  const fly = new FlyCamera(camera);
  // The title stays up until the first picture is ready behind it.
  const gate = root.querySelector('.gate');
  root.prepend(renderer.domElement);
  const counter = new FpsCounter(root, renderer);
  const hud = addHud(root);
  const radar = new Radar(root);
  const vigor = new Vigor();
  /** A place picked on the map, and the way there by road. */
  let goalSet: { x: number; z: number } | null = null;
  let way: { x: number; z: number }[] = [];
  let sinceWay = 9;
  const paused = (): Paused => ({
    cash: arsenal.cash, time: clockText(), day: `Day ${living.day}`, standing: sim.reputation.name, story: Math.min(5, mission.memory.job),
    mission: work.job ? { name: 'At work', objective: work.objective } : { name: mission.current.name, objective: mission.objective }, heard,
    at: { x: here().x, z: here().z, heading: sim.driving ? car.heading : player.heading }, blips: blips(), route: way, goal: goalSet,
  });
  const resume = () => {
    pause.close();
    hud.hide(false);
    void input.capture();
  };
  const pause = new PauseMenu(root, {
    setGoal: (at) => {
      goalSet = at;
      sinceWay = 9;
      findWay(0);
      pause.refresh(paused());
      sound.click();
    },
    leave: host ? () => {
      save();
      host!.postMessage('home');
    } : null,
    changed: () => {
      sound.level();
      counter.show(settings.fps);
      resize();
    },
    resume,
    quit: () => {
      if (gigs.gig) gigs.end('You gave up');
      else if (work.job) work.end();
      else mission.quit();
      resume();
    },
    startOver: () => {
      forgetting = true;
      clearSave();
      location.reload();
    },
  });
  const wheel = new GunWheel(root, arsenal, pictures);
  const shop = new ShopMenu(root, () => arsenal.cash);
  const wardrobe = new Wardrobe();
  const drink = new Drink();
  const waypoints = new Waypoints(root);
  const living = new Living();
  let knocked = 0;
  const work = new Work({
    at: () => (sim.driving ? car.position : player.feet),
    riding: () => (!sim.driving ? null : car.ride.kind === 'cab' ? 'taxi' : 'car'),
    speed: () => car.velocity.length(),
    knock: () => {
      const k = knocked;
      knocked = 0;
      return k;
    },
    trouble: () => sim.police.stars > 0 || sim.police.busted > 0 || player.health <= 0 || asleep > 0,
    stand: (p) => sim.standFare(p),
    waiting: () => sim.fareWaits,
    board: () => {
      sim.boardFare();
      sound.click(2);
    },
    alight: (p) => {
      sim.alightFare(p);
      sound.click(2);
    },
    dismiss: () => sim.dismissFare(),
    pay: (dollars) => {
      arsenal.cash += dollars;
      sound.till();
    },
    say: (text) => hud.flash(text),
    honest: () => sim.reputation.worked(),
  });
  const downtown = new Downtown({
    sim, hud, sound, climate, vigor,
    free: () => !work.job && mission.phase === 'idle' && !shop.open && !mission.talk,
    asleep: () => asleep > 0,
    expected: () => mission.wants !== null || mission.mark === GARAGE,
  });
  scene.add(downtown.group);
  const { gigs } = downtown;
  /** Whether the player stands at their own front door, or one they could rent. */
  const atHome = () => !sim.driving && Math.hypot(player.feet.x - DOOR.x, player.feet.z - DOOR.z) < 1.9;
  let atDoor = false;
  let inBed = false;
  /** Who is behind the counter the player stands at. */
  let served: Player | null = null;
  const customer = {
    arsenal, player, wardrobe, pictures,
    dressed: () => {
      figure.dress(wardrobe.look);
      garage.dress(wardrobe.look);
      sim.unknown = 90;
    },
    drank: (booze: number) => drink.have(booze),
    had: () => drink.had,
    ate: (amount: number) => living.eat(amount),
    work: () => work.job ? 'You are on a shift already' : sim.reputation.level > 2 ? 'They have heard about you' : `Three stops, by foot or by car. You are: ${work.rank.name}`,
    hire: () => {
      if (sim.reputation.level > 2) return 'I know your face from the news. Get out of here.';
      if (mission.phase !== 'idle') return 'You look busy. Come back later.';
      if (!work.start('courier')) return 'Finish what you are doing first.';
      living.settled = true;
      shop.close();
      void input.capture();
      return 'Bag is on the counter. Go.';
    },
    paid: (did: boolean) => {
      if (served) served.speaking = 1.3;
      return did ? sound.till() : sound.click();
    },
  };
  for (const event of ['keydown', 'pointerdown'] as const) window.addEventListener(event, () => sound.wake());
  let flying = false;

  /**
   * On a phone the picture gets a little softer when it can't keep up, and sharper again when it can. Where that
   * doesn't help, because something else is slow or the phone is saving power, it goes back to being sharp.
   */
  let ease = 1;
  const pace = { ms: 16.7, since: 0, before: 0, rest: 0 };
  const keepUp = (frameMs: number) => {
    if (!TOUCH || frameMs > 120) return;
    pace.ms += (frameMs - pace.ms) * 0.04;
    pace.since += frameMs;
    pace.rest -= frameMs;
    if (pace.since < 2600) return;
    let to = ease;
    if (pace.before && pace.ms > pace.before * 0.93) {
      to = 1;
      pace.rest = 60000;
    } else if (pace.ms > 19.5 && pace.rest <= 0) to = Math.max(0.65, ease * 0.85);
    else if (pace.ms < 17.1 && pace.since > 9000) to = Math.min(1, ease * 1.08);
    pace.before = to < ease ? pace.ms : 0;
    if (to === ease) return;
    ease = to;
    pace.since = 0;
    resize();
  };
  const resize = () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) * settings.sharp * ease);
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const command: Command = { x: 0, z: 0, run: false };
  const trigger: Trigger = { from: new Vector3(), way: new Vector3(), aim: false, held: false, fresh: false };
  /** X keeps the gun up without holding a button, which a trackpad makes hard. */
  let sights = false;
  const turned = new Vector2();
  const pedals: Pedals = { throttle: 0, steer: 0, handbrake: false };
  const drawn = new Vector3();
  const drawnTurn = new Quaternion();
  const carAt = new Vector3();
  const carTurn = new Quaternion();
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const nose = new Vector3();
  const middle = new Vector3();
  const bodies: Object3D[] = [];
  // Patrol cars only turn up where nobody is looking.
  const inView = new Vector3();
  sim.police.hidden = (x, z) => {
    const far = Math.hypot(x - camera.position.x, z - camera.position.z);
    if (far < 45) return false;
    inView.set(x, 1, z).project(camera);
    return far > 150 || inView.z > 1 || Math.abs(inView.x) > 1.15;
  };
  let unspent = 0;
  let blurred = '';
  const ground = new Vector3();
  const spot = new Vector3();
  const behind = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  /** For each body: whether it lies in a pool already, and where it last left a drop. */
  const trails = new Map<Player, { pooled: boolean; from: Vector3 }>();
  const trail = (who: Player) => {
    let t = trails.get(who);
    if (!t) trails.set(who, (t = { pooled: false, from: who.feet.clone() }));
    if (who.posture === 'out') {
      if (t.pooled) return;
      t.pooled = true;
      ground.set(who.feet.x, groundBelow(who.feet, 0.4), who.feet.z);
      blood.pool(ground, Math.min(2.1, 1.1 + who.wounds.length * 0.16));
      return;
    }
    t.pooled = false;
    if (who.wounds.length === 0 || who.health > 0.75 || who.feet.distanceTo(t.from) < 0.35 + who.health * 1.1) return;
    t.from.copy(who.feet);
    ground.set(who.feet.x + (Math.random() - 0.5) * 0.3, groundBelow(who.feet, 0.4), who.feet.z + (Math.random() - 0.5) * 0.3);
    blood.drip(ground, 1.6 - who.health);
  };
  let dying = 0;
  /** How far into the club the listener is. */
  let inside = 0;
  let sinceShadows = 0;

  const groundBelow = (at: Vector3, lift: number): number => {
    downRay.origin = { x: at.x, y: at.y + lift, z: at.z };
    const hit = world.castRay(downRay, 20, true, undefined, groups(0xffff, SOLID));
    return hit ? at.y + lift - hit.timeOfImpact : at.y;
  };

  /** One too many. The player wakes up on the sidewalk, poorer. */
  let asleep = 0;
  const passOut = () => {
    asleep = 4.2;
    shop.close();
    hud.setSleep(true);
    if (sim.driving) sim.leave();
  };
  const wake = () => {
    if (inBed) {
      inBed = false;
      const { cash, news } = living.sleep(arsenal.cash);
      climate.skipTo(8);
      arsenal.cash = cash;
      player.health = 1;
      player.wounds.length = 0;
      drink.sober();
      hud.setSleep(false);
      hud.flash(news);
      return save();
    }
    const lost = Math.min(arsenal.cash, 60 + Math.round(Math.random() * 240));
    arsenal.cash -= lost;
    sim.police.reset();
    player.placeAt(spot.set(club.door.x + 4, 0.2, club.door.z + 2.2));
    player.health = Math.max(0.35, player.health - 0.2);
    follow.reset(FACING_WEST);
    hud.setSleep(false);
    hud.flash(lost ? `You wake up outside. $${lost} is gone` : 'You wake up outside');
  };

  const here = () => (sim.driving ? car.position : player.feet);
  const clockText = () => climate.clock;
  const SHOPS = { guns: ['gun', '#7be495', 'Gun shop'], clothes: ['shirt', '#62b6ff', 'Clothes'], market: ['cart', '#ffc65c', 'Corner store'], club: ['drink', '#ff8fd0', 'Club and bar'] } as const;
  /** Everything that has a mark on the map. */
  const blips = (): Blip[] => {
    const list: Blip[] = sim.shops.map(({ plan }) => ({ ...plan.door, icon: SHOPS[plan.kind][0], color: SHOPS[plan.kind][1], label: SHOPS[plan.kind][2] }));
    list.push({ x: DOOR.x, z: DOOR.z, icon: 'home', color: living.home ? '#ffffff' : '#a4aaba', label: living.home ? 'Home' : 'Studio for rent' });
    if (gigs.gig) { /* the blips of the job itself come below */ }
    else if (work.stop) list.push({ x: work.stop.x, z: work.stop.z, color: '#62b6ff' });
    else if (!work.job) {
      const goal = mission.mark;
      const open = mission.phase === 'idle';
      if (goal) list.push(open ? { x: goal.x, z: goal.z, color: '#ffc65c', icon: 'letter', label: 'Dana' } : { x: goal.x, z: goal.z, color: '#ffc65c' });
      if (mission.atClerk) list.push({ ...sim.shops.find((q) => q.plan.kind === 'market')!.plan.door, color: '#ffc65c' });
      if (mission.wants) for (const c of traffic.cars) if (c.ride.kind === mission.wants && c.state !== 'off' && !c.ride.burnt && !c.ride.locked) list.push({ x: c.position.x, z: c.position.z, color: '#62b6ff' });
      if (mission.fighting) for (const g of sim.gang) if (g.active && g.body.health > 0) list.push({ x: g.body.feet.x, z: g.body.feet.z, color: '#ff4a5e' });
    }
    list.push(...downtown.blips(), ...STANDS.map((q): Blip => ({ x: q.x, z: q.z, icon: 'food', color: '#ffb36b', label: 'Street food', near: true })));
    if (goalSet) list.push({ ...goalSet, color: '#ff5fae', icon: 'flag' });
    return list;
  };
  /** The way by road to wherever the player is headed: to their own flag first, or else to where the job is. */
  const findWay = (dt: number) => {
    const at = here();
    if (goalSet && Math.hypot(at.x - goalSet.x, at.z - goalSet.z) < 9) {
      goalSet = null;
      way = [];
      hud.notify('Map', 'You have arrived');
      sound.click();
    }
    if ((sinceWay += dt) < 0.5) return;
    sinceWay = 0;
    const to = goalSet ?? (gigs.gig === 'race' ? null : gigs.goal) ?? work.stop ?? (mission.phase === 'idle' ? null : mission.mark);
    // Out to the road first, then along it.
    const start = onRoad(at.x, at.z);
    way = to && Math.hypot(to.x - at.x, to.z - at.z) > 14 ? [{ x: at.x, z: at.z }, { x: start.x, z: start.z }, ...route(at, to), { x: to.x, z: to.z }] : [];
  };
  const aim = (at: { x: number; z: number }, what: string) => {
    goalSet = { x: at.x, z: at.z };
    sinceWay = 9;
    return `Route set: ${what}`;
  };
  const fareTo = (to: { x: number; z: number }) => 8 + Math.round((Math.abs(player.feet.x - to.x) + Math.abs(player.feet.z - to.z)) * 0.06);
  /** A ride in the back of a cab: some black, some dollars, and one is there. */
  const ride = (to: { x: number; z: number }, what: string): string => {
    if (sim.police.stars > 0) return 'No driver wants that kind of trouble';
    if (sim.driving) return 'You are sitting in a car already';
    if (gigs.gig || mission.timer !== null) return 'Not in the middle of this';
    const fare = fareTo(to);
    if (arsenal.cash < fare) return `That would be $${fare}`;
    const where = sim.walkers.ground({ x: to.x, y: 0.2, z: to.z }, 3) ?? sim.walkers.ground({ x: to.x, y: 0.2, z: to.z }, 14);
    if (!where) return 'They do not know that street';
    arsenal.cash -= fare;
    phone.toggle(false);
    hud.setFade(true);
    window.setTimeout(() => {
      player.placeAt(where.setY(where.y + 0.15));
      climate.hour = (climate.hour + 0.25) % 24;
      goalSet = null;
      way = [];
      hud.setFade(false);
      hud.notify('Cab', `${what}. That was $${fare}`);
    }, 700);
    return 'On the way';
  };
  const nearestCab = () => {
    const cab = traffic.cars.filter((c) => c.ride.kind === 'cab' && c.state === 'parked')
      .sort((a, b) => a.position.distanceTo(here()) - b.position.distanceTo(here()))[0];
    return cab ? aim(cab.position, 'the nearest cab') : 'No cab at the curb right now';
  };
  const medal = (r: (typeof RACES)[number]) => {
    const best = gigs.best[r.name];
    return !best ? `$${r.pays}` : best <= r.gold ? 'Gold' : best <= r.silver ? 'Silver' : 'Bronze';
  };
  const jobApp = () => [
    { name: mission.current.name, note: mission.phase === 'idle' ? 'Dana has something for you, next to the club' : 'You are on it', right: 'Dana', pick: () => aim(MEET, 'Dana') },
    { name: 'Taxi driver', note: `Any yellow cab, then J. You are: ${work.rank.name}`, right: String(stats.fares), pick: nearestCab },
    { name: 'Food courier', note: 'Ask at the Corner Store. Three stops against the clock', right: String(stats.deliveries), pick: () => aim(sim.shops.find((q) => q.plan.kind === 'market')!.plan.door, 'Corner Store') },
    { name: 'Paramedic', note: 'The ambulance stands at the hospital on 14th. Press J in it', right: String(stats.patients), pick: () => aim(HOSPITAL, 'the hospital') },
    { name: 'Vigilante', note: 'In a patrol car, press J and hunt whoever runs', right: String(stats.criminals), pick: () => aim({ x: -61, z: 29 }, 'the precinct') },
    ...RACES.map((r) => ({ name: r.name, note: `Street race. Gold under ${clock(r.gold)}${gigs.best[r.name] ? `, your best ${clock(gigs.best[r.name]!)}` : ''}`, right: medal(r), pick: () => aim(r.start, 'the start') })),
  ];
  const cabApp = () => {
    const places: [string, { x: number; z: number }][] = [
      ['Dana', MEET], ['Gun shop', sim.shops[0]!.plan.door], ['The garage', { x: GARAGE.x, z: GARAGE.front + 2.5 }], ['Hospital', HOSPITAL], ...PLACES.filter((p) => p.far).map((p): [string, { x: number; z: number }] => [p.name, p]),
    ];
    if (living.home) places.unshift(['Home', DOOR]);
    if (goalSet) places.unshift(['Your flag on the map', goalSet]);
    return places.map(([name, to]) => ({ name, note: 'Takes a quarter of an hour', right: `$${fareTo(to)}`, pick: () => ride(to, name) }));
  };
  const contactApp = () => [
    { name: 'Dana', note: mission.phase === 'idle' ? '“I am where I always am.”' : '“Less calling, more driving.”', pick: () => aim(MEET, 'Dana') },
    { name: 'Mechanic', note: 'Brings your own car around for $60', pick: () => {
      if (arsenal.cash < 60) return '“Cash first.”';
      if (car.position.distanceTo(player.feet) < 25 && !car.ride.burnt) return '“It is right there. Look around.”';
      if (!sim.summon()) return '“Can not get through to you. Move a little.”';
      arsenal.cash -= 60;
      return aim(car.position, 'your car, around the corner');
    } },
    { name: '911', note: 'They patch you up for $120', pick: () => {
      if (player.health > 0.95) return '“Sir, this line is for emergencies.”';
      if (sim.police.stars > 0) return '“Stay where you are. Officers are on their way.”';
      if (arsenal.cash < 120) return '“Do you have insurance?”';
      arsenal.cash -= 120;
      player.health = 1;
      player.wounds.length = 0;
      return '“There you go. Take it easy.”';
    } },
  ];
  /** Seconds left without anything drawn over the picture. */
  let bareFor = 0;
  const phone = new Phone(root, [
    { name: 'Jobs', icon: 'bag', color: '#e0894a', open: jobApp },
    { name: 'Car list', icon: 'key', color: '#4aa37a', open: () => downtown.wanted().map((w) => ({ ...w, pick: () => aim(GARAGE, 'the garage') })) },
    { name: 'Cab', icon: 'taxi', color: '#e2ae2b', open: cabApp },
    { name: 'Contacts', icon: 'person', color: '#8a63d9', open: contactApp },
    { name: 'Chirper', icon: 'letter', color: '#3fa7ff', open: () => downtown.posts.map((p) => {
      const at = p.indexOf(': ');
      return { name: p.slice(0, at), note: p.slice(at + 2), still: true };
    }) },
    { name: 'Camera', icon: 'heart', color: '#d9567c', open: () => {
      phone.toggle(false);
      bareFor = 12;
      return null;
    } },
    { name: 'Map', icon: 'flag', color: '#5470e0', open: () => {
      stop('Map');
      return null;
    } },
  ], () => clockText());
  /** The phone takes the keys while it is out, except for the wheel and the pedals. */
  const usePhone = () => {
    if (input.takePress('KeyP')) {
      phone.toggle();
      sound.click();
    }
    if (!phone.open) return;
    if (player.health <= 0 || shop.open || mission.talk) return phone.toggle(false);
    const [x, y] = [Number(input.takePress('ArrowRight')) - Number(input.takePress('ArrowLeft')), Number(input.takePress('ArrowDown')) - Number(input.takePress('ArrowUp'))];
    const keys = sim.driving ? [0, 0] : [Number(input.takePress('KeyD')) - Number(input.takePress('KeyA')), Number(input.takePress('KeyS')) - Number(input.takePress('KeyW'))];
    if (x || y || keys[0] || keys[1]) phone.move(x || keys[0]!, y || keys[1]!);
    if (input.takePress('KeyE') || input.takePress('Enter')) {
      phone.pick();
      sound.click();
    }
    if ((input.takePress('KeyQ') || input.takePress('Backspace')) && !phone.back()) phone.toggle(false);
  };

  /** What the player is looking for, for the markers on the screen. */
  const spots = Array.from({ length: 4 }, () => new Vector3());
  const far2 = [new Vector3(), new Vector3()];
  const wanted = (): Way[] => {
    const ways: Way[] = downtown.ways(far2);
    if (gigs.gig) return ways;
    if (work.job && work.stop) {
      const { stop, job, aboard } = work;
      return [...ways, { at: spots[0]!.set(stop.x, 2.3, stop.z), label: job === 'courier' ? stop.name : aboard ? stop.name : 'Passenger', color: '#7fe08f' }];
    }
    const add = (at: { x: number; y?: number; z: number }, up: number, label: string, color = '#f4c430') => {
      const to = spots[ways.length];
      if (to) ways.push({ at: to.set(at.x, (at.y ?? 0) + up, at.z), label, color });
    };
    const clerk = sim.shops.find((q) => q.plan.kind === 'market')!.clerk.body.feet;
    const goal = mission.mark;
    if (mission.fighting) for (const g of sim.gang) { if (g.active && g.body.health > 0) add(g.body.feet, 2.1, g === sim.gang[0] ? 'Vincent' : 'Guard', '#ff4a3a'); }
    else if (mission.wants) {
      const near = traffic.cars.filter((c) => c.ride.kind === mission.wants && c.state !== 'off' && !c.ride.burnt && !c.ride.locked)
        .sort((a, b) => a.position.distanceToSquared(player.feet) - b.position.distanceToSquared(player.feet));
      for (const c of near.slice(0, 2)) add(c.position, 2, NAMES[c.ride.kind]);
    } else if (mission.atClerk) add(clerk, 2.1, 'The clerk');
    else if (goal === MEET) add(sim.dana.active ? sim.dana.body.feet : goal, 2.15, 'Dana');
    else if (goal === VINCENT) add(sim.gang[0]!.active ? sim.gang[0]!.body.feet : goal, 2.1, 'Vincent');
    else if (goal) add(goal, 2.6, goal === DROP ? 'The pier' : 'The garage');
    return ways;
  };

  /** The text box follows the talk, and whoever speaks moves their mouth for as long as the line takes. */
  const showTalk = () => {
    const talk = mission.talk;
    const id = talk ? talk.at : '';
    if (id === shownLine) return;
    shownLine = id;
    if (talk) heard.push({ who: talk.who, line: talk.line });
    hud.setDialogue(talk && { who: talk.who, line: talk.line, choices: talk.choices.map((c) => c.text) }, (i) => mission.pick(i));
    if (!talk) return void input.capture();
    const who = { Dana: sim.dana, Clerk: sim.shops.find((q) => q.plan.kind === 'market')!.clerk, Vincent: sim.gang[0]! }[talk.who];
    (who ? who.body : player).speaking = 0.5 + talk.line.length * 0.05;
  };

  const save = () => writeSave({
    cash: arsenal.cash, guns: arsenal.pack(), armor: player.armor, ...wardrobe.pack(), guilt: sim.reputation.guilt, kills: sim.reputation.kills, memory: mission.phase === 'idle' ? mission.memory : mission.settled, life: living.pack(work.done), stats: { ...stats }, gigs: gigs.pack(), sky: { hour: climate.hour, weather: climate.weather },
  });
  /** While developing: where people can walk, and the crowd as Detour sees it. */
  let drawnWays: NavMeshHelper | null = null;
  let drawnCrowd: CrowdHelper | null = null;
  const showWays = () => {
    if (!drawnWays || !drawnCrowd) {
      drawnWays = new NavMeshHelper(nav.navMesh, { navMeshMaterial: new MeshBasicMaterial({ color: 0x2f8fff, transparent: true, opacity: 0.35, depthWrite: false, wireframe: false }) });
      drawnWays.position.y = 0.03;
      drawnCrowd = new CrowdHelper(sim.walkers.crowd, { agentMaterial: new MeshBasicMaterial({ color: 0xffa020, wireframe: true }) });
      scene.add(drawnWays, drawnCrowd);
    } else drawnWays.visible = drawnCrowd.visible = !drawnWays.visible;
  };
  let sinceSave = 0;
  let savedAt = 0;
  let forgetting = false;

  /** Changes of seat can come from the player or from an explosion, so views follow what the simulation says. */
  let wasDriving = false;
  const followSeat = () => {
    if (sim.driving === wasDriving) return;
    wasDriving = sim.driving;
    if (sim.driving) {
      chase.start(car);
    }
    else follow.reset(car.heading + Math.PI);
    if (!flying) hud.setMode(sim.driving ? 'drive' : 'walk');
  };

  const getOut = () => {
    const how = sim.leave();
    if (how === 'blocked') hud.flash('No room to get out here');
    if (how === 'bailed') feel.hit(3 + car.velocity.length() * 0.25);
  };

  const readControls = () => {
    const { right, forward } = input;
    const active = !downtown.closed && !flying && !shop.open && !mission.talk && !phone.open && asleep <= 0;
    pedals.throttle = active && !gigs.held && !downtown.closed ? forward : 0;
    pedals.steer = active ? -right : 0;
    pedals.handbrake = gigs.held || downtown.closed || (active ? input.down('Space') : mission.talk !== null);

    const scale = active && !sim.driving ? 1 / Math.max(1, Math.hypot(right, forward)) : 0;
    const sin = Math.sin(follow.yaw);
    const cos = Math.cos(follow.yaw);
    command.x = (right * cos - forward * sin) * scale;
    command.z = (-right * sin - forward * cos) * scale;
    command.run = input.fast && !vigor.winded;
    if (active && !sim.driving && input.takePress('Space')) player.jump();
    if (drink.level > 0.04) {
      // Neither feet nor hands go quite where they are told.
      const off = drink.sway;
      pedals.steer = MathUtils.clamp(pedals.steer + (sim.driving && car.velocity.length() > 2 ? off * 0.75 : 0), -1, 1);
      const [x, z] = [command.x, command.z];
      const [sin2, cos2] = [Math.sin(off * 0.9), Math.cos(off * 0.9)];
      [command.x, command.z] = [x * cos2 + z * sin2, z * cos2 - x * sin2];
    }
    const clicked = input.takeClick();
    const free = active && !sim.driving && !sim.theft && !wheel.open;
    if (free && (input.takePress('KeyQ') || (clicked && !arsenal.held))) player.punch();
    if (input.takePress('KeyX')) sights = !sights && arsenal.held !== null;
    if (!arsenal.held || sim.driving) sights = false;
    trigger.from.copy(camera.position);
    camera.getWorldDirection(trigger.way);
    trigger.aim = free && arsenal.held !== null && (sights || input.sights);
    trigger.held = free && input.trigger;
    trigger.fresh ||= free && clicked && arsenal.held !== null;
  };

  const drawPerson = (f: Figure, who: Player, blend: number, dt: number, every = 1) => {
    drawn.lerpVectors(who.previous, who.feet, blend);
    if (who.posture === 'up') return f.update(who, drawn, groundBelow(drawn, 0.5), dt, every);
    drawnTurn.slerpQuaternions(who.previousRotation, who.rotation, blend);
    f.updateDown(who, drawn, drawnTurn, groundBelow(drawn, 0.5), dt);
  };

  if (TOUCH) root.classList.add('on-touch');
  const touch = TOUCH ? new TouchControls(root, input, renderer.domElement, {
    pause: () => stop('Map'),
    phone: () => phone.toggle(),
    weapon: () => {
      const all = [null, ...arsenal.owned];
      arsenal.hold(all[(all.indexOf(arsenal.held) + 1) % all.length]!);
      sound.click();
    },
  }) : null;
  /** Opens the menu, which stops the world. */
  const stop = (tab: 'Map' | 'Brief' = 'Map') => {
    if (shop.open) shop.close();
    phone.toggle(false);
    input.release();
    save();
    hud.hide(true);
    pause.show(paused(), tab);
    sound.click();
  };
  sim.reputation.told = (deed) => {
    if (deed === 'theft') stats.stolen++;
    if (deed.startsWith('killing')) stats.kills++;
    if (deed === 'robbery') stats.robberies++;
  };
  let purse = Number.NaN;
  let promptNow = '';
  let handed = false;
  let sinceCrash = 9;
  let heads = 0;
  const was = { stars: 0, busted: false, dead: false };
  /** Keeps count, for the statistics. */
  const record = (dt: number) => {
    stats.played += dt;
    const speed = car.velocity.length();
    if (sim.driving) {
      stats.driven += speed * dt;
      stats.fastest = Math.max(stats.fastest, speed);
    } else if (player.posture === 'up') stats.walked += player.actual.length() * dt;
    sinceCrash += dt;
    if (sim.driving && sinceCrash > 1.5 && car.crash > 6 && car.impacts.length) {
      stats.crashes++;
      sinceCrash = 0;
    }
    if (arsenal.cash !== purse) {
      if (arsenal.cash > purse) stats.earned += arsenal.cash - purse;
      if (arsenal.cash < purse) stats.spent += purse - arsenal.cash;
      purse = arsenal.cash;
    }
    const { stars, busted } = sim.police;
    const down = player.health <= 0 && !sim.driving;
    stats.worstStars = Math.max(stats.worstStars, stars);
    if (busted > 0 && !was.busted) stats.busted++;
    if (down && !was.dead) stats.wasted++;
    if (was.stars > 0 && stars === 0 && !down && busted <= 0) {
      stats.escapes++;
      hud.notify('You got away', was.stars > 2 ? 'The whole precinct is looking in the wrong place' : 'They gave up', 'good');
    }
    [was.stars, was.busted, was.dead] = [stars, busted > 0, down];
    if (sim.heads > heads) {
      stats.headshots += sim.heads - heads;
      vigor.earn(0.12);
      heads = sim.heads;
    }
  };
  const update = (dt: number) => {
    if (pause.open) {
      if (input.takePress('Escape') || input.takePress('KeyM')) resume();
      else if (input.takePress('Tab')) pause.turn(1);
      input.takeEscape();
      input.endFrame();
      return;
    }
    if (input.takeEscape() && !shop.open && !mission.talk) stop('Map');
    if (input.takePress('Escape')) {
      if (phone.open) phone.toggle(false);
      else if (shop.open) shop.close();
      else if (!mission.talk) stop('Map');
    }
    if (input.takePress('KeyM') && !mission.talk) stop('Map');
    if (pause.open) return;
    usePhone();
    root.classList.toggle('shopping', shop.open);
    if (bareFor > 0) {
      bareFor -= dt;
      hud.hide(bareFor > 0);
    }
    record(dt);
    touch?.update({
      driving: sim.driving, armed: arsenal.held !== null, prompt: promptNow, away: shop.open || phone.open || mission.talk !== null || asleep > 0 || player.health <= 0, talking: mission.talk !== null && mission.talk.choices.length === 0,
      aiming: sights, job: gigs.gig !== null || work.job !== null || (sim.driving && (car.ride.kind === 'cab' || gigs.offer() !== null)), flip: car.upsideDown || downtown.services().length > 0, owns: arsenal.owned.length > 0,
    });
    if (input.takePress('KeyC') && player.health > 0) hud.setFocus(vigor.toggle());
    if (input.takePress('KeyG')) hud.remind();
    if (mission.again > 0 && player.health > 0 && !work.job && input.takePress('Enter')) {
      // Straight back to Dana, with everything as it was.
      hud.setFade(true);
      mission.again = 0;
      window.setTimeout(() => {
        if (sim.driving) sim.leave();
        sim.police.reset();
        sim.theft = null;
        player.placeAt(spot.set(MEET.x + 1.6, 0.25, MEET.z + 1.1));
        player.health = 1;
        follow.reset(FACING_WEST);
        mission.retry();
        hud.setFade(false);
      }, 420);
    }
    if (input.takePress('KeyH')) hud.toggleHelp();
    if (input.takePress('KeyF')) {
      flying = !flying;
      hud.setMode(flying ? 'fly' : sim.driving ? 'drive' : 'walk');
      if (flying) fly.start();
    }
    if (asleep > 0 && (asleep -= dt) <= 0) wake();
    const near = sim.carInReach();
    const counter = sim.shopInReach();
    if (shop.open) {
      if (!(counter || sim.standInReach() >= 0 || (atDoor && atHome())) || sim.police.stars > 0 || input.takePress('KeyE') || input.takePress('Tab')) {
        shop.close();
        void input.capture();
      }
      else if (input.takePress('KeyW') || input.takePress('ArrowUp')) shop.move(-1);
      else if (input.takePress('KeyS') || input.takePress('ArrowDown')) shop.move(1);
      else if (input.takePress('Enter') || input.takePress('Space')) shop.buy();
    } else if (!sim.driving && !flying && input.takePress('Tab') && sim.police.busted <= 0) wheel.show();
    if (wheel.open) {
      input.takeLook(turned);
      wheel.steer(turned.x, turned.y, Number(input.takePress('KeyD')) - Number(input.takePress('KeyA')) + Math.sign(input.takeScroll()));
      if (!input.down('Tab') || sim.driving) {
        arsenal.hold(wheel.close());
        sound.click();
      }
    }
    if (import.meta.env.DEV && input.takePress('KeyN')) showWays();
    drawnCrowd?.update();
    if (!flying && !shop.open && !mission.talk && input.takePress('KeyE')) {
      if (mission.speak()) sound.click();
      else if (atHome()) {
        if (sim.police.stars > 0) hud.flash('Not with the police after you');
        else {
          atDoor = true;
          served = null;
          shop.show(homeCounter({ living, arsenal, paid: customer.paid, sleep: () => {
            if (work.job) work.end();
            shop.close();
            inBed = true;
            asleep = 3.4;
            hud.setSleep(true, 'Good night');
          } }));
          input.release();
        }
      }
      else if (counter) {
        if (sim.police.stars > 0) hud.flash('“Not with the police after you.”');
        else {
          atDoor = false;
          shop.show(counterOf(counter.plan.kind, customer));
          counter.clerk.body.speaking = 1.8;
          served = counter.clerk.body;
          input.release();
        }
      } else if (sim.standInReach() >= 0) {
        const i = sim.standInReach();
        if (sim.police.stars > 0) hud.flash('“Not with the police after you.”');
        else {
          atDoor = false;
          served = sim.sellers[i]!.body;
          served.speaking = 1.5;
          shop.show(counterOf('cart', customer, STANDS[i]!.name));
          input.release();
        }
      } else if (sim.driving) {
        const race = mission.phase === 'idle' && !work.job ? gigs.raceHere() : null;
        if (race && car.velocity.length() < 4) {
          // Onto the line, nose first.
          if (sim.police.stars > 0) hud.flash('Not with the police after you');
          else {
            car.setPose(spot.set(race.start.x, 0.72, race.start.z), drawnTurn.setFromAxisAngle(ground.set(0, 1, 0), race.start.heading), middle.set(0, 0, 0));
            chase.start(car);
            gigs.start('race', race);
          }
        } else getOut();
      } else if (sim.carInReach()) sim.enter(pedals);
      else {
        const who = downtown.stranger();
        if (who) downtown.greet(who, drink.level);
      }
    }
    if (mission.talk) {
      const { choices } = mission.talk;
      const picked = (['Digit1', 'Digit2', 'Digit3', 'Digit4'] as const).findIndex((k) => input.takePress(k));
      if (choices.length === 0 && (input.takePress('KeyE') || input.takePress('Enter') || input.takePress('Space') || input.takeClick())) mission.pick();
      else if (picked >= 0 && picked < choices.length) mission.pick(picked);
    }
    showTalk();
    if (mission.result !== shownResult) {
      shownResult = mission.result;
      hud.setResult(shownResult);
      if (shownResult) shownResult.ok ? sound.till() : sound.toll();
    }
    meetRing.visible = mission.phase === 'idle' && sim.danaReady;
    meetRing.position.copy(sim.dana.body.feet).y += 2.15 + Math.sin(performance.now() / 420) * 0.05;
    meetRing.rotation.y += dt * 1.6;
    const goal = mission.mark;
    dropRing.visible = goal === DROP || goal === GARAGE;
    if (goal && dropRing.visible) dropRing.position.set(goal.x, 2, goal.z);
    hud.setObjective(gigs.objective || work.objective || mission.objective, flying || shop.open || mission.talk !== null || mission.result !== null || asleep > 0);
    if (gigs.timer) hud.setTimer(gigs.timer.label, gigs.timer.value);
    else if (mission.timer !== null) hud.setTimer('Time left', mission.timer);
    else if (work.job === 'courier') hud.setTimer('Food is hot for', work.left);
    else if (work.aboard) hud.setTimer('Passenger', `${Math.round(work.comfort * 100)}% happy`);
    else hud.setTimer('', null);
    if (mission.started !== startedShown) {
      startedShown = mission.started;
      if (startedShown) hud.announce(mission.current.name, 'for Dana');
    }
    player.heals = living.heals;
    if (!flying && !sim.driving && input.takePress('KeyR') && arsenal.reload()) sound.click(3);
    const services = downtown.services();
    const service = flying || phone.open ? undefined : services.find((s) => input.takePress(s.key));
    if (service) service.go();
    if (!flying && sim.driving && input.takePress('KeyR')) {
      if (car.ride.burning || car.ride.burnt) hud.flash('Too late to repair this one');
      else if (!car.upsideDown) hud.flash('The garage on 13th Street repairs cars');
      else if (car.velocity.length() < STOPPED) car.setUpright(false);
    }
    if (!flying && !shop.open && !mission.talk && input.takePress('KeyJ')) {
      const offer = gigs.offer();
      if (gigs.gig) gigs.end('You quit');
      else if (work.job) work.end();
      else if (offer) {
        if (mission.phase !== 'idle') hud.flash('Finish the job for Dana first');
        else if (!gigs.start(offer.gig)) hud.flash('Not with the police after you');
      }
      else if (!sim.driving || car.ride.kind !== 'cab') hud.flash('Get into a yellow cab to drive a taxi, or ask at the Corner Store for deliveries');
      else if (sim.reputation.level > 2) hud.flash('Nobody lets you drive their cab with that reputation');
      else if (mission.phase !== 'idle') hud.flash('Finish the job for Dana first');
      else if (!work.start('taxi')) hud.flash('Not with the police after you');
      else {
        living.settled = true;
        hud.flash('On duty. Someone is waiting for you');
      }
    }
    if (work.job && mission.phase !== 'idle') work.end();
    if (gigs.gig && mission.phase !== 'idle') gigs.end();
    if (!flying && input.takePress('KeyT')) {
      sim.reset();
      sim.reputation.reset();
      effects.stopWater();
    }
    const { driving } = sim;
    vigor.tick(dt, !driving && player.posture === 'up' && player.actual.length() > 3.4);
    hud.setFocus(vigor.focused);
    const stuck = driving && car.upsideDown && car.velocity.length() < STOPPED && !car.ride.burnt;
    const door = near && (near.ride.occupant ? 'E  Steal this car' : 'E  Get in');
    const talk = mission.offer && !driving ? `E  Talk to ${{ dana: 'Dana', clerk: 'the clerk', vincent: 'Vincent' }[mission.offer]}` : '';
    const race = driving && !flying && mission.phase === 'idle' && !work.job ? gigs.raceHere() : null;
    const offered = driving && !gigs.gig && !work.job && mission.phase === 'idle' && sim.police.stars === 0 ? (gigs.offer()?.name ?? (car.ride.kind === 'cab' ? 'Start a taxi shift' : '')) : '';
    const jobs = car.velocity.length() < 1.5 && offered ? `J  ${offered}` : '';
    promptNow = mission.again > 0 && !work.job && player.health > 0 ? (TOUCH ? 'Enter  Try again' : 'Press Enter to try again') : flying || shop.open || phone.open || mission.talk ? '' : talk && mission.offer !== 'dana' ? talk : counter ? { guns: 'E  Buy guns', clothes: 'E  Try on clothes', market: 'E  Buy food', club: 'E  Order a drink' }[counter.plan.kind] : talk || (atHome() ? (living.home ? 'E  Go home' : 'E  Rent a studio') : '') || door || (stuck ? 'R  Flip the car back' : '') || (services.length ? services.map((s) => s.text).join('     ') : '') || (race ? `E  Race: ${race.name}` : '') || jobs || (sim.standInReach() >= 0 ? 'E  Buy food' : '') || (!driving && downtown.stranger() ? 'E  Talk' : '');
    hud.setPrompt(TOUCH && choicesIn(promptNow).length > 0 ? '' : promptNow);
    hud.setWarning(driving && car.ride.burning ? `On fire! Get out: ${Math.ceil(car.ride.fuse)}` : '');
    follow.steady = follow.close > 0.5 ? 0.55 : 1;
    if (!flying && !driving && !wheel.open && !shop.open && !mission.talk) follow.turn(input);
    readControls();

    // Physics always advances in equal ticks, whatever the frame rate.
    const dead = player.health <= 0 && !sim.driving;
    if (dead && dying === 0) sound.toll();
    dying = dead ? dying + dt : 0;
    if (dead) vigor.focused = false;
    if (dead && player.posture === 'out' && player.outFor > 4.3 && !sim.drowned) {
      // Whoever goes down in this town wakes up on 14th Street.
      sim.police.reset();
      player.placeAt(spot.set(HOSPITAL.x, 0.25, HOSPITAL.z + 1.2));
      player.heading = Math.PI;
      player.health = 1;
      player.wounds.length = 0;
      climate.hour = (climate.hour + 3) % 24;
      follow.reset(0);
      hud.notify('St. Brigid Hospital', 'They kept your shoes dry and sent you a bill');
    }
    renderer.domElement.classList.toggle('dying', dead);
    unspent += dt * feel.timeScale(dt) * (wheel.open ? 0.12 : dead && dying < 2.4 ? 0.28 : vigor.pace); // the world waits while one chooses
    while (unspent >= TICK) {
      sim.talking = mission.talk !== null;
      sim.tick(command, pedals, trigger);
      trigger.fresh = false;
      if (sim.clicked) sound.click();
      if (sim.loot > 0) {
        sound.till();
        hud.flash(`You took $${sim.loot}`);
      }
      mission.tick();
      for (const i of car.impacts) knocked = Math.max(knocked, i.strength);
      work.tick(TICK);
      downtown.tick(TICK);
      if (command.run && !living.runs) command.run = false;
      const need = living.tick(TICK, command.run && !sim.driving);
      if (need) hud.flash(need);
      if (sim.struckBy) feel.hit(4 + sim.struckBy.length() * 0.5);
      for (const { at, size, drag } of sim.spills) {
        ground.copy(at).setY(groundBelow(at, 0.6));
        if (drag) blood.streak(ground, drag, drag.length());
        else blood.splat(ground, size);
      }
      for (const { at, way, amount } of sim.gore) {
        effects.gore(at, way, amount, groundBelow(at, 0.2));
        // What goes through someone ends on the wall behind them.
        behind.origin = at;
        behind.dir = way;
        const wall = amount > 0.2 ? world.castRayAndGetNormal(behind, 1.5 + amount * 3, true, undefined, groups(0xffff, SOLID | THIN)) : null;
        if (!wall) continue;
        ground.copy(at).addScaledVector(way, wall.timeOfImpact);
        spot.copy(wall.normal as Vector3);
        if (Math.abs(spot.y) < 0.4) blood.wall(ground, spot, 0.45 + amount * 1.2);
        else if (spot.y > 0.7) blood.splat(ground, amount * 0.8);
      }
      for (const shot of sim.shots) {
        const mine = !sim.police.shots.includes(shot);
        if (mine && !shot.pellet) stats.shots++;
        if (mine && shot.hit === 'person') {
          if (!shot.pellet) stats.hits++;
          hud.struck(sim.heads > heads);
        }
        gunfire.fire(shot);
        effects.shot(shot, groundBelow(shot.from, 0.5));
        if (!shot.pellet) {
          const deep = !mine ? (shot.from.y > 20 ? 1.4 : 1) : { pistol: 1, smg: 0.85, shotgun: 2, rifle: 1.35 }[player.gun];
          sound.shot(shot.from, camera, deep);
          if (mine) {
            follow.kick(0.006 * deep, (Math.random() - 0.5) * 0.006 * deep);
            feel.hit(0.7 + deep * 0.5);
          }
        }
        if (shot.hit === 'player') {
          blood.splat(ground.copy(player.feet).setY(groundBelow(player.feet, 0.5)), 0.4);
          player.wound(shot.to, 0.085);
          feel.hit(5);
        }
      }
      for (const { at, on } of sim.punches) {
        sound.punch(at, camera);
        effects.punch(at, on.feet.y);
        if (at.distanceTo(player.feet) < 4) feel.hit(on === player ? 5 : 2.5);
      }
      for (const { at, hard } of sim.falls) sound.fall(at, camera, hard);
      for (const { at, size } of sim.splashes) {
        effects.splash(at, size);
        sound.splash(at, camera, size);
        if (at.distanceTo(camera.position) < 25) feel.hit(4 * size);
      }
      for (const { at, ride } of sim.blasts) {
        effects.explode(at, ride.color, groundBelow(at, 0.5));
        sound.explosion(at, camera);
        feel.hit(20 * Math.max(0, 1 - at.distanceTo(camera.position) / 70));
      }
      if (player.posture === 'down' && player.tumble.velocity.length() > 3 && player.tumble.velocity.y < 1) {
        effects.slide(player.feet, player.tumble.velocity);
      }
      skidMarks.record(car);
      for (const knock of props.knocks) {
        effects.knock(knock, car);
        if (sim.driving) feel.hit(knock.feel);
      }
      for (const impact of car.impacts) {
        effects.hit(impact, car.velocity, car.ride.color, groundBelow(impact.point, 0.1));
        carModel.crumple(impact, car);
        sound.crash(impact.point, camera, Math.max(impact.strength, car.crash));
        if (sim.driving) feel.hit(impact.strength);
      }
      for (const crash of traffic.crashes) {
        trafficModel.crumple(crash);
        // The player's own crashes already have effects.
        if (crash.point.distanceTo(car.position) < 5 && car.impacts.length > 0) continue;
        effects.hit(crash, crash.velocity, crash.car.ride.color, groundBelow(crash.point, 0.1));
        sound.crash(crash.point, camera, crash.strength);
      }
      unspent -= TICK;
    }
    followSeat();
    const blend = unspent / TICK;
    carAt.lerpVectors(car.previousPosition, car.position, blend);
    carTurn.slerpQuaternions(car.previousRotation, car.rotation, blend);
    props.draw(blend);
    look.time.value += dt;
    thinner.update(camera, dt);
    climate.update(camera, dt * vigor.pace);
    hud.setClock(climate.clock, WEATHER_NAMES[climate.weather]);
    Car.road = climate.grip;
    for (const _ of climate.thunder) sound.thunder();
    sound.weather(Math.max(climate.mix.rain, 0), sim.driving || sim.shops.some(({ plan: { door, inside: r } }) => Math.abs(camera.position.x - door.x) < r.half && camera.position.z > r.back && camera.position.z < r.front) ? 1 : 0);
    if (sim.driving && !flying && !phone.open && input.takePress('KeyV')) {
      const { name, plays } = sound.tune();
      hud.notify('Radio', plays ? `${name}. ${plays}` : name);
    }
    sound.honk(sim.driving && !flying && !phone.open && !mission.talk && input.down('KeyQ'));
    gunfire.update(dt);
    lightBars.update((c) => sim.police.stars > 0 && c.ride.occupant !== 'stranger' && sim.police.cars.includes(c), blend, camera, dt);
    const sirens = sim.police.stars > 0 ? sim.police.patrols.filter((p) => p.crew > 0 && p.car.state === 'chasing').map((p) => p.car.position) : [];
    sound.update(camera, dt, sirens, sim.police.helicopters.filter((h) => h.state === 'flying' || h.state === 'falling').map((h) => h.position), sim.driving ? { speed: car.speed, throttle: pedals.throttle, skid: Math.max(...car.skid), power: SIZES[car.ride.kind].power } : null);
    trafficModel.update(blend, camera.position, dt);
    signalLights.update();
    traffic.tidy(camera, dt);
    people.tidy(camera);
    ground.copy(sim.driving ? car.position : player.feet);
    walkable(ground.x, ground.z);
    sim.crowd.tidy(camera, ground, dt);
    ground.copy(sim.driving ? carAt : player.feet);
    const floor = groundBelow(ground, 0.4);
    copters.forEach((view, i) => {
      view.update(ground, floor, blend, dt);
      const h = sim.police.helicopters[i]!;
      if (h.state === 'falling' || h.state === 'wreck') effects.burn(h.ride, h.position, h.position, h.velocity, h.state === 'wreck' ? h.position.y - 1 : 0, camera.position, dt);
    });
    {
      let nearest: { kind: keyof typeof DAYLIGHT | 'club'; x: number; z: number } = sim.shops[0]!.plan;
      for (const { plan } of sim.shops) if (Math.hypot(plan.x - camera.position.x, plan.z - camera.position.z) < Math.hypot(nearest.x - camera.position.x, nearest.z - camera.position.z)) nearest = plan;
      if (Math.hypot(GARAGE.x - camera.position.x, GARAGE.z - camera.position.z) < Math.hypot(nearest.x - camera.position.x, nearest.z - camera.position.z)) nearest = { kind: 'garage', x: GARAGE.x, z: GARAGE.z };
      const { back, front, half } = club.inside;
      const { x, z } = camera.position;
      // Inside, or somewhere in the doorway.
      const within = Math.abs(x - club.x) < half && camera.position.y < 3.6 ? MathUtils.clamp((front + 2.5 - z) / 3.5, 0, 1) * Number(z > back) : 0;
      inside = MathUtils.damp(inside, within, 6, dt);
      const beat = sound.beat;
      pulse.value = settings.gentle ? 0.5 : Math.exp(-(beat % 1) * 3.2);
      // Every eight bars the crew goes into another number, all at once.
      const number = (['hiphop', 'dance', 'house'] as const)[Math.floor(beat / 32) % 3]!;
      for (const g of crew) {
        if (g.pastime !== number && g.body.stance === g.pastime) g.body.stance = number;
        g.pastime = number;
      }
      clubLights.update(beat, Math.hypot(x - club.x, z - club.z) < 40, dt);
      sound.club(ground.set(club.door.x, 1.6, club.door.z), inside, camera);
      const dark = nearest.kind === 'club';
      roomLamp.position.set(nearest.x, 2.75, nearest.z + (dark ? -0.6 : 0.4));
      roomLamp.intensity = dark ? 46 : 38;
      roomLamp.distance = dark ? 15 : 12;
      roomLamp.color.copy(nearest.kind === 'club' ? clubLights.color : DAYLIGHT[nearest.kind]);
    }
    const road = groundBelow(carAt, 0.2);
    carModel.update(car, carAt, carTurn, road, dt);
    downtown.update(dt);
    if (car.ride.locked && !handed) {
      // Sold. The door comes down over it, and the player stands outside.
      handed = true;
      window.setTimeout(() => downtown.shut(() => {
        sim.surrender();
        follow.reset(0);
        handed = false;
      }), 2400);
    }
    garage.fallen((piece) => looseParts.add(piece));
    looseParts.update(dt, groundBelow);
    garage.sweep();
    nightLights.update(Math.max(MathUtils.smoothstep(climate.night, 0.25, 0.7), climate.mix.fog * 0.45, climate.mix.rain * 0.4), car, carAt, carTurn, blend, camera, dt);
    middle.set(0, -0.1, 0).applyQuaternion(carTurn).add(carAt);
    effects.burn(car.ride, nose.set(0, 0.25, car.halfLength - 0.7).applyQuaternion(carTurn).add(carAt), middle, car.velocity, road, camera.position, dt);
    for (const c of traffic.cars) {
      if (c.health > 0.6 && !c.ride.burning) continue;
      middle.set(0, 0.6, 0).applyQuaternion(c.rotation).add(c.position);
      nose.set(0, RIDE + 0.25, c.halfLength - 0.7).applyQuaternion(c.rotation).add(c.position);
      effects.burn(c.ride, nose, middle, c.velocity, 0, camera.position, dt);
    }
    effects.update(car, road, dt);
    if (props.shadowsStale && ++sinceShadows >= SHADOW_EVERY) {
      sun.refresh();
      props.shadowsStale = false;
      sinceShadows = 0;
    }
    if (!sim.driving) drawPerson(figure, player, blend, dt);
    figure.shadow.visible = !sim.driving && !sim.drowned;
    for (const { who, looks, lookOf } of others) {
      const look = who.active ? lookOf(who.face) : null;
      let f = look ? looks.get(look) : undefined;
      for (const g of looks.values()) if (g !== f && g.root.visible) g.visible = false;
      if (!look) continue;
      if (!f) {
        looks.set(look, (f = new Figure(look)));
        scene.add(f.root, f.shadow);
      }
      if (look.stage) f.cue((sound.beat * 60) / TEMPO); // the stage crew keeps in step
      const away = Math.hypot(who.body.feet.x - camera.position.x, who.body.feet.z - camera.position.z);
      f.visible = true;
      drawPerson(f, who.body, blend, dt, away > 60 ? 4 : away > 30 ? 2 : 1);
      // Nobody stands in front of the lens. Between the camera and the player they can't be shot either.
      if (sim.driving || flying) continue;
      const near = away;
      const own = Math.hypot(player.feet.x - camera.position.x, player.feet.z - camera.position.z);
      if (near < 0.8 || (follow.close > 0.3 && near < own - 0.2)) f.root.visible = false;
    }
    sinceSave += dt;
    if (sinceSave > 8 || mission.changes !== savedAt) {
      sinceSave = 0;
      savedAt = mission.changes;
      save();
    }
    hud.setSpeed(sim.driving ? car.speed : null);
    hud.setPocket(arsenal.cash, player.armed ? arsenal.rounds : null, arsenal.reloading > 0, arsenal.held ? pictures[arsenal.held] : '');
    const spread = arsenal.held ? (SPECS[arsenal.held].stray + arsenal.heat) * (trigger.aim ? 1 : 2.4) * (1 + player.actual.length() * 0.12) : 0;
    hud.setCrosshair(player.armed && !flying && !shop.open && !mission.talk && !mission.result && !wheel.open && player.posture === 'up' ? 3 + spread * 620 : null, sim.onTarget);
    const armed = player.armed || sim.police.stars > 0;
    hud.showBars(wheel.open);
    hud.setCar(car.health);
    hud.setBar('health', player.health, !driving && (armed || player.health < 0.99));
    hud.setBar('armor', player.armor > 0 ? player.armor : null, !driving && armed);
    hud.setBar('stamina', driving ? null : vigor.stamina, vigor.stamina < 0.98);
    hud.setBar('focus', vigor.focus, vigor.focused);
    hud.setBar('food', living.settled ? living.food : null, living.food < 0.25);
    hud.setBar('energy', living.settled ? living.energy : null, living.energy < 0.25);
    hud.setBar('drink', drink.level > 0.02 ? drink.level : null, true);
    hud.update();
    const slip = drink.update(dt, !sim.driving && player.posture === 'up' && player.actual.length() > 1);
    if (dead) drink.sober();
    if (slip === 'trips' && player.posture === 'up' && !mission.talk) player.stagger(spot.set(Math.cos(player.heading) * 2.4, 0, -Math.sin(player.heading) * 2.4).multiplyScalar(Math.random() < 0.5 ? 1 : -1), 0);
    if (slip === 'out' && !dead) passOut();
    hud.setWasted(dead, sim.reputation.name, sim.reputation.kills, player.posture === 'out' && player.outFor > 3.7);
    hud.setStanding(sim.reputation.name, sim.reputation.level === IRREDEEMABLE);
    trail(player);
    for (const { who } of others) if (who.active) trail(who.body);
    blood.update(dt);
    hud.setWanted(sim.police.stars, sim.police.wanted.searching, sim.police.wanted.gone);
    hud.setKnown(sim.police.stars > 0 ? [...(sim.unknown > 0 ? [] : ['face' as const]), ...(driving ? ['car' as const] : []), ...(player.armed ? ['gun' as const] : []), ...(sim.police.helicopters.some((h) => h.state === 'flying') ? ['heli' as const] : [])] : []);
    {
      const { x, y, z } = here();
      const { area, street } = placeName(x, z, y);
      hud.setPlace(area, street, driving ? NAMES[car.ride.kind] : '');
    }
    hud.setBusted(sim.police.busted > 0);
    if (player.health < wasWell - 0.01) pain = Math.min(1, pain + 0.35 + (wasWell - player.health) * 2);
    wasWell = player.health;
    pain *= Math.exp(-2.2 * dt);
    hud.setPain(Math.max(pain, player.health < 0.3 && player.posture !== 'out' ? 0.35 : 0));

    let fov = 62;
    if (flying) {
      fly.update(input, dt);
      figure.root.visible = !sim.driving;
    } else if (sim.driving) {
      chase.follow(car, carAt, input, dt);
      figure.root.visible = false;
      fov = chase.fov;
    } else if (mission.talk) {
      const partner = { Dana: sim.dana, Clerk: sim.shops.find((q) => q.plan.kind === 'market')!.clerk, Vincent: sim.gang[0]! }[mission.talk.who];
      const other = partner ?? sim.dana;
      drawn.lerpVectors(player.previous, player.feet, blend);
      talkCamera.frame(partner ? other.body.feet : drawn, partner ? drawn : other.body.feet, partner === sim.dana ? 1.64 : 1.7, dt);
      if (partner) {
        player.turnTo(Math.atan2(other.body.feet.x - player.feet.x, other.body.feet.z - player.feet.z));
        other.body.turnTo(Math.atan2(player.feet.x - other.body.feet.x, player.feet.z - other.body.feet.z));
      }
      figure.root.visible = !partner;
      fov = 36;
    } else {
      talkCamera.end();
      // Pressed against a wall the camera ends up inside the head, so hide the body.
      figure.root.visible = follow.follow(drawn.lerpVectors(player.previous, player.feet, blend), dt, trigger.aim) > 0.7 && !sim.drowned;
      fov -= 16 * follow.close;
    }
    if (drink.level > 0) {
      const { roll, turn, wide } = drink.sea;
      camera.rotateZ(roll);
      camera.rotateY(turn);
      fov += wide;
    }
    const blur = drink.level > 0.05 ? `${(drink.level * 3.4).toFixed(1)}px` : '';
    if (blur !== blurred) renderer.domElement.style.setProperty('--drunk', (blurred = blur) || '0px');
    renderer.domElement.classList.toggle('drunk', blur !== '');
    if (!flying) {
      feel.apply(camera, dt);
      fov += feel.kick;
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    waypoints.update(camera, sim.driving ? carAt : player.feet, wanted(), !settings.markers || mission.result !== null || flying || shop.open || mission.talk !== null || dead || asleep > 0);
    camera.getWorldDirection(middle);
    findWay(dt);
    radar.draw(sim.driving ? carAt : player.feet, Math.atan2(middle.x, -middle.z) * -1, sim.driving ? car.heading : player.heading, sim.driving ? Math.abs(car.speed) : 0, sim.police, blips(), way, dt);
    bodies.length = 0;
    bodies.push(garage.group, carModel.root, trafficModel.group, figure.root);
    for (const { looks } of others) for (const f of looks.values()) if (f.root.visible) bodies.push(f.root);
    sun.aim(block.group, bodies, camera, sim.driving ? carAt : player.feet);
    input.endFrame();
  };

  if (import.meta.env.DEV || import.meta.env.MODE === 'bench') Object.assign(window, { game: { sim, traffic, car, player, props, people, camera, scene, renderer, pedals, mission, blood, garage, climate, Sound, life: { work, living }, gigs, downtown, hud, pause, phone, stats, settings, vigor } });

  const kept = readSave();
  if (kept) {
    arsenal.unpack(kept.cash, kept.guns ?? {});
    player.armor = Math.min(1, Math.max(0, kept.armor || 0));
    wardrobe.unpack(kept.owned ?? [], kept.worn ?? []);
    if (kept.worn?.length) customer.dressed();
    sim.unknown = 0;
    [sim.reputation.guilt, sim.reputation.kills] = [Number(kept.guilt) || 0, Number(kept.kills) || 0];
    mission.restore(kept.memory);
    living.unpack(kept.life);
    restoreStats(kept.stats);
    gigs.unpack(kept.gigs);
    if (kept.sky && Number.isFinite(kept.sky.hour)) climate.hour = kept.sky.hour % 24;
    work.done = Math.max(0, Math.floor(Number(kept.life?.jobs) || 0));
  }
  window.addEventListener('pagehide', () => { if (!forgetting) save(); });

  // Built now, or the first crash would stutter while the graphics card compiles its effects.
  counter.show(settings.fps);
  showProgress(0.85);
  update(0);
  // Everyone who may turn up is made and shown once, just in front of the camera. Done during play, each first
  // appearance would cost a stutter.
  const warm: Figure[] = [];
  const guestFace = new Map<object, number>(sim.shops.flatMap(({ plan, guests }) => guests.map((g, i) => [g, plan.guests[i]!.face] as const)).concat(sim.gang.map((g, i) => [g, GANG + i] as const)));
  camera.getWorldDirection(middle);
  for (const { who, looks, lookOf } of others) {
    const faces = lookOf === officerLook ? [0, SPECIAL].map((n) => n + sim.police.officers.findIndex((o) => o === who)) : who === sim.fare ? [...FARES] : [guestFace.get(who) ?? (who.active ? who.face : warm.length)];
    for (const face of faces) {
      const look = lookOf(face);
      let f = looks.get(look);
      if (!f) {
        looks.set(look, (f = new Figure(look)));
        scene.add(f.root, f.shadow);
      }
      if (lookOf === officerLook) f.draw(face >= SPECIAL ? 'rifle' : 'pistol');
      f.visible = true;
      f.root.position.copy(camera.position).addScaledVector(middle, 6).setY(0.2);
      f.root.traverse((o) => { o.visible = true; });
      warm.push(f);
    }
  }
  for (const c of copters) {
    c.group.visible = true;
    c.group.traverse((o) => { o.frustumCulled = false; });
  }
  for (const [kind, color] of [['police', 0xdfe3e8], ['suv', 0x0c0d0f], ['van', 0x0c0d0f]] as const) garage.bodyOf(new Ride(kind, color)).root.position.copy(camera.position).addScaledVector(middle, 9).setY(0);
  // One wreck of every kind, for the folds, the torn metal and the cracked glass.
  for (const kind of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
    const body = garage.bodyOf(new Ride(kind, 0x6e1512));
    body.root.position.copy(camera.position).addScaledVector(middle, 9).setY(0);
    body.crumple(new Vector3(0, 0.6, SIZES[kind].length / 2), new Vector3(0, 0, -1), 15, 0.9);
    body.update();
    body.fallen.length = 0;
  }
  gunfire.fire({ from: middle.clone().multiplyScalar(5).add(camera.position), to: middle.clone().multiplyScalar(9).add(camera.position), normal: new Vector3(0, 1, 0), hit: null });
  gunfire.update(0.001);
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  // Two frames before the first real one: the city's shadows, then those of whatever moves.
  for (let i = 0; i < 2; i++) {
    update(0);
    renderer.render(scene, camera);
  }
  showProgress(1);
  let last = performance.now();
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    counter.reset();
  });
  gate?.remove();
  renderer.setAnimationLoop((now: number) => {
    const started = performance.now();
    const frameMs = Math.max(0, now - last);
    last = now;
    keepUp(frameMs);
    update(Math.min(frameMs / 1000, 0.1));
    renderer.render(scene, camera);
    if (frameMs > 0) counter.update(now, frameMs, performance.now() - started);
  });
  if (import.meta.env.MODE === 'bench') void import('./bench').then(({ bench }) => bench((window as unknown as { game: Parameters<typeof bench>[0] }).game));
}
