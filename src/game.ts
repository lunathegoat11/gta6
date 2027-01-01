import RAPIER from '@dimforge/rapier3d-compat';
import { OctahedronGeometry, MathUtils, PointLight,
  ACESFilmicToneMapping, Color, CylinderGeometry, Fog, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera,
  Quaternion, Scene, Vector2, Vector3, WebGLRenderer, type Object3D,
} from 'three';
import { CrashFeel } from './core/crashFeel';
import { ChaseCamera, FlyCamera, FollowCamera, TalkCamera } from './core/cameras';
import { FpsCounter } from './core/fpsCounter';
import { Input } from './core/input';
import { DOOR, Living } from './life/home';
import { Work } from './life/work';
import { DROP, Mission } from './mission/mission';
import { CrowdHelper, NavMeshHelper } from '@recast-navigation/three';
import { buildCityMesh } from './nav/navmesh';
import { streamCity } from './nav/stream';
import { Stage } from './mission/stage';
import { GARAGE, MEET, VINCENT } from './mission/story';
import { Drink } from './player/drink';
import { Waypoints, type Way } from './ui/waypoints';
import { clearSave, readSave, writeSave } from './core/save';
import { loadSettings, settings } from './core/settings';
import { pulse } from './player/wounds';
import { Options } from './ui/options';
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
import { RIDE, type Pedals } from './vehicle/car';
import { NAMES, Ride, SIZES } from './vehicle/ride';
import { Garage } from './vehicle/carBody';
import { CarModel } from './vehicle/carModel';
import { SkidMarks } from './vehicle/skidMarks';
import { createBlock } from './world/block';
import { loadLook } from './world/look';
import { IRREDEEMABLE } from './player/reputation';
import { SOLID, THIN } from './world/solids';
import { Sunlight } from './world/sunlight';

const SEED = 1987;
const MAX_PIXEL_RATIO = 1.5; // full Retina (2x) nearly doubles the pixels to fill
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

  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.72;

  loadSettings();
  const [look] = await Promise.all([loadLook(renderer, SUN), loadBodies(renderer)]);
  const scene = new Scene();
  scene.background = look.sky;
  scene.environment = look.light;
  scene.backgroundRotation.copy(look.turn);
  scene.environmentRotation.copy(look.turn);
  scene.environmentIntensity = 1.9;
  scene.backgroundIntensity = 1.5;
  scene.fog = new Fog(new Color(0xc3cfdc), 130, 1500);

  const sun = new Sunlight(scene, look.sun);
  const block = createBlock(SEED, look);
  scene.add(block.group);

  const [world, nav] = await Promise.all([createWorld(block.solids), buildCityMesh(block)]);
  const sim = new Simulation(world, block, { spawn: SPAWN, car: CAR_SPAWN }, { nav, meshes: block.looseMeshes });
  const { props, player, car, traffic, people, arsenal } = sim;
  const walkable = streamCity(nav, block);
  for (const gun of GUNS) armory.set(gun, single(look, `gun_${gun}`));
  const pictures = photograph(renderer, look);
  const garage = new Garage(look.light);
  player.heading = FACING_WEST + Math.PI;
  const figure = new Figure(PLAYER_LOOK);
  /** Everyone else on foot, each with a figure for every look they have had so far. */
  const others = [
    ...sim.everyone.map((who) => ({ who, lookOf: strangerLook, looks: new Map<object, Figure>() })),
    ...sim.police.officers.map((who) => ({ who, lookOf: officerLook, looks: new Map<object, Figure>() })),
  ];
  const trafficModel = new TrafficModel(traffic.cars, garage);
  const signalLights = new SignalLights(block.lampMesh, props.all, traffic.signals);
  const carModel = new CarModel(garage);
  const skidMarks = new SkidMarks();
  const effects = new CrashEffects();
  const looseParts = new LooseParts();
  const feel = new CrashFeel();
  const club = sim.shops.find((s) => s.plan.kind === 'club')!.plan;
  const clubLights = new ClubLights(club, 3.36);
  const crew = sim.shops.find((s) => s.plan.kind === 'club')!.guests.filter((_, i) => club.guests[i]!.does === 'hiphop');
  /** One lamp serves all the rooms: it is always in the one nearest to the camera. */
  const roomLamp = new PointLight(0xffe0b4, 0, 12, 1.3);
  const DAYLIGHT = { guns: new Color(0xffe0b4), clothes: new Color(0xfff0dc), market: new Color(0xe6f4ff) };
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
  let shownLine = '';
  let pain = 0;
  let wasWell = 1;

  const camera = new PerspectiveCamera(62, 1, 0.15, 1700);
  root.replaceChildren(renderer.domElement);
  const input = new Input(renderer.domElement);
  const follow = new FollowCamera(camera, world, FACING_WEST);
  const chase = new ChaseCamera(camera, world);
  const talkCamera = new TalkCamera(camera, world);
  const fly = new FlyCamera(camera);
  const counter = new FpsCounter(root, renderer);
  const hud = addHud(root);
  const radar = new Radar(root);
  const options = new Options(root, () => sound.level(), () => {
    forgetting = true;
    clearSave();
    location.reload();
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

  const resize = () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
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

  /** What the player is looking for, for the markers on the screen. */
  const spots = Array.from({ length: 4 }, () => new Vector3());
  const wanted = (): Way[] => {
    const ways: Way[] = [];
    if (work.job && work.stop) {
      const { stop, job, aboard } = work;
      return [{ at: spots[0]!.set(stop.x, 2.3, stop.z), label: job === 'courier' ? stop.name : aboard ? stop.name : 'Passenger', color: '#7fe08f' }];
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
    hud.setDialogue(talk && { who: talk.who, line: talk.line, choices: talk.choices.map((c) => c.text) }, (i) => mission.pick(i));
    if (!talk) return void input.capture();
    const who = { Dana: sim.dana, Clerk: sim.shops.find((q) => q.plan.kind === 'market')!.clerk, Vincent: sim.gang[0]! }[talk.who];
    (who ? who.body : player).speaking = 0.5 + talk.line.length * 0.05;
  };

  const save = () => writeSave({
    cash: arsenal.cash, guns: arsenal.pack(), armor: player.armor, ...wardrobe.pack(), guilt: sim.reputation.guilt, kills: sim.reputation.kills, memory: mission.phase === 'idle' ? mission.memory : mission.settled, life: living.pack(work.done),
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
      hud.flash(NAMES[car.ride.kind]);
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
    const active = !flying && !shop.open && !mission.talk && !options.open && asleep <= 0;
    pedals.throttle = active ? forward : 0;
    pedals.steer = active ? -right : 0;
    pedals.handbrake = active ? input.down('Space') : mission.talk !== null;

    const scale = active && !sim.driving ? 1 / Math.max(1, Math.hypot(right, forward)) : 0;
    const sin = Math.sin(follow.yaw);
    const cos = Math.cos(follow.yaw);
    command.x = (right * cos - forward * sin) * scale;
    command.z = (-right * sin - forward * cos) * scale;
    command.run = input.fast;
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

  const drawPerson = (f: Figure, who: Player, blend: number, dt: number) => {
    drawn.lerpVectors(who.previous, who.feet, blend);
    if (who.posture === 'up') return f.update(who, drawn, groundBelow(drawn, 0.5), dt);
    drawnTurn.slerpQuaternions(who.previousRotation, who.rotation, blend);
    f.updateDown(who, drawn, drawnTurn, groundBelow(drawn, 0.5), dt);
  };

  const update = (dt: number) => {
    if (input.takePress('KeyH')) hud.toggleHelp();
    if (input.takePress('KeyM')) hud.flash(sound.toggle() ? 'Sound off' : 'Sound on');
    if (input.takePress('KeyF')) {
      flying = !flying;
      hud.setMode(flying ? 'fly' : sim.driving ? 'drive' : 'walk');
      if (flying) fly.start();
    }
    if (asleep > 0 && (asleep -= dt) <= 0) wake();
    const near = sim.carInReach();
    const counter = sim.shopInReach();
    if (shop.open) {
      if (!(counter || (atDoor && atHome())) || sim.police.stars > 0 || input.takePress('KeyE') || input.takePress('Tab')) {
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
    if (input.takePress('KeyO')) {
      options.toggle();
      if (options.open) document.exitPointerLock();
    }
    if (!flying && !shop.open && !mission.talk && !options.open && input.takePress('KeyE')) {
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
          document.exitPointerLock();
        }
      }
      else if (counter) {
        if (sim.police.stars > 0) hud.flash('“Not with the police after you.”');
        else {
          atDoor = false;
          shop.show(counterOf(counter.plan.kind, customer));
          counter.clerk.body.speaking = 1.8;
          served = counter.clerk.body;
          document.exitPointerLock();
        }
      } else if (sim.driving) getOut();
      else sim.enter(pedals);
    }
    if (mission.talk && !options.open) {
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
    hud.setObjective(work.objective || mission.objective);
    hud.setLiving(living.settled ? living : null);
    player.heals = living.heals;
    if (!flying && !sim.driving && input.takePress('KeyR') && arsenal.reload()) sound.click(3);
    if (!flying && sim.driving && input.takePress('KeyR')) {
      if (car.ride.burning || car.ride.burnt) hud.flash('Too late to repair this one');
      else if (car.velocity.length() < STOPPED) car.setUpright();
      else hud.flash('Stop first to repair the car');
    }
    if (!flying && !shop.open && !mission.talk && input.takePress('KeyJ')) {
      if (work.job) work.end();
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
    if (!flying && input.takePress('KeyT')) {
      sim.reset();
      sim.reputation.reset();
      effects.stopWater();
    }
    const { driving } = sim;
    const stuck = driving && car.upsideDown && car.velocity.length() < STOPPED && !car.ride.burnt;
    const door = near && (near.ride.occupant ? 'E  Steal this car' : 'E  Get in');
    const talk = mission.offer && !driving ? `E  Talk to ${{ dana: 'Dana', clerk: 'the clerk', vincent: 'Vincent' }[mission.offer]}` : '';
    hud.setPrompt(flying || shop.open || mission.talk ? '' : talk && mission.offer !== 'dana' ? talk : counter ? { guns: 'E  Buy guns', clothes: 'E  Try on clothes', market: 'E  Buy food', club: 'E  Order a drink' }[counter.plan.kind] : talk || (atHome() ? (living.home ? 'E  Go home' : 'E  Rent a studio') : '') || door || (stuck ? 'R  Flip the car back' : ''));
    hud.setWarning(driving && car.ride.burning ? `On fire! Get out: ${Math.ceil(car.ride.fuse)}` : '');
    follow.steady = follow.close > 0.5 ? 0.55 : 1;
    if (!flying && !driving && !wheel.open && !shop.open && !mission.talk) follow.turn(input);
    readControls();

    // Physics always advances in equal ticks, whatever the frame rate.
    const dead = player.health <= 0 && !sim.driving;
    if (dead && dying === 0) sound.toll();
    dying = dead ? dying + dt : 0;
    renderer.domElement.classList.toggle('dying', dead);
    unspent += dt * feel.timeScale(dt) * (wheel.open ? 0.12 : dead && dying < 2.4 ? 0.28 : 1); // the world waits while one chooses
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
      let nearest = sim.shops[0]!.plan;
      for (const { plan } of sim.shops) if (Math.hypot(plan.x - camera.position.x, plan.z - camera.position.z) < Math.hypot(nearest.x - camera.position.x, nearest.z - camera.position.z)) nearest = plan;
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
    garage.fallen((piece) => looseParts.add(piece));
    looseParts.update(dt, groundBelow);
    garage.sweep();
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
      for (const f of looks.values()) f.visible = false;
      if (!who.active) continue;
      const look = lookOf(who.face);
      let f = looks.get(look);
      if (!f) {
        looks.set(look, (f = new Figure(look)));
        scene.add(f.root, f.shadow);
      }
      if (look.stage) f.cue((sound.beat * 60) / TEMPO); // the stage crew keeps in step
      f.visible = true;
      drawPerson(f, who.body, blend, dt);
      // Nobody stands in front of the lens. Between the camera and the player they can't be shot either.
      if (sim.driving || flying) continue;
      const near = Math.hypot(who.body.feet.x - camera.position.x, who.body.feet.z - camera.position.z);
      const own = Math.hypot(player.feet.x - camera.position.x, player.feet.z - camera.position.z);
      if (near < 0.8 || (follow.close > 0.3 && near < own - 0.2)) f.visible = false;
    }
    sinceSave += dt;
    if (sinceSave > 8 || mission.changes !== savedAt) {
      sinceSave = 0;
      savedAt = mission.changes;
      save();
    }
    hud.setSpeed(sim.driving ? car.speed : null);
    hud.setPocket(arsenal.cash, player.armed ? arsenal.rounds : null, arsenal.reloading > 0);
    const spread = arsenal.held ? (SPECS[arsenal.held].stray + arsenal.heat) * (trigger.aim ? 1 : 2.4) * (1 + player.actual.length() * 0.12) : 0;
    hud.setCrosshair(player.armed && !flying && !shop.open && !mission.talk && !wheel.open && player.posture === 'up' ? 3 + spread * 620 : null, sim.onTarget);
    hud.setHealth(car.health, player.health, player.armor);
    const slip = drink.update(dt, !sim.driving && player.posture === 'up' && player.actual.length() > 1);
    hud.setDrunk(drink.level, drink.name);
    if (dead) drink.sober();
    if (slip === 'trips' && player.posture === 'up' && !mission.talk) player.stagger(spot.set(Math.cos(player.heading) * 2.4, 0, -Math.sin(player.heading) * 2.4).multiplyScalar(Math.random() < 0.5 ? 1 : -1), 0);
    if (slip === 'out' && !dead) passOut();
    hud.setWasted(dead, sim.reputation.name, sim.reputation.kills, player.posture === 'out' && player.outFor > 3.7);
    hud.setStanding(sim.reputation.name, sim.reputation.level === IRREDEEMABLE);
    trail(player);
    for (const { who } of others) if (who.active) trail(who.body);
    blood.update(dt);
    hud.setWanted(sim.police.stars, sim.police.wanted.searching);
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
    waypoints.update(camera, sim.driving ? carAt : player.feet, wanted(), flying || shop.open || options.open || mission.talk !== null || dead || asleep > 0);
    const marks = [...sim.shops.map(({ plan }) => ({ ...plan.door, color: { guns: '#6ddc7f', clothes: '#59c7ff', market: '#ffe27a', club: '#ff4fd8' }[plan.kind] })), { ...DOOR, color: living.home ? '#ffffff' : '#9a9488' }, ...(work.stop ? [{ x: work.stop.x, z: work.stop.z, color: '#7fe08f' }] : goal ? [{ ...goal, color: '#f4c430' }] : []),
      ...(mission.atClerk ? [{ ...sim.shops.find((q) => q.plan.kind === 'market')!.plan.door, color: '#f4c430' }] : []),
      ...(mission.wants ? traffic.cars.filter((c) => c.ride.kind === mission.wants && c.state !== 'off' && !c.ride.burnt && !c.ride.locked).map((c) => ({ x: c.position.x, z: c.position.z, color: '#ffffff' })) : []),
      ...(mission.fighting ? sim.gang.filter((g) => g.active && g.body.health > 0).map((g) => ({ x: g.body.feet.x, z: g.body.feet.z, color: '#ff3b30' })) : [])];
    camera.getWorldDirection(middle);
    radar.draw(sim.driving ? carAt : player.feet, Math.atan2(middle.x, -middle.z) * -1, sim.driving ? car.heading : player.heading, sim.police, marks, dt);
    bodies.length = 0;
    bodies.push(garage.group, carModel.root, trafficModel.group, figure.root);
    for (const { looks } of others) for (const f of looks.values()) bodies.push(f.root);
    sun.aim(block.group, bodies, camera, sim.driving ? carAt : player.feet);
    input.endFrame();
  };

  if (import.meta.env.DEV) Object.assign(window, { game: { sim, traffic, car, player, props, people, camera, scene, renderer, pedals, mission, blood, garage, Sound, life: { work, living } } });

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
    work.done = Math.max(0, Math.floor(Number(kept.life?.jobs) || 0));
  }
  window.addEventListener('pagehide', () => { if (!forgetting) save(); });

  // Built now, or the first crash would stutter while the graphics card compiles its effects.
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
  let last = performance.now();
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    counter.reset();
  });
  renderer.setAnimationLoop((now: number) => {
    const started = performance.now();
    const frameMs = Math.max(0, now - last);
    last = now;
    update(Math.min(frameMs / 1000, 0.1));
    renderer.render(scene, camera);
    if (frameMs > 0) counter.update(now, frameMs, performance.now() - started);
  });
}
