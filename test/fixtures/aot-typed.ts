import overload from '@jyostudio/overload';

const pick = overload(
  [Number],
  (n: number) => `n:${n}`,
).add([String], (s: string) => `s:${s}`).compile();

function produce(): string {
  return 'ok';
}

const make = (): number => 41;

export function viaParam(x: number) {
  return pick(x);
}

export function viaAnnotation(): string {
  const value: number = Math.max(1, 2);
  return pick(value);
}

export function viaAs(x: unknown) {
  return pick(x as string);
}

export function viaReturn() {
  return pick(produce()) + ':' + pick(make());
}

export function viaLet() {
  let x: number = 5;
  return pick(x);
}
