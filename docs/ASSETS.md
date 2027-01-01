# Where the art comes from

Everything here is CC0 (free for any use, no credit needed) unless it says otherwise. The full MIT text is in `public/models/people-LICENSE.txt`.

| In the game | Source |
| --- | --- |
| `public/textures/sky.hdr` | Poly Haven, qwantani_puresky |
| brick-red, brick-dark, brick-tan | Poly Haven, red_brick, red_brick_03, yellow_brick |
| asphalt, pavement, stone, bark | Poly Haven, asphalt_02, concrete_pavement, beige_wall_001, bark_brown_02 |
| `leaves.webp` | Drawn from single leaves in Poly Haven's island_tree_02 |
| `street-kit.glb`: windows, doors, cornices, ledges | Poly Haven, modular_urban_apartments_facade |
| fire escape, hydrant, trash can, trash bag, air conditioner | Poly Haven models of those names, thinned out in Blender |
| shop fronts, awnings, wall panels, street lamp, traffic signal | Made for this game in Blender |
| `people.bin`, `people.json`, `textures/people/`: everybody | Microsoft Rocketbox characters, MIT licence, Copyright (c) 2020 Microsoft. Put into our pose by `tools/bake-people.mjs` |
| `trees.glb` | Made for this game in Blender |
| `helicopter.glb`, `rooms.glb`: furniture of the shops and the club | Made for this game in Blender |
| `newyork.glb`: landmarks, bridge towers, signs' posts, street furniture | Made for this game in Blender. Signs and screens are drawn in code (`src/world/citySigns.ts`) |
| `shop.glb`: guns, counter, wall rack, shelves, open door | Made for this game in Blender |
| `facade-*.webp` | Rendered in Blender from the pieces above, for buildings nobody gets close to |
| `src/player/clips.json` | Mixamo. Not CC0: free to use in a game, not to hand out as files |

`assets/blender/crosstown.blend` holds the kit, the trees, the guns and a test building, and `rooms.blend` the helicopter
and the furniture, `newyork.blend` the city around the block. After exporting the kit again from Blender,
run `node tools/clean-glb.mjs public/models/street-kit.glb`.
