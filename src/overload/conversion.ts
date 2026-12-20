/**
 * 分离实参匹配与用户转换执行，在一次决议内复用转换结果。
 */

import { TYPE_CONVERT_STR } from "../constants.js";
import { kindOf, type TypeDescriptor } from "../types/descriptors.js";
import { canConvertBuiltin, isExactMatch, typeMoreSpecific } from "../types/type-system.js";

// 以重载函数为弱键登记输入探测器。探测时不调用转换实现，克隆后的探测器相互独立。

/** 按重载函数身份保存输入探测器，不延长重载实例的生命周期。 */
export const probes = new WeakMap<
  Function,
  /** 检查转换器的输入签名能否接收实参。 @param value - 本次调用中待匹配的实参。 */ (
    value: unknown,
  ) => boolean
>();
/** 用户转换钩子返回此标记时，当前转换不适用，决议器可以继续尝试其他候选。 */
export const NO_CONVERSION = Symbol.for("@jyostudio/overload:no-conversion");

/** 单个实参的匹配结果。延迟转换完成前不修改原始参数。 */
export interface Match {
  /** 直接传给实现的值，或等待延迟转换的原始实参。 */
  value: unknown;
  /** 转换等级：0 表示精确匹配，1 表示内置转换，2 表示用户转换。 */
  kind: 0 | 1 | 2;
  /** 执行延迟转换或返回拒绝标记。 */
  execute?: () => unknown;
}

/** 按实参位置和目标描述符保存本次调用已经尝试过的转换。 */
export type Attempts = Map<number, Map<TypeDescriptor, unknown>>;

/**
 * 检查精确匹配及内置转换。只有基本类型形参才拆箱，传给 Object 的对象保持原样。
 * @param value - 可能需要拆箱的原始实参。
 * @param desc - 期望的类型描述符。
 * @returns 匹配值和转换种类；不适用时返回 undefined。
 */
export function builtin(value: unknown, desc: TypeDescriptor): Match | undefined {
  if (Array.isArray(desc)) {
    let best: Match | undefined;
    let chosen: TypeDescriptor;
    for (const item of desc) {
      const result = builtin(value, item);
      if (result?.kind === 0) return result;
      if (result && (!best || chosen === "*" || typeMoreSpecific(item, chosen))) {
        best = result;
        chosen = item;
      }
    }
    return best;
  }
  if (isExactMatch(value, desc))
    return {
      /** 直接传给实现的值，或等待延迟转换的原始实参。 */
      value,
      /** 转换等级：0 表示精确匹配，1 表示内置转换，2 表示用户转换。 */
      kind: 0,
    };
  if (!canConvertBuiltin(value, desc)) return;
  if (typeof value === "object" && value !== null) {
    // 只调用内置拆箱方法，不触发对象覆写的 valueOf，也不转换由 Object 接收的值。
    try {
      switch (kindOf(desc)) {
        case "number":
          value = Number.prototype.valueOf.call(value);
          break;
        case "string":
          value = String.prototype.valueOf.call(value);
          break;
        case "boolean":
          value = Boolean.prototype.valueOf.call(value);
          break;
        case "bigint":
          value = BigInt.prototype.valueOf.call(value);
          break;
        case "symbol":
          value = Symbol.prototype.valueOf.call(value);
          break;
      }
    } catch {
      return;
    } // 仅伪装原型的对象没有对应的内部值，不能拆箱。
  }
  return {
    /** 直接传给实现的值，或等待延迟转换的原始实参。 */
    value,
    /** 转换等级：0 表示精确匹配，1 表示内置转换，2 表示用户转换。 */
    kind: 1,
  };
}

/**
 * 规划一个实参的转换。先尝试内置匹配，只有候选需要实际转换时才执行用户代码。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @param index - 从零开始的实参位置。
 * @param attempts - 本次调用中按参数位置和目标类型复用的转换结果。
 * @param probeOnly - 为 true 时只检查直接适用性，不递归计划用户转换。
 * @returns 内置匹配或延迟执行计划；无可行路径时返回 undefined。
 */
export function plan(
  value: unknown,
  desc: TypeDescriptor,
  index: number,
  attempts: Attempts,
  probeOnly = false,
): Match | undefined {
  const direct = builtin(value, desc);
  if (direct || probeOnly) return direct;
  const targets: TypeDescriptor[] = [];

  /**
   * 展开联合类型，收集声明了转换钩子的目标。
   * @param t - 正在检查的类型描述符。
   */
  function collect(t: TypeDescriptor): void {
    if (Array.isArray(t)) t.forEach(collect);
    else if (t != null && typeof (t as any)[TYPE_CONVERT_STR] === "function") targets.push(t);
  }
  collect(desc);
  const viable = targets.filter(
    /**
     * 排除输入签名不适用的转换目标。
     * @param t - 待检查输入签名的转换目标。
     */
    (t) => probes.get((t as any)[TYPE_CONVERT_STR])?.(value) !== false,
  );
  if (!viable.length) return;
  return {
    /** 直接传给实现的值，或等待延迟转换的原始实参。 */
    value,
    /** 转换等级：0 表示精确匹配，1 表示内置转换，2 表示用户转换。 */
    kind: 2,
    /**
     * 按位置和目标类型复用本次转换的结果，不重复调用同一转换器。
     * @returns 转换后的实参；所有目标都拒绝时返回 NO_CONVERSION。
     */
    execute() {
      let memo = attempts.get(index);
      if (!memo) attempts.set(index, (memo = new Map()));
      for (const t of viable) {
        if (!memo.has(t)) {
          const output = (t as any)[TYPE_CONVERT_STR](value);
          const match = output === NO_CONVERSION ? undefined : builtin(output, t);
          memo.set(t, match ? match.value : NO_CONVERSION);
        }
        const result = memo.get(t);
        if (result !== NO_CONVERSION) return result;
      }
      return NO_CONVERSION;
    },
  };
}
