import { BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, SRGBColorSpace, ShaderMaterial, AdditiveBlending, Color, Vector3 } from 'three';
import type { Sound } from './audio/sound';
import { TOUCH } from './core/device';
import { settings } from './core/settings';
import { stats } from './core/stats';
import { Gigs, LIST, PACKAGES, RACES, type City } from './life/gigs';
import { POSTS, smallTalk } from './people/talk';
import type { Person } from './people/person';
import type { Vigor } from './player/vigor';
import type { Simulation } from './simulation';
import type { Blip } from './ui/cityMap';
import { placeName } from './ui/cityMap';
import type { Hud } from './ui/hud';
import type { Way } from './ui/waypoints';
import { NAMES, SIZES, TAXI, type CarKind } from './vehicle/ride';
import type { TrafficCar } from './traffic/trafficCar';
import type { Climate } from './world/climate';
import { GARAGE, HOSPITAL, inGarage } from './world/places';

const SPRAY = 200; // dollars for a new coat of paint, dents included
const COATS = [0x1c3554, 0x8e1a16, 0xb4b8bc, 0x15171b, 0x1f5a3c, 0xe2e1db, 0x5b2f86, 0xd7641c, 0x2b8ca8, 0xc7a12e];
const SNATCH_EVERY: [number, number] = [150, 330]; // seconds between two thefts on the street
const TIPS_KEY = 'crosstown-tips';

/** A pillar of light, brightest at the bottom. */
function pillar(color: number, width: number, tall: number): Mesh<CylinderGeometry, ShaderMaterial> {
  const m = new Mesh(new CylinderGeometry(width, width, tall, 28, 1, true).translate(0, tall / 2, 0), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, fog: false,
    uniforms: { uColor: { value: new Color(color) }, uTime: { value: 0 }, uPower: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uTime, uPower; varying vec2 vUv; void main() { float a = pow(1.0 - vUv.y, 2.4) * 0.75 + smoothstep(0.06, 0.0, abs(fract(vUv.y * 1.6 - uTime * 0.35) - 0.5) * 0.4) * 0.16 * (1.0 - vUv.y); gl_FragColor = vec4(uColor * a * uPower, 1.0); }',
  }));
  m.frustumCulled = false;
  return m;
}

interface Needs {
  sim: Simulation;
  hud: Hud;
  sound: Sound;
  climate: Climate;
  vigor: Vigor;
  /** Whether the player is free: no story job, no shift, no menu. */
  free(): boolean;
  asleep(): boolean;
  /** The story wants a car in the garage right now. */
  expected(): boolean;
}

/** Everything that goes on in the city besides the story: side jobs, races, the garage, strangers and thieves. */
export class Downtown {
  readonly group = new Group();
  readonly gigs: Gigs;
  /** What people write about what happens, the newest first. */
  readonly posts: string[] = [POSTS.idle[1], POSTS.idle[2], POSTS.idle[0]];
  private gate = pillar(0xffc65c, 7, 9);
  private next = pillar(0xff5fae, 5, 6);
  private arrow = new Mesh(new ConeGeometry(1.5, 2.6, 4).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0xffc65c }));
  private starts = RACES.map(() => pillar(0xff5fae, 3.2, 3.6));
  private parcels: Mesh[];
  private glowing: Mesh[];
  private door: Mesh;
  private lift = 0;
  private busy = 0;
  private knock = 0;
  private time = 0;
  private passing = new Map<TrafficCar, number>();
  private missed = new WeakMap<TrafficCar, number>();
  private aloft = 0;
  private thief: { who: Person; left: number; cash: number } | null = null;
  private untilThief = 120;
  private talked = new WeakMap<Person, { face: number; times: number }>();
  private untilPost = 40;
  private seen: Set<string>;
  private tipIn = 3;
  private lastStars = 0;
  private wasDown = false;

  constructor(private n: Needs) {
    const { sim, hud, sound } = n;
    const city: City = {
      at: () => (sim.driving ? sim.car.position : sim.player.feet),
      driving: () => (sim.driving ? sim.car.ride.kind : null),
      speed: () => sim.car.velocity.length(),
      condition: () => sim.car.health,
      trouble: () => sim.police.stars > 0 || sim.police.busted > 0 || sim.player.health <= 0 || n.asleep(),
      stand: (p) => sim.standFare(p),
      waiting: () => sim.fareWaits,
      board: () => sim.boardFare(),
      alight: (p) => sim.alightFare(p),
      dismiss: () => sim.dismissFare(),
      flee: () => sim.pickOutlaw(),
      outlaw: () => {
        const o = sim.outlaw;
        if (!o) return null;
        if (o.ride.occupant === null || o.ride.burnt || o.state === 'wrecked' || o.health < 0.42) {
          sim.stopOutlaw();
          return null;
        }
        return { x: o.position.x, z: o.position.z, health: o.health };
      },
      pardon: () => { sim.outlaw = null; },
      pay: (dollars) => {
        sim.arsenal.cash += dollars;
        sound.till();
      },
      say: (title, text, good) => hud.notify(title, text, good ? 'good' : ''),
      announce: (title, under) => hud.announce(title, under),
      result: (ok, title, text, rows) => {
        hud.setResult({ ok, title, text, rows });
        window.setTimeout(() => hud.setResult(null), 4600);
        if (title.includes('medal')) this.post('race');
        else if (ok) this.post('good');
      },
      honest: () => sim.reputation.worked(),
      sound: (what) => (what === 'get' ? sound.chime() : sound.click(what === 'start' ? 2 : 1)),
    };
    this.gigs = new Gigs(city);
    this.arrow.position.y = 7;
    RACES.forEach((r, i) => this.starts[i]!.position.set(r.start.x, 0.03, r.start.z));
    const box = new BoxGeometry(0.42, 0.3, 0.34);
    const wrap = new MeshStandardMaterial({ color: 0xa9793f, roughness: 0.8, emissive: 0xffb25a, emissiveIntensity: 0.55 });
    this.parcels = PACKAGES.map(({ x, z, y = 0 }) => {
      const m = new Mesh(box, wrap);
      m.position.set(x, y + 0.7, z);
      return m;
    });
    const halo = new MeshBasicMaterial({ color: 0xffd98a, wireframe: true });
    this.glowing = this.parcels.map((p) => {
      const g = new Mesh(new OctahedronGeometry(0.42), halo);
      g.position.copy(p.position);
      return g;
    });
    this.door = new Mesh(new BoxGeometry(GARAGE.half * 2, GARAGE.high - 0.1, 0.1), new MeshStandardMaterial({ map: shutter(), roughness: 0.5, metalness: 0.35 }));
    this.door.position.set(GARAGE.x, 0, GARAGE.front - 0.35);
    this.group.add(this.gate, this.next, this.arrow, ...this.starts, ...this.parcels, ...this.glowing, this.door);
    this.group.traverse((o) => { o.userData['casts'] = false; });
    try {
      this.seen = new Set(JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]') as string[]);
    } catch {
      this.seen = new Set();
    }
  }

  /** Nothing can be done for a moment: the door is down. */
  get closed(): boolean {
    return this.busy > 0;
  }

  post(kind: keyof typeof POSTS): void {
    const line = POSTS[kind][Math.floor(Math.random() * POSTS[kind].length)]!;
    if (this.posts[0] === line) return;
    this.posts.unshift(line);
    this.posts.length = Math.min(14, this.posts.length);
  }

  /** What a car in the garage can have done to it, as [key, what]. */
  services(): { key: 'KeyR' | 'Enter'; text: string; go: () => void }[] {
    const { sim } = this.n;
    const { car } = sim;
    if (!sim.driving || this.busy > 0 || this.n.expected() || !inGarage(car.position.x, car.position.z) || car.velocity.length() > 1) return [];
    const { kind } = car.ride;
    const price = this.gigs.price(kind, car.health);
    const list = [{ key: 'KeyR' as const, text: `*p:R*  Repair and repaint, $${SPRAY}`, go: () => this.respray() }];
    return price === null || this.gigs.gig ? list : [...list, { key: 'Enter' as const, text: `*p:Enter*  Hand it over for the list, $${price.toLocaleString('en-US')}`, go: () => this.shut(() => this.deliver(kind)) }];
  }

  private respray(): void {
    const { sim, hud, sound } = this.n;
    if (sim.arsenal.cash < SPRAY) return void (hud.flash(`You need $${SPRAY}`), sound.click());
    if (sim.police.stars > 0 && sim.police.wanted.unseen < 1.5) return hud.flash('Not while they can see you');
    this.shut(() => {
      const { ride } = sim.car;
      sim.arsenal.cash -= SPRAY;
      if (ride.kind !== 'police' && ride.kind !== 'ambulance') ride.color = COATS.filter((c) => c !== ride.color && c !== TAXI)[Math.floor(Math.random() * (COATS.length - 1))]!;
      ride.renew();
      sound.spray();
      if (sim.police.stars > 0) {
        sim.police.reset();
        sim.unknown = 60;
        hud.notify('Police', 'They are looking for another color now', 'good');
      } else hud.notify('Garage', 'Good as new', 'good');
    });
  }

  private deliver(kind: CarKind): void {
    const { sim } = this.n;
    this.gigs.sell(kind, sim.car.health);
    sim.surrender();
  }

  /** The door comes down, something happens in the dark, and it goes up again. */
  shut(then: () => void): void {
    this.busy = 3.1;
    this.n.sound.shutter();
    window.setTimeout(() => this.n.hud.setFade(true), 900);
    window.setTimeout(() => {
      then();
      this.n.hud.setFade(false);
      this.n.sound.shutter();
    }, 1800);
  }

  /** Whoever stands in front of the player with a moment to spare. */
  stranger(): Person | null {
    const { sim } = this.n;
    const { player } = sim;
    if (sim.driving || player.posture !== 'up') return null;
    const [sin, cos] = [Math.sin(player.heading), Math.cos(player.heading)];
    let best: Person | null = null;
    let nearest = 2.1;
    for (const p of sim.crowd.all) {
      if (!p.active || p.body.posture !== 'up' || (p.state !== 'walk' && p.state !== 'look')) continue;
      const [x, z] = [p.body.feet.x - player.feet.x, p.body.feet.z - player.feet.z];
      const far = Math.hypot(x, z);
      if (far > nearest || (x * sin + z * cos) / Math.max(far, 0.01) < 0.5) continue;
      [best, nearest] = [p, far];
    }
    return best;
  }

  greet(p: Person, drunk: number): void {
    const { sim, hud, climate } = this.n;
    const was = this.talked.get(p);
    const times = was && was.face === p.face ? was.times : 0;
    this.talked.set(p, { face: p.face, times: times + 1 });
    const { x, y, z } = sim.player.feet;
    const line = smallTalk({
      area: placeName(x, z, y).area, hour: climate.hour, weather: climate.weather, stars: sim.police.stars, standing: sim.reputation.level, armed: sim.player.armed, drunk, hurt: sim.player.health < 0.6, before: times, nerve: p.nerve,
    }, p.face * 7 + times * 3 + Math.floor(climate.hour * 2));
    sim.player.speaking = 0.9;
    window.setTimeout(() => {
      if (!p.active) return;
      p.listen(sim.player.feet, 3.4);
      p.body.speaking = 0.6 + line.length * 0.045;
      hud.flash(`“${line}”`);
      if (times > 1 && p.nerve > 0.75) p.defend(sim.player);
    }, 350);
  }

  /** For the map. */
  blips(): Blip[] {
    const { gigs } = this;
    const list: Blip[] = [{ x: GARAGE.x, z: GARAGE.z, icon: 'spray', color: '#c9a2ff', label: 'Garage' }, { x: HOSPITAL.x, z: HOSPITAL.z, icon: 'cross', color: '#ff8d8d', label: 'Hospital' }];
    if (gigs.gig) {
      if (gigs.goal) list.push({ x: gigs.goal.x, z: gigs.goal.z, color: gigs.gig === 'vigilante' ? '#ff4a5e' : '#ffc65c' });
    } else for (const r of RACES) list.push({ x: r.start.x, z: r.start.z, icon: 'race', color: gigs.best[r.name] ? '#8d93a3' : '#ff5fae', label: 'Street race' });
    if (this.thief) list.push({ x: this.thief.who.body.feet.x, z: this.thief.who.body.feet.z, color: '#ff4a5e' });
    return list;
  }

  ways(spots: Vector3[]): Way[] {
    const { gigs, thief } = this;
    const ways: Way[] = [];
    if (gigs.gig && gigs.goal) {
      const text = gigs.gig === 'vigilante' ? 'Getaway car' : gigs.gig === 'race' ? 'Gate' : gigs.objective.startsWith('Take') ? 'Hospital' : 'Patient';
      ways.push({ at: spots[0]!.set(gigs.goal.x, this.n.sim.car.position.y + 1.8, gigs.goal.z), label: text, color: gigs.gig === 'vigilante' ? '#ff4a5e' : '#ffc65c' });
    }
    if (thief) ways.push({ at: spots[1]!.copy(thief.who.body.feet).setY(thief.who.body.feet.y + 2.1), label: 'Thief', color: '#ff4a5e' });
    return ways;
  }

  /** Once per physics tick. */
  tick(dt: number): void {
    this.gigs.tick(dt);
    this.chase(dt);
  }

  /** A purse, a shout, and someone who runs. */
  private chase(dt: number): void {
    const { sim, hud, free } = this.n;
    const { thief } = this;
    if (!thief) {
      if (!free() || sim.driving || sim.police.stars > 0 || this.gigs.gig) return;
      if ((this.untilThief -= dt) > 0) return;
      this.untilThief = 8;
      const near = sim.crowd.all.filter((p) => p.active && p.state === 'walk' && p.body.posture === 'up' && p.body.feet.distanceTo(sim.player.feet) > 9 && p.body.feet.distanceTo(sim.player.feet) < 30);
      const who = near.find((p) => near.some((q) => q !== p && q.body.feet.distanceTo(p.body.feet) < 16));
      if (!who) return;
      const victim = near.filter((q) => q !== who).sort((a, b) => a.body.feet.distanceTo(who.body.feet) - b.body.feet.distanceTo(who.body.feet))[0]!;
      this.thief = { who, left: 40, cash: 90 + Math.floor(Math.random() * 260) };
      sim.exempt = who.body;
      victim.body.screaming = 1.6;
      victim.listen(who.body.feet, 6);
      who.flee(victim.body.feet, 40);
      hud.notify('Stop, thief!', 'Somebody just lost their bag. Catch the one who is *r:running*');
      this.untilThief = MathUtils.randFloat(...SNATCH_EVERY);
      return;
    }
    thief.left -= dt;
    const { body } = thief.who;
    const caught = body.posture !== 'up' || body.health < 0.95;
    if (caught) {
      stats.snatchers++;
      sim.arsenal.cash += thief.cash;
      this.n.sound.till();
      sim.reputation.worked();
      this.n.vigor.earn(0.4);
      hud.notify('You got the bag back', `They gave you $${thief.cash} for it`, 'good');
    } else if (thief.left <= 0 || !thief.who.active || body.feet.distanceTo(sim.player.feet) > 75) hud.notify('The thief got away', 'Happens every day');
    else {
      if (thief.who.state !== 'flee') thief.who.flee(sim.player.feet, 12);
      return;
    }
    this.thief = null;
    sim.exempt = null;
  }

  /** Once per drawn frame. */
  update(dt: number): void {
    this.time += dt;
    const { sim, climate } = this.n;
    const { gigs } = this;
    const at = sim.driving ? sim.car.position : sim.player.feet;
    const race = gigs.gig === 'race';
    this.gate.visible = this.arrow.visible = race && gigs.goal !== null;
    this.next.visible = race && gigs.then !== null;
    const bright = 0.5 + climate.night * 0.45;
    if (race && gigs.goal) {
      const y = sim.car.position.y - 0.7;
      this.gate.position.set(gigs.goal.x, Math.max(0, y), gigs.goal.z);
      if (gigs.then) {
        this.next.position.set(gigs.then.x, Math.max(0, y), gigs.then.z);
        this.arrow.position.set(gigs.goal.x, y + 4 + Math.sin(this.time * 3) * 0.3, gigs.goal.z);
        this.arrow.rotation.y = Math.atan2(gigs.then.x - gigs.goal.x, gigs.then.z - gigs.goal.z);
      } else this.arrow.visible = false;
    }
    this.starts.forEach((s) => { s.visible = !gigs.gig; });
    for (const p of [this.gate, this.next, ...this.starts]) {
      p.material.uniforms['uTime']!.value = this.time;
      p.material.uniforms['uPower']!.value = bright;
    }
    this.parcels.forEach((p, i) => {
      const there = !gigs.found.has(i) && Math.hypot(p.position.x - at.x, p.position.z - at.z) < 130;
      p.visible = this.glowing[i]!.visible = there;
      if (!there) return;
      p.rotation.y = this.time * 1.3 + i;
      this.glowing[i]!.rotation.set(this.time * 0.9, this.time * 1.7 + i, 0);
      this.glowing[i]!.scale.setScalar(1 + 0.12 * Math.sin(this.time * 3 + i));
    });
    this.busy = Math.max(0, this.busy - dt);
    const open = this.busy <= 0 && Math.hypot(at.x - GARAGE.x, at.z - GARAGE.z) < 30;
    this.lift = MathUtils.damp(this.lift, open ? 1 : 0, this.busy > 0 ? 5 : 2.6, dt);
    this.door.position.y = 0.16 + GARAGE.high / 2 + this.lift * (GARAGE.high - 0.25);

    this.thrills(dt);
    this.news(dt);
    this.teach(dt);
  }

  /** Close shaves and long jumps: what driving too fast is for. */
  private thrills(dt: number): void {
    const { sim, hud, vigor } = this.n;
    const { car } = sim;
    this.knock = car.impacts.length ? 1.2 : Math.max(0, this.knock - dt);
    if (!sim.driving) return;
    const fast = car.velocity.length();
    if (fast > 15) for (const c of sim.traffic.cars) {
      if (c.state === 'off') continue;
      const [x, z] = [c.position.x - car.position.x, c.position.z - car.position.z];
      if (Math.abs(x) + Math.abs(z) > 9) {
        if (this.passing.delete(c) && this.knock <= 0 && this.time - (this.missed.get(c) ?? -9) > 4) {
          this.missed.set(c, this.time);
          stats.nearMisses++;
          vigor.earn(0.07);
          hud.flash('Near miss');
        }
        continue;
      }
      const aside = Math.abs(x * car.forward.z - z * car.forward.x) - c.halfWidth - car.halfWidth;
      if (aside < 0.75 && aside > -0.2 && c.position.distanceTo(car.position) < 4.2 && c.velocity.clone().sub(car.velocity).length() > 11) this.passing.set(c, this.time);
      if (this.knock > 0) this.passing.delete(c);
    }
    else this.passing.clear();
    if (car.wheelsDown === 0 && !car.upsideDown) this.aloft += dt;
    else if (car.wheelsDown > 1) {
      if (this.aloft > 0.75) {
        stats.airtime = Math.max(stats.airtime, this.aloft);
        const pay = Math.round(this.aloft * 60) * 5;
        sim.arsenal.cash += pay;
        vigor.earn(0.3);
        hud.notify('Airborne', `${this.aloft.toFixed(1)} seconds, $${pay}`, 'good');
      }
      this.aloft = 0;
    }
  }

  private news(dt: number): void {
    const { sim, climate } = this.n;
    if (sim.blasts.length) this.post('blast');
    if (sim.police.stars > 2 && this.lastStars <= 2) this.post('chase');
    const down = sim.player.health <= 0;
    if (down && !this.wasDown) this.post('wasted');
    this.wasDown = down;
    this.lastStars = sim.police.stars;
    if ((this.untilPost -= dt) > 0) return;
    this.untilPost = MathUtils.randFloat(45, 90);
    const { weather } = climate;
    this.post(Math.random() < 0.4 && (weather === 'rain' || weather === 'storm' || weather === 'snow') ? weather : climate.night > 0.8 && Math.random() < 0.4 ? 'night' : 'idle');
  }

  /** Explains things the first time they matter, one at a time. */
  private teach(dt: number): void {
    const { sim, hud, free } = this.n;
    if (!settings.tips || (this.tipIn -= dt) > 0) return;
    this.tipIn = 1;
    const tips: [string, boolean, string][] = [
      ['move', !TOUCH, 'Move with [W] [A] [S] [D] and hold [Shift] to run. [M] opens the map, [P] your phone.'],
      ['wanted', sim.police.stars > 0, 'The police are after you. Break their line of sight until the stars turn *r:red*, then stay hidden.'],
      ['drive', sim.driving, '[Space] is the handbrake. [V] changes the radio, [Q] is the horn.'],
      ['focus', sim.driving && sim.car.velocity.length() > 17, 'Press [C] to slow time down. Near misses and long jumps fill the purple bar again.'],
      ['gun', sim.arsenal.held !== null, 'Hold the right mouse button or press [X] to aim. Hold [Tab] to change weapons.'],
      ['hurt', sim.player.health < 0.5 && sim.player.health > 0, 'Food gives you health. So does keeping out of trouble for a while.'],
      ['cab', sim.driving && sim.car.ride.kind === 'cab', 'Press [J] to pick up passengers. Smooth rides earn bigger tips.'],
      ['siren', sim.driving && sim.car.ride.kind === 'police', 'Press [J] to hunt a getaway car, if nobody is looking for you.'],
      ['ambulance', sim.driving && sim.car.ride.kind === 'ambulance', 'Press [J] to bring people to the *y:hospital*.'],
      ['garage', Math.hypot(sim.player.feet.x - GARAGE.x, sim.player.feet.z - GARAGE.front) < 22, `Drive in to repair and repaint a car for $${SPRAY}. They also buy six kinds of car. The list is on your phone.`],
      ['work', free() && stats.played > 200, 'Need money? Your phone has a list of jobs, races and cars to find.'],
    ];
    if (TOUCH) for (const t of tips) t[2] = t[2].replace('[V] changes the radio, [Q] is the horn.', 'The note changes the radio.').replace('[Space] is the handbrake. ', 'The round button over the brake is the handbrake. ').replace('Press [C]', 'Tap the eye').replace('Press [J]', 'Tap the bag').replace('Hold the right mouse button or press [X] to aim. Hold [Tab] to change weapons.', 'Tap the crosshair to aim, and the gun to change weapons.');
    const tip = tips.find(([id, now]) => now && !this.seen.has(id));
    if (!tip) return;
    this.seen.add(tip[0]);
    this.tipIn = 11;
    hud.explain(tip[2], 9);
    try {
      localStorage.setItem(TIPS_KEY, JSON.stringify([...this.seen]));
    } catch { /* private window: explained again next time */ }
  }

  /** The list on the phone. */
  wanted(): { name: string; note: string; right: string }[] {
    return LIST.map(({ kind, pays }) => ({ name: NAMES[kind], note: this.gigs.sold.has(kind) ? 'Delivered' : `Up to $${pays.toLocaleString('en-US')} without a scratch. ${SIZES[kind].speed > 1.1 ? 'Fast, and worth the trouble' : 'Bring it to the garage on 13th'}`, right: this.gigs.sold.has(kind) ? '✓' : '' }));
  }
}

/** Steel slats. */
function shutter(): CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [64, 512];
  const c = canvas.getContext('2d')!;
  for (let y = 0; y < 512; y += 16) {
    const g = c.createLinearGradient(0, y, 0, y + 16);
    g.addColorStop(0, '#7d858e');
    g.addColorStop(0.6, '#aab1b9');
    g.addColorStop(0.9, '#5b626a');
    g.addColorStop(1, '#2b2f34');
    c.fillStyle = g;
    c.fillRect(0, y, 64, 16);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}
