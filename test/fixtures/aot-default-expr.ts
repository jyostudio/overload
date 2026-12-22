import overload from '@jyostudio/overload';

export default overload(
  [Number],
  (n: number) => n + 1,
).compile();
