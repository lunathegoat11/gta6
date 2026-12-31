# Crosstown: build plan

"Crosstown" is a working title. The setting is a scaled-down New York City with
original characters, businesses and missions.

## Rules

- One step at a time. Each step ends with something playable, a git commit, and a stop for approval.
- 60 FPS on a MacBook Air is a gate. If a step breaks it, fix that before starting the next.
- Measure before optimizing. The counter shows CPU time and draw calls because the
  screen caps FPS at 60, which hides how much room is left.
- Placeholder shapes until the game underneath is fun.

## Frame budget

16.7 ms per frame in total. These are starting targets, to be corrected by real measurements.

| Item | Target |
| --- | --- |
| Rendering on the CPU | 4 ms |
| Physics (Rapier, fixed 60 Hz step) | 3 ms |
| NPCs, traffic, police | 3 ms |
| Spare | 6 ms |
| Draw calls | under 300 |
| Triangles on screen | under 500,000 |
| Render scale | capped at 1.5x, not the full 2x Retina |

## Phase A: a place to stand

1. **Block and fly camera.** (built) 18+ screen, one block, FPS counter, fly camera.
   *Done when:* you can fly around the block at 60 FPS.
2. **Walking.** (built) Rapier added. Capsule character, follow camera, curbs, building collisions, jump.
   *Done when:* you can circle the block without snagging or seeing through walls.

## Phase B: driving

3. **One car.** (built) Rapier raycast vehicle, body lean, handbrake, chase camera, enter and exit.
   Tuned after playtest: gas works against the handbrake, slides hold an angle, grip returns over about 0.7 s, skid marks.
   Gets as many tuning rounds as it needs.
   *Done when:* driving in circles is fun with nothing else to do.
4. **Crashes.** (built) Knock over lamps, hydrants and trash. Impact damage, sparks, smoke. The car can flip.
   Added on request: bailing out of a moving car, with injuries that depend on speed. The player's
   health bar came forward from step 8 for this.
   *Done when:* hitting something at 20 and at 80 km/h feels clearly different.

## Phase C: a street that reacts

5. **Traffic.** One lane first, then turns, signals and lane changes. Cars brake for obstacles.
   **Then: wrecks and carjacking.** (built, awaiting approval) Every car can be dented, stolen, burned and blown up,
   the parked ones included. Drivers are dragged out and run. Cars and people have rounded shapes.
   24 cars on one-way roads, circling the block counterclockwise. They queue, change lanes, go around
   wrecks, and take real damage when hit. A car that hits the player on foot knocks them down.
   *Done when:* a car left anywhere in the road slows traffic down but never locks it up.
6. **Pedestrians.** Ten people walking the sidewalks, then 30 or more if the frame rate allows.
7. **Reactions.** One shared event system ("crash here", "gunshot here", "car approaching").
   People notice by sight or distance, then dodge, freeze, flee, film or call the police.
   *Done when:* driving onto the sidewalk clears it believably.

## Phase D: a crime game

8. **Combat, blood and ragdolls.** Punching, one gun, stylized blood with pooled
   particles and decals. Includes a blood setting: off, low or full.
9. **Police.** Calls from step 7 raise a wanted level. Officers on foot, then cars, then
   losing them by breaking line of sight.
   *Done when:* an escape feels earned.
10. **Dialogue and first mission.** Text boxes with choices, one mission with a win, a fail and a retry.

## Phase E: a city

11. **More blocks.** Six to nine blocks from one seed number, split into chunks so off-screen
    and distant blocks cost little. Simpler models far away.
12. **Districts and landmarks.** Several neighborhoods, a park, a waterfront, a bridge.
    Loads around the player.
13. **Story.** Three to five missions, money, a few usable businesses, saved games.

## Phase F: looks and sound

One effect per step, measured before and after. Remove it if the cost is too high.

14. Golden hour light, sky image, color grade
15. Building textures and normal maps in shared sheets, sun reflections on glass (car paint already reflects a sky)
16. Rain, puddles, tire spray
17. Synthesized engine, siren and city sound
18. Slow motion on big jumps, menus, settings

Left out on purpose: path tracing, and planar reflections across whole streets. Both cost
too much for this laptop in a browser. Puddles can fake reflections with the environment map.

## Differences from the guide

- Baseline after step 3: a stable 60 FPS on the owner's machine, before traffic, crowds or a second block.
- The FPS counter is in step 1 instead of step 5, so every step is measured from the start.
- Reactions come before police, because police respond to calls that pedestrians make.
- The first mission waits until step 10, when there is driving, combat and police to use in it.
- Suspension belongs to step 3, since it decides how the car feels.
