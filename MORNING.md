# Where Crosstown stands

Updated December 31, 2026, after a full review. Everything is committed on this branch. Nothing is pushed.

## Run it

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # open the address it prints
npm test           # 160 tests, one to three minutes
npm run build
```

On an Apple M5 MacBook Air it holds 60 FPS with about 7 ms of work per frame, 200 to 700 draw calls and 2 to 4.5 million triangles.

## Works

- 18+ screen, one city block, walking, driving with crashes, dents, fire and explosions, stealing cars, traffic with lights
- A New York street: modelled brick fronts, fire escapes, lit shops, trees, real sky and low sun (docs/ASSETS.md)
- New York around it (`src/world/newYork.ts`, places and heights in `places.ts`): FDR Drive with its own fast traffic and
  tunnels, the East River, a pier, the Brooklyn Bridge to drive over, a few streets of Brooklyn, the skyline with the
  Empire State, Chrysler and One WTC, the Statue of Liberty, street names, road signs, big screens on Second Avenue,
  steam, bus stops, carts. Falling in the river is death
- Waypoints with distances to whatever the story wants (`src/ui/waypoints.ts`)
- The bar sells eight drinks. They take a while to be felt, bend walking and steering, and end on the sidewalk outside
- An ordinary life, for those who want one (`src/life/`): taxi shifts (J in a yellow cab; parked ones are free to take),
  deliveries for the Corner Store, a studio at the Houston Arms with rent by the day, hunger and sleep. Police or a bad
  name cost you the job; honest work slowly mends your name
- Seven cars with their own shape and handling: Mustang, Camry, Crown Victoria taxi and NYPD, Tahoe, 911, Transit.
  Names are in one place, `NAMES` in `src/vehicle/ride.ts`
- Police: 1 to 5 stars. They always hear where you are, roughly at one star and live at five, and people nearby point
  you out. From four stars on special units with rifles and helicopters, which can be shot down (docs/POLICE.md)
- Crashes cost by speed: nothing at 5 mph, a wreck at 60, death at 90 into a wall. The other car and the driver suffer too
- Wasted screen, and a reputation from Clean to Irredeemable. The last one is for good (T resets it)
- People: walk, look, flee, fight, fall. They react to bumps, punches, explosions, crashes and cars coming at them
- Everyone on foot except the police is guided by a navmesh and Detour's crowd (recast-navigation, MIT): around the block
  on the sidewalks, past each other, away from shots and speeding cars. Rapier moves the bodies. `src/nav/`; N draws it
  while developing
- Realistic people: 27 characters from Microsoft Rocketbox. They blink, talk and
  scream, sit at the wheel, and show bought clothes and wounds. Dana is one of them
- Punching: click, or Q
- Hollow Point Guns, a shop you can walk into (green dot on the radar): clerk, menu, money, ammunition. Four guns:
  Glock 17, MP5, Remington 870, Colt M4. Names, prices and power are in `SPECS` in `src/weapons/arsenal.ts`
- Gun wheel on Tab, empty until you buy something. Aiming over the shoulder, reloading, recoil, head shots
- You start with $800. The errand pays $2,500. Getting arrested or knocked out costs a tenth of your money, $500 at most.
  You keep your guns
- Dana's story: five jobs with choices that are remembered, three endings, then deliveries. Script in
  `src/mission/story.ts`, engine in `mission.ts`
- The game saves money, guns, clothes and story in the browser. Options on O: shake, volume, mouse, no flashing lights,
  start over
- Blood that spreads, runs down walls, dries, and soaks through clothes
- Clothes shop with real brands, corner store, and a nightclub with a DJ, a stage crew, a bar and a bouncer
- Robbery: hold a gun on someone. Clerks have more, and an alarm button. Body armor at the gun shop

## Weak or missing

- Brooklyn has traffic but nobody on foot yet, and no doors. Pedestrians only walk around our own block
- Traffic uses the bridge, the highway and the circuit around the block. The other side streets are empty

- You can't shoot from a car, and guns have no reloading movement, only the sound and the wait
- Nobody has a voice; mouths move without sound. Every other shop window shows the same shelves
- The buildings beyond our block are pictures on boxes; it shows on corners you drive past
- One block to walk around. The others are there but closed
- Crashes, punches and falls are real recordings. City, engine, tires, sirens, shots and explosions are still generated in code. No voices. Everything was checked by measuring, not by ear

## Before pushing to a public repository

`assets/mixamo` holds the original Mixamo downloads. Adobe allows using them in a game but not handing out the files
themselves. Keep the repository private, or remove that folder from the history first. The game only needs
`src/player/clips.json`.
