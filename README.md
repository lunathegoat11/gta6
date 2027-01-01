# Grand Theft Auto New York City

An original open-world crime game in the browser, set in a scaled-down New York City.
Built with Three.js. The build plan is in [docs/PLAN.md](docs/PLAN.md).

```bash
npm install
npm run dev
```

Then open the address it prints. `npm run build` makes the production version in `dist/`, and
`npm test` runs the physics and traffic tests.

## The city

Four places have open doors and a mark on the map: Hollow Point Guns, Threadbare for clothes, the Corner Store for food and
the club, Afterimage. There is also a garage that repairs and repaints, a hospital, food carts and a studio to rent. Point
a gun at anyone within a few steps, or at whoever is behind a counter, and they hand over their money.

## Controls

| Key | On foot | Driving |
| --- | --- | --- |
| W A S D | walk | gas, brake, steer |
| Shift | run | |
| Space | jump | handbrake |
| Click | punch, or shoot with a gun in hand | |
| Q | punch | horn, or siren |
| Right mouse (hold) or X (on and off) | aim | |
| Tab (hold) | gun wheel: move the mouse or press A and D, let go to pick | |
| E | talk, buy, go home, get in, steal a car from its driver | get out, or bail out if the car is moving |
| R | reload | when stopped: repair the car and put it back on its wheels; in the garage: repair and repaint |
| J | end your shift | start or end the job that goes with this car |
| V | | change the radio |
| C | focus: slow time down | focus |
| 1 to 4, E | answer, go on in a conversation | |
| Enter | try a failed mission again | hand a car over in the garage |

Anywhere: P phone, M map, Esc pause and settings, G says again what to do, H shows the keys.

A badly damaged car catches fire. From then on it has eight seconds before it explodes, and repairing it is no longer
possible.

## On an iPhone

The app opens as Crosstown, a small game about driving around and collecting coins. Grand Theft Auto New York City is behind
Settings, Developer, Developer mode, and asks for Face ID. Leaving the app goes back to Crosstown. Inside the code the
coin game is still called `crossroads` and the other one `crosstown`: saved games hang on those names.

```bash
ios/install.sh         # builds it and puts it on the paired iPhone
ios/install.sh build   # only builds it
ios/bench.sh           # measures frame times on the phone, then puts the normal app back
```

It needs Xcode and xcodegen. Pictures are packed for the phone by `tools/bake-phone.mjs`, which the scripts run by themselves. To try the touch controls in a browser, add `?touch` to the address.
