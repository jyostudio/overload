import overload from '@jyostudio/overload';

const WeakMap = 1;
const inc = overload([Number], (n: number) => n + 1).compile();

export const call = (n: number) => inc(n) + WeakMap;
