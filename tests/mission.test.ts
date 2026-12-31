import { describe, expect, it } from 'vitest';
import { DROP, Mission, MEET, TIME_LIMIT, type Sight } from '../src/mission/mission';

const away: Sight = { playerX: 0, playerZ: 0, inCar: false, carX: 0, carZ: 0, carSpeed: 0, carBurning: false, stars: 0 };
const atMeet: Sight = { ...away, playerX: MEET.x, playerZ: MEET.z };
const inDrop: Sight = { ...away, inCar: true, carX: DROP.x, carZ: DROP.z, carSpeed: 0 };

/** Walks the mission to the drive, which is where the rules matter. */
function driving(): Mission {
  const m = new Mission();
  m.tick(atMeet);
  expect(m.talk()).toBe(true);
  m.pick(0);
  return m;
}

describe('mission', () => {
  it('starts at the contact and only talks when the player is standing there', () => {
    const m = new Mission();
    m.tick(away);
    expect(m.talk()).toBe(false);
    expect(m.phase).toBe('meet');
    m.tick(atMeet);
    expect(m.talk()).toBe(true);
    expect(m.phase).toBe('talk');
    expect(m.dialogue?.choices).toHaveLength(2);
  });

  it('does not keep the contact open after the player walks away', () => {
    const m = new Mission();
    m.tick(atMeet);
    m.tick(away);
    expect(m.talk()).toBe(false);
  });

  it('starts the drive on either choice and records which one', () => {
    const m = new Mission();
    m.tick(atMeet);
    m.talk();
    m.pick(1);
    expect(m.phase).toBe('drive');
    expect(m.choice).toBe(1);
    expect(m.left).toBe(TIME_LIMIT);
  });

  it('is won by stopping at the drop in the car', () => {
    const m = driving();
    m.tick(inDrop);
    expect(m.phase).toBe('won');
    expect(m.dialogue?.choices[0]).toMatch(/Play again/);
  });

  it('does not win when the car is still moving at the drop', () => {
    const m = driving();
    m.tick({ ...inDrop, carSpeed: 9 });
    expect(m.phase).toBe('drive');
  });

  it('fails when the clock runs out', () => {
    const m = driving();
    for (let i = 0; i < 60 * (TIME_LIMIT + 1) && m.phase === 'drive'; i++) m.tick(away);
    expect(m.phase).toBe('failed');
    expect(m.reason).toMatch(/time/);
  });

  it('fails at three stars and when the car catches fire', () => {
    const cops = driving();
    cops.tick({ ...away, stars: 3 });
    expect(cops.phase).toBe('failed');
    const fire = driving();
    fire.tick({ ...away, carBurning: true });
    expect(fire.phase).toBe('failed');
  });

  it('starts over after a win or a fail, but not in the middle of a drive', () => {
    const m = driving();
    m.again();
    expect(m.phase).toBe('drive');
    m.tick(inDrop);
    m.again();
    expect(m.phase).toBe('meet');
    expect(m.left).toBe(TIME_LIMIT);
  });
});
