import type { Weather } from '../world/climate';

/** What there is to talk about when two people meet on a street in New York. */
export interface Moment {
  area: string;
  hour: number;
  weather: Weather;
  stars: number;
  /** What the city thinks of the player, 0 to 5. */
  standing: number;
  armed: boolean;
  drunk: number;
  hurt: boolean;
  /** How often these two have spoken already. */
  before: number;
  /** From 0, runs from a harsh word, to 1, hits back at anyone. */
  nerve: number;
}

const pick = <T>(list: readonly T[], n: number): T => list[Math.floor(Math.abs(n)) % list.length]!;

/** What a stranger says. n makes them choose, and differs from person to person. */
export function smallTalk(m: Moment, n: number): string {
  if (m.before > 2) return pick(['Okay, you need to go.', 'I am calling someone.', 'Do you not have friends?'], n);
  if (m.before > 0) return pick(['We did this already.', 'Still here, huh.', 'I told you everything I know.', 'You again.'], n);
  if (m.stars > 1) return pick(['I did not see anything. I swear.', 'Keep walking. Please.', 'They are looking for you, man.', 'I do not want any part of this.'], n);
  if (m.armed) return pick(['Whoa. Put that away.', 'Take it easy. Take it easy!', 'Is that thing real?'], n);
  if (m.standing > 3) return pick(['You are that guy from the news.', 'I know who you are. I have kids.', 'Please just let me go home.'], n);
  if (m.hurt) return pick(['You are bleeding. You know that, right?', 'The hospital is up on 14th.', 'What happened to you?'], n);
  if (m.drunk > 0.45) return pick(['You smell like a bar.', 'Drink some water, buddy.', 'Somebody had a good night.'], n);
  const sky: Record<Weather, readonly string[]> = {
    clear: ['Beautiful day. I do not trust it.', 'First good day all week.'],
    cloudy: ['It is going to rain. My knee says so.', 'Gray again.'],
    rain: ['You call this rain?', 'Somebody stole my umbrella. In this.'],
    storm: ['Get inside, are you crazy?', 'That one hit close.'],
    fog: ['I can not even see the bridge.', 'It is like soup out here.'],
    snow: ['If the L train is down again I am moving to Jersey.', 'My street will get plowed in March.'],
  };
  const here: readonly string[] = m.area.includes('Brooklyn') ? ['Best view in the city, and it is free. For now.', 'I paid less rent for a whole house once.', 'You are from Manhattan. I can tell.']
    : m.area === 'East River' ? ['I saw a seal once. Nobody believes me.', 'Do not swim in that.', 'My doctor said walk. So I walk.']
    : m.area === 'Alphabet City' ? ['This used to be a neighborhood.', 'Avenue D is that way. So is the good coffee.']
    : ['Try the deli on 12th. Get the bacon, egg and cheese.', 'There was a shoot-out by the club last week.', 'Somebody hides packages around here. Little glowing ones.', 'Cops never look for a car once it is a new color.'];
  const time: readonly string[] = m.hour < 6 ? ['Why is anyone awake?', 'I am going home. You should too.'] : m.hour < 11 ? ['Not before my coffee.', 'Morning.'] : m.hour > 20 ? ['Watch yourself out here at night.', 'You going to Afterimage?'] : ['What?', 'I am walking here.', 'Can I help you?', 'Sorry, no cash.'];
  return pick([...sky[m.weather], ...here, ...time], n);
}

/** What the city says about it all on everybody's phone. */
export const POSTS = {
  blast: ['@stoopkid: something just EXPLODED on my block and the deli is still open. respect', '@12thstmom: that was not fireworks'],
  chase: ['@nycscanner: pursuit in progress, units responding. stay off the avenues', '@cabguyTony: 5 cop cars just passed me and i STILL hit every red light'],
  wasted: ['@eastvillager: guy in a brown jacket just got absolutely flattened. anyway', '@nycscanner: one down, EMS on scene'],
  race: ['@bridgewatcher: whoever is racing across the bridge, my baby was ASLEEP', '@gearhead_gia: clean line through the last gate ngl'],
  good: ['@grandma_rosa: a nice young man drove the ambulance today. very fast. very fast.', '@cabguyTony: new driver out there giving the rest of us a good name'],
  rain: ['@umbrellaguy: $5. $10 if you are already wet', '@stoopkid: the subway is a river again'],
  snow: ['@stoopkid: SNOW DAY', '@12thstmom: who took my shovel. i know it was you gary'],
  storm: ['@bridgewatcher: lightning hit the tower. i have it on video', '@nycscanner: power flickering below 14th'],
  night: ['@afterimage: doors are open. you know what to wear', '@eastvillager: 2am. saxophone. why'],
  idle: ['@pigeonfacts: they remember faces', '@eastvillager: $4,100 for a studio with a SHARED window', '@cabguyTony: if you honk at a green light in front of me we will have words', '@grandma_rosa: how do i turn this off', '@stoopkid: i saw a glowing package by the river and a rat took it'],
} as const;
