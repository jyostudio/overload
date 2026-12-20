/**
 * 将调用方声明规范化为可比较、可复用的签名快照。
 */
import type { ParamSpec, TypeDescriptor } from "../types/descriptors.js";
/** 规范化后的一个形参。默认值是否显式提供由独立字段记录。 */
export interface ParamInfo {
    /** 普通形参或末尾剩余参数。 */
    kind: "normal" | "rest";
    /** 普通参数类型或剩余参数元素类型；旧式剩余参数用 null 占位。 */
    type: TypeDescriptor | null;
    /** 是否允许调用方省略这个位置。 */
    optional: boolean;
    /** 是否显式声明了 default，用于区分省略与显式传入 undefined。 */
    hasDefault: boolean;
    /** 省略参数时补入的值，对象按引用传递。 */
    defaultValue: unknown;
    /** 是否使用不检查元素类型的旧式剩余参数标记。 */
    legacyRest: boolean;
}
/** 注册时生成的签名快照，用于快速过滤候选和生成诊断。 */
export interface Signature {
    /** 按声明顺序保存的规范化形参。 */
    params: ParamInfo[];
    /** 剩余参数之前的形参数量，包含可选参数。 */
    fixedCount: number;
    /** 调用所需的最少实参数量，不包含可选和剩余参数。 */
    requiredCount: number;
    /** 签名末尾是否含有剩余参数。 */
    hasRest: boolean;
    /** 剩余参数是否声明了元素类型。 */
    restTyped: boolean;
    /** 是否使用旧式无类型剩余参数。 */
    restLegacy: boolean;
    /** 有类型剩余参数的元素描述符；通过 restTyped 区分未声明与显式 null。 */
    restElement: TypeDescriptor | null;
    /** 是否允许依据实参的类型或原型缓存决议结果。 */
    cacheable: boolean;
    /** 错误信息中展示的参数签名。 */
    display: string;
}
/**
 * 为注册或精确查找构建签名，复制联合类型并验证显式默认值。
 * @param types - 按形参顺序排列的类型描述符；空数组表示无参签名。
 * @returns 包含参数数量、缓存条件和显示名称的签名。
 */
export declare function buildSignature(types: readonly ParamSpec[]): Signature;
/**
 * 逐项比较两个规范化签名，忽略默认值本身。
 * @param a - 左侧签名的规范化参数列表。
 * @param b - 右侧签名的规范化参数列表。
 * @returns 形参种类、可选性和类型均等价时为 true。
 */
export declare function paramsEquivalent(a: ParamInfo[], b: ParamInfo[]): boolean;
