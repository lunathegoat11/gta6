import type RAPIER from '@dimforge/rapier3d-compat';
import { GARAGE, STANDS, overWater } from './world/places';
import { MathUtils, Vector3, type InstancedMesh } from 'three';
import { QUALITY } from './core/device';
import { TICK } from './core/physics';
import { MEET, VINCENT } from './mission/story';
import type { CityMesh } from './nav/navmesh';
import { Walkers, type Walker } from './nav/walkers';
import { towards } from './world/ways';
import { Crowd } from './people/crowd';
import { DANA, GANG, FARES, KINDS } from './people/looks';
import { People } from './people/people';
import { Person, inReach, type Alarm, type Hazard, type Street } from './people/person';
import { PATROLS, Police } from './police/police';
import { Player, RADIUS, WALK_SPEED, type Command, type Trigger } from './player/player';
import { Traffic, runsInto, type ParkedPlan } from './traffic/traffic';
import type { TrafficCar } from './traffic/trafficCar';
import { clearLine } from './police/officer';
import { distanceTo, exitBeside } from './vehicle/beside';
import { Car, RIDE, ROLLING, type Pedals } from './vehicle/car';
import { Ride } from './vehicle/ride';
import { Reputation } from './player/reputation';
import { Arsenal, SPECS } from './weapons/arsenal';
import { fly, type Shot } from './weapons/bullet';
import type { ShopPlan } from './world/block';
import { Props, type PropPlan } from './world/props';
import { Random } from './world/random';
import type { ShapeBatch } from './world/shapeBatch';

const DOOR_REACH = 1.9; // how close to a car's side you must be to get in
const EXIT_SPEED = 3; // faster than this, getting out means bailing out
const GRAB_SPEED = 4; // the fastest a car may go for someone to get its door open
const PULL_AT = 0.45; // seconds into a theft when the driver comes out
const EMPTY_CAR = 0.4; // seconds it takes to get into one nobody sits in
const FULL_CAR = 1.05;
const BLAST = 11; // metres an explosion reaches
const FIST = 0.19; // health a punch costs
const STRANGER_FIST = 0.1; // and one the player takes
const WITNESS = 22; // metres from which someone sees a punch and calls it in
const CROWD = QUALITY.people; // people on the street at once
const CLERK_FACE = 48; // a sturdy fellow who doesn't scare easily
const EARSHOT = 55; // metres from which someone hears a gun and calls it in
const HOME = new Vector3(MEET.x, 0.2, MEET.z + 0.35);
const STILL: Command = { x: 0, z: 0, run: false };
const PRECINCT = new Vector3(-61, 0.2, 25); // where the player walks free after an arrest

/** A place with someone behind the counter, and whoever else belongs there. */
export interface Shop { plan: ShopPlan; clerk: Person; guests: Person[]; /** Seconds until there is money in the till again. */ emptied: number }

export interface Plan { props: PropPlan[]; parked: ParkedPlan[]; shops: ShopPlan[] }

interface Theft { target: TrafficCar; time: number; from: Vector3; door: Vector3; side: number; occupied: boolean }

/** Everything that happens on the street, with no drawing. The game and the tests run the same one. */
export class Simulation {
  readonly props: Props;
  readonly player: Player;
  readonly car: Car;
  readonly traffic: Traffic;
  readonly people: People;
  /** Pedestrians. */
  readonly crowd: Crowd;
  /** Wanted level and the chasing police cars. */
  readonly police: Police;
  /** Everyone on foot but the player, whether they are out right now or not. */
  readonly everyone: Person[];
  /** Punches that landed this tick: where, and on whom. */
  readonly punches: { at: Vector3; on: Player }[] = [];
  /** What the player carries. */
  readonly arsenal = new Arsenal();
  readonly reputation = new Reputation();
  /** Bits that fly this tick: from where, which way and how much. */
  readonly gore: { at: Vector3; way: Vector3; amount: number }[] = [];
  /** Cars the player shot at. If one blows up, what it does is on them. */
  private riddled = new WeakSet<Ride>();
  /** Bullets fired this tick, by anyone. */
  readonly shots: Shot[] = [];
  /** The trigger was pulled on an empty magazine this tick. */
  clicked = false;
  /** Someone is in the sights. */
  onTarget = false;
  /** Waits on the sidewalk with an errand. */
  readonly dana: Person;
  /** Waits for a cab or for their food, whenever the player works. */
  readonly fare: Person;
  private farePlace: { x: number; z: number } | null = null;
  private fares = 0;
  /** Vincent and his two men, when they are in the story. */
  readonly gang: Person[];
  gangAttacks = false;
  private gangAim = [0, 0, 0];
  /** The crowd that guides everyone on foot. */
  readonly walkers: Walkers;
  /** Where people can walk, as far as it is known yet. */
  readonly nav: CityMesh;
  /** Those it doesn't guide, but has to lead people around. */
  private others: { walker: Walker; there: () => boolean }[];
  readonly shops: Shop[];
  /** People who sell food on the street, in the order of STANDS. */
  readonly sellers: Person[];
  /** Head shots since the game began. */
  heads = 0;
  /** Money taken at gunpoint this tick. */
  loot = 0;
  /** Bodies that hit the ground or a car this tick, 0 to 1. */
  readonly falls: { at: Vector3; hard: number }[] = [];
  /** Where something fell into the river this tick, and how big a splash it makes. */
  readonly splashes: { at: Vector3; size: number }[] = [];
  /** The player went into the river and hasn't come back yet. */
  drowned = false;
  private robbing: { who: Person; for: number } | null = null;
  /** Seconds for which nobody knows the player's face: they just changed clothes. */
  unknown = 0;
  private rooms: ShopPlan[];
  private raised = 0;
  private pull = 0;
  private sinceShot = 60;
  private wasOut = false;
  private luck = new Random(65);
  private cars: Hazard[];
  private sinceAssault = 60;
  driving = false;
  /** Explosions this tick, at road level. */
  readonly blasts: { at: Vector3; ride: Ride }[] = [];
  /** Where blood goes on the ground this tick, and how big. */
  /** Blood on the ground this tick. drag is set if they were dragged: which way and how far. */
  readonly spills: { at: Vector3; size: number; drag?: Vector3 }[] = [];
  /** Velocity of a car that ran the player over this tick. */
  struckBy: Vector3 | null = null;
  /** The car the player is climbing into. */
  theft: Theft | null = null;
  private own: Ride;
  private push = new Vector3();

  constructor(
    readonly world: RAPIER.World, plan: Plan, private place: { spawn: Vector3; car: { x: number; z: number; heading: number } },
    { nav, size = 24, meshes }: { nav: CityMesh; size?: number; meshes?: Map<ShapeBatch, InstancedMesh[]> },
  ) {
    this.props = new Props(world, plan.props, meshes);
    this.player = new Player(world, place.spawn);
    this.car = new Car(world, place.car.x, place.car.z, place.car.heading);
    this.own = this.car.ride;
    this.traffic = new Traffic(world, this.player, this.car, this.props, size, plan.parked, PATROLS);
    this.nav = nav;
    const walkers = (this.walkers = new Walkers(nav));
    this.crowd = new Crowd(world, walkers, CROWD, new Random(4242), this.player.feet, (at) => nav.knows(at), KINDS);
    this.people = new People(world, this.traffic, walkers, this.crowd);
    this.gang = [0, 1, 2].map(() => new Person(world, walkers));
    this.dana = new Person(world, walkers);
    this.fare = new Person(world, walkers);
    this.dana.appear(DANA, HOME);
    this.dana.wary = 0.2; // she has heard shots before
    this.dana.body.heading = 0;
    this.rooms = plan.shops;
    this.shops = plan.shops.map((shop, i) => {
      const clerk = new Person(world, walkers);
      clerk.appear(CLERK_FACE + i, new Vector3(shop.clerk.x, 0.2, shop.clerk.z));
      const guests = shop.guests.map(() => new Person(world, walkers));
      return { plan: shop, clerk, guests, emptied: 0 };
    });
    this.sellers = STANDS.map(() => new Person(world, walkers));
    this.everyone = [...this.sellers, ...this.people.all, ...this.crowd.all, ...this.shops.flatMap((s) => [s.clerk, ...s.guests]), this.dana, this.fare, ...this.gang];
    this.cars = [this.car, ...this.traffic.cars];
    this.police = new Police(world, this.traffic, new Random(911), plan.shops);
    this.others = [
      { walker: walkers.add(this.player, true), there: () => !this.driving },
      ...this.police.officers.map((o) => ({ walker: walkers.add(o.body, true), there: () => o.active })),
    ];
  }

  /** The car whose door the player can reach, or null. */
  carInReach(): Car | TrafficCar | null {
    const { player, car } = this;
    if (this.driving || this.theft || player.posture !== 'up') return null;
    let nearest = DOOR_REACH;
    let found: Car | TrafficCar | null = null;
    const consider = (c: Car | TrafficCar, road: number, upright: boolean) => {
      if (c.ride.locked || c.ride.burnt || c.ride.burning || !upright || c.velocity.length() > GRAB_SPEED || Math.abs(player.feet.y - road) > 1.6) return;
      const d = distanceTo(c.position, c.forward, c.halfWidth, c.halfLength, player.feet);
      if (d >= nearest) return;
      nearest = d;
      found = c;
    };
    consider(car, car.position.y - RIDE, true);
    for (const c of this.traffic.cars) consider(c, c.position.y, c.upright > 0.8);
    return found;
  }

  /** Gets into the car in reach: at once if it is the player's, else by stealing it. */
  enter(pedals: Pedals): void {
    const target = this.carInReach();
    if (!target) return;
    if (target === this.car) return this.sitDown(pedals);
    const t = target as TrafficCar;
    const { player } = this;
    // From whichever side the player stands on.
    const side = (player.feet.x - t.position.x) * t.forward.z - (player.feet.z - t.position.z) * t.forward.x < 0 ? -1 : 1;
    const heading = Math.atan2(t.forward.x, t.forward.z);
    const middle = t.position.clone().setY(t.position.y + RIDE);
    const door = exitBeside(this.world, t.body, middle, heading, t.halfWidth, t.halfLength, player.shape, player.centreHeight, side)
      ?? player.feet.clone();
    t.hold();
    this.theft = { target: t, time: 0, from: player.feet.clone(), door, side, occupied: t.ride.occupant !== null };
  }

  private tickTheft(theft: Theft, pedals: Pedals): void {
    const { player } = this;
    const { target, from, door } = theft;
    const before = theft.time;
    theft.time += TICK;
    const way = Math.min(1, theft.time / 0.35);
    const ease = way * way * (3 - 2 * way);
    player.slideTo(from.x + (door.x - from.x) * ease, from.y + (door.y - from.y) * ease, from.z + (door.z - from.z) * ease);
    if (way === 1) {
      // Standing still, but turned to the car.
      player.velocity.copy(target.position).sub(player.feet).setY(0).normalize();
      player.turnTo(Math.atan2(player.velocity.x, player.velocity.z));
      player.actual.set(0, 0);
    }
    player.reaching = ease;
    if (theft.occupied && before < PULL_AT && theft.time >= PULL_AT && !this.people.leave(target, true, theft.side)) {
      target.ride.occupant = null; // boxed in: they slip out the other side unseen
    }
    if (theft.time < (theft.occupied ? FULL_CAR : EMPTY_CAR)) return;
    this.theft = null;
    // The driver always tells. An empty car is only missed if someone saw it go.
    // The yellow cabs at the curb belong to the garage: whoever wants to drive one may.
    const borrowed = !theft.occupied && target.ride.kind === 'cab' && !target.ride.burnt;
    if (!borrowed) this.reputation.did('theft');
    if (borrowed) { /* nobody minds */ } else if (theft.occupied || this.witnessed(target.position)) this.police.report('theft', target.position, target.ride);
    this.swapWith(target);
    this.sitDown(pedals);
  }

  /** The player's car becomes the other one, and the one they had is left standing where it was. */
  private swapWith(t: TrafficCar): void {
    const { car } = this;
    const [mine, theirs] = [car.ride, t.ride];
    const up = new Vector3(0, RIDE, 0).applyQuaternion(car.rotation);
    const left = { at: car.position.clone().sub(up), turn: car.rotation.clone(), v: car.velocity.clone() };
    const taken = { at: t.position.clone(), turn: t.rotation.clone(), v: t.velocity.clone() };
    taken.at.add(new Vector3(0, RIDE, 0).applyQuaternion(taken.turn));
    t.refit(mine);
    t.park(left.at, left.turn, left.v);
    car.refit(theirs);
    car.setPose(taken.at, taken.turn, taken.v);
  }

  private sitDown(pedals: Pedals): void {
    this.driving = true;
    this.player.hide();
    this.car.driver = pedals;
    this.car.ride.occupant = 'player';
  }

  /** Gets out, or jumps out if the car is moving. */
  leave(): 'blocked' | 'out' | 'bailed' {
    const { car, player } = this;
    const spot = car.findExit(player.shape, player.centreHeight);
    if (!spot) return 'blocked';
    this.driving = false;
    car.ride.occupant = null;
    if (car.velocity.length() <= EXIT_SPEED) {
      car.driver = null;
      player.placeAt(spot);
      return 'out';
    }
    // Thrown clear to the side; the car rolls on without a driver.
    car.driver = ROLLING;
    const jump = spot.clone().sub(car.position).setY(0).normalize().multiplyScalar(2.6);
    jump.addScaledVector(car.velocity, 0.92).setY(Math.max(1.6, car.velocity.y));
    player.bailOut(spot, jump);
    return 'bailed';
  }

  /** Puts the street back as it was. On foot, the player's first car comes back to the curb too. */
  reset(): void {
    const { car, player, place } = this;
    this.theft = null;
    this.people.reset();
    this.crowd.reset(this.player.feet);
    this.police.reset();
    if (!this.driving && Math.hypot(player.feet.x - place.car.x, player.feet.z - place.car.z) > 3) {
      const old = this.traffic.cars.find((c) => c.ride === this.own);
      if (old) this.swapWith(old);
      car.driver = null;
      car.placeAt(place.car.x, 1, place.car.z, place.car.heading);
    }
    this.traffic.reset();
    this.props.reset(this.driving ? [car.position] : [car.position, player.feet]);
  }

  /** One physics tick. */
  tick(command: Command, pedals: Pedals, trigger: Trigger | null = null): void {
    const { player, car, props, traffic, people, world } = this;
    this.blasts.length = 0;
    this.spills.length = this.gore.length = 0;
    this.loot = 0;
    this.splashes.length = this.falls.length = 0;
    this.unknown = Math.max(0, this.unknown - TICK);
    this.reputation.tick();
    this.struckBy = null;
    if (this.police.busted > 0) player.tick(STILL);
    else if (this.theft) this.tickTheft(this.theft, pedals);
    else if (!this.driving) player.tick(command);
    this.handleGun(trigger);
    player.recover();
    if (car.driver === ROLLING && car.velocity.length() < 1) car.driver = null;
    car.tick();
    props.tick(car);
    traffic.walkers.length = 0;
    for (const { active, body } of [...this.everyone, ...this.police.officers]) if (active && body.posture === 'up') traffic.walkers.push(body);
    traffic.tick(this.driving);
    this.meet();
    for (const { walker, there } of this.others) {
      if (there() !== (walker.agent !== null)) there() ? walker.enter() : walker.leave();
    }
    this.walkers.step();
    const street: Street = { world, cars: this.cars, player, onFoot: !this.driving };
    people.tick(street);
    this.crowd.tick(street);
    this.keepShops(street);
    this.keepDana(street);
    this.keepFare(street);
    this.keepSellers(street);
    this.keepGang(street);
    this.throwPunches();
    this.runDown();
    this.enforce();
    if (!this.driving && player.posture !== 'down' && player.posture !== 'out') {
      const runner = traffic.hitting(player);
      if (runner) {
        this.theft = null;
        this.struckBy = runner.velocity.clone();
        this.crushed(player, runner.velocity);
      }
    }
    if (car.exploded) this.explode(car);
    for (const c of traffic.cars) if (c.exploded) this.explode(c);
    world.step();
    car.read();
    props.read();
    traffic.read();
    if (this.driving && car.whiplash > 0) this.jolt(car.whiplash);
    this.swim();
    const worst = Math.max(0, ...car.impacts.map((i) => i.strength), ...traffic.crashes.map((c) => c.strength));
    if (worst > 5) this.alarm('crash', (traffic.crashes[0]?.point ?? car.position).clone());
  }

  /** The East River takes whoever and whatever falls into it. */
  private swim(): void {
    const { player, car, place } = this;
    const under = (at: Vector3, above: number) => at.y < above && overWater(at.x, at.z);
    if (player.health > 0 && player.posture !== 'out') this.drowned = false;
    if (under(car.position, 1.1)) {
      this.splashes.push({ at: car.position.clone().setY(0), size: 2.4 });
      if (this.driving) {
        this.driving = false;
        player.placeAt(car.position.clone().setY(0.1));
      }
      car.ride.occupant = null;
      car.driver = null;
      car.placeAt(place.car.x, 1, place.car.z, place.car.heading);
    }
    if (!this.driving && !this.drowned && under(player.feet, 0.4)) {
      this.splashes.push({ at: player.feet.clone().setY(0), size: 1 });
      this.drowned = true;
      player.armor = 0;
      player.knockDown(new Vector3(), 2);
    }
    for (const c of this.traffic.cars) if (c.state !== 'off' && under(c.position, 0.6)) {
      this.splashes.push({ at: c.position.clone().setY(0), size: 2.4 });
      this.traffic.sink(c);
    }
  }

  /** A crash hurts whoever drives. If it kills them, they go through the windshield. */
  private jolt(harm: number): void {
    const { car, player } = this;
    if (harm > 0.12) this.spills.push({ at: car.position.clone().setY(car.position.y - RIDE), size: 0.3 });
    player.hurt(harm);
    if (player.health > 0) return;
    const over = car.position.clone().addScaledVector(car.forward, car.halfLength * 0.4).setY(car.position.y + 0.9);
    this.driving = false;
    car.driver = null;
    car.ride.occupant = null;
    player.placeAt(over);
    player.knockDown(car.beforeCrash.clone().multiplyScalar(0.45).setY(3.4), 1);
  }

  /** Raises, aims and fires whatever the player holds. */
  private handleGun(trigger: Trigger | null): void {
    const { arsenal, player, world } = this;
    arsenal.tick();
    this.shots.length = 0;
    this.clicked = this.onTarget = false;
    this.sinceShot += TICK;
    this.raised -= TICK;
    this.pull -= TICK;
    const { held } = arsenal;
    player.armed = held !== null && !this.driving;
    if (held) player.gun = held;
    const able = trigger !== null && held !== null && !this.driving && !this.theft && player.posture === 'up' && player.swing < 0 && !this.police.busted;
    if (able && trigger.fresh) this.pull = 0.4; // the gun may have to come up first
    if (able && (trigger.held || trigger.fresh)) this.raised = 1.1;
    const up = able && (trigger.aim || this.raised > 0);
    player.aiming = MathUtils.clamp(player.aiming + (up ? 7 : -4) * TICK, 0, 1);
    player.facing = up ? Math.atan2(trigger.way.x, trigger.way.z) : null;
    if (up) player.tilt = Math.asin(MathUtils.clamp(trigger.way.y, -1, 1));
    if (!up || player.aiming < 0.9) return;

    // What the crosshair is on. The camera stands behind the player, so start level with them.
    const spec = SPECS[held];
    const bodies = [...this.everyone, ...this.police.officers].filter((p) => p.active).map((p) => p.body);
    const chest = new Vector3(player.feet.x, player.feet.y + 1.4, player.feet.z);
    const start = trigger.from.clone().addScaledVector(trigger.way, Math.max(0, chest.clone().sub(trigger.from).dot(trigger.way)));
    const sight = fly(world, start, trigger.way, spec.range, bodies);
    this.onTarget = sight.body !== null && sight.body.posture !== 'out';
    this.holdUp(sight.body, sight.far);
    if (!trigger.held && this.pull <= 0) return;
    const went = arsenal.fire(this.pull > 0);
    if (went) this.pull = 0;
    this.clicked = went === 'click';
    if (went !== true) return;

    const { heading, feet } = player;
    const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
    const reach = held === 'pistol' ? 0.72 : 0.95;
    const from = new Vector3(feet.x + sin * reach - cos * 0.1, feet.y + 1.44 + player.tilt * 0.6, feet.z + cos * reach + sin * 0.1);
    const goal = start.addScaledVector(trigger.way, sight.far);
    const stray = (spec.stray + arsenal.heat) * (trigger.aim ? 1 : 2.4) * (1 + player.actual.length() * 0.12);
    let shotSomeone = false;
    let shotOfficer = false;
    for (let i = 0; i < spec.pellets; i++) {
      const way = goal.clone().sub(from).normalize();
      way.x += this.luck.range(-stray, stray);
      way.y += this.luck.range(-stray, stray) * 0.8;
      way.z += this.luck.range(-stray, stray);
      way.normalize();
      let { far, normal, body, head, thing } = fly(world, from, way, spec.range, bodies);
      const copter = this.police.helicopters.find((h) => (h.hitBy(from, way, far) ?? Infinity) < far);
      if (copter) {
        far = copter.hitBy(from, way, far)!;
        [normal, body, thing] = [way.clone().negate(), null, undefined];
        copter.hurt(spec.harm * 0.1);
        shotOfficer = true;
        if (copter.state === 'falling') this.reputation.did('killing an officer');
      }
      const shot: Shot = { from, to: from.clone().addScaledVector(way, far), normal, hit: copter ? 'car' : normal ? 'wall' : null };
      if (i > 0) shot.pellet = true;
      const harm = spec.harm * (head ? 3 : 1);
      const officer = this.police.officers.find((o) => o.body === body);
      const person = this.everyone.find((p) => p.body === body);
      if (officer) {
        // Vests take a part of it.
        const hurt = officer.swat ? harm * (head ? 0.6 : 0.3) : head ? harm : harm * 0.65;
        const alive = officer.body.health > 0;
        if (officer.body.posture !== 'out') {
          if (officer.body.health <= hurt) officer.body.knockDown(new Vector3(way.x * 2.2, 1.3, way.z * 2.2), 1);
          else if (officer.body.posture === 'up') officer.body.stagger(new Vector3(way.x, 0, way.z), hurt);
          else officer.body.hurt(hurt);
        }
        if (alive && officer.body.health <= 0) this.reputation.did('killing an officer');
        shotOfficer = true;
      } else if (person) {
        const alive = person.body.health > 0;
        person.shot(way, harm, player);
        if (head && i === 0) this.heads++;
        shotSomeone = true;
        if (alive && person.body.health <= 0) this.reputation.did('killing');
        else if (alive && i === 0) this.reputation.did('shooting');
      } else if (thing !== undefined) {
        const car = [this.car, ...this.traffic.cars].find((c) => c.body.handle === thing);
        if (car) {
          shot.hit = 'car';
          car.ride.hurt(0.05 * spec.harm);
          this.riddled.add(car.ride);
        }
      }
      if (body) {
        shot.hit = 'person';
        body.wound(shot.to, 0.055 + spec.harm * 0.13);
        if (i === 0 || this.luck.chance(0.45)) this.spills.push({ at: body.feet.clone().addScaledVector(way, this.luck.range(0.2, 1.3)).setY(body.feet.y), size: 0.45 });
        const close = spec.pellets > 1 && far < 7;
        if (i === 0) this.gore.push({ at: shot.to.clone(), way: way.clone(), amount: head ? 1 : close ? 0.8 : 0.25 });
      }
      this.shots.push(shot);
    }
    this.alarm('gunshot', from.clone());
    if (shotOfficer) this.police.report('shot an officer', feet);
    else if (shotSomeone) this.police.report('shooting', feet);
    else if (this.sinceShot > 8 && this.everyone.some((p) => p.active && p.body.posture === 'up' && p.body.feet.distanceTo(feet) < EARSHOT)) this.police.report('gunfire', feet);
    this.sinceShot = 0;
  }

  /** A gun pointed at someone close by is a robbery. After a moment they hand over what they have. */
  private holdUp(body: Player | null, far: number): void {
    const who = far < 7.5 ? this.everyone.find((p) => p.active && p.body === body && body?.posture === 'up') : undefined;
    if (!who || who.state === 'fight') {
      this.robbing = null;
      return;
    }
    who.threatened(this.player);
    if (this.robbing?.who !== who) this.robbing = { who, for: 0 };
    this.robbing.for += TICK;
    const shop = this.shops.find((s) => s.clerk === who);
    if (who.robbed || (shop && shop.emptied > 0) || this.robbing.for < (shop ? 2.6 : 1.4)) return;
    who.robbed = true;
    const [least, most] = shop?.plan.till ?? [15, 140];
    this.loot = Math.round(this.luck.range(least, most));
    this.arsenal.cash += this.loot;
    this.reputation.did('robbery');
    if (shop) shop.emptied = 180;
    // There is a button under every counter. On the street someone has to see it.
    if (shop || this.everyone.some((p) => p !== who && p.active && p.body.posture === 'up' && p.body.feet.distanceTo(who.body.feet) < WITNESS && clearLine(this.world, p.body.feet, who.body.feet))) this.police.report('robbery', this.player.feet);
  }

  /** The shop whose counter the player stands at, if someone is there to serve them. */
  shopInReach(): Shop | null {
    const { player } = this;
    if (this.driving || player.posture !== 'up') return null;
    return this.shops.find(({ plan, clerk }) =>
      Math.hypot(player.feet.x - plan.customer.x, player.feet.z - plan.customer.z) < 1.7
      && clerk.active && clerk.body.posture === 'up' && (clerk.state === 'walk' || clerk.state === 'look')
      && Math.hypot(clerk.body.feet.x - plan.clerk.x, clerk.body.feet.z - plan.clerk.z) < 1.5) ?? null;
  }

  /** Whether Dana is at her place and ready to talk. */
  get danaReady(): boolean {
    const { dana } = this;
    return dana.active && dana.body.posture === 'up' && (dana.state === 'walk' || dana.state === 'look') && dana.body.feet.distanceTo(HOME) < 1.2;
  }

  castGang(on: boolean): void {
    this.gangAttacks = false;
    this.gang.forEach((g, i) => {
      if (!on) return void (g.active && g.vanish());
      const [x, z] = [[0, 0], [-0.9, -1.5], [-0.7, 1.5]][i]!;
      g.appear(GANG + i, new Vector3(VINCENT.x + x!, 0.2, VINCENT.z + z!));
      g.brave = true;
      g.body.heading = -Math.PI / 2;
      this.gangAim[i] = -0.3 * i;
    });
  }

  /** They stand around their table. Once it starts, they draw and shoot at whoever came for them. */
  private keepGang(street: Street): void {
    const { player } = this;
    this.gang.forEach((g, i) => {
      if (!g.active) return;
      const { body } = g;
      const { feet } = body;
      const far = feet.distanceTo(player.feet);
      const fights = this.gangAttacks && body.posture === 'up' && player.health > 0;
      const sees = fights && !this.driving && far < 34 && clearLine(this.world, feet, player.feet);
      body.armed = this.gangAttacks;
      body.gun = i === 0 ? 'pistol' : 'smg';
      body.aiming = MathUtils.clamp(body.aiming + (sees && body.flinch > 0.4 ? 4 : -4) * TICK, 0, 1);
      g.live(street, ({ command }) => {
        if (!fights) {
          if (far < 6) body.turnTo(Math.atan2(player.feet.x - feet.x, player.feet.z - feet.z));
          return;
        }
        body.turnTo(Math.atan2(player.feet.x - feet.x, player.feet.z - feet.z));
        if (sees && far < 11) return;
        const to = towards(this.rooms, feet, player.feet, this.push);
        const [x, z] = [to.x - feet.x, to.z - feet.z];
        const length = Math.hypot(x, z) || 1;
        [command.x, command.z] = [x / length, z / length];
        command.run = !sees;
      });
      this.gangAim[i] = sees && body.aiming === 1 ? this.gangAim[i]! + TICK : Math.min(0, this.gangAim[i]!);
      this.gangFires[i] = this.gangAim[i]! > (i === 0 ? 0.8 : 0.42);
      if (this.gangFires[i]) this.gangAim[i] = -this.luck.range(0, 0.35);
    });
  }
  private gangFires = [false, false, false];

  private keepDana(street: Street): void {
    const { dana, player } = this;
    const at = this.driving ? this.car.position : player.feet;
    const away = Math.hypot(at.x - HOME.x, at.z - HOME.z);
    const { feet } = dana.body;
    const far = Math.hypot(feet.x - HOME.x, feet.z - HOME.z);
    // She is always back by the next time.
    if (away > 30 && (!dana.active || far > 0.8 || dana.body.posture === 'out')) dana.appear(DANA, HOME);
    if (!dana.active) return;
    dana.live(street, ({ body }) => {
      if (far > 0.35) {
        dana.walkTo(HOME.x, HOME.z, 1.7);
      } else body.turnTo(away < 9 && !this.driving ? Math.atan2(player.feet.x - feet.x, player.feet.z - feet.z) : 0);
    });
  }

  /** Someone new waits at a place. */
  standFare(place: { x: number; z: number }): void {
    this.farePlace = place;
    this.fare.appear(FARES[this.fares++ % FARES.length]!, new Vector3(place.x, 0.25, place.z));
  }

  get fareWaits(): boolean {
    const { fare, farePlace } = this;
    return farePlace !== null && fare.active && fare.body.posture === 'up' && fare.state !== 'flee' && fare.state !== 'fight' && fare.state !== 'yield';
  }

  /** Into the back of the player's car. */
  boardFare(): void {
    this.car.ride.rider = this.fare.face;
    this.farePlace = null;
    this.fare.vanish();
  }

  /** Out again, on the sidewalk. */
  alightFare(place: { x: number; z: number }): void {
    const { rider } = this.car.ride;
    this.car.ride.rider = null;
    if (rider !== null) this.fare.appear(rider, new Vector3(place.x, 0.25, place.z));
    this.farePlace = null;
  }

  dismissFare(): void {
    for (const car of [this.car, ...this.traffic.cars]) car.ride.rider = null;
    this.farePlace = null;
  }

  private keepFare(street: Street): void {
    const { fare, farePlace, player } = this;
    if (!fare.active) return;
    const at = this.driving ? this.car.position : player.feet;
    const [x, z] = [at.x - fare.body.feet.x, at.z - fare.body.feet.z];
    const away = Math.hypot(x, z);
    if (!farePlace && away > 45) return fare.vanish();
    fare.live(street, ({ body }) => {
      if (away < 30) body.turnTo(Math.atan2(x, z));
    });
  }

  /** They are at their carts whenever the player comes by. */
  private keepSellers(street: Street): void {
    const at = this.driving ? this.car.position : this.player.feet;
    this.sellers.forEach((p, i) => {
      const spot = STANDS[i]!;
      const away = Math.hypot(at.x - spot.x, at.z - spot.z);
      if (!p.active) {
        if (away < 95 && away > 30) {
          p.appear(41 + i * 5, new Vector3(spot.x, 0.25, spot.z));
          p.body.heading = spot.heading;
        }
        return;
      }
      if (away > 110) return p.vanish();
      const far = Math.hypot(p.body.feet.x - spot.x, p.body.feet.z - spot.z);
      if (away > 45 && (far > 1 || p.body.posture === 'out')) return p.vanish();
      p.live(street, ({ body }) => {
        if (far > 0.4) p.walkTo(spot.x, spot.z, WALK_SPEED);
        else body.turnTo(away < 6 && !this.driving ? Math.atan2(at.x - body.feet.x, at.z - body.feet.z) : spot.heading);
      });
    });
  }

  /** The cart the player stands at, by its number, or -1. */
  standInReach(): number {
    const { player } = this;
    if (this.driving || player.posture !== 'up') return -1;
    return this.sellers.findIndex((p) => p.active && p.body.posture === 'up' && (p.state === 'walk' || p.state === 'look') && p.body.feet.distanceTo(player.feet) < 2.3);
  }

  private keepShops(street: Street): void {
    const { player } = this;
    const at = this.driving ? this.car.position : player.feet;
    for (const shop of this.shops) {
      const { plan, clerk } = shop;
      shop.emptied = Math.max(0, shop.emptied - TICK);
      const post = plan.clerk;
      const far = Math.hypot(clerk.body.feet.x - post.x, clerk.body.feet.z - post.z);
      const away = Math.hypot(at.x - plan.x, at.z - plan.z);
      this.keepGuests(shop, away, street);
      // Whatever happened, by the time the player comes back someone minds the shop again.
      if (!clerk.active || (away > 45 && (far > 0.6 || clerk.body.posture === 'out'))) {
        if (away > 45) clerk.appear(clerk.face, new Vector3(post.x, 0.2, post.z));
        continue;
      }
      clerk.live(street, ({ body }) => {
        if (far > 0.35) {
          clerk.walkTo(post.x, post.z, WALK_SPEED);
        } else body.turnTo(away < 7 && !this.driving ? Math.atan2(player.feet.x - body.feet.x, player.feet.z - body.feet.z) : Math.atan2(plan.customer.x - post.x, plan.customer.z - post.z));
      });
    }
  }

  /** People who are only there while the player is near enough to see or hear them. */
  private keepGuests({ plan, guests }: Shop, away: number, street: Street): void {
    guests.forEach((p, i) => {
      const spot = plan.guests[i]!;
      if (!p.active) {
        if (away > 42 || away < 24) return;
        p.pastime = spot.does === 'guard' ? 'easy' : spot.does;
        p.appear(spot.face, new Vector3(spot.x, 0.2 + spot.y, spot.z));
        p.body.heading = spot.heading;
        return;
      }
      if (away > 50) return p.vanish();
      p.live(street, ({ body }) => {
        const [x, z] = [spot.x - body.feet.x, spot.z - body.feet.z];
        const far = Math.hypot(x, z);
        if (far > 0.45) {
          p.walkTo(spot.x, spot.z, 1.5);
        } else body.turnTo(spot.heading);
      });
    });
  }

  /** Fists fly in the club: the bouncer sees to it. */
  private bounce(): void {
    const { player } = this;
    for (const { plan, guests } of this.shops) {
      const { inside } = plan;
      if (guests.length === 0 || Math.abs(player.feet.x - plan.x) > inside.half || player.feet.z < inside.back || player.feet.z > inside.front + 3) continue;
      guests[plan.guests.findIndex((g) => g.does === 'guard')]?.defend(player);
    }
  }

  /** Lets everyone within sight or earshot know that something happened. Gunshots will come through here too. */
  alarm(kind: Alarm['kind'], at: Vector3): void {
    for (const p of this.everyone) p.notice({ kind, at });
  }

  /** People don't walk through each other. Those who are walked into notice. */
  private meet(): void {
    const { player } = this;
    const up = this.everyone.filter((p) => p.active && p.body.posture === 'up');
    for (const o of this.police.officers) {
      if (!o.active || o.body.posture !== 'up') continue;
      for (const q of this.police.officers) if (q !== o && q.active && q.body.posture === 'up') this.apart(o.body, q.body, 0.5);
      for (const p of up) this.apart(o.body, p.body, 0.9);
      if (!this.driving && player.posture === 'up') this.apart(player, o.body, 0.5);
    }
    for (let i = 0; i < up.length; i++) {
      for (let j = i + 1; j < up.length; j++) this.apart(up[i]!.body, up[j]!.body, 0.5);
      const p = up[i]!;
      if (this.driving || player.posture !== 'up') continue;
      const speed = player.closing(p.body.feet);
      if (this.apart(player, p.body, 0.7) && speed > 1.2) p.bumped(player, speed);
    }
  }

  /** Pushes two people apart if they stand in the same place. share is how much of it b gives way. */
  private apart(a: Player, b: Player, share: number): boolean {
    const x = b.feet.x - a.feet.x;
    const z = b.feet.z - a.feet.z;
    const far = Math.hypot(x, z);
    const close = RADIUS * 2 + 0.02;
    if (far >= close || Math.abs(a.feet.y - b.feet.y) > 1.2) return false;
    const [dx, dz] = far > 0.01 ? [x / far, z / far] : [1, 0];
    const push = (close - far) * 0.6;
    a.shove.x -= dx * push * (1 - share);
    a.shove.z -= dz * push * (1 - share);
    b.shove.x += dx * push * share;
    b.shove.z += dz * push * share;
    return true;
  }

  /** The car the law is after, while the player is the law. */
  outlaw: TrafficCar | null = null;
  /** Someone the player may knock down without anyone minding. */
  exempt: Player | null = null;

  /** Somebody at a fair distance steps on it. */
  pickOutlaw(): boolean {
    const at = this.driving ? this.car.position : this.player.feet;
    const fits = this.traffic.cars.filter((c) => c.state === 'driving' && !c.highway && !c.patrol && c.ride.kind !== 'cab' && c.position.y < 1 && c.health > 0.8).map((c) => ({ c, far: c.position.distanceTo(at) })).filter(({ far }) => far > 45 && far < 260);
    fits.sort((a, b) => a.far - b.far);
    const pick = fits[0]?.c;
    if (!pick) return false;
    this.stopOutlaw();
    pick.reckless = true;
    this.outlaw = pick;
    return true;
  }

  stopOutlaw(): void {
    if (!this.outlaw) return;
    this.outlaw.reckless = false;
    if (this.outlaw.ride.occupant === 'stranger' && this.outlaw.health < 0.6) this.people.leave(this.outlaw, false);
    this.outlaw = null;
  }

  /** The car stays behind, and the player stands next to it. Theirs waits where it always does. */
  surrender(): void {
    const { car, player, place } = this;
    if (this.driving) {
      this.driving = false;
      car.ride.occupant = null;
      car.driver = null;
    }
    player.placeAt(new Vector3(GARAGE.x + 1.5, 0.3, GARAGE.front + 2.4));
    player.heading = 0;
    car.refit(new Ride('coupe', 0xb23a2e));
    this.own = car.ride;
    car.placeAt(place.car.x, 1, place.car.z, place.car.heading);
  }

  /** Has the player's own car brought around. False if there is no room near them. */
  summon(): boolean {
    const { car, player } = this;
    if (this.driving || this.theft) return false;
    const spot = this.traffic.roomNear(player.feet, 14, 60);
    if (!spot) return false;
    car.ride.locked = false;
    car.placeAt(spot.x, 0.8, spot.z, spot.heading);
    return true;
  }

  /** The player is in a conversation: nobody starts or goes on with a fight. */
  talking = false;

  private throwPunches(): void {
    const { player } = this;
    if (this.talking) for (const p of this.everyone) if (p.foe === player) p.calm();
    this.punches.length = 0;
    this.sinceAssault += TICK;
    const bodies = this.everyone.filter((p) => p.active).map((p) => p.body);
    const officers = this.police.officers.filter((o) => o.active);
    if (!this.driving && player.landing) {
      const hit = inReach(player, [...bodies, ...officers.map((o) => o.body)]);
      if (hit && officers.some((o) => o.body === hit)) {
        this.land(player, hit);
        const push = hit.feet.clone().sub(player.feet).setY(0).normalize();
        if (hit.health < 0.62) this.falls.push({ at: hit.feet.clone(), hard: 0.1 });
        if (hit.health < 0.62) hit.knockDown(push.multiplyScalar(2.6).setY(1.8), FIST);
        else hit.stagger(push.multiplyScalar(2.2), FIST);
        this.police.report('hit an officer', player.feet);
        this.alarm('brawl', hit.feet.clone());
      }
      const target = hit && this.everyone.find((p) => p.body === hit);
      if (target) {
        this.land(player, hit);
        const alive = target.body.health > 0;
        target.punched(player, FIST);
        this.bounce();
        if (hit !== this.exempt) this.reputation.did(alive && target.body.health <= 0 ? 'killing' : 'assault');
        if (target.body.health < 0.7) target.body.wound(hit.feet.clone().add(new Vector3(Math.sin(hit.heading), 16.3, Math.cos(hit.heading)).multiplyScalar(0.1)), 0.06);
        this.alarm('brawl', hit.feet.clone());
        const seen = this.everyone.some((p) => p !== target && p.active && p.body.posture === 'up' && p.body.feet.distanceTo(hit.feet) < WITNESS && clearLine(this.world, p.body.feet, hit.feet));
        if (seen && this.sinceAssault > 12 && hit !== this.exempt) {
          this.sinceAssault = 0;
          this.police.report('assault', player.feet);
        }
      }
    }
    for (const p of this.everyone) {
      if (!p.active || !p.body.landing || !p.foe) continue;
      if (this.driving && p.foe === player) continue;
      if (inReach(p.body, [p.foe]) !== p.foe) continue;
      this.land(p.body, p.foe);
      const push = p.foe.feet.clone().sub(p.body.feet).setY(0).normalize();
      if (p.foe.health <= STRANGER_FIST) p.foe.knockDown(push.multiplyScalar(2.4).setY(1.8), 1);
      else p.foe.stagger(push.multiplyScalar(1.5), STRANGER_FIST);
      if (p.foe === player) this.theft = null;
    }
  }

  private land(from: Player, on: Player): void {
    const at = from.feet.clone().lerp(on.feet, 0.7);
    at.y += 1.45;
    this.punches.push({ at, on });
  }

  /** Cars run people over. If it was the player at the wheel, that is a crime. */
  private runDown(): void {
    const { car, traffic, driving } = this;
    for (const p of this.everyone) {
      const { body } = p;
      if (!p.active || body.posture === 'down' || body.posture === 'out') continue;
      const mine = runsInto(car, car.position.y - RIDE, body.feet);
      const by = mine ? car : traffic.hitting(body);
      if (!by) continue;
      const alive = body.health > 0;
      this.crushed(body, by.velocity);
      p.toppled(by.position);
      if (mine && driving) this.reputation.did(alive && body.health <= 0 ? 'killing' : 'assault');
      this.alarm('crash', body.feet.clone());
      if (mine && driving) this.police.report('ran over', body.feet, car.ride);
    }
    for (const { active, body } of this.police.officers) {
      if (!active || body.posture === 'down' || body.posture === 'out') continue;
      const mine = runsInto(car, car.position.y - RIDE, body.feet);
      const by = mine ? car : traffic.hitting(body);
      if (!by) continue;
      const alive = body.health > 0;
      this.crushed(body, by.velocity);
      if (mine && driving) this.reputation.did(alive && body.health <= 0 ? 'killing an officer' : 'assault');
      if (mine && driving) this.police.report('hit an officer', body.feet, car.ride);
    }
  }

  /** What a car does to someone. The faster, the worse. */
  private crushed(body: Player, by: Vector3): void {
    const speed = Math.hypot(by.x, by.z);
    const way = by.clone().setY(0).normalize();
    for (let i = 0; i < Math.min(5, speed / 3); i++) {
      body.wound(body.feet.clone().add(new Vector3(this.luck.range(-0.3, 0.3), this.luck.range(0.4, 1.7), this.luck.range(-0.3, 0.3))), this.luck.range(0.06, 0.15));
    }
    this.spills.push({ at: body.feet.clone(), size: Math.min(1.3, 0.3 + speed * 0.07) });
    if (speed > 9) this.spills.push({ at: body.feet.clone().addScaledVector(way, 2 + speed * 0.12), size: 1, drag: way.clone().multiplyScalar(Math.min(6, speed * 0.28)) });
    if (speed > 7) this.gore.push({ at: body.feet.clone().setY(body.feet.y + 1), way, amount: Math.min(1, speed / 22) });
    body.struck(by);
    this.falls.push({ at: body.feet.clone().setY(body.feet.y + 0.8), hard: Math.min(1, by.length() / 16) });
  }

  /** Someone on their feet with a clear view of a place. */
  private witnessed(at: Vector3): boolean {
    return this.everyone.some((p) => p.active && p.body.posture === 'up' && p.body.feet.distanceTo(at) < WITNESS * 1.4 && clearLine(this.world, p.body.feet, at));
  }

  private sinceLook = 0;
  /** The more stars, the more people nearby know the face, and tell the police where it went. */
  private recognised(stars: number): void {
    const at = this.driving ? this.car.position : this.player.feet;
    if (this.unknown > 0) return;
    const range = [0, 7, 13, 20, 28, 36, 42][stars]! * (this.driving ? 0.6 : 1);
    let told = false;
    for (const p of this.everyone) {
      const { feet, heading } = p.body;
      const far = feet.distanceTo(at);
      if (!p.active || far > range) continue;
      // They have to be looking, unless it happens right next to them.
      if (far > 4 && p.state === 'walk' && (at.x - feet.x) * Math.sin(heading) + (at.z - feet.z) * Math.cos(heading) < 0.2 * far) continue;
      if (clearLine(this.world, feet, at) && p.recognise(at, stars)) told = true;
    }
    if (told) this.police.wanted.pointed(at);
  }

  /** The police do their part, and what they do to the player happens. */
  private enforce(): void {
    const { police, player, car, world, driving } = this;
    if (driving) {
      for (const c of this.traffic.patrols) {
        if (c.hit > 3 && car.impacts.length > 0 && c.position.distanceTo(car.position) < 6 && car.speed > 6) police.report('hit a patrol car', car.position, car.ride);
      }
    }
    if (police.stars > 0 && ++this.sinceLook % 20 === 0) this.recognised(police.stars);
    police.tick({ world, player, car, driving });
    for (const h of police.helicopters) if (h.crashed) this.blow(h.position.clone().setY(h.position.y - 0.8), h.ride, null, true);
    this.gang.forEach((g, i) => {
      if (!this.gangFires[i]) return;
      this.gangFires[i] = false;
      const { feet, heading } = g.body;
      police.bullet(new Vector3(feet.x + Math.sin(heading) * 0.75, feet.y + 1.42, feet.z + Math.cos(heading) * 0.75), 0.05, 0.055, { world, player, car, driving });
    });
    this.shots.push(...police.shots);
    if (police.shots.length) this.alarm('gunshot', police.shots[0]!.from.clone());
    const out = player.posture === 'out' && !this.driving;
    if (police.released || (out && !this.wasOut)) this.arsenal.fine();
    this.wasOut = out;
    if (police.pulls && this.driving) {
      // Out of the car and onto the road.
      const spot = exitBeside(world, car.body, car.position, car.heading, car.halfWidth, car.halfLength, player.shape, player.centreHeight, police.pulls.side);
      if (spot) {
        this.driving = false;
        car.driver = null;
        car.ride.occupant = null;
        player.bailOut(spot, spot.clone().sub(car.position).setY(0).normalize().multiplyScalar(2.2).setY(1.4));
      }
    }
    if (police.released) {
      this.theft = null;
      player.placeAt(PRECINCT);
      player.health = 1;
      player.heading = Math.PI / 2;
    }
  }

  /** Throws and hurts everything near a car that blew up. */
  private explode(source: Car | TrafficCar): void {
    const { player, car } = this;
    const at = source.position.clone();
    if (source === car) at.y -= RIDE;
    const blame = source === car || this.riddled.has(source.ride);
    if (source === car && this.driving) {
      // Too late to get out.
      this.driving = false;
      car.driver = null;
      player.placeAt(at.clone().setY(at.y + 1.2));
      player.knockDown(new Vector3(car.velocity.x, 9, car.velocity.z), 1);
    }
    source.ride.occupant = null;
    this.blow(at, source.ride, source, blame);
  }

  /** An explosion at a place on the ground. source is the car it came from, if any; blame says it is the player's doing. */
  private blow(at: Vector3, ride: Ride, source: Car | TrafficCar | null, blame: boolean): void {
    const { player, car, traffic, props } = this;
    this.blasts.push({ at, ride });
    const shove = (to: Vector3, most: number): number => {
      this.push.copy(to).sub(at).setY(0);
      const far = this.push.length();
      const force = Math.max(0, 1 - far / BLAST);
      if (far > 0.1) this.push.multiplyScalar((force * most) / far);
      this.push.y = force * most * 0.55;
      return force;
    };
    for (const c of [car, ...traffic.cars]) {
      if (c === source) {
        c.blast(this.push.set(0, 5.5, 0), 1);
        // Never straight up: one corner goes first.
        c.body.setAngvel({ x: 1.6, y: 0.5, z: 1.1 }, true);
        continue;
      }
      const force = shove(c.position, 8);
      if (force > 0) c.blast(this.push, force * 0.75);
    }
    props.blast(at, BLAST);
    this.alarm('blast', at);
    const everyone = [...this.everyone, ...this.police.officers].filter((p) => p.active).map((p) => p.body);
    if (!this.driving) everyone.push(player);
    for (const p of everyone) {
      if (p.posture === 'down' || p.posture === 'out') continue;
      const force = shove(p.feet, 12);
      if (force <= 0) continue;
      if (p === player) this.theft = null;
      const alive = p.health > 0;
      if (force > 0.35) {
        for (let i = 0; i < 5; i++) p.wound(p.feet.clone().add(new Vector3(this.luck.range(-0.3, 0.3), this.luck.range(0.5, 1.7), this.luck.range(-0.3, 0.3))), this.luck.range(0.07, 0.16));
        this.gore.push({ at: p.feet.clone().setY(p.feet.y + 1), way: this.push.clone().normalize(), amount: force });
        this.spills.push({ at: p.feet.clone(), size: 0.6 + force });
      }
      p.knockDown(this.push.clone().setY(2 + force * 5), force * 1.1);
      if (alive && p.health <= 0 && p !== player && blame) this.reputation.did(this.police.officers.some((o) => o.body === p) ? 'killing an officer' : 'killing');
    }
  }
}
