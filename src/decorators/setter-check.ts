/**
 * 提供立即和延迟解析参数类型的设置器装饰器。
 */

import overload from "../overload/factory.js";
import type { ParamSpec, TypeDescriptor } from "../types/descriptors.js";

/**
 * 缓存每个类型对应的单参数重载检查器。
 */
const setterTypeCheckers = new Map<
  TypeDescriptor,
  /** 执行缓存的单参数类型检查。 @param args - 按照调用顺序传入的实际参数。 */ (...args: unknown[]) => unknown
>();

/** 按单参数签名创建检查器，避免对通用描述符递归展开类型。 */
const createChecker =
  overload as unknown as /** 根据签名和空实现创建检查器。 @param types - 导出分支的形参类型名称列表。 @param fn - 签名胜出时调用的实现函数。 */ (
    types: readonly ParamSpec[],
    fn: /** 接收通过检查的参数。 @param args - 按照调用顺序传入的实际参数。 */ (...args: any[]) => unknown,
  ) => /** 校验调用方传入的参数。 @param args - 按照调用顺序传入的实际参数。 */ (...args: any[]) => unknown;

/**
 * 调用原始设置器。
 * @param this - 调用方提供的接收者，原样传递给实现函数。
 * @param args - 按照调用顺序传入的实际参数。
 */
type Setter = (this: unknown, ...args: any[]) => any;

/**
 * 按描述符复用单参数检查器。
 * @param type - 用于校验赋值的类型描述符。
 * @returns 仅执行参数校验的重载函数。
 */
function getChecker(
  type: TypeDescriptor,
): /** 检查赋值参数的类型。 @param args - 按照调用顺序传入的实际参数。 */ (...args: unknown[]) => unknown {
  let checker = setterTypeCheckers.get(type);
  if (!checker) {
    checker = createChecker(
      [type],
      /**
       * 参数已经匹配，空实现无需写入属性。
       * @param _value - 已经通过重载校验的赋值，不需要再处理。
       */
      function (_value: unknown): void {},
    );
    setterTypeCheckers.set(type, checker);
  }
  return checker;
}

/**
 * 为设置器添加赋值前校验。校验通过后，将原始实参和接收者交给原设置器。
 * @param type - 用于校验赋值的类型描述符。
 * @returns 可用于类设置器的装饰器。
 */
export function checkSetterType(
  type: TypeDescriptor,
): /** 用类型检查包装原设置器。 @param target - 装饰前的设置器。 @param context - 装饰器上下文，当前实现不修改它。 */ (
  target: Setter,
  context: unknown,
) => Setter {
  return /** 创建立即校验的设置器包装函数。 @param target - 装饰前的设置器。 @param _context - 由装饰器协议传入的上下文。 */ function (
    target: Setter,
    _context: unknown,
  ): Setter {
    return /** 检查通过后调用原设置器。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param args - 按照调用顺序传入的实际参数。 */ function (
      this: unknown,
      ...args: any[]
    ): any {
      getChecker(type)(...args);
      return target.apply(this, args);
    };
  };
}

/**
 * 首次赋值时才获取参数类型，适合类型尚未完成初始化的场景。
 * @param lambdaType - 首次赋值时返回类型描述符的函数。
 * @returns 缓存首次解析结果的设置器装饰器。
 */
export function lazyCheckSetterType(
  lambdaType: /** 首次赋值时解析待校验类型。 */ () => TypeDescriptor,
): /** 返回延迟校验的设置器。 @param target - 装饰前的设置器。 @param context - 装饰器上下文，当前实现不修改它。 */ (
  target: Setter,
  context: unknown,
) => Setter {
  return /** 创建独立的延迟检查器缓存。 @param target - 装饰前的设置器。 @param _context - 由装饰器协议传入的上下文。 */ function (
    target: Setter,
    _context: unknown,
  ): Setter {
    let checker:
      | /** 校验后续赋值。 @param args - 按照调用顺序传入的实际参数。 */ ((...args: unknown[]) => unknown)
      | undefined;

    return /** 首次写入时获取检查器并转交原设置器。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param args - 按照调用顺序传入的实际参数。 */ function (
      this: unknown,
      ...args: any[]
    ): any {
      if (!checker) {
        checker = getChecker(lambdaType());
      }
      checker(...args);
      return target.apply(this, args);
    };
  };
}
