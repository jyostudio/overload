import overload from '@jyostudio/overload';
export class Vector {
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

  /** 得分的缩放因子。 */
  static scalar = 2;

  /** 根据接收者的缩放因子计算向量得分。 */
  static score = overload(
    [Vector],
    /** 处理签名 [Vector] 的测试调用。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param v - 用于该分支的输入值。 */ function (
      this: typeof Vector,
      v,
    ) {
      return v === null ? 0 : this.scalar * (v.x + v.y + v.z);
    },
  ).compile();
}
export const metric = overload(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) => v + 1,
)
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => (s == null ? -1 : s.length))
  .compile();
