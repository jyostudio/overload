import overload from '@jyostudio/overload';

const plusOne = overload(
  [Number],
  (n: number) => n + 1,
).compile();

export { plusOne as default };
