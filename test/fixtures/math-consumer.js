import { Vector as V, metric as measure } from './math-provider.js';
export { V, measure };

/** 调用从其他文件导入的重载（constants）。 */
export const constants = () => [measure(1), measure('abcd')];

/** 调用从其他文件导入的重载（score）。 */
export const score = () => V.score(new V(1, 2, 3));

/**
 * 循环执行跨文件的数字及字符串分派。
 * @param n - 数字实参。
 */
export function batch(n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += measure(1) + measure('abcd');
  return sum;
}

// 通过 get 绕过外层分派，分别验证生成守卫的命中和回退路径。

import overload from '@jyostudio/overload';
export const viaNumber = overload(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => measure(n),
).compile();
export const viaString = overload(
  [String],
  /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => measure(s),
).compile();
