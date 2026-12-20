/**
 * 处理候选适用性、逐参数比较、平局规则及歧义判定。
 */
import { type Attempts } from "./conversion.js";
import type { Failure } from "./diagnostics.js";
import type { TypeDescriptor } from "../types/descriptors.js";
import type { Signature } from "./parameters.js";
/** 一次调用中适用的签名、转换计划及比较依据。 */
export interface Candidate {
    /** 候选胜出后才需要执行的转换步骤。 */
    pending: {
        /** 实参在原调用中的位置，从零开始。 */
        index: number;
        /** 该位置声明的目标类型。 */
        expected: TypeDescriptor;
        /** 执行挂起的实参转换。 */
        execute: () => unknown;
    }[];
    /** 该候选在签名表和实现表中的共同索引。 */
    sigIndex: number;
    /** 补齐默认值、展开剩余参数并完成必要转换后的实现实参。 */
    finalArgs: unknown[];
    /** 与原始实参逐项对应的目标类型，用于比较候选。 */
    effectiveTypes: TypeDescriptor[];
    /** 各位置的转换等级：0 为精确，1 为内置，2 为用户转换。 */
    conversionKinds: number[];
    /** 本次匹配使用正规形式还是展开形式。 */
    form: "normal" | "expanded";
    /** 本次调用省略的可选参数数量。 */
    omittedOptional: number;
    /** 剩余参数接收的元素个数，用于比较展开形式。 */
    restElementCount: number;
    /** 本次用于剩余参数比较的元素类型。 */
    restElementType: TypeDescriptor | null;
}
/**
 * 检查参数数量、默认值及剩余参数的传入形式，记录每个位置的匹配或待执行转换。
 * @param sig - 正在检查的规范化签名。
 * @param sigIndex - 该签名在注册表中的索引，从零开始。
 * @param args - 按照调用顺序传入的实际参数。
 * @param failures - 本次匹配累计的失败位置和预期类型。
 * @param attempts - 本次调用中按参数位置和目标类型复用的转换结果。
 * @param probeOnly - 为 true 时只检查直接适用性，不递归计划用户转换。
 * @returns 适用的候选；不适用时返回 null，并追加失败记录。
 */
export declare function applySignature(sig: Signature, sigIndex: number, args: ArrayLike<unknown>, failures: Failure[], attempts: Attempts, probeOnly?: boolean): Candidate | null;
/**
 * 寻找能够胜过全部其他适用候选的唯一实现。
 * @param candidates - 本次调用的适用候选集合。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 最佳候选；没有候选或无法决出唯一胜者时返回 null。
 */
export declare function selectBestCandidate(candidates: readonly Candidate[], args: ArrayLike<unknown>): Candidate | null;
