import overload from '@jyostudio/overload';

const convert = overload(
  [Number],
  (n: number) => `n:${n}`,
).add([String], (s: string) => `s:${s}`).compile();
const add2 = overload([Number, Number], (a: number, b: number) => a + b).compile();

export const optionalCall = (x: number) => convert?.(x);
export const genericCall = (x: number) => convert<number>(x);
export const spreadCall = (xs: number[]) => convert(...xs);
export const unknownArg = (x: unknown) => convert(x);
export const propertyArg = (obj: { n: number }) => convert(obj.n);
export const templateCall = (x: number) => add2(x, 1);
