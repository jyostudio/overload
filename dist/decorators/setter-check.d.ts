/**
 * 提供立即和延迟解析参数类型的设置器装饰器。
 */
import type { TypeDescriptor } from "../types/descriptors.js";
/**
 * 调用原始设置器。
 * @param this - 调用方提供的接收者，原样传递给实现函数。
 * @param args - 按照调用顺序传入的实际参数。
 */
type Setter = (this: unknown, ...args: any[]) => any;
/**
 * 为设置器添加赋值前校验。校验通过后，将原始实参和接收者交给原设置器。
 * @param type - 用于校验赋值的类型描述符。
 * @returns 可用于类设置器的装饰器。
 */
export declare function checkSetterType(type: TypeDescriptor): (target: Setter, context: unknown) => Setter;
/**
 * 首次赋值时才获取参数类型，适合类型尚未完成初始化的场景。
 * @param lambdaType - 首次赋值时返回类型描述符的函数。
 * @returns 缓存首次解析结果的设置器装饰器。
 */
export declare function lazyCheckSetterType(lambdaType: () => TypeDescriptor): (target: Setter, context: unknown) => Setter;
export {};
