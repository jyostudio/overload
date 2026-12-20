/**
 * 管理精确形状缓存和固定参数分派模板。
 */

import { INNER_TYPE_FATHER, INNER_TYPE_FN, TYPE_CONVERT_STR } from "../constants.js";
import type { TypeDescriptor } from "../types/descriptors.js";
import { kindOf } from "../types/descriptors.js";
import type { Signature } from "./parameters.js";

/**
 * 在指定接收者上执行分支。
 * @param this - 调用方提供的接收者，原样传递给实现函数。
 * @param args - 传给实现或兜底函数的实参。
 */
export type Handler = (this: any, ...args: any[]) => any;

/**
 * 执行完整重载决议。
 * @param self - 调用重载时的接收者。
 * @param args - 按照调用顺序传入的实际参数。
 */
export type Resolve = (self: unknown, args: IArguments) => unknown;

// 只记录类型或原型，不保留实参。数组内容可能改变其他候选的适用性，函数也不能共用一个标记。

/** 可复用的实参标记。仅保存类型名、原型或空原型标记。 */
type Shape = string | object | symbol;

/** 为没有原型的对象保留的专用标记，与 null 实参区分。 */
const bare = Symbol("null prototype");

/**
 * 提取可用于缓存比较的类型或原型，不保留实参对象。
 * @param value - 本次调用中待匹配的实参。
 * @returns 缓存标记；数组、函数及盒装值等不可复用时返回 null。
 */
function shape(value: unknown): Shape | null {
  if (value === null) return "null";
  const t = typeof value;
  if (t === "function") return null;
  if (t !== "object") return t;
  if (
    Array.isArray(value) ||
    value instanceof Number ||
    value instanceof String ||
    value instanceof Boolean ||
    value instanceof BigInt ||
    value instanceof Symbol
  )
    return null;
  return Object.getPrototypeOf(value) ?? bare;
}

/**
 * 比较当前实参与已记录的类型或原型标记。
 * @param value - 本次调用中待匹配的实参。
 * @param expected - 预期的参数类型标记。
 * @returns 可以沿用已缓存决议时为 true。
 */
function matches(value: unknown, expected: Shape): boolean {
  if (typeof expected === "string") return value === null ? expected === "null" : typeof value === expected;
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) ?? bare) === expected
  );
}

/** 将参数形状关联到一个已决议的实现。 */
type Entry = {
  /** 按参数位置记录的类型标记或原型引用。 */
  types: Shape[];
  /** 当前形状命中时调用的处理函数。 */
  fn: Handler;
};

/**
 * 对零至四个参数展开类型检查，避免在常用路径分配参数数组。
 * @param types - 按位置保存的精确类型或原型标记。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 参数数量和所有标记都一致时为 true。
 */
function hit(types: Shape[], args: IArguments): boolean {
  if (types.length !== args.length) return false;
  switch (args.length) {
    case 0:
      return true;
    case 1:
      return matches(args[0], types[0]);
    case 2:
      return matches(args[0], types[0]) && matches(args[1], types[1]);
    case 3:
      return matches(args[0], types[0]) && matches(args[1], types[1]) && matches(args[2], types[2]);
    case 4:
      return (
        matches(args[0], types[0]) &&
        matches(args[1], types[1]) &&
        matches(args[2], types[2]) &&
        matches(args[3], types[3])
      );
    default:
      return false;
  }
}

/**
 * 按实参数量选择固定调用形式，保留原始接收者。
 * @param fn - 已选中的实现或兜底函数。
 * @param self - 调用重载时的接收者。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 目标函数的返回值。
 */
export function invoke(fn: Handler, self: unknown, args: IArguments): unknown {
  switch (args.length) {
    case 0:
      return fn.call(self);
    case 1:
      return fn.call(self, args[0]);
    case 2:
      return fn.call(self, args[0], args[1]);
    case 3:
      return fn.call(self, args[0], args[1], args[2]);
    case 4:
      return fn.call(self, args[0], args[1], args[2], args[3]);
    default:
      return Reflect.apply(fn, self, args);
  }
}

// 较长或形状较多的原始值调用使用有界二级缓存。对象必须按原型区分。

/**
 * 按位置编码最多十六个原始值的类型，每个位置占三位。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 无冲突的数值键；不支持该参数列表时返回 null。
 */
function primitiveKey(args: IArguments): number | null {
  if (args.length > 16) return null;
  let key = 1;
  for (let i = 0; i < args.length; i++) {
    const value = args[i];
    key *= 8;
    if (value === null) continue;
    switch (typeof value) {
      case "number":
        key += 1;
        break;
      case "string":
        key += 2;
        break;
      case "boolean":
        key += 3;
        break;
      case "undefined":
        key += 4;
        break;
      case "bigint":
        key += 5;
        break;
      case "symbol":
        key += 6;
        break;
      default:
        return null;
    }
  }
  return key;
}

// 只预填固定、精确且不重叠的形状；可选参数、联合类型和匹配器等需要先经过决议。

/**
 * 提取可在首次调用前确定的精确参数标记。
 * @param type - 可能包含自定义构造器的类型描述符。
 * @returns 精确标记；需要按值判断时返回 null。
 */
function exactShape(type: TypeDescriptor): Shape | null {
  const kind = kindOf(type);
  switch (kind) {
    case "number":
    case "string":
    case "boolean":
    case "symbol":
    case "bigint":
    case "null":
    case "undefined":
      return kind;
    case "class":
      return (type as Function).prototype ?? null;
    default:
      return null;
  }
}

/** 每个重载实例独享的分派缓存。签名改变时清空，销毁后不再复用。 */
export class DispatchCache {
  /** 最近命中的参数形状及处理函数。 */
  private first?: Entry;

  /** 其余可复用形状，最多保留三项。 */
  private readonly others: Entry[] = [];

  /** 原始值参数的二级缓存，最多保留八个键。 */
  private readonly fallback = new Map<number, Handler>();

  /** 需要监测类型钩子变化的构造器列表。 */
  private readonly watched: Function[] = [];

  /** 注册时记录的原型，与构造器按索引对应。 */
  private readonly prototypes: unknown[] = [];

  /** 当前实例是否仍能安全使用形状缓存。 */
  private enabled = true;

  /** 销毁时清空专用模板捕获的函数和原型引用。 */
  private release?: /** 销毁时释放专用模板引用。 */ () => void;

  /** 清除全部缓存和原型引用，并通知分派模板释放闭包持有的实现。 */
  dispose(): void {
    this.enabled = false;
    this.first = undefined;
    this.others.length = this.watched.length = this.prototypes.length = 0;
    this.fallback.clear();
    this.release?.();
    this.release = undefined;
  }

  /**
   * 递归登记需要监测的构造器，避免重复保存同一原型。
   * @param type - 可能包含自定义构造器的类型描述符。
   */
  private watch(type: TypeDescriptor): void {
    if (Array.isArray(type)) {
      for (const member of type) this.watch(member);
    } else if (typeof type === "function" && !this.watched.includes(type)) {
      this.watched.push(type);
      this.prototypes.push(type.prototype);
    }
  }

  /**
   * 登记新增签名的构造器并使已有缓存失效。
   * @param sig - 新增的签名；注册后丢弃旧命中记录。
   */
  register(sig: Signature): void {
    this.first = undefined;
    this.others.length = 0;
    this.fallback.clear();
    this.enabled &&= sig.cacheable;
    if (this.enabled) for (const p of sig.params) this.watch(p.type);
  }

  // 即使原先落选的类型也可能新增钩子，命中缓存前必须检查。

  /**
   * 检查注册后的类型钩子、原型或集合标记是否发生变化。
   * @returns 仍可按实参形状复用决议时为 true。
   */
  stable(): boolean {
    if (!this.enabled) return false;
    for (let i = 0; i < this.watched.length; i++) {
      const ctor = this.watched[i] as Function & Record<string, unknown>;
      if (
        INNER_TYPE_FATHER in ctor ||
        typeof ctor[TYPE_CONVERT_STR] === "function" ||
        ctor[INNER_TYPE_FN] ||
        ctor[Symbol.hasInstance] !== Function.prototype[Symbol.hasInstance] ||
        ctor.prototype !== this.prototypes[i]
      ) {
        this.enabled = false;
        return false;
      }
    }
    return true;
  }

  /**
   * 先查最近命中的参数形状，再查其他形状和原始值缓存。
   * @param args - 按照调用顺序传入的实际参数。
   * @returns 可直接调用的处理函数；未命中时返回 undefined。
   */
  lookup(args: IArguments): Handler | undefined {
    if (!this.stable()) return;
    if (this.first && hit(this.first.types, args)) return this.first.fn;
    for (let i = 0; i < this.others.length; i++) {
      const entry = this.others[i];
      if (hit(entry.types, args)) {
        this.others[i] = this.first!;
        this.first = entry;
        return entry.fn;
      }
    }
    if (this.fallback.size) {
      const key = primitiveKey(args);
      if (key !== null) return this.fallback.get(key);
    }
  }

  /**
   * 将新条目置于首位，保留上一次命中的条目。
   * @param entry - 记录参数形状和目标实现的缓存条目。
   */
  private insert(entry: Entry): void {
    if (this.first) this.others.push(this.first);
    this.first = entry;
  }

  /**
   * 记录已决议的调用。复杂对象只缓存精确形状，不使用宽泛的原始值键。
   * @param args - 按照调用顺序传入的实际参数。
   * @param fn - 下次相同参数形状可直接调用的实现。
   */
  remember(args: IArguments, fn: Handler): void {
    if (!this.enabled) return;
    if (args.length <= 4 && this.others.length < 3) {
      const types: Shape[] = [];
      for (let i = 0; i < args.length; i++) {
        const token = shape(args[i]);
        if (token === null) return;
        types.push(token);
      }
      this.insert({
        /** 按参数位置记录的类型标记或原型引用。 */
        types,
        /** 当前形状命中时调用的处理函数。 */
        fn,
      });
      return;
    }
    const key = primitiveKey(args);
    if (key === null) return;
    if (this.fallback.size === 8) this.fallback.delete(this.fallback.keys().next().value!);
    this.fallback.set(key, fn);
  }

  // 使用预制函数模板，不在运行时拼接或执行字符串代码。

  /**
   * 为固定签名预填缓存，能确定分派方式时选择预制模板。
   * @param signatures - 按注册顺序排列的规范化签名。
   * @param fns - 与签名按索引一一对应的实现函数。
   * @param slow - 快速检查未命中时执行完整决议的函数。
   * @returns 专用入口；不适合特化时返回 undefined。
   */
  specialize(signatures: Signature[], fns: Handler[], slow: Resolve): Handler | undefined {
    if (!this.stable() || !signatures.length || signatures.length > 4) return;
    const entries: Entry[] = [];
    for (const [index, sig] of signatures.entries()) {
      if (sig.hasRest || sig.requiredCount !== sig.fixedCount || sig.fixedCount > 4) return;
      const types: Shape[] = [];
      for (const p of sig.params) {
        const token = exactShape(p.type);
        if (token === null || (typeof token !== "string" && typeof token !== "object")) return;
        types.push(token);
      }
      if (
        entries.some(
          /**
           * 检查现有条目是否已使用相同形状。
           * @param e - 待比较的缓存条目。
           */
          (e) =>
            e.types.length === types.length &&
            e.types.every(
              /**
               * 比较同一位置的类型标记。
               * @param t - 形状中当前位置的标记。
               * @param i - 当前元素的索引，从零开始。
               */
              (t, i) => t === types[i],
            ),
        )
      )
        return;
      entries.push({
        /** 按参数位置记录的类型标记或原型引用。 */
        types,
        /** 当前形状命中时调用的处理函数。 */
        fn: fns[index],
      });
    }
    this.first = undefined;
    this.others.length = 0;
    this.fallback.clear();
    for (const e of entries) this.insert(e);
    if (entries.length > 1) {
      // 单参数和双参数模板只接受精确形状，派生类、空值或转换等情况回退到完整决议。

      if (
        !entries.every(
          /**
           * 确认所有分支均适用单参数或双参数模板。
           * @param e - 待比较的缓存条目。
           */
          (e) => e.types.length === 1 || e.types.length === 2,
        )
      )
        return;
      const cache = this;

      /** 删除模板保留的全部候选条目。 */
      this.release = () => {
        entries.length = 0;
      };
      return /** 按精确形状分派单参数或双参数调用。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 */ function (
        this: unknown,
        a: unknown,
        b: unknown,
      ) {
        const n = arguments.length;
        if (cache.stable()) {
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            if (n !== e.types.length || !matches(a, e.types[0])) continue;
            if (n === 1) return e.fn.call(this, a);
            if (matches(b, e.types[1])) return e.fn.call(this, a, b);
          }
        }
        return slow(this, arguments);
      };
    }
    return this.template(entries[0], signatures[0], slow);
  }

  /**
   * 构造零至四个参数的单签名入口，未通过快速检查时回退到完整决议。
   * @param entry - 记录参数形状和目标实现的缓存条目。
   * @param signature - 与缓存条目对应的规范化签名。
   * @param slow - 快速检查未命中时执行完整决议的函数。
   * @returns 与签名匹配的专用函数，或 undefined。
   */
  private template(entry: Entry, signature: Signature, slow: Resolve): Handler | undefined {
    // 只有一个候选且实参精确匹配时，不需要执行用户转换。
    const { types } = entry;
    // 同类双参数可以通过实例检查接收派生类型。空值及自定义匹配器仍交给完整决议。

    const params = signature.params;
    if (
      types.length === 2 &&
      typeof types[0] === "object" &&
      types[0] === types[1] &&
      params[0].type === params[1].type
    ) {
      if (typeof params[0].type !== "function") return;
      const slot: {
        /** 用于专用双参数检查的构造器，销毁后清空。 */
        ctor?: Function;
        /** 当前形状命中时调用的处理函数。 */
        fn?: Handler;
      } = {
        /** 用于专用双参数检查的构造器，销毁后清空。 */
        ctor: params[0].type,
        /** 当前形状命中时调用的处理函数。 */
        fn: entry.fn,
      };

      /** 解除双参数模板对类和实现函数的引用。 */
      this.release = () => {
        slot.ctor = slot.fn = undefined;
      };
      return /** 在同类双参数匹配时直接调用实现。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 */ function (
        this: unknown,
        a: unknown,
        b: unknown,
      ) {
        const { ctor, fn } = slot;
        if (
          ctor &&
          arguments.length === 2 &&
          !(INNER_TYPE_FN in ctor) &&
          !(INNER_TYPE_FATHER in ctor) &&
          ctor[Symbol.hasInstance] === Function.prototype[Symbol.hasInstance] &&
          a instanceof ctor &&
          b instanceof ctor
        )
          return fn!.call(this, a, b);
        return slow(this, arguments);
      };
    }
    let fn: Handler | undefined = entry.fn;
    let [x, y, z, w] = types;
    // 销毁时解除闭包对实现和原型的引用，避免每次调用再包一层函数。

    /** 清除固定参数模板捕获的实现和原型。 */
    this.release = () => {
      fn = undefined;
      x = y = z = w = bare;
    };
    const guarded = types.some(
      /**
       * 检查是否需要监测原型变化。
       * @param t - 实参位置对应的类型或原型标记。
       */
      (t) => typeof t === "object",
    );
    const cache = this;
    switch (types.length) {
      case 0:
        return /** 执行无参分支，存在额外实参时回退。 @param this - 调用方提供的接收者，原样传递给实现函数。 */ function (
          this: unknown,
        ) {
          return fn && arguments.length === 0 ? fn.call(this) : slow(this, arguments);
        };
      case 1:
        return /** 执行单参数精确匹配分支。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 */ function (
          this: unknown,
          a: unknown,
        ) {
          return fn && arguments.length === 1 && (!guarded || cache.stable()) && matches(a, x)
            ? fn.call(this, a)
            : slow(this, arguments);
        };
      case 2: {
        if (x === "number" && y === "number")
          return /** 执行双数字专用分支。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 */ function (
            this: unknown,
            a: unknown,
            b: unknown,
          ) {
            return fn && arguments.length === 2 && typeof a === "number" && typeof b === "number"
              ? fn.call(this, a, b)
              : slow(this, arguments);
          };
        return /** 执行双参数精确匹配分支。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 */ function (
          this: unknown,
          a: unknown,
          b: unknown,
        ) {
          return fn &&
            arguments.length === 2 &&
            (!guarded || cache.stable()) &&
            matches(a, x) &&
            matches(b, y)
            ? fn.call(this, a, b)
            : slow(this, arguments);
        };
      }
      case 3:
        return /** 执行三参数精确匹配分支。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 @param c - 调用方传入的第三个实参。 */ function (
          this: unknown,
          a: unknown,
          b: unknown,
          c: unknown,
        ) {
          return fn &&
            arguments.length === 3 &&
            (!guarded || cache.stable()) &&
            matches(a, x) &&
            matches(b, y) &&
            matches(c, z)
            ? fn.call(this, a, b, c)
            : slow(this, arguments);
        };
      case 4:
        return /** 执行四参数精确匹配分支。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param a - 调用方传入的第一个实参。 @param b - 调用方传入的第二个实参。 @param c - 调用方传入的第三个实参。 @param d - 调用方传入的第四个实参。 */ function (
          this: unknown,
          a: unknown,
          b: unknown,
          c: unknown,
          d: unknown,
        ) {
          return fn &&
            arguments.length === 4 &&
            (!guarded || cache.stable()) &&
            matches(a, x) &&
            matches(b, y) &&
            matches(c, z) &&
            matches(d, w)
            ? fn.call(this, a, b, c, d)
            : slow(this, arguments);
        };
    }
  }
}
