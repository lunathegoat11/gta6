# Where Crosstown stands

Updated December 31, 2026, after a full review. Everything is committed on this branch. Nothing is pushed.

## Run it

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # open the address it prints
npm test           # 109 tests, about a minute
npm run build
```

On an Apple M5 MacBook Air it holds 60 FPS with about 7 ms of work per frame, 360 draw calls and 3.3 million triangles.

## Works

- 18+ screen, one city block, walking, driving with crashes, dents, fire and explosions, stealing cars, traffic with lights
- A New York street: modelled brick fronts, fire escapes, lit shops, trees, real sky and low sun (docs/ASSETS.md)
- Seven cars with their own shape and handling: Mustang, Camry, Crown Victoria taxi and NYPD, Tahoe, 911, Transit.
  Names are in one place, `NAMES` in `src/vehicle/ride.ts`
- Police: 1 to 5 stars, patrol cars, officers on foot, arrests, shooting from three stars, and escaping by hiding
  (docs/POLICE.md). Radar in the corner
- People: walk, look, flee, fight, fall. They react to bumps, punches, explosions, crashes and cars coming at them
- Punching: click, or Q
- One mission with a text box
- Blood where someone is run over, and drops from punches

## Weak or missing

- **Guns** for the player don't exist yet. Officers have them. Punching is all you can do back
- Shops are painted fronts. You can't go in
- Dana, the mission contact, is a glowing ring and a text box, not a person. Asking what is in the package does the same as agreeing
- Faces and hands of people are simple up close. Every shop window shows the same shelves
- The buildings beyond our block are pictures on boxes; it shows on corners you drive past
- One block to walk around. The others are there but closed
- Sound is generated in code: city, engine, tires, sirens, shots, crashes. No voices or music

## Before pushing to a public repository

`assets/mixamo` holds the original Mixamo downloads. Adobe allows using them in a game but not handing out the files
themselves. Keep the repository private, or remove that folder from the history first. The game only needs
`src/player/clips.json`.
