# Where Crosstown stands

Updated December 31, 2026, after a full review. Everything is committed on this branch. Nothing is pushed.

## Run it

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # open the address it prints
npm test           # 131 tests, one to three minutes
npm run build
```

On an Apple M5 MacBook Air it holds 60 FPS with about 7 ms of work per frame, 360 draw calls and 3.3 million triangles.

## Works

- 18+ screen, one city block, walking, driving with crashes, dents, fire and explosions, stealing cars, traffic with lights
- A New York street: modelled brick fronts, fire escapes, lit shops, trees, real sky and low sun (docs/ASSETS.md)
- Seven cars with their own shape and handling: Mustang, Camry, Crown Victoria taxi and NYPD, Tahoe, 911, Transit.
  Names are in one place, `NAMES` in `src/vehicle/ride.ts`
- Police: 1 to 5 stars. They always hear where you are, roughly at one star and live at five, and people nearby point
  you out. From four stars on special units with rifles and helicopters, which can be shot down (docs/POLICE.md)
- Crashes cost by speed: nothing at 5 mph, a wreck at 60, death at 90 into a wall. The other car and the driver suffer too
- Wasted screen, and a reputation from Clean to Irredeemable. The last one is for good (T resets it)
- People: walk, look, flee, fight, fall. They react to bumps, punches, explosions, crashes and cars coming at them
- Realistic people: 26 characters from Microsoft Rocketbox, with bought clothes and wounds showing on them
- Punching: click, or Q
- Hollow Point Guns, a shop you can walk into (green dot on the radar): clerk, menu, money, ammunition. Four guns:
  Glock 17, MP5, Remington 870, Colt M4. Names, prices and power are in `SPECS` in `src/weapons/arsenal.ts`
- Gun wheel on Tab, empty until you buy something. Aiming over the shoulder, reloading, recoil, head shots
- You start with $800. The errand pays $2,500. Getting arrested or knocked out costs a tenth of your money, $500 at most.
  You keep your guns
- One mission with a text box
- Blood that spreads, runs down walls, dries, and soaks through clothes
- Clothes shop with real brands, corner store, and a nightclub with a DJ, a stage crew, a bar and a bouncer
- Robbery: hold a gun on someone. Clerks have more, and an alarm button. Body armor at the gun shop

## Weak or missing

- You can't shoot from a car, and guns have no reloading movement, only the sound and the wait
- Dana, the mission contact, is a glowing ring and a text box, not a person. Asking what is in the package does the same as agreeing
- Faces don't move and mouths don't talk. Every other shop window shows the same shelves
- The buildings beyond our block are pictures on boxes; it shows on corners you drive past
- One block to walk around. The others are there but closed
- Sound is generated in code: city, engine, tires, sirens, shots, crashes. No voices or music. It has only been checked by its code, not by ear

## Before pushing to a public repository

`assets/mixamo` holds the original Mixamo downloads. Adobe allows using them in a game but not handing out the files
themselves. Keep the repository private, or remove that folder from the history first. The game only needs
`src/player/clips.json`.
