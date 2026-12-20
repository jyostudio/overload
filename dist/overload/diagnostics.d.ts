/**
 * 根据已有匹配记录构造中文错误，不重新调用用户转换器。
 */
import type { Signature } from "./parameters.js";
import type { Candidate } from "./resolution.js";
import type { TypeDescriptor } from "../types/descriptors.js";
/** 参数匹配失败的位置与预期类型，用于生成诊断。 */
export interface Failure {
    /** 实参在原调用中的位置，从零开始。 */
    index: number;
    /** 该位置声明的目标类型。 */
    expected: TypeDescriptor;
}
/**
 * 根据本次匹配的失败记录生成中文诊断，不再次执行用户转换器。
 * @param signatures - 按注册顺序排列的规范化签名。
 * @param args - 按照调用顺序传入的实际参数。
 * @param failures - 本次匹配累计的失败位置和预期类型。
 * @throws 参数数量或类型不匹配时抛出 Error。
 */
export declare function throwResolutionError(signatures: readonly Signature[], args: ArrayLike<unknown>, failures: Failure[]): never;
/**
 * 列出无法选出唯一最佳实现的候选签名。
 * @param signatures - 按注册顺序排列的规范化签名。
 * @param candidates - 本次调用的适用候选集合。
 * @throws 始终抛出包含候选列表的 Error。
 */
export declare function throwAmbiguityError(signatures: readonly Signature[], candidates: readonly Candidate[]): never;
