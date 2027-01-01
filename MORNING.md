# Where Grand Theft Auto New York City stands

Updated January 1, 2027, after the second night. Everything is committed on this branch. Nothing is pushed.

## Run it

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # open the address it prints
npm test           # 178 tests, one to three minutes
npm run build
ios/install.sh     # puts the app on your iPhone, which has to be connected and unlocked
```

On an Apple M5 MacBook Air it holds 60 FPS in every district and every kind of weather.

## New since yesterday

- Crashes fold metal: panels crease, hang loose and fall off, glass cracks, wheels go askew (`src/vehicle/bodywork.ts`)
- People in every district. Each has a face, a place and a route of their own; only those within about 90 m are really
  there, the rest wait until you get close (`src/people/residents.ts`)
- The garage is a building you drive into. The mission that left the car in the middle of the street now ends there
- Side jobs with levels: paramedic, vigilante, three street races, a car list, 20 hidden packages
- Day and night, rain, storms, fog and snow. Street lights, lit windows, puddles
- New screens and lettering: bars, six stars, map with routes, phone, pause menu, stats. Failed missions can be tried again
- Three radio stations, horn, stamina, and focus to slow time down
- Strangers to talk to, thieves, food carts, a hospital where you wake up after being knocked out
- Trees and lamps are solid
- An iPhone app (`ios/`), hidden behind a children's game called Crosstown (`src/kids/`)

## Works

- 18+ screen, walking, driving with crashes, dents, fire and explosions, stealing cars, traffic with lights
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
- Police: 1 to 6 stars. They always hear where you are, roughly at one star and live at five, and people nearby point
  you out. From four stars on special units with rifles and helicopters, which can be shot down (docs/POLICE.md)
- Crashes cost by speed: nothing at 5 mph, a wreck at 60, death at 90 into a wall. The other car and the driver suffer too
- Wasted screen, and a reputation from Clean to Irredeemable. The last one is for good, until you start over
- People: walk, look, flee, fight, fall. They react to bumps, punches, explosions, crashes and cars coming at them
- Everyone on foot except the police is guided by a navmesh and Detour's crowd (recast-navigation, MIT): all over the city
  on the sidewalks, past each other, away from shots and speeding cars. Rapier moves the bodies. `src/nav/`; N draws it
  while developing
- Realistic people: 27 characters from Microsoft Rocketbox. They blink, talk and
  scream, sit at the wheel, and show bought clothes and wounds. Dana is one of them
- Punching: click, or Q
- Hollow Point Guns, a shop you can walk into: clerk, menu, money, ammunition. Four guns:
  Glock 17, MP5, Remington 870, Colt M4. Names, prices and power are in `SPECS` in `src/weapons/arsenal.ts`
- Gun wheel on Tab, empty until you buy something. Aiming over the shoulder, reloading, recoil, head shots
- You start with $800. The errand pays $2,500. Getting arrested or knocked out costs a tenth of your money, $500 at most.
  You keep your guns
- Dana's story: five jobs with choices that are remembered, three endings, then deliveries. Script in
  `src/mission/story.ts`, engine in `mission.ts`
- The game saves money, guns, clothes and story in the browser. Settings on Esc: shake, volume, mouse, weather,
  no flashing lights, start over
- Blood that spreads, runs down walls, dries, and soaks through clothes
- Clothes shop with real brands, corner store, and a nightclub with a DJ, a stage crew, a bar and a bouncer
- Robbery: hold a gun on someone. Clerks have more, and an alarm button. Body armor at the gun shop

## Weak or missing

- On an iPhone 13 the first version stuttered: it used 1.3 to 1.6 GB, and iOS kept taking memory away. Pictures now
  stay packed (`src/world/packed.ts`), buildings further than 32 m off have plainer shapes (`models/far.glb`), and the
  picture is half again as sharp each way. `ios/bench.sh` measures it on the phone; this version is still to be measured
- Radio, horn, rain and thunder were never listened to, only checked in code
- Only the shops on our block have doors. Elsewhere the ground floors are pictures, which shows up close
- You can't shoot from a car, and guns have no reloading movement, only the sound and the wait
- Nobody has a voice; mouths move without sound. Many shop windows show the same shelves
- Crashes, punches and falls are real recordings. City, engine, tires, sirens, shots and explosions are generated in code

## Before pushing to a public repository

`assets/mixamo` holds the original Mixamo downloads. Adobe allows using them in a game but not handing out the files
themselves. Keep the repository private, or remove that folder from the history first. The game only needs
`src/player/clips.json`.
