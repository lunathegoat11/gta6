import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { START, Talk, faults, type Memory } from '../src/mission/dialogue';
import { Mission, type Scene } from '../src/mission/mission';
import { Stage } from '../src/mission/stage';
import { DROP, GARAGE, JOBS, MEET, SCRIPT, STARTS, VINCENT, type Voice } from '../src/mission/story';
import type { Trigger } from '../src/player/player';
import { trafficScene } from './trafficScene';

/** A world made of nothing but what the missions ask about. */
class Pretend implements Scene {
  x = 0; z = 0; inCar = false; stars = 0; health = 1; down = false; busted = false; cash = 1000; armed = true; enemies = 0; calls = 0; sold = 0;
  car = { x: 0, z: 0, speed: 0, health: 1, burning: false, kind: 'sedan' };
  close: Voice | null = null;
  near(who: Voice) { return who === this.close; }
  cast(on: boolean) { this.enemies = on ? 3 : 0; }
  attack() {}
  alert(stars: number) { this.calls = stars; }
  handOver() { this.sold++; }
}

const setUp = (memory: Partial<Memory> = {}) => {
  const world = new Pretend();
  const mission = new Mission(world);
  mission.restore(memory);
  const wait = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) mission.tick(); };
  /** Picks the first answer whose text matches, or goes on. Until nobody speaks any more. */
  const say = (...answers: RegExp[]) => {
    for (let i = 0; mission.talk && i < 20; i++) {
      const { choices } = mission.talk;
      const wanted = choices.findIndex((c) => answers.some((a) => a.test(c.text)));
      expect(choices.length === 0 || wanted >= 0, `an answer to "${mission.talk.line}"`).toBe(true);
      mission.pick(Math.max(0, wanted));
    }
  };
  const meet = (who: Voice, ...answers: RegExp[]) => {
    world.close = who;
    mission.tick();
    expect(mission.speak(), `talk to ${who}`).toBe(true);
    world.close = null;
    say(...answers);
  };
  const park = (kind: string, at: { x: number; z: number }) => {
    Object.assign(world.car, { kind, x: at.x, z: at.z, speed: 0 });
    world.inCar = true;
    mission.tick();
    world.inCar = false;
  };
  return { world, mission, wait, say, meet, park };
};

describe('the script', () => {
  it('has no dead ends, no lost lines and always an answer', () => {
    expect(faults(SCRIPT, STARTS)).toEqual([]);
  });

  it('can be talked through to the end whatever one says and whatever happened before', () => {
    const memories: Partial<Memory>[] = [{}, { stole: 1, looked: 1, trust: -2 }, { keptCar: 1 }, { debt: 1 }, { debt: 2 }, { debt: 3, trust: 2 }, { vincent: 1, trust: 4 }, { vincent: 2 }, { vincent: 2, trust: 5 }, { ending: 1 }, { ending: 3 }];
    for (const start of STARTS) for (const m of memories) for (let luck = 0; luck < 12; luck++) {
      const talk = new Talk(SCRIPT, start, { memory: { ...START, ...m }, cash: luck * 100, armed: luck % 2 === 0 });
      let steps = 0;
      let over = false;
      while (!over && steps++ < 30) {
        expect(talk.line.length).toBeGreaterThan(3);
        const n = talk.choices.length;
        // A place without a fitting answer would hang the game. The end of the story depends on what became of Vincent.
        if (talk.at !== 'after' || m.vincent) expect(n > 0 || !SCRIPT[talk.at]!.choices, `${talk.at} with ${JSON.stringify(m)}`).toBe(true);
        over = !talk.go(n ? (luck + steps) % n : 0);
      }
      expect(over, start).toBe(true);
    }
  });
});

describe('jobs', () => {
  it('start with Dana, not with the police around, and only close to her', () => {
    const { world, mission } = setUp();
    mission.tick();
    expect(mission.speak()).toBe(false);
    world.close = 'dana';
    world.stars = 1;
    mission.tick();
    expect(mission.speak()).toBe(false);
    world.stars = 0;
    mission.tick();
    expect(mission.speak()).toBe(true);
    expect(mission.talk?.who).toBe('Dana');
  });

  it('one: pays more to those who ask, and remembers who took from the package', () => {
    const honest = setUp();
    honest.meet('dana', /on my way/);
    expect(honest.mission.mark).toEqual(DROP);
    honest.park('sedan', DROP);
    honest.say(/Leave it/);
    expect(honest.world.cash).toBe(2500);
    expect(honest.mission.memory).toMatchObject({ job: 1, trust: 1, stole: 0 });
    const thief = setUp();
    thief.meet('dana', /Two thousand/);
    thief.park('sedan', DROP);
    thief.say(/Take a look/, /Take \$800/);
    expect(thief.world.cash).toBe(1000 + 1900 + 800);
    expect(thief.mission.memory.trust).toBe(-3);
    thief.world.close = 'dana';
    thief.mission.tick();
    thief.mission.speak();
    expect(thief.mission.talk?.line).toMatch(/Eight hundred short/);
  });

  it('fail for time, fire, police, arrest and death, and start again as if nothing had happened', () => {
    for (const [why, ruin] of [
      [/time/, (w: Pretend, wait: (s: number) => void) => { void w; wait(121); }],
      [/fire/, (w) => { w.inCar = true; w.car.burning = true; }],
      [/police/, (w) => { w.stars = 3; }],
      [/arrested/, (w) => { w.busted = true; }],
      [/died/, (w) => { w.down = true; }],
    ] as [RegExp, (w: Pretend, wait: (s: number) => void) => void][]) {
      const { world, mission, wait, meet } = setUp();
      meet('dana', /Two thousand/);
      ruin(world, wait);
      wait(0.1);
      expect(mission.phase).toBe('idle');
      expect(mission.result?.ok).toBe(false);
      expect(mission.result?.text).toMatch(why);
      expect(mission.memory).toEqual(START);
    }
  });

  it('two: wants the right car, in good shape and without the police', () => {
    const { world, mission, meet, park, say } = setUp({ job: 1 });
    meet('dana', /One Porsche/);
    expect(mission.wants).toBe('sport');
    park('sedan', GARAGE);
    expect(mission.phase).toBe('work');
    world.stars = 2;
    park('sport', GARAGE);
    expect(mission.phase).toBe('work');
    world.stars = 0;
    world.car.health = 0.5;
    park('sport', GARAGE);
    say(/Leave the keys/);
    expect(world.cash).toBe(1000 + 2350);
    expect(world.sold).toBe(1);
    const keeper = setUp({ job: 1 });
    keeper.meet('dana', /One Porsche/);
    keeper.park('sport', GARAGE);
    keeper.say(/Keep/);
    expect(keeper.world.cash).toBe(1000);
    expect(keeper.world.sold).toBe(0);
    expect(keeper.mission.memory).toMatchObject({ keptCar: 1, trust: -2 });
  });

  it('three: can be done by force, out of one\'s own pocket, or not at all', () => {
    const go = (trust: number, atClerk: RegExp, atDana: RegExp) => {
      const s = setUp({ job: 2, trust });
      s.meet('dana', /I will get it/);
      expect(s.mission.atClerk).toBe(true);
      s.meet('clerk', atClerk);
      s.meet('dana', atDana);
      return { cash: s.world.cash - 1000, trust: s.mission.memory.trust };
    };
    expect(go(0, /gun/, /five hundred/)).toEqual({ cash: 1600, trust: 1 });
    expect(go(0, /pay it for you/, /five hundred/)).toEqual({ cash: 1100, trust: 1 });
    expect(go(1, /never found/, /left town/)).toEqual({ cash: 500, trust: 1 });
    expect(go(0, /never found/, /left town/)).toEqual({ cash: 0, trust: 0 });
    expect(go(0, /never found/, /could not/)).toEqual({ cash: 0, trust: 1 });
    expect(go(0, /gun/, /none of your/)).toEqual({ cash: 500, trust: -2 });
  });

  it('four: needs the stars for long enough, then none', () => {
    const { world, mission, meet, wait } = setUp({ job: 3 });
    meet('dana', /Four\./);
    world.stars = 3;
    wait(50);
    expect(mission.objective).toMatch(/4 stars/);
    world.stars = 4;
    wait(46);
    expect(mission.objective).toMatch(/Lose/);
    world.stars = 0;
    wait(0.1);
    expect(world.cash).toBe(8000);
  });

  it('five: ends in three ways, and after that there is always a delivery', () => {
    const end = (trust: number, atTable: RegExp, atDana: RegExp) => {
      const s = setUp({ job: 4, trust });
      s.meet('dana', /Consider it done/);
      s.meet('vincent', atTable);
      if (s.mission.memory.vincent === 1) {
        expect(s.mission.objective).toMatch(/3 left/);
        s.world.enemies = 0;
        s.wait(0.1);
      }
      s.meet('dana', atDana);
      expect(s.mission.memory.job).toBe(JOBS.length);
      expect(s.mission.current.name).toBe('Delivery');
      return [s.mission.memory.ending, s.world.cash - 1000, s.world.calls];
    };
    expect(end(3, /Nothing personal/, /partners/)).toEqual([1, 12000, 0]);
    expect(end(0, /Nothing personal/, /Pay me/)).toEqual([2, 9000, 0]);
    expect(end(0, /Take the bus/, /Lie/)).toEqual([3, 6000, 4]);
    expect(end(4, /Keep your money/, /Lie/)).toEqual([2, 9000, 0]);
    expect(end(4, /Nothing personal/, /bridge/)).toEqual([3, 0, 4]);
  });
});

describe('in the real city', () => {
  it('Dana, the clerk and Vincent can be reached and talked to', async () => {
    const { sim, player, run } = await trafficScene({ size: 0 });
    const stage = new Stage(sim);
    player.placeAt(new Vector3(MEET.x + 1.5, 0.2, MEET.z + 1.5));
    run(0.4);
    expect(stage.near('dana')).toBe(true);
    const market = sim.shops.find((s) => s.plan.kind === 'market')!.plan;
    player.placeAt(new Vector3(market.customer.x, 0.2, market.customer.z));
    run(0.4);
    expect(stage.near('clerk')).toBe(true);
    stage.cast(true);
    player.placeAt(new Vector3(VINCENT.x - 1.6, 0.2, VINCENT.z));
    run(0.6);
    expect(stage.near('vincent')).toBe(true);
    expect(stage.enemies).toBe(3);
    for (const g of sim.gang) expect(g.body.feet.y).toBeLessThan(0.4); // on the floor, not on the furniture
  });

  it('Vincent and his men shoot, and can be shot', async () => {
    const { sim, player, command, pedals } = await trafficScene({ size: 0 });
    const stage = new Stage(sim);
    stage.cast(true);
    sim.arsenal.cash = 1e5;
    sim.arsenal.buy('rifle');
    player.placeAt(new Vector3(VINCENT.x - 4, 0.2, VINCENT.z - 1));
    const trigger: Trigger = { from: new Vector3(), way: new Vector3(0, 0, 1), aim: false, held: false, fresh: false };
    for (let i = 0; i < 60; i++) sim.tick(command, pedals, trigger);
    expect(player.health).toBe(1);
    stage.attack();
    let theirs = 0;
    let lowest = 1;
    for (let i = 0; i < 60 * 25 && stage.enemies > 0; i++) {
      const foe = sim.gang.find((g) => g.active && g.body.health > 0)!;
      trigger.from.set(player.feet.x, player.feet.y + 1.6, player.feet.z);
      trigger.way.copy(foe.body.feet).setY(foe.body.feet.y + 1.2).sub(trigger.from).normalize();
      trigger.aim = trigger.held = i > 150;
      sim.tick(command, pedals, trigger);
      theirs += sim.police.shots.length;
      lowest = Math.min(lowest, player.health);
      player.health = Math.max(player.health, 0.4);
      if (sim.arsenal.rounds!.loaded === 0) sim.arsenal.unpack(0, { rifle: [30, 90] });
    }
    expect(theirs).toBeGreaterThan(3);
    expect(lowest).toBeLessThan(0.95);
    expect(stage.enemies).toBe(0);
  }, 30000);
});
