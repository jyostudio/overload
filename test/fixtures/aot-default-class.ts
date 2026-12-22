import overload from '@jyostudio/overload';

export default class Widget {
  n: number;

  constructor(n = 1) {
    this.n = n;
  }

  static make = overload(
    [Widget],
    (w: Widget) => w.n * 2,
  ).compile();
}

export const helper = overload(
  [String],
  (s: string) => s.length,
).compile();
