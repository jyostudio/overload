import ov from '@jyostudio/overload';
const __jyoKernel0 = 8;
const sum = ov()
  .add(
    [Number, Number],
    /** 处理签名 [Number, Number] 的测试调用。 @param x - 待检查的输入值。 @param y - 第二个输入值。 */ (x, y) =>
      x + y,
  )
  .add(
    [String, String],
    /** 处理签名 [String, String] 的测试调用。 @param x - 待检查的输入值。 @param y - 第二个输入值。 */ (x, y) =>
      x + ':' + y,
  )
  .compile();
const zero = ov([], /** 处理签名 [] 的测试调用。 */ () => 0).compile();
const inc = ov(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ function (n) {
    return this === undefined ? n + 1 : -1;
  },
).compile();
const step = 4;

/** 调用多种可静态推断的签名并返回结果。 */
export function values() {
  return [sum(3, step), sum('a', 'b'), zero(), inc(-2), __jyoKernel0];
}

/**
 * 验证静态调用与运行时回退（dynamic）。
 * @param v - 用于该分支的输入值。
 */
export const dynamic = (v) => sum(v, v);

/**
 * 验证静态调用与运行时回退（spread）。
 * @param args - 本次调用的实参列表。
 */
export const spread = (args) => sum(...args);
export const exposed = ov(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n * 2,
).compile();

/** 验证静态调用与运行时回退（publicCall）。 */
export const publicCall = () => exposed(3);
const cached = ov([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n * 3).compile();
export const alias = cached;

/** 验证静态调用与运行时回退（aliasCall）。 */
export const aliasCall = () => cached(2);
const late = ov([Number], /** 处理签名 [Number] 的测试调用。 */ () => 7);

/** 验证静态调用与运行时回退（mutable）。 */
export const mutable = () => late(1);
const shadowed = ov([Number], /** 处理签名 [Number] 的测试调用。 */ () => 1).compile();

/**
 * 验证静态调用与运行时回退（shadow）。
 * @param shadowed - 用于验证局部同名绑定的函数。
 */
export const shadow = (shadowed) => shadowed(2);
const optional = ov(
  [
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: 8,
    },
  ],
  /** 处理签名 [{type:Number,optional:true,default:8}] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x,
).compile();

/** 验证静态调用与运行时回退（optionalCall）。 */
export const optionalCall = () => optional();
const error = ov(
  [Number],
  /** 处理签名 [Number] 的测试调用。 */ () => {
    throw new Error('源码映射定位测试：aot-source-probe');
  },
).compile();

/** 验证静态调用与运行时回退（fail）。 */
export const fail = () => error(4);
