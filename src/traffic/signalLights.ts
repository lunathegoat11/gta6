import { Color, type InstancedMesh } from 'three';
import type { Prop, SignalLamp } from '../world/props';
import type { Light, Signal } from './signals';

const LIT: Record<Light, Color> = { red: new Color(0xff3a2a), amber: new Color(0xffb52a), green: new Color(0x3dff7c) };
const DARK: Record<Light, Color> = { red: new Color(0x3a1210), amber: new Color(0x3a2a0c), green: new Color(0x0f3018) };

/** Colors the lamps on the poles to match what the drivers see. A pole that was knocked over goes dark. */
export class SignalLights {
  private shown: string[];
  private poles: { signal: Signal; prop: Prop; lamps: SignalLamp[] }[];

  constructor(private mesh: InstancedMesh, props: readonly Prop[], signals: Signal[]) {
    this.poles = props.filter((p) => p.plan.lamps).map((prop) => {
      const near = (s: Signal) => Math.hypot(s.x - prop.plan.x, s.z - prop.plan.z);
      const signal = signals.reduce((a, b) => (near(b) < near(a) ? b : a));
      return { signal, prop, lamps: prop.plan.lamps! };
    });
    this.shown = this.poles.map(() => '');
  }

  update(): void {
    this.poles.forEach(({ signal, prop, lamps }, i) => {
      const avenue = prop.anchored ? signal.light(true) : 'off';
      const street = prop.anchored ? signal.light(false) : 'off';
      const now = avenue + street;
      if (now === this.shown[i]) return;
      this.shown[i] = now;
      for (const lamp of lamps) {
        const on = (lamp.avenue ? avenue : street) === lamp.light;
        this.mesh.setColorAt(lamp.index, (on ? LIT : DARK)[lamp.light]);
      }
      this.mesh.instanceColor!.needsUpdate = true;
    });
  }
}
