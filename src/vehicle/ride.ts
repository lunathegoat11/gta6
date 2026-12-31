export type CarKind = 'coupe' | 'sedan' | 'cab' | 'van';

/** Metres and kilograms. axle is the distance from the middle to either axle; power scales the engine. */
export const SIZES: Record<CarKind, { length: number; width: number; height: number; mass: number; axle: number; power: number }> = {
  coupe: { length: 4.3, width: 1.8, height: 1.4, mass: 1250, axle: 1.33, power: 1 },
  sedan: { length: 4.6, width: 1.8, height: 1.45, mass: 1200, axle: 1.4, power: 0.88 },
  cab: { length: 4.6, width: 1.8, height: 1.45, mass: 1300, axle: 1.4, power: 0.84 },
  van: { length: 5.4, width: 2, height: 2.3, mass: 2100, axle: 1.65, power: 0.66 },
};

export const TAXI = 0xf0b323;
const CATCHES_FIRE = 0.15; // health
const FUSE = 8; // seconds from the first flames to the explosion
const BURNS_ON = 14; // seconds a wreck keeps burning after it

export type Occupant = 'stranger' | 'player' | null;

/**
 * What makes a car that particular car: its model, color, damage and who sits in it. The physics that
 * moves it can change, because a stolen car goes from the traffic to the player.
 */
export class Ride {
  /** 1 when new, 0 when wrecked. */
  health = 1;
  burning = false;
  /** Blown up. It never drives again. */
  burnt = false;
  /** Seconds until it explodes, then until the wreck stops burning. */
  fuse = 0;
  /** Goes up when the car is made new again, so whoever draws it can straighten the bodywork. */
  renewals = 0;

  /** face picks the clothes and looks of the stranger at the wheel. */
  constructor(readonly kind: CarKind, readonly color: number, public occupant: Occupant = null, public face = 0) {}

  hurt(amount: number): void {
    this.health = Math.max(0, this.health - amount);
  }

  /** One physics tick. Says when something happened. */
  tick(dt: number): 'caught' | 'exploded' | null {
    if (this.burning) {
      this.fuse -= dt;
      if (this.fuse > 0) {
        if (!this.burnt) this.health = Math.min(this.health, CATCHES_FIRE) * (1 - dt / FUSE);
        return null;
      }
      if (this.burnt) {
        this.burning = false;
        return null;
      }
      this.explode();
      return 'exploded';
    }
    if (this.burnt || this.health > CATCHES_FIRE) return null;
    this.burning = true;
    this.fuse = FUSE;
    return 'caught';
  }

  explode(): void {
    this.burnt = this.burning = true;
    this.fuse = BURNS_ON;
    this.health = 0;
  }

  renew(): void {
    this.health = 1;
    this.burning = this.burnt = false;
    this.fuse = 0;
    this.renewals++;
  }
}
