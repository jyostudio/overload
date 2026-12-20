/**
 * 根据已有匹配记录构造中文错误，不重新调用用户转换器。
 */

import type { Signature } from "./parameters.js";
import type { Candidate } from "./resolution.js";
import type { TypeDescriptor } from "../types/descriptors.js";
import { typeName, valueTypeName, collectExtraInfo } from "../types/type-system.js";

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
export function throwResolutionError(
  signatures: readonly Signature[],
  args: ArrayLike<unknown>,
  failures: Failure[],
): never {
  if (
    !signatures.some(
      /**
       * 检查形参数量范围是否覆盖本次调用。
       * @param s - 待检查的语句节点。
       */
      (s) => args.length >= s.requiredCount && (s.hasRest || args.length <= s.fixedCount),
    )
  ) {
    throw new Error(`方法 (匿名) 不存在 ${args.length} 个参数的重载。`);
  }
  const lines = failures.map(
    /**
     * 将一条失败记录格式化为中文诊断。
     * @param input - 本次失败的实参位置及预期描述符。
     */
    ({ index, expected }) => {
      const value = args[index];
      const extra = collectExtraInfo(expected, value);
      return (
        `参数${index + 1}：预期 ${typeName(expected)} 但得到 ${valueTypeName(value)}。` +
        (extra ? `\n附加信息：\n${extra}` : "")
      );
    },
  );
  throw new Error(`方法 (匿名) 调用错误\n${lines.join("\n") || "没有与参数匹配的重载。"}`);
}

/**
 * 列出无法选出唯一最佳实现的候选签名。
 * @param signatures - 按注册顺序排列的规范化签名。
 * @param candidates - 本次调用的适用候选集合。
 * @throws 始终抛出包含候选列表的 Error。
 */
export function throwAmbiguityError(
  signatures: readonly Signature[],
  candidates: readonly Candidate[],
): never {
  const list = candidates
    .map(
      /**
       * 按候选顺序列出存在歧义的签名。
       * @param c - 参与歧义比较的候选。
       * @param i - 当前元素的索引，从零开始。
       */
      (c, i) => `候选 ${i + 1}：(${signatures[c.sigIndex].display})`,
    )
    .join("\n");
  throw new Error(`方法 (匿名) 的调用存在歧义，无法确定最佳重载：\n${list}`);
}
