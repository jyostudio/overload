import overload from '@jyostudio/overload';
export class Vec {
  /** 用于验证接收者的偏移量。 */
  static bias = 2;

  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param x - 待检查的输入值。
   * @param y - 第二个输入值。
   * @param z - 第三个坐标分量。
   */
  constructor(
    public x: number,
    public y: number,
    public z: number,
  ) {}

  /** 计算两向量的点积。 */
  static dot = overload(
    [Vec, Vec],
    /** 处理签名 [Vec, Vec] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) =>
      a.x * b.x + a.y * b.y + a.z * b.z,
  ).compile();

  /** 通过内部调用计算模长平方。 */
  static square = overload(
    [Vec],
    /** 处理签名 [Vec] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) => Vec.dot(v, v),
  ).compile();

  /** 缩放系数或测试缩放方法。 */
  static scale = overload(
    [Number],
    /** 处理签名 [Number] 的测试调用。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param n - 数字实参。 */ function (
      this: typeof Vec,
      n,
    ) {
      return this.bias * n;
    },
  ).compile();

  /** 验证箭头函数保留定义时的接收者。 */
  static lex = overload(
    [Number],
    /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => this.bias + n,
  ).compile();
}

/** 比较向量调用在优化前后的输出。 */
export function run() {
  const v = new Vec(1, 2, 3);
  return [Vec.square(v), Vec.scale(3), Vec.lex(4), Vec.dot(new Vec(1, 0, 0), v)];
}
class Base {}
class Child extends Base {}
const pick = overload([Base], /** 处理签名 [Base] 的测试调用。 */ () => 'base')
  .add([Child], /** 处理签名 [Child] 的测试调用。 */ () => 'child')
  .compile();
const forward = overload(
  [Base],
  /** 处理签名 [Base] 的测试调用。 @param x - 待检查的输入值。 */ (x) => pick(x),
).compile();

/** 验证派生类实参仍选择更具体的签名。 */
export function derived() {
  return forward(new Child());
}

/**
 * 计算向量样例的分支结果（check）。
 * @param x - 待检查的输入值。
 */
export const check = (x: unknown) => Vec.scale(x as number);

/**
 * 轮换访问向量数组并累加各向量的模长平方。
 * @param values - 待处理的样本列表。
 * @param offset - 轮换读取向量时使用的索引偏移量。
 */
export function workload(values: Vec[], offset: number) {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += Vec.square(values[(i + offset) % values.length]);
  return sum;
}

/** 验证静态方法替换后仍调用当前实现。 */
export function scaleCall() {
  return Vec.scale(3);
}
