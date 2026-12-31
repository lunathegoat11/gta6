/** What the story remembers. Everything a line or a choice depends on is declared here, with how it starts. */
export const START = {
  /** The next job, counted from 0. Past the last one Dana only has deliveries. */
  job: 0,
  /** What Dana thinks of the player. */
  trust: 0,
  /** Asked for more money and got it. */
  haggled: 0,
  /** Looked into the package, and took from it. */
  looked: 0,
  stole: 0,
  /** Drove off with the Porsche. */
  keptCar: 0,
  /** The clerk's debt: 1 taken at gunpoint, 2 paid by the player, 3 left alone, 4 told Dana the truth about it. */
  debt: 0,
  /** Four stars instead of three. */
  louder: 0,
  /** 1 dead, 2 let go. */
  vincent: 0,
  /** How it ended with Dana: 1 partners, 2 paid off, 3 enemies. */
  ending: 0,
};
export type Memory = typeof START;

/** What a choice can do and look at, besides the story's memory. */
export interface Story {
  readonly memory: Memory;
  cash: number;
  readonly armed: boolean;
  /** Somebody calls the police. */
  alert?(stars: number): void;
}

export interface Choice {
  text: string;
  to: string;
  /** Only offered if this holds. */
  if?: (s: Story) => boolean;
  /** What picking it costs or changes. Here and not on the node, so that it happens once. */
  do?: (s: Story) => void;
}

export interface Node {
  who: string;
  line: string | ((s: Story) => string);
  /** Neither of the two: the conversation is over after this line. */
  next?: string;
  choices?: Choice[];
}

export type Script = Record<string, Node>;

/** One conversation, walked line by line. */
export class Talk {
  at: string;
  private node: Node;

  constructor(private script: Script, start: string, private story: Story) {
    this.at = start;
    this.node = script[start]!;
  }

  get who(): string {
    return this.node.who;
  }

  get line(): string {
    return typeof this.node.line === 'string' ? this.node.line : this.node.line(this.story);
  }

  get choices(): Choice[] {
    return (this.node.choices ?? []).filter((c) => !c.if || c.if(this.story));
  }

  /** Goes on: to the next line, or with a choice by its place among those offered. False once it is over. */
  go(pick = 0): boolean {
    let to = this.node.next;
    if (this.node.choices) {
      const choice = this.choices[pick];
      if (!choice) return true; // no such choice: keep waiting
      choice.do?.(this.story);
      to = choice.to;
    }
    if (!to) return false;
    this.at = to;
    this.node = this.script[to]!;
    return true;
  }
}

/** Everything that is wrong with a script: places that don't exist, lines nobody hears, choices one can be left without. */
export function faults(script: Script, starts: string[]): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const open = [...starts];
  while (open.length) {
    const id = open.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = script[id];
    if (!node) {
      found.push(`nothing called ${id}`);
      continue;
    }
    if (node.next && node.choices) found.push(`${id} has both choices and a next line`);
    if (node.choices && !node.choices.some((c) => !c.if)) found.push(`${id} may offer no choice at all`);
    if (node.next) open.push(node.next);
    for (const c of node.choices ?? []) open.push(c.to);
  }
  for (const id of Object.keys(script)) if (!seen.has(id)) found.push(`${id} is never reached`);
  return found;
}
