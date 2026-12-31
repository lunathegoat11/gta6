# Morning notes

Overnight build of Crosstown, working in small steps with one commit per step. Nothing has been pushed.

## What is in, in order

1. **18+ warning screen.** Works. Shown on every visit; Enter is the only way in.
2. **City block.** Works. One block, sidewalks, shops, litter bins, parked cars, traffic lights.
3. **Walking character with a follow camera.** Works. The player is now a Mixamo rig (X Bot) with a walk and an idle clip. If the files fail to load, the old drawn figure stays. Crowd people still use the drawn figure.
4. **Driving with Rapier.** Works. Handbrake, skids, drifting, crashes, dents, fire, and carjacking from the earlier steps.
5. **Pedestrians who flee and dodge.** Done (commit "Pedestrians: a crowd walks..."). Ten people walk the sidewalks, step out of the way of cars coming toward them, and run from fast traffic. Checked in a browser: a walker ran about 45 m from a car driving at them.
6. **Police chase.** In progress. Crimes (stealing a car, running someone down) raise a 1 to 3 star wanted level shown top right. Police cars take the nearest traffic cars, repaint them navy, and drive at you. Stars drop away after 30 s with no new crime. Verified in a browser: two police cars took up the chase and closed in on the player, and when the stars cleared they stopped.
7. **One mission with text boxes.** Built. Walk to the yellow ring on the sidewalk, press E to talk to Dana, pick 1 or 2 in the text box. Then drive the car to the blue ring within 90 s and stop there. Failing: time runs out, the car catches fire, or you hit three stars. Enter starts over after a win or a fail. Covered by 8 unit tests; the contact and text box were checked in a browser.
8. **Stylized blood.** Built. Red splats on the ground where the player's car runs someone down or where the player is hit hard by a car. Splats stay until the pool of 90 wraps. One draw call. The run-down was checked in a browser; the splats sit just off screen in the screenshot, so look for them yourself.

## What is broken or missing

- **The Mixamo character is Mixamo's default red X Bot.** It is a placeholder body with no clothes, the crowd still uses the drawn figures, and there are no running, jumping or knocked-out clips yet. Knocked out is a lying pose from the drawn figure's logic, not a clip. I also did not check the facing against the walk direction in a browser.
- Police cars have no siren or light bar. They are just navy. Police on foot do not exist yet.
- The police cars drive straight at you and do not turn into streets; a wall or building can hold them up.
- The frame rate in this sandbox is software GL, so the FPS counter here means nothing. Check FPS on the MacBook Air yourself.
- Frame cost in a quiet street was 215 draw calls and about 333,000 triangles in the last check, inside the budget of 300 draw calls and 500,000 triangles. Busy scenes with a chase may be higher, so check the counter there.

## How to run it

The mission is the only one. Dana is a text box, not a character.

```bash
cd /Users/shlok/gta6
npm ci
npm run dev        # then open the printed localhost address
npm test           # 69 tests
npm run build      # production build into dist/
```

## Try first

1. Click through the 18+ screen, walk out to the street, and press E next to a parked car to steal it. A wanted star appears top right.
2. Drive into a pedestrian on the sidewalk. The wanted level goes up by one, and police cars start coming.
3. Watch the police cars come at you. Get out of the way or hit one.
4. Leave them alone for 30 s and the stars should clear.
