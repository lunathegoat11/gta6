import { GARAGE } from '../world/places';
import type { CarKind } from '../vehicle/ride';
import type { Script, Story } from './dialogue';

/** Where things happen, in metres. */
export const MEET = { x: -40, z: 24 };
export const DROP = { x: 302, z: 100 };
export { GARAGE };
export const VINCENT = { x: -30.9, z: 19.1 };
export const MEET_REACH = 3.2;

/** Who can be talked to. */
export type Voice = 'dana' | 'clerk' | 'vincent';

/** One thing to do. Text is what the top of the screen says. */
export type Step =
  | { kind: 'drive'; to: { x: number; z: number }; seconds: number; text: string }
  | { kind: 'bring'; car: CarKind; to: { x: number; z: number }; health: number; text: string }
  | { kind: 'talk'; with: Voice; node: string; text: string }
  /** A line from nobody, or over the phone: it opens by itself. */
  | { kind: 'hear'; node: string }
  | { kind: 'heat'; stars: (s: Story) => number; seconds: number; text: string }
  | { kind: 'lose'; text: string }
  | { kind: 'kill'; text: string };

export interface Job {
  name: string;
  /** Dana's first line. */
  intro: string;
  steps: Step[];
  /** What it pays. A job worth nothing can still move the story. health is that of the car brought along. */
  pay: (s: Story, health: number) => number;
  /** Changes made once it is done. */
  done?: (s: Story) => void;
}

const trust = (by: number) => (s: Story) => { s.memory.trust += by; };

export const JOBS: Job[] = [
  {
    name: 'The Package', intro: 'package',
    steps: [
      { kind: 'drive', to: DROP, seconds: 120, text: 'Get a *b:car* and take the package to the *y:pier*' },
      { kind: 'hear', node: 'pier' },
    ],
    pay: ({ memory }) => 1500 + memory.haggled * 400,
    done: ({ memory }) => { memory.trust += memory.stole ? -2 : 1; },
  },
  {
    name: 'Wish List', intro: 'porsche',
    steps: [
      { kind: 'bring', car: 'sport', to: GARAGE, health: 0.35, text: 'Bring a *b:Porsche 911* to the *y:garage* in one piece' },
      { kind: 'hear', node: 'garage' },
    ],
    pay: ({ memory }, health) => (memory.keptCar ? 0 : Math.round((1200 + 2300 * health) / 50) * 50),
  },
  {
    name: 'Past Due', intro: 'debt',
    steps: [
      { kind: 'talk', with: 'clerk', node: 'clerk', text: 'Collect *g:$500* at the *y:Corner Store*' },
      { kind: 'talk', with: 'dana', node: 'report', text: 'Go back to *y:Dana*' },
    ],
    pay: ({ memory }) => ({ 3: memory.trust >= 1 ? 500 : 0, 4: 0 }[memory.debt] ?? 1600),
  },
  {
    name: 'Noise', intro: 'noise',
    steps: [
      { kind: 'heat', stars: ({ memory }) => (memory.louder ? 4 : 3), seconds: 45, text: 'Keep the police busy' },
      { kind: 'lose', text: 'Lose the *r:police*' },
    ],
    pay: ({ memory }) => (memory.louder ? 7000 : 4000),
    done: trust(1),
  },
  {
    name: 'Last Call', intro: 'vincent',
    steps: [
      { kind: 'talk', with: 'vincent', node: 'table', text: 'Find *y:Vincent* at the club, in the booth by the wall' },
      { kind: 'kill', text: 'Deal with *r:Vincent* and his men' },
      { kind: 'talk', with: 'dana', node: 'after', text: 'Go back to *y:Dana*' },
    ],
    pay: ({ memory }) => ({ 0: 0, 1: 12000, 2: 9000, 3: 0 })[memory.ending] ?? 0,
  },
];

/** For when the story is told: there is always something to deliver. */
export const ERRAND: Job = {
  name: 'Delivery', intro: 'errand',
  steps: [{ kind: 'drive', to: DROP, seconds: 110, text: 'Take the package to the *y:pier*' }],
  pay: ({ memory }) => (memory.ending === 1 ? 2500 : 1500),
};

export const SCRIPT: Script = {
  // 1. The Package
  package: { who: 'Dana', line: 'You are late. I have a package for the pier, and ninety seconds before it is worth nothing.', next: 'package2' },
  package2: {
    who: 'Dana', line: 'No police behind you when you get there. Fifteen hundred. Well?',
    choices: [
      { text: 'I am on my way.', to: 'package_go' },
      { text: 'What is in it?', to: 'package_ask' },
      { text: 'Two thousand, or find someone else.', to: 'package_more', do: ({ memory }) => { memory.haggled = 1; memory.trust -= 1; } },
    ],
  },
  package_ask: {
    who: 'Dana', line: 'Something people will pay for. The last driver asked that too. I liked him.',
    choices: [{ text: 'Fine. No more questions.', to: 'package_go' }, { text: 'Liked?', to: 'package_liked' }],
  },
  package_liked: { who: 'Dana', line: 'Eighty seconds now.' },
  package_more: { who: 'Dana', line: 'Nineteen. And I will remember that you asked.' },
  package_go: { who: 'Dana', line: 'Good. That is the right answer.' },
  pier: {
    who: 'You', line: 'Nobody here yet. The package sits on the seat, and the tape has come loose.',
    choices: [
      { text: 'Leave it and go.', to: 'pier_leave' },
      { text: 'Take a look.', to: 'pier_look', do: ({ memory }) => { memory.looked = 1; } },
    ],
  },
  pier_leave: { who: 'You', line: 'Not my business.' },
  pier_look: {
    who: 'You', line: 'Cash, wrapped in plastic. And a photo of a bald man at a club table, with a phone number on the back.',
    choices: [
      { text: 'Close it again.', to: 'pier_leave' },
      { text: 'Take $800. Who counts?', to: 'pier_stole', do: (s) => { s.memory.stole = 1; s.cash += 800; } },
    ],
  },
  pier_stole: { who: 'You', line: 'She will never know.' },

  // 2. Wish List
  porsche: {
    who: 'Dana',
    line: ({ memory }) => (memory.stole
      ? 'My buyer counted twice. Eight hundred short. Funny. We both know it, so you will be good to me today.'
      : 'It arrived, and it was all there. Do you know how rare that is?'),
    next: 'porsche2',
  },
  porsche2: {
    who: 'Dana', line: 'A client wants a Porsche 911. The color does not matter, the scratches do. There is a garage on 13th Street, right behind this block. The door will be open.',
    choices: [
      { text: 'One Porsche, no scratches.', to: 'porsche_go' },
      { text: 'What if somebody is sitting in it?', to: 'porsche_ask' },
    ],
  },
  porsche_ask: { who: 'Dana', line: 'Then ask nicely. Once.' },
  porsche_go: { who: 'Dana', line: 'They are easy to hear and hard to stop. Watch the road.' },
  garage: {
    who: 'You', line: 'The door comes down behind me. The keys are warm. It really is a beautiful car.',
    choices: [
      { text: 'Leave the keys in it.', to: 'garage_give', do: trust(1) },
      { text: 'Keep the car.', to: 'garage_keep', do: ({ memory }) => { memory.keptCar = 1; memory.trust -= 2; } },
    ],
  },
  garage_give: { who: 'You', line: 'A deal is a deal.' },
  garage_keep: { who: 'You', line: 'I never found one, Dana. Sorry.' },

  // 3. Past Due
  debt: {
    who: 'Dana',
    line: ({ memory }) => (memory.keptCar ? 'You never found one. And yet someone saw you drive one. Do not make me say this twice.' : 'The client cried a little. Happy tears. Next thing.'),
    next: 'debt2',
  },
  debt2: {
    who: 'Dana', line: 'The man in the Corner Store borrowed five hundred from me and has forgotten my face. Help him remember.',
    choices: [
      { text: 'I will get it.', to: 'debt_go' },
      { text: 'What does he need it for?', to: 'debt_ask' },
    ],
  },
  debt_ask: { who: 'Dana', line: 'Everybody has a story. Mine is that I want my money.' },
  debt_go: { who: 'Dana', line: 'Bring it to me, not to the bank.' },
  clerk: { who: 'Clerk', line: 'What can I... oh. Dana sent you. Please. My daughter was in the hospital. I need two more weeks.', next: 'clerk2' },
  clerk2: {
    who: 'Clerk', line: 'I have three hundred in the till and rent on Friday. Please.',
    choices: [
      { text: 'Show him the gun.', to: 'clerk_gun', if: (s) => s.armed, do: (s) => { s.memory.debt = 1; s.cash += 500; } },
      { text: 'Now. Or I come back tonight.', to: 'clerk_gun', if: (s) => !s.armed, do: (s) => { s.memory.debt = 1; s.cash += 500; } },
      { text: 'I will pay it for you. ($500)', to: 'clerk_paid', if: (s) => s.cash >= 500, do: ({ memory }) => { memory.debt = 2; } },
      { text: 'I never found you. Go home early.', to: 'clerk_free', do: ({ memory }) => { memory.debt = 3; } },
    ],
  },
  clerk_gun: { who: 'Clerk', line: 'Okay! Okay. Here. That was for the doctor. I hope you choke on it.' },
  clerk_paid: { who: 'Clerk', line: 'You... why would you do that? You eat here for free. For life. I mean it.' },
  clerk_free: { who: 'Clerk', line: 'God bless you. She will know, you understand? She always knows.' },
  report: {
    who: 'Dana', line: 'Well? Is my money in your pocket, or do you have a story too?',
    choices: [
      { text: 'Here. All five hundred.', to: 'report_money', if: ({ memory }) => memory.debt !== 3, do: (s) => { s.cash -= 500; s.memory.trust += 1; } },
      { text: 'He closed the shop and left town.', to: 'report_lie', if: ({ memory }) => memory.debt === 3 },
      { text: 'I could not do it.', to: 'report_truth', if: ({ memory }) => memory.debt === 3, do: ({ memory }) => { memory.debt = 4; memory.trust += 1; } },
      { text: 'My pockets are none of your business.', to: 'report_kept', do: ({ memory }) => { memory.debt = 4; memory.trust -= 2; } },
    ],
  },
  report_money: { who: 'Dana', line: ({ memory }) => (memory.debt === 2 ? 'These bills are from the machine on the corner. You paid it yourself. That is either stupid or useful.' : 'See? His memory is fine.') },
  report_lie: { who: 'Dana', line: ({ memory }) => (memory.trust >= 1 ? 'Did he. Well. You have never lied to me before. Here is something for the walk.' : 'I had coffee there this morning. No money for liars.') },
  report_kept: { who: 'Dana', line: 'Interesting. You are either very brave or very new.' },
  report_truth: { who: 'Dana', line: 'Then what are you for? ... At least you say it to my face.' },

  // 4. Noise
  noise: { who: 'Dana', line: 'Tonight something of mine crosses the bridge. I need every police car in the city looking at you instead.', next: 'noise2' },
  noise2: {
    who: 'Dana', line: 'Three stars for a while, then disappear. Four thousand. If you make it four stars, seven.',
    choices: [
      { text: 'Three stars. I want to live.', to: 'noise_three', do: ({ memory }) => { memory.louder = 0; } },
      { text: 'Four. Tell them to bring the helicopter.', to: 'noise_four', do: ({ memory }) => { memory.louder = 1; } },
    ],
  },
  noise_three: { who: 'Dana', line: 'Sensible. Do not come to me until they have lost you.' },
  noise_four: { who: 'Dana', line: 'I will watch it on the news. Do not come to me until they have lost you.' },

  // 5. Last Call
  vincent: {
    who: 'Dana',
    line: ({ memory }) => (memory.trust >= 3 ? 'You are the only one who has never let me down. So I am asking you, and nobody else.' : 'I do not trust you. But I trust Vincent less.'),
    next: 'vincent2',
  },
  vincent2: {
    who: 'Dana', line: 'Vincent runs the club next door. He used to work for me. Now he works for whoever is asking about me. It has to stop tonight.',
    choices: [
      { text: 'Consider it done.', to: 'vincent_go' },
      { text: 'A bald man? I saw his photo.', to: 'vincent_photo', if: ({ memory }) => memory.looked === 1 },
      { text: 'And after that?', to: 'vincent_after' },
    ],
  },
  vincent_photo: { who: 'Dana', line: '... So you did look. Then you know how long I have been planning this. Two men with him, both armed.' },
  vincent_after: { who: 'Dana', line: 'After that there is a lot of city, and only two of us. Two men with him, both armed.' },
  vincent_go: { who: 'Dana', line: 'Two men with him, both armed. Buy a vest.' },
  table: {
    who: 'Vincent',
    line: ({ memory }) => (memory.debt === 2 ? 'Sit down. You paid a stranger\'s debt out of your own pocket. I heard. So I will be honest with you.' : 'So you are the new one. She always sends someone who does not know yet. Sit down.'),
    next: 'table2',
  },
  table2: { who: 'Vincent', line: 'I drove for her for six years. The night her bridge job went wrong she gave the police one name. Mine. Tomorrow it will be yours.', next: 'table3' },
  table3: {
    who: 'Vincent', line: 'There is a bus at midnight. Let me walk out that door and six thousand of this is yours.',
    choices: [
      { text: 'Nothing personal, Vincent.', to: 'table_kill', do: ({ memory }) => { memory.vincent = 1; } },
      { text: 'Take the bus. Do not come back.', to: 'table_walk', do: (s) => { s.memory.vincent = 2; s.cash += 6000; } },
      { text: 'Keep your money. Just go.', to: 'table_free', do: ({ memory }) => { memory.vincent = 2; } },
    ],
  },
  table_kill: { who: 'Vincent', line: 'No. It never is. Boys!' },
  table_walk: { who: 'Vincent', line: 'Smart. When you see her, look at her hands. She plays with that ring when she lies.' },
  table_free: { who: 'Vincent', line: 'Huh. There was one good one after all. When you see her, look at her hands. She plays with that ring when she lies.' },
  after: {
    who: 'Dana', line: ({ memory }) => (memory.vincent === 1 ? 'I heard it from here. So it is finished. Look at me. Are you hurt?' : 'It is very quiet next door. Is it finished?'),
    choices: [
      { text: 'It is finished. We are partners now.', to: 'end_partners', if: ({ memory }) => memory.vincent === 1 && memory.trust >= 3, do: ({ memory }) => { memory.ending = 1; } },
      { text: 'It is finished. Pay me and we are done.', to: 'end_paid', if: ({ memory }) => memory.vincent === 1, do: ({ memory }) => { memory.ending = 2; } },
      { text: 'It is finished. (Lie)', to: 'end_lie', if: ({ memory }) => memory.vincent === 2, do: ({ memory }) => { memory.ending = memory.trust >= 3 ? 2 : 3; } },
      { text: 'He told me about the bridge.', to: 'end_truth', do: ({ memory }) => { memory.ending = 3; } },
    ],
  },
  end_partners: { who: 'Dana', line: 'Partners. I have not said that word in six years. Do not make me regret it.' },
  end_paid: { who: 'Dana', line: 'Business. Good. I prefer it. There will always be a package if you need one.' },
  end_lie: { who: 'Dana', line: ({ memory }) => (memory.ending === 2 ? '... Good. Here is your share. Strange. I thought I would feel something.' : 'I have a man at the bus station. He just called. You should start running.') },
  end_truth: { who: 'Dana', line: 'Did he. And you believed him. I have your name written down too, you know. I just sent it. Run.' },

  errand: {
    who: 'Dana',
    line: ({ memory }) => ({ 1: 'Partner. The pier again, if you have a minute.', 2: 'A package. The pier. You know how it goes.' })[memory.ending] ?? 'You have some nerve, coming here. ... Fine. Money is money. The pier.',
    choices: [{ text: 'Give it here.', to: 'errand_go' }],
  },
  errand_go: { who: 'Dana', line: 'Seventy-five seconds.' },
};

/** Every place a conversation starts. */
export const STARTS = [...JOBS, ERRAND].flatMap((j) => [j.intro, ...j.steps.flatMap((s) => (s.kind === 'talk' || s.kind === 'hear' ? [s.node] : []))]);
