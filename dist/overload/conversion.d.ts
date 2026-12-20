/**
 * 分离实参匹配与用户转换执行，在一次决议内复用转换结果。
 */
import { type TypeDescriptor } from "../types/descriptors.js";
/** 按重载函数身份保存输入探测器，不延长重载实例的生命周期。 */
export declare const probes: WeakMap<Function, (value: unknown) => boolean>;
/** 用户转换钩子返回此标记时，当前转换不适用，决议器可以继续尝试其他候选。 */
export declare const NO_CONVERSION: unique symbol;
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
export declare function builtin(value: unknown, desc: TypeDescriptor): Match | undefined;
/**
 * 规划一个实参的转换。先尝试内置匹配，只有候选需要实际转换时才执行用户代码。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @param index - 从零开始的实参位置。
 * @param attempts - 本次调用中按参数位置和目标类型复用的转换结果。
 * @param probeOnly - 为 true 时只检查直接适用性，不递归计划用户转换。
 * @returns 内置匹配或延迟执行计划；无可行路径时返回 undefined。
 */
export declare function plan(value: unknown, desc: TypeDescriptor, index: number, attempts: Attempts, probeOnly?: boolean): Match | undefined;
