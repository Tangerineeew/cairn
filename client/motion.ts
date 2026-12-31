// Every card is drawn at "where it belongs" plus an offset that springs back to nothing. A change of state only moves the first
// and hands the difference to the second, so nothing jumps, speed is kept, and any move can be redirected half way.
// Besides its place and size: the height of the picture, the scale, the turn in degrees, how far it is in the shade, how far its
// details are out, and the opacity. The number beside each is too little to see.
export const UNITS = { x: 0.2, y: 0.2, w: 0.2, h: 0.2, p: 0.2, s: 0.001, r: 0.05, m: 0.01, n: 0.002, o: 0.01 };
export type Key = keyof typeof UNITS;
export const KEYS = Object.keys(UNITS) as Key[];
export type Box = Record<Key | 'z', number>;
export type Spring = { d: number; v: number };

// Seconds until a move has all but arrived, a shorter one for a comparison, which is read once it has, and the shortest for keys, which
// are pressed again and again.
export const RESPONSE = 0.36;
export const BRISK = 0.3;
export const QUICK = 0.2;

// Whether things are to stay where they are and only fade.
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function settle(spring: Spring, dt: number, response: number) {
  const pull = (2 * Math.PI) / response;
  const fade = Math.exp(-pull * dt);
  const lean = spring.v + pull * spring.d;
  spring.d = (spring.d + lean * dt) * fade;
  spring.v = (spring.v - pull * lean * dt) * fade;
}
export const still = ({ d, v }: Spring, unit: number) => Math.abs(d) < unit && Math.abs(v) < unit * 20;
// How much further something thrown at this speed would travel.
export const project = (velocity: number) => velocity * 0.25;

export class Speed {
  private past: { at: number; x: number; y: number }[] = [];
  add(at: number, x: number, y: number) {
    this.past = [...this.past.filter((point) => at - point.at < 90), { at, x, y }];
  }
  get(now: number) {
    const [first] = this.past;
    const last = this.past.at(-1);
    // A finger that has rested before letting go throws nothing.
    if (!first || !last || last.at - first.at < 8 || now - last.at > 60) return { x: 0, y: 0 };
    const seconds = (last.at - first.at) / 1000;
    return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds };
  }
}
