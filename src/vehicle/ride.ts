export type CarKind = 'coupe' | 'sedan' | 'cab' | 'police' | 'suv' | 'sport' | 'van' | 'ambulance';

/** Radius of a tire, metres. */
export const WHEEL = 0.345;

interface Size {
  length: number; width: number; height: number;
  /** Kilograms. */
  mass: number;
  /** From the middle to either axle. */
  axle: number;
  /** Engine strength, top speed and tire grip compared with the coupe. */
  power: number; speed: number; grip: number;
}

export const SIZES: Record<CarKind, Size> = {
  coupe: { length: 4.72, width: 1.92, height: 1.4, mass: 1250, axle: 1.36, power: 1, speed: 1, grip: 1 },
  sedan: { length: 4.84, width: 1.84, height: 1.47, mass: 1240, axle: 1.41, power: 0.84, speed: 0.9, grip: 1 },
  cab: { length: 5.1, width: 1.9, height: 1.52, mass: 1450, axle: 1.45, power: 0.8, speed: 0.88, grip: 0.92 },
  police: { length: 5.1, width: 1.9, height: 1.52, mass: 1450, axle: 1.45, power: 1.02, speed: 1.02, grip: 1.04 },
  suv: { length: 5, width: 1.94, height: 1.92, mass: 1950, axle: 1.5, power: 0.86, speed: 0.88, grip: 0.86 },
  sport: { length: 4.5, width: 1.88, height: 1.32, mass: 1180, axle: 1.22, power: 1.28, speed: 1.2, grip: 1.18 },
  ambulance: { length: 5.4, width: 2, height: 2.32, mass: 2150, axle: 1.72, power: 0.95, speed: 0.92, grip: 0.96 },
  van: { length: 5.4, width: 2, height: 2.32, mass: 2100, axle: 1.72, power: 0.68, speed: 0.76, grip: 0.84 },
};

/** What they are called. Kept in this one place so they are easy to swap. */
export const NAMES: Record<CarKind, string> = {
  coupe: 'Ford Mustang', sedan: 'Toyota Camry', cab: 'Ford Crown Victoria Taxi', police: 'Ford Crown Victoria NYPD',
  suv: 'Chevrolet Tahoe', sport: 'Porsche 911', van: 'Ford Transit', ambulance: 'FDNY Ambulance',
};

export const TAXI = 0xf0b323;
const CATCHES_FIRE = 0.15; // health
const FUSE = 8; // seconds from the first flames to the explosion
const BURNS_ON = 14; // seconds a wreck keeps burning after it

export type Occupant = 'stranger' | 'player' | 'officer' | null;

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
  /** Sold: nobody gets in any more. */
  locked = false;
  /** The face of a passenger in the back, if there is one. */
  rider: number | null = null;
  /** Seconds until it explodes, then until the wreck stops burning. */
  fuse = 0;
  /** Goes up when the car is made new again, so whoever draws it can straighten the bodywork. */
  renewals = 0;

  /** face picks the clothes and looks of the stranger at the wheel. */
  constructor(readonly kind: CarKind, public color: number, public occupant: Occupant = null, public face = 0) {}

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
