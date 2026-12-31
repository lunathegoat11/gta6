# Where Crosstown stands

Updated December 31, 2026, after a full review. Everything is committed on this branch. Nothing is pushed.

## Run it

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # open the address it prints
npm test           # 97 tests, about a minute
npm run build
```

On an Apple M5 MacBook Air it holds 60 FPS with about 2 ms of work per frame, 160 draw calls and 320,000 triangles.

## Works

- 18+ screen, one city block, walking, driving with crashes, dents, fire and explosions, stealing cars, traffic with lights
- People: walk, look, flee, fight, fall. They react to bumps, punches, explosions, crashes and cars coming at them
- Punching: click, or Q
- One mission with a text box
- Blood where someone is run over, and drops from punches

## Weak or missing

- **Police** are only navy cars that drive straight at you, up to 3 stars. No officers, arrests, hiding, sirens or marked cars. They ignore roads and crash a lot. Plan: rewrite, not extend
- **Guns** don't exist. People already react to gunshots, but nothing fires yet
- Shops are painted fronts. You can't go in
- Dana, the mission contact, is a glowing ring and a text box, not a person. Asking what is in the package does the same as agreeing
- Buildings are flat boxes with painted windows, trees are balls, and the light is plain
- One block. The rest of the map is empty lots
- No sound at all

## Before pushing to a public repository

`assets/mixamo` holds the original Mixamo downloads. Adobe allows using them in a game but not handing out the files
themselves. Keep the repository private, or remove that folder from the history first. The game only needs
`src/player/clips.json`.
