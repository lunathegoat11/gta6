# Crosstown (working title)

An original open-world crime game in the browser, set in a scaled-down New York City.
Built with Three.js. The build plan is in [docs/PLAN.md](docs/PLAN.md).

```bash
npm install
npm run dev
```

Then open the address it prints. `npm run build` makes the production version in `dist/`, and
`npm test` runs the physics and traffic tests.

## Controls

| Key | On foot | Driving |
| --- | --- | --- |
| W A S D | walk | gas, brake, steer |
| Space | jump | handbrake |
| Click or Q | punch | |
| M | sound on or off | sound on or off |
| E | get in, or steal a car from its driver | get out, or bail out if the car is moving |
| R | | repair the car and put it back on its wheels |
| T | reset the street, wrecks and the car | reset the street and wrecks |
| F | fly camera | fly camera |
| H | show or hide help | show or hide help |

A badly damaged car catches fire. From then on it has eight seconds before it explodes, and repairing it is no longer
possible.
