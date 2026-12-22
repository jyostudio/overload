/**
 * 处理候选适用性、逐参数比较、平局规则及歧义判定。
 */

import { builtin, plan, type Attempts } from "./conversion.js";
import type { Failure } from "./diagnostics.js";
import { ANY_STR } from "../constants.js";
import { arrayOf } from "../types/descriptors.js";
import type { TypeDescriptor } from "../types/descriptors.js";
import { descriptorSubtype, typeMoreSpecific } from "../types/type-system.js";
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

/* -------------------------------------------------------------------------- */
/*                             适用性（applicability）                         */
/* -------------------------------------------------------------------------- */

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
export function applySignature(
  sig: Signature,
  sigIndex: number,
  args: ArrayLike<unknown>,
  failures: Failure[],
  attempts: Attempts,
  probeOnly = false,
): Candidate | null {
  const n = args.length;
  if (n < sig.requiredCount || (!sig.hasRest && n > sig.fixedCount)) return null;
  const candidate: Candidate = {
    /** 该候选在签名表和实现表中的共同索引。 */
    sigIndex,
    /** 补齐默认值、展开剩余参数并完成必要转换后的实现实参。 */
    finalArgs: [],
    /** 候选胜出后才需要执行的转换步骤。 */
    pending: [],
    /** 与原始实参逐项对应的目标类型，用于比较候选。 */
    effectiveTypes: [],
    /** 各位置的转换等级：0 为精确，1 为内置，2 为用户转换。 */
    conversionKinds: [],

    /** 本次匹配使用正规形式还是展开形式。 */
    form: sig.hasRest ? "expanded" : "normal",
    /** 本次调用省略的可选参数数量。 */
    omittedOptional: Math.max(0, sig.fixedCount - n),

    /** 剩余参数接收的元素个数，用于比较展开形式。 */
    restElementCount: Math.max(0, n - sig.fixedCount),
    /** 本次用于剩余参数比较的元素类型。 */
    restElementType: sig.restLegacy ? ANY_STR : sig.restElement,
  };
  const before = failures.length;

  /**
   * 匹配实参并保存其转换计划，失败时记录位置和目标类型。
   * @param index - 从零开始的实参位置。
   * @param expected - 当前位置要求的目标类型。
   */
  const accept = (index: number, expected: TypeDescriptor) => {
    const result = plan(args[index], expected, index, attempts, probeOnly);
    if (!result) {
      failures.push({
        /** 实参在原调用中的位置，从零开始。 */
        index,
        /** 该位置声明的目标类型。 */
        expected,
      });
      return;
    }
    candidate.finalArgs[index] = result.value;
    candidate.effectiveTypes.push(expected);
    candidate.conversionKinds.push(result.kind);
    if (result.execute)
      candidate.pending.push({
        /** 实参在原调用中的位置，从零开始。 */
        index,
        /** 该位置声明的目标类型。 */
        expected,
        /** 需要用户转换时才执行的操作；拒绝时返回 NO_CONVERSION。 */
        execute: result.execute,
      });
  };
  for (let i = 0; i < sig.fixedCount; i++) {
    if (i < n) accept(i, sig.params[i].type);
    else candidate.finalArgs.push(sig.params[i].defaultValue);
  }
  if (failures.length !== before) return null;
  const array = args[sig.fixedCount];
  if (sig.restTyped && n === sig.fixedCount + 1 && Array.isArray(array)) {
    const values: unknown[] = [];
    let exact = true;
    for (let i = 0; i < array.length; i++) {
      const item = builtin(array[i], sig.restElement);
      if (!item) break;
      values.push(item.value);
      if (item.kind !== 0) exact = false;
    }
    if (values.length === array.length) {
      candidate.form = "normal";
      candidate.finalArgs = candidate.finalArgs.concat(values);
      candidate.effectiveTypes.push(arrayOf(sig.restElement));
      candidate.conversionKinds.push(exact ? 0 : 1);
      candidate.restElementCount = values.length;
      return candidate;
    }
  }
  for (let i = sig.fixedCount; i < n; i++) {
    if (!sig.restLegacy) accept(i, sig.restElement);
    else {
      candidate.finalArgs.push(args[i]);
      candidate.effectiveTypes.push(ANY_STR);
      candidate.conversionKinds.push(1);
    }
  }
  return failures.length === before ? candidate : null;
}

/**
 * 比较同一实参到两个目标类型的转换，通配符让位于具体类型。
 * @param typeA - 左侧候选的目标类型。
 * @param typeB - 右侧候选的目标类型。
 * @param kindA - 左侧候选的转换等级。
 * @param kindB - 右侧候选的转换等级。
 * @returns 左侧更好返回 1，右侧更好返回 -1，无法区分返回 0。
 */
function compareConversions(
  typeA: TypeDescriptor,
  typeB: TypeDescriptor,
  kindA: number,
  kindB: number,
): number {
  if (typeA === typeB) return 0;
  if (typeA === ANY_STR) return -1;
  if (typeB === ANY_STR) return 1;

  const exactA = kindA === 0;
  const exactB = kindB === 0;
  if (exactA && !exactB) return 1;
  if (exactB && !exactA) return -1;

  const aIsSubtypeOfB = descriptorSubtype(typeA, typeB);
  const bIsSubtypeOfA = descriptorSubtype(typeB, typeA);
  if (aIsSubtypeOfB && !bIsSubtypeOfA) return 1;
  if (bIsSubtypeOfA && !aIsSubtypeOfB) return -1;

  // 常见目标类型无法区分时：精确 > 内置隐式转换 > 用户定义转换
  if (kindA !== kindB) return kindA < kindB ? 1 : -1;

  return 0;
}

/**
 * 逐项比较参数类型的具体程度，不使用继承距离累加分数。
 * @param a - 左侧候选的有效参数类型。
 * @param b - 右侧候选的有效参数类型。
 * @returns 左侧更具体返回 1，右侧更具体返回 -1，否则返回 0。
 */
function compareSpecificity(a: Candidate, b: Candidate): number {
  const length = Math.min(a.effectiveTypes.length, b.effectiveTypes.length);
  let aHasLessSpecific = false;
  let bHasLessSpecific = false;
  let aHasMoreSpecific = false;
  let bHasMoreSpecific = false;

  for (let i = 0; i < length; i++) {
    const typeA = a.effectiveTypes[i];
    const typeB = b.effectiveTypes[i];

    if (typeMoreSpecific(typeA, typeB)) {
      aHasMoreSpecific = true;
      bHasLessSpecific = true;
    } else if (typeMoreSpecific(typeB, typeA)) {
      bHasMoreSpecific = true;
      aHasLessSpecific = true;
    }
  }

  // 零个剩余实参时，展开形候选的 effectiveTypes 里没有剩余元素位置；
  // 仍需比较双方声明的剩余参数元素类型，避免 Number 与 Object 被误判为平局。
  if (
    a.restElementCount === 0 &&
    b.restElementCount === 0 &&
    a.restElementType &&
    b.restElementType
  ) {
    if (typeMoreSpecific(a.restElementType, b.restElementType)) return 1;
    if (typeMoreSpecific(b.restElementType, a.restElementType)) return -1;
  }

  const aMoreSpecificOverall = !aHasLessSpecific && aHasMoreSpecific;
  const bMoreSpecificOverall = !bHasLessSpecific && bHasMoreSpecific;

  if (aMoreSpecificOverall) return 1;
  if (bMoreSpecificOverall) return -1;
  return 0;
}

/**
 * 比较所有实参的转换；双方互有胜负时不使用注册顺序打破平局。
 * @param a - 左侧候选及其转换记录。
 * @param b - 右侧候选及其转换记录。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 左侧胜出返回 1，右侧胜出返回 -1，否则返回 0。
 */
function compareCandidates(a: Candidate, b: Candidate, args: ArrayLike<unknown>): number {
  const n = args.length;
  let aBetterSomewhere = false;
  let bBetterSomewhere = false;

  // 1. 逐实参比较转换
  for (let i = 0; i < n; i++) {
    const comparison = compareConversions(
      a.effectiveTypes[i],
      b.effectiveTypes[i],
      a.conversionKinds[i],
      b.conversionKinds[i],
    );

    if (comparison > 0) aBetterSomewhere = true;
    else if (comparison < 0) bBetterSomewhere = true;

    if (aBetterSomewhere && bBetterSomewhere) return 0;
  }

  if (aBetterSomewhere && !bBetterSomewhere) return 1;
  if (bBetterSomewhere && !aBetterSomewhere) return -1;

  // 2. 平局规则（依次）：
  // 2.1 正规形优于展开形（params 展开）
  if (a.form !== b.form) {
    return a.form === "normal" ? 1 : -1;
  }

  // 2.2 两者都只能以展开形适用：rest 吸收元素更少者更好
  if (a.form === "expanded" && b.form === "expanded" && a.restElementCount !== b.restElementCount) {
    return a.restElementCount < b.restElementCount ? 1 : -1;
  }

  // 2.3 参数类型更具体者更好
  const specificity = compareSpecificity(a, b);
  if (specificity !== 0) return specificity;

  // 2.4 不需要用默认值补全省略的可选参数者更好
  if (a.omittedOptional === 0 && b.omittedOptional > 0) return 1;
  if (b.omittedOptional === 0 && a.omittedOptional > 0) return -1;

  return 0;
}

/**
 * 寻找能够胜过全部其他适用候选的唯一实现。
 * @param candidates - 本次调用的适用候选集合。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 最佳候选；没有候选或无法决出唯一胜者时返回 null。
 */
export function selectBestCandidate(
  candidates: readonly Candidate[],
  args: ArrayLike<unknown>,
): Candidate | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  for (let i = 0; i < candidates.length; i++) {
    let betterThanAll = true;
    for (let j = 0; j < candidates.length; j++) {
      if (i === j) continue;
      if (compareCandidates(candidates[i], candidates[j], args) <= 0) {
        betterThanAll = false;
        break;
      }
    }
    if (betterThanAll) return candidates[i];
  }

  return null;
}
