/**
 * 管理签名注册、候选选择、实例生命周期和可撤销的构建期绑定。
 */

import { NO_CONVERSION, probes, type Attempts } from "./conversion.js";
import type { Failure } from "./diagnostics.js";
import { INNER_TYPE_FATHER, INNER_TYPE_FN, TYPE_CONVERT_STR, AOT_LINK } from "../constants.js";
import type { ParamSpec } from "../types/descriptors.js";
import type { OverloadFactory } from "../types/overload.js";
import { buildSignature, paramsEquivalent } from "./parameters.js";
import type { Signature } from "./parameters.js";
import { applySignature, selectBestCandidate } from "./resolution.js";
import type { Candidate } from "./resolution.js";
import { throwAmbiguityError, throwResolutionError } from "./diagnostics.js";
import { DispatchCache, invoke, type Handler } from "./memo.js";

/** 运行时可调用的构建器，编译入口与原构建器共享生命周期。 */
interface RuntimeOverload extends Function {
  /**
   * 按实参数量及类型选择实现，并保持调用时的接收者。
   * @param this - 调用方提供的接收者，原样传递给实现函数。
   * @param args - 提供给重载函数的实参。
   * @returns 胜出实现或兜底函数的返回值。
   */
  (this: unknown, ...args: any[]): any;

  /**
   * 注册一个重载签名。签名由形参描述符决定，与实现函数的返回类型无关。
   * @param types - 按形参顺序排列的类型描述符；空数组表示无参签名。
   * @param fn - 签名胜出时调用的实现函数。
   * @returns 同一个构建器，可继续链式注册。
   * @throws 签名无效、重复，或实例已编译、已销毁时抛出错误。
   */
  add(types: readonly ParamSpec[], fn: Handler): RuntimeOverload;

  /**
   * 设置兜底函数。仅在没有适用签名时调用，不处理歧义。
   * @param fn - 接收原始实参的兜底函数；每个重载实例只能设置一次。
   * @returns 包含兜底签名的当前构建器。
   * @throws 重复设置、传入非函数或实例不可修改时抛出错误。
   */
  any(fn: Handler): RuntimeOverload;

  /**
   * 按声明的描述符逐项查找原始实现，不执行重载决议、类型转换或默认值补齐。
   * @param types - 逐个传入注册时的描述符。例如 get(Number, String) 查找双参数实现。
   * @returns 未绑定接收者的原始函数，适合在循环外获取。
   * @throws 未注册该签名时抛出 RangeError；实例已销毁时抛出 TypeError。
   */
  get(...types: ParamSpec[]): Handler;

  /**
   * 锁定当前签名和兜底函数，选择适合该签名集合的运行时分派模板。
   * @returns 已编译的可调用函数。重复调用返回同一个入口。
   * @throws 实例已销毁时抛出 TypeError。
   */
  compile(): RuntimeOverload;

  /**
   * 复制签名与兜底函数，保留实现引用，但不共享缓存、锁定状态或生命周期。
   * @returns 可以继续注册签名的新构建器。
   * @throws 实例已销毁时抛出 TypeError。
   */
  clone(): RuntimeOverload;

  /** 释放当前实例持有的注册表、缓存和分派引用。原构建器与编译入口一起失效，副本不受影响。可重复调用。 */
  destroy(): void;
}

// 构建插件通过弱引用登记读取器，未启用插件的调用无需额外记账。

/**
 * 验证构建插件预测的分支是否仍然可用。
 * @param index - 签名在实现表中的分支编号。
 * @param args - 守卫的参数列表，前两项是接收者和调用时读取的函数。
 * @returns 有效实现；守卫未通过时返回 undefined。
 */
type ReadKernel = (index: number, args: IArguments) => Handler | undefined;

/**
 * 登记当前编译入口、分支读取器和可选快速表。
 * @param current - 当前已编译的重载函数。
 * @param read - 按分支编号和实参取得可用实现的读取器。
 * @param fast - 可撤销的基本类型实现表，销毁时清空。
 */
type Link = (current: RuntimeOverload, read: ReadKernel, fast?: readonly Handler[]) => void;

/**
 * 拒绝对已销毁重载的操作。
 * @throws 始终抛出 TypeError。
 */
function destroyed(): never {
  throw new TypeError("重载已销毁。");
}

/**
 * 建立具有独立注册表、缓存和生命周期的可调用构建器。
 * @param signatures - 独立的签名列表；创建空实例时默认为空数组。
 * @param fns - 与签名按索引对应的独立实现列表。
 * @param anyFn - 没有适用签名时调用的兜底函数。
 * @returns 尚未锁定的重载实例。
 */
function createOverload(signatures: Signature[] = [], fns: Handler[] = [], anyFn?: Handler): RuntimeOverload {
  let compiled: RuntimeOverload | undefined;
  let linkedHandlers: Handler[] | undefined;
  let cache: DispatchCache | undefined = new DispatchCache();
  for (const sig of signatures) cache.register(sig);
  let byArity: Map<number, number[]> | undefined;

  /**
   * 确认实例仍可使用。
   * @returns 当前分派缓存。
   * @throws 实例已销毁时抛出 TypeError。
   */
  function live(): DispatchCache {
    return cache ?? destroyed();
  }

  /**
   * 收集候选并选择唯一最佳实现。转换被拒绝时淘汰该候选，再对剩余签名决议。
   * @param self - 调用重载时的接收者。
   * @param args - 按照调用顺序传入的实际参数。
   * @returns 最佳实现或兜底函数的返回值。
   * @throws 无匹配且未设置兜底，或候选存在歧义时抛出错误。
   */
  function resolve(self: unknown, args: IArguments): unknown {
    live();
    const candidates: Candidate[] = [];
    const failures: Failure[] = [];
    const attempts: Attempts = new Map();
    const group = byArity?.get(args.length);
    const count = byArity ? (group?.length ?? 0) : signatures.length;
    for (let i = 0; i < count; i++) {
      const index = group ? group[i] : i;
      const c = applySignature(signatures[index], index, args, failures, attempts);
      if (c) candidates.push(c);
    }
    let winner: Candidate | null = null;
    while (candidates.length) {
      winner = selectBestCandidate(candidates, args);
      if (!winner) {
        // 普通转换器可能主动拒绝某个值；只在尚未确定胜者时尝试未完成的转换。

        const unresolved = candidates.find(
          /**
           * 寻找仍需试转换才能排除的候选。
           * @param c - 尚有待执行转换的候选。
           */
          (c) => c.pending.length,
        );
        if (!unresolved) throwAmbiguityError(signatures, candidates);
        if (!materialize(unresolved)) candidates.splice(candidates.indexOf(unresolved), 1);
        continue;
      }
      if (materialize(winner)) break;
      candidates.splice(candidates.indexOf(winner), 1);
      winner = null;
    }

    /**
     * 执行候选尚未完成的转换，记录拒绝原因并保存成功转换的值。
     * @param c - 需要兑现转换计划的候选。
     * @returns 所有转换均成功时为 true。
     */
    function materialize(c: Candidate): boolean {
      for (const step of c.pending) {
        const converted = step.execute();
        if (converted === NO_CONVERSION) {
          failures.push(step);
          return false;
        }
        c.finalArgs[step.index] = converted;
      }
      c.pending.length = 0;
      return true;
    }
    if (!winner) {
      if (anyFn) return invoke(anyFn, self, args);
      throwResolutionError(signatures, args, failures);
    }
    const active = live();
    const fn = fns[winner.sigIndex];
    const sig = signatures[winner.sigIndex];
    // 只缓存不改写实参的调用。需要默认值时只保存补值规则，不保留首次调用的实参。

    if (winner.conversionKinds.includes(2)) return Reflect.apply(fn, self, winner.finalArgs);
    if (!winner.omittedOptional) {
      if (!sig.restTyped || winner.form === "expanded") active.remember(args, fn);
    } else if (sig.cacheable) {
      const defaults = sig.params.slice(args.length, sig.fixedCount).map(
        /**
         * 读取省略的尾部形参默认值。
         * @param p - 本次调用省略的形参。
         */
        (p) => p.defaultValue,
      );
      active.remember(
        args,
        /**
         * 仅补入缺少的尾部默认值，不复用上次实参。
         * @param this - 调用方提供的接收者，原样传递给实现函数。
         * @param values - 调用方实际提供的参数，不含尾部默认值。
         */
        function (this: unknown, ...values: unknown[]) {
          return Reflect.apply(fn, this, values.concat(defaults));
        },
      );
    }
    return Reflect.apply(fn, self, winner.finalArgs);
  }

  /**
   * 先检查分派缓存，未命中时使用完整决议流程。
   * @param this - 调用方提供的接收者，原样传递给实现函数。
   * @returns 实际执行结果。
   */
  function overloaded(this: unknown): unknown {
    const fn = live().lookup(arguments);
    return fn ? invoke(fn, this, arguments) : resolve(this, arguments);
  }

  /**
   * 检查当前重载能否继续注册。
   * @throws 已编译或已销毁时抛出 TypeError。
   */
  function mutable(): void {
    live();
    if (compiled) throw new TypeError("重载已编译，不能继续注册签名或兜底函数。");
  }

  const builder = overloaded as RuntimeOverload;

  /**
   * 只根据输入签名探测转换器能否接受一个实参，不执行转换实现。
   * @param value - 本次调用中待匹配的实参。
   * @returns 存在可用签名或兜底函数时为 true。
   */
  function accepts(value: unknown): boolean {
    live();
    return (
      !!anyFn ||
      signatures.some(
        /**
         * 检查是否存在能直接接收该值的签名。
         * @param sig - 正在检查的规范化签名。
         * @param i - 当前元素的索引，从零开始。
         */
        (sig, i) => !!applySignature(sig, i, [value], [], new Map(), true),
      )
    );
  }
  probes.set(builder, accepts);

  /**
   * 注册一个重载签名。签名由形参描述符决定，与实现函数的返回类型无关。
   * @param types - 导出分支的形参类型名称列表。
   * @param fn - 签名胜出时调用的实现函数。
   * @returns 同一个构建器，可继续链式注册。
   * @throws 签名无效、重复，或实例已编译、已销毁时抛出错误。
   */
  builder.add = (types, fn) => {
    mutable();
    if (!Array.isArray(types)) throw new TypeError("参数类型列表 types 必须是数组。");
    if (typeof fn !== "function") throw new TypeError("实现参数 fn 必须是函数。");
    const sig = buildSignature(types);
    if (
      signatures.some(
        /**
         * 检查规范化签名是否已注册。
         * @param existing - 注册表中已有的签名。
         */
        (existing) => paramsEquivalent(existing.params, sig.params),
      )
    ) {
      throw new Error("已存在此签名的重载。");
    }
    live().register(sig);
    signatures.push(sig);
    fns.push(fn);
    return builder;
  };

  /**
   * 设置兜底函数。仅在没有适用签名时调用，不处理歧义。
   * @param fn - 接收原始实参的兜底函数；每个重载实例只能设置一次。
   * @returns 包含兜底签名的当前构建器。
   * @throws 重复设置、传入非函数或实例不可修改时抛出错误。
   */
  builder.any = (fn) => {
    mutable();
    if (anyFn) throw new Error("兜底方法 any 函数已存在。");
    if (typeof fn !== "function") throw new TypeError("实现参数 fn 必须是函数。");
    anyFn = fn;
    return builder;
  };

  /**
   * 按声明的描述符逐项查找原始实现，不执行重载决议、类型转换或默认值补齐。
   * @param types - 逐个传入注册时的描述符。例如 get(Number, String) 查找双参数实现。
   * @returns 未绑定接收者的原始函数，适合在循环外获取。
   * @throws 未注册该签名时抛出 RangeError；实例已销毁时抛出 TypeError。
   */
  builder.get = (...types) => {
    live();
    const sig = buildSignature(types);
    const index = signatures.findIndex(
      /**
       * 比较请求的签名和已注册签名。
       * @param item - 正在与请求比对的签名。
       */
      (item) => paramsEquivalent(item.params, sig.params),
    );
    if (index === -1) throw new RangeError(`未注册签名 (${sig.display})。`);
    return fns[index];
  };

  /**
   * 复制签名与兜底函数，保留实现引用，但不共享缓存、锁定状态或生命周期。
   * @returns 可以继续注册签名的新构建器。
   * @throws 实例已销毁时抛出 TypeError。
   */
  builder.clone = () => {
    live();
    // 注册后不再修改签名快照，克隆时仅复制列表，缓存和生命周期相互独立。

    return createOverload(signatures.slice(), fns.slice(), anyFn);
  };

  /** 释放当前实例持有的注册表、缓存和分派引用。原构建器与编译入口一起失效，副本不受影响。可重复调用。 */
  builder.destroy = () => {
    if (!cache) return;
    cache.dispose();
    cache = undefined;
    compiled = undefined;
    byArity = undefined;
    anyFn = undefined;
    signatures.length = 0;
    fns.length = 0;
    if (linkedHandlers) linkedHandlers.length = 0;
    linkedHandlers = undefined;
  };
  // 仅在插件要求绑定时预计算守卫依赖的位置。读取器不直接捕获构造器，销毁时可释放原始签名。

  /**
   * 预计算同参数数量下需要监测的构造器位置，避免守卫长期持有失效实现。
   * @returns 供构建插件读取有效实现的函数。
   */
  function makeReader(): ReadKernel {
    const watches = signatures.map(
      /**
       * 预计算当前分支需要监测的类型位置。
       * @param sig - 正在检查的规范化签名。
       */
      (sig) => {
        const group = byArity?.get(sig.fixedCount);
        if (!group || !sig.cacheable) return;
        const seen = new Set<unknown>();
        const refs: [number, number][] = [];
        for (const id of group) {
          const other = signatures[id];
          if (!other.cacheable || other.hasRest || other.requiredCount !== sig.fixedCount) return;
          for (let j = 0; j < other.fixedCount; j++) {
            const type = other.params[j].type;
            if (typeof type !== "function") return;
            if (seen.has(type)) continue;
            seen.add(type);
            if (
              type !== Number &&
              type !== String &&
              type !== Boolean &&
              type !== BigInt &&
              type !== Symbol
            ) {
              if (group.length > 1) return;
              refs.push([id, j]);
            }
          }
        }
        return refs;
      },
    );
    return /** 检查当前分支的实参、构造器钩子和生命周期。 @param index - 构建插件预测的分支编号。 @param args - 守卫实际收到的接收者、当前方法和原始调用参数。 @returns 有效的原始实现；检查未通过时返回 undefined。 */ (
      index,
      args,
    ) => {
      const sig = signatures[index];
      const refs = watches[index];
      if (!compiled || !sig || !refs || sig.fixedCount !== args.length - 2) return;
      for (let k = 0; k < refs.length; k++) {
        const [id, pos] = refs[k];
        const ctor = signatures[id].params[pos].type as Function;
        if (
          TYPE_CONVERT_STR in ctor ||
          INNER_TYPE_FN in ctor ||
          INNER_TYPE_FATHER in ctor ||
          ctor[Symbol.hasInstance] !== Function.prototype[Symbol.hasInstance]
        )
          return;
      }
      for (let i = 0; i < sig.fixedCount; i++) {
        const value = args[i + 2];
        const ctor = sig.params[i].type;
        if (
          ctor === Number
            ? typeof value !== "number"
            : ctor === String
              ? typeof value !== "string"
              : ctor === Boolean
                ? typeof value !== "boolean"
                : ctor === BigInt
                  ? typeof value !== "bigint"
                  : ctor === Symbol
                    ? typeof value !== "symbol"
                    : typeof ctor !== "function" ||
                      value === null ||
                      typeof value !== "object" ||
                      Object.getPrototypeOf(value) !== ctor.prototype
        )
          return;
      }
      return fns[index];
    };
  }

  /**
   * 锁定当前签名和兜底函数，选择适合该签名集合的运行时分派模板。
   * @param protocol - 构建插件内部的绑定协议版本，普通调用省略。
   * @param link - 用于登记可撤销实现读取器的内部回调。
   * @returns 已编译的可调用函数。重复调用返回同一个入口。
   * @throws 实例已销毁时抛出 TypeError。
   */
  builder.compile = (protocol?: unknown, link?: Link) => {
    const active = live();
    if (compiled) return compiled;
    // 只有所有分支的参数数量都固定时，才能按实参数量预先分组。
    if (
      signatures.every(
        /**
         * 判断所有签名是否都能按固定参数数量分组。
         * @param s - 待检查的语句节点。
         */
        (s) => !s.hasRest && s.fixedCount === s.requiredCount,
      )
    ) {
      byArity = new Map();
      signatures.forEach(
        /**
         * 将分支索引加入同参数数量的分组。
         * @param sig - 正在检查的规范化签名。
         * @param i - 该分支在注册表中的索引。
         */
        (sig, i) => {
          const group = byArity!.get(sig.fixedCount);
          if (group) group.push(i);
          else byArity!.set(sig.fixedCount, [i]);
        },
      );
    }
    const specialized = active.specialize(signatures, fns, resolve);
    compiled = specialized ? Object.assign(specialized, builder) : builder;
    probes.set(compiled, accepts);
    Object.freeze(builder);
    Object.freeze(compiled);
    if (protocol === AOT_LINK && typeof link === "function") {
      const fixedPrimitives =
        !!byArity &&
        signatures.every(
          /**
           * 检查一个签名能否使用可撤销的基本类型分派表。
           * @param sig - 正在检查的规范化签名。
           */
          (sig) =>
            sig.cacheable &&
            sig.params.every(
              /**
               * 确认形参属于可以直接比较的基本类型。
               * @param p - 正在检查的形参。
               */
              (p) =>
                p.type === Number ||
                p.type === String ||
                p.type === Boolean ||
                p.type === BigInt ||
                p.type === Symbol,
            ),
        );
      if (fixedPrimitives) linkedHandlers = fns.slice();
      link(compiled, makeReader(), linkedHandlers);
    }
    return compiled;
  };
  return builder;
}

/**
 * 创建空重载，或创建重载并注册第一个实现。
 * @param this - 调用方提供的接收者，原样传递给实现函数。
 * @param args - 不传参数，或依次传入描述符数组和实现函数。
 * @returns 可调用的重载构建器。
 * @throws 参数数量不是零或二时抛出 TypeError。
 */
function overloadFactory(this: unknown, ...args: unknown[]): unknown {
  if (args.length === 0) {
    return createOverload();
  }
  if (args.length === 2) {
    const result = createOverload();
    result.add(
      args[0] as readonly ParamSpec[],
      args[1] as /** 调用用户指定的首个实现。 @param a - 首个实现收到的实参列表。 */ (...a: any[]) => any,
    );
    return result;
  }
  throw new TypeError("创建重载时请留空，或同时传入参数类型列表和实现函数（types, fn）。");
}

/** 创建可按参数数量与类型分派的重载函数。可以直接传入首个签名，也可以从空构建器开始。 */
const overload = overloadFactory as unknown as OverloadFactory;

export default overload;
