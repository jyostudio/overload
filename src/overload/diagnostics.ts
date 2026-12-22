/**
 * 根据已有匹配记录构造中文错误，不重新调用用户转换器。
 */

import type { Signature } from "./parameters.js";
import type { Candidate } from "./resolution.js";
import { ARRAY_ELEMENT } from "../types/descriptors.js";
import type { ArrayOfDescriptor, TypeDescriptor } from "../types/descriptors.js";
import { typeName, valueTypeName, collectExtraInfo } from "../types/type-system.js";

/** 参数匹配失败的位置与预期类型，用于生成诊断。 */
export interface Failure {
  /** 实参在原调用中的位置，从零开始。 */
  index: number;
  /** 该位置声明的目标类型。 */
  expected: TypeDescriptor;
}

/**
 * 判断两个预期类型是否相同，用于合并同一参数位置上的重复失败记录。
 * 联合类型与内部数组描述符按结构递归比较，类与匹配器按引用比较。
 * @param a - 左侧预期类型描述符。
 * @param b - 右侧预期类型描述符。
 * @returns 两个描述符表示相同的预期类型时为 true。
 */
function sameExpectation(a: TypeDescriptor, b: TypeDescriptor): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!sameExpectation(a[i], b[i])) return false;
    }
    return true;
  }
  if (
    a &&
    b &&
    typeof a === "object" &&
    typeof b === "object" &&
    ARRAY_ELEMENT in a &&
    ARRAY_ELEMENT in b
  ) {
    return sameExpectation(
      (a as ArrayOfDescriptor)[ARRAY_ELEMENT],
      (b as ArrayOfDescriptor)[ARRAY_ELEMENT],
    );
  }
  return false;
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
  // 多个签名可能在同一参数位置声明相同的目标类型，只保留首次失败记录。
  const unique: Failure[] = [];
  for (const failure of failures) {
    if (
      !unique.some(
        (seen) => seen.index === failure.index && sameExpectation(seen.expected, failure.expected),
      )
    )
      unique.push(failure);
  }
  const lines = unique.map(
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
