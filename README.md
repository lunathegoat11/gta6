# Crosstown (working title)

An original open-world crime game in the browser, set in a scaled-down New York City.
Built with Three.js. The build plan is in [docs/PLAN.md](docs/PLAN.md).

```bash
npm install
npm run dev
```

Then open the address it prints. `npm run build` makes the production version in `dist/`, and
`npm test` runs the physics and traffic tests.

## The block

Four places have open doors and a dot on the radar: Hollow Point Guns (green), Threadbare for clothes (blue), the Corner
Store for food (yellow) and the club, Afterimage (pink). Point a gun at anyone within a few steps, or at whoever is
behind a counter, and they hand over their money.

## Controls

| Key | On foot | Driving |
| --- | --- | --- |
| W A S D | walk | gas, brake, steer |
| Space | jump | handbrake |
| Click | punch, or shoot with a gun in hand | |
| Q | punch | |
| Right mouse (hold) or X (on and off) | aim | |
| Tab (hold) | gun wheel: move the mouse or press A and D, let go to pick | |
| M | sound on or off | sound on or off |
| E | get in, steal a car from its driver, buy at a counter, or go home | get out, or bail out if the car is moving |
| J | end your shift | start or end a taxi shift, in a yellow cab |
| R | reload | repair the car and put it back on its wheels |
| 1 to 4, E | answer, go on in a conversation | |
| O | options, and start the story over | options |
| T | reset the street, wrecks and the car | reset the street and wrecks |
| F | fly camera | fly camera |
| H | show or hide help | show or hide help |

A badly damaged car catches fire. From then on it has eight seconds before it explodes, and repairing it is no longer
possible.
