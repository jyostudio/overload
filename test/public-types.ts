import overload, { type CompiledOverload } from '@jyostudio/overload';
class Vec {
  /** 示例对象的横坐标或测试值。 */
  x = 1;
}
const op = overload(
  [Vec, Vec],
  /** 处理签名 [Vec, Vec] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a.x + b.x,
)
  .add(
    [Vec, Number],
    /** 处理签名 [Vec, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) =>
      String(a.x + b),
  )
  .any(/** 在没有适用签名时返回兜底结果。 */ () => false);
const compiled = op.compile();
const score: number = compiled.get(Vec, Vec)(new Vec(), new Vec());
const label: string = op.get(Vec, Number)(new Vec(), 1);
const name: string = compiled(new Vec(), 3);
const ref: CompiledOverload<[]> = overload().compile();
const opt = overload(
  [
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: 3,
    },
  ],
  /** 处理签名 [{ type: Number, optional: true, default: 3 }] 的测试调用。 @param n - 数字实参。 */ (n) => n ?? 1,
).compile();
const def: number = opt();
const sum = overload(
  [
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
  /** 处理签名 [{ params: Number }] 的测试调用。 @param ns - 数字实参序列。 */ (...ns) =>
    ns.reduce(
      /** 将当前数值累加到已有结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
      0,
    ),
).compile();
const result: number = sum([1, 2]) + sum(1, 2);
// @ts-expect-error 编译后的入口不允许继续注册签名
compiled.add([], /** 处理签名 [] 的测试调用。 */ () => 0);
// @ts-expect-error 原始函数的返回类型不匹配
const wrong: string = compiled.get(Vec, Vec)(new Vec(), new Vec());
const rawSum = sum.get({
  /** 剩余参数的元素类型。 */
  params: Number,
});
// @ts-expect-error 原始函数接收展开的数字，而不是整个数组
rawSum([1, 2]);

const extended = compiled
  .clone()
  .add([String], /** 处理签名 [String] 的测试调用。 @param value - 本次测试输入。 */ (value) => value.length)
  .compile();
const inheritedScore: number = extended.get(Vec, Vec)(new Vec(), new Vec());
const inheritedLabel: string = extended(new Vec(), 1);
const addedLength: number = extended('abc');
const fallbackResult: boolean = extended(true);
const another = op.clone().add([], /** 处理签名 [] 的测试调用。 */ () => 1);
const zero: number = another();
const disposed: void = compiled.destroy();
another.destroy();
// @ts-expect-error 克隆后重新编译仍会锁定签名
extended.add([Boolean], /** 处理签名 [Boolean] 的测试调用。 */ () => 1);
// @ts-expect-error 克隆应保留原签名的返回类型
const invalidLabel: number = extended.get(Vec, Number)(new Vec(), 1);

import aot, { type OverloadReport } from '@jyostudio/overload/esbuild';
import type { Plugin } from 'esbuild';
const buildPlugin: Plugin = aot({
  /** 需要优化的文件路径规则。 */
  include: /math/,
  /**
   * 检查构建报告中计数字段的类型。
   * @param report - 本轮构建统计。
   */
  onReport(report) {
    const hits: OverloadReport['direct'] = report.direct + report.guarded;
  },
});
aot({
  /** 用于检查旧模式配置是否会被拒绝。 */
  // @ts-expect-error 不支持已删除的构建模式
  mode: 'engine',
});

const firstNumber = overload(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n + 1,
).add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'object');
const lastNumber = overload([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'object').add(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n + 1,
);
const numeric: number = firstNumber(3) + lastNumber.compile()(1);
const other: string = firstNumber({});
// @ts-expect-error 宽泛的对象签名不应覆盖数字返回值
firstNumber(3).toUpperCase();
// @ts-expect-error 工厂函数收到不匹配的默认值
const badDefault = overload(
  [
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: 'oops',
    },
  ],
  /** 处理签名 [{ type: Number, optional: true, default: 'oops' }] 的测试调用。 */ () => 0,
);
// @ts-expect-error 构建器收到不匹配的默认值
overload().add(
  [
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: undefined,
    },
  ],
  /** 处理签名 [{ type: Number, optional: true, default: undefined }] 的测试调用。 */ () => 0,
);
const nullable = overload(
  [Vec],
  /** 处理签名 [Vec] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) => (v == null ? -1 : v.x),
);
nullable(null);
const unboxed: boolean = overload(
  [Boolean],
  /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => !b,
)(new Boolean(false));
class Derived extends Vec {
  /** 纵坐标分量。 */
  y = 1;
}
const choose = overload(
  [Derived],
  /** 处理签名 [Derived] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) => v.y,
)
  .add([Vec], /** 处理签名 [Vec] 的测试调用。 */ () => 'base')
  .add(['*'], /** 处理签名 ['*'] 的测试调用。 */ () => false);
const subtype: number = choose(new Derived());
const base: string = choose(new Vec());
const fallback: boolean = choose(2);
