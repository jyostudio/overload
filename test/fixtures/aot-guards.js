import overload from '@jyostudio/overload';
export const events = [];
let hook;

/**
 * 指定构造参数求值时执行的钩子。
 * @param value - 本次测试输入。
 */
export function setHook(value) {
  hook = value;
}
export class Box {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param n - 数字实参。
   */
  constructor(n) {
    events.push('argument');
    this.n = n;
    hook?.();
  }

  /** 用于验证接收者的偏移量。 */
  static bias = 10;

  /** 被守卫读取的静态方法。 */
  static read = overload(
    [Box],
    /** 处理签名 [Box] 的测试调用。 @param x - 待检查的输入值。 */ function (x) {
      events.push('kernel');
      return x === null ? -1 : this.bias + x.n;
    },
  ).compile();
}

/** 记录守卫求值顺序（invoke）。 */
export const invoke = () => Box.read(new Box(7));
export const inner = overload(
  [Box],
  /** 处理签名 [Box] 的测试调用。 @param x - 待检查的输入值。 */ (x) => Box.read(x),
).compile();

/** 记录守卫求值顺序。 */
Box['⇄'] = () => {
  events.push('convert');
  return new Box(100);
};
