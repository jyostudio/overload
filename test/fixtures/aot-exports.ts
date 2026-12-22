import overload from '@jyostudio/overload';

const named = overload(
  [Number],
  (n: number) => `named:${n}`,
).compile();
export { named };

const aliased = overload(
  [String],
  (s: string) => `aliased:${s}`,
).compile();
export { aliased as renamed };

const main = overload(
  [Boolean],
  (b: boolean) => `default:${b}`,
).compile();
export default main;

export class Box {
  static score = overload(
    [Number],
    (n: number) => n * 2,
  ).compile();
}

class LocalBox {
  static label = overload(
    [String],
    (s: string) => `box:${s}`,
  ).compile();
}
export { LocalBox as ReBox };
