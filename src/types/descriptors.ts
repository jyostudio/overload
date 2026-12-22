/**
 * 声明参数描述符及其结构检查，区分普通类型、联合成员和剩余参数。
 */

import { ANY_STR, REST_STR, INNER_TYPE_FN, INNER_THROW_FN } from "../constants.js";

/**
 * 可接受的 typeof 名称字符串描述符。
 */
export type TypeofName =
  | "number"
  | "string"
  | "boolean"
  | "symbol"
  | "bigint"
  | "function"
  | "object"
  | "undefined";

/**
 * 有类型的剩余参数。必须位于签名末尾，支持传入数组或逐项传值。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
export interface RestDescriptor<T extends TypeDescriptor = TypeDescriptor> {
  /** 每个剩余实参的元素类型。允许逐个传入，也允许传入一个元素匹配的数组。 */
  readonly params: T;
}

/**
 * 可省略的形参。省略与显式传入 undefined 不等价。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
export interface OptionalDescriptor<T extends TypeDescriptor = TypeDescriptor> {
  /** 可选形参的类型。显式传值时仍须匹配此描述符。 */
  readonly type: T;

  /** 必须为 true，声明该参数可以省略。之后不能再声明必选参数。 */
  readonly optional: true;

  /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
  readonly default?: unknown;
}

/**
 * 自定义匹配器描述符（例如 JSONSchema）。
 */
export interface MatcherDescriptor {
  /**
   * 判断实参是否符合自定义规则。
   * @param value - 本次调用中待匹配的实参。
   * @returns 真值表示匹配，否则继续尝试其他签名。
   */
  readonly [INNER_TYPE_FN]: (value: unknown) => unknown;

  /**
   * 生成匹配失败的补充说明。
   * @param value - 本次调用中待匹配的实参。
   * @returns 可附加到错误消息的中文文本。
   */
  readonly [INNER_THROW_FN]?: (value: unknown) => string;
}

/**
 * 可作为构造器使用的对象（类、内置构造器）。
 */
export type ConstructorLike =
  /** 描述构造实例时允许的实参。 @param args - 构造器接受的参数列表。 */ abstract new (...args: any[]) => any;

/**
 * 参数类型描述符。
 *
 * - `Number` / `String` / `Boolean` / `Symbol` / `BigInt` / `Function` / `Object` / `Array`
 * - 自定义类构造器
 * - `null` / `undefined` 字面量描述符
 * - `typeof` 名称字符串（`"number"` 等）与通配符 `"*"`（匹配任意非 null 值）
 * - 联合类型：描述符数组，如 `[String, Number]`
 * - 自定义匹配器对象（带 `##INNER_TYPE_FN##` 方法，例如 JSONSchema）
 */
export type TypeDescriptor =
  | NumberConstructor
  | StringConstructor
  | BooleanConstructor
  | SymbolConstructor
  | BigIntConstructor
  | FunctionConstructor
  | ObjectConstructor
  | ArrayConstructor
  | ConstructorLike
  | null
  | undefined
  | "*"
  | TypeofName
  | readonly TypeDescriptor[]
  | MatcherDescriptor
  | ArrayOfDescriptor;

/**
 * 参数列表中的单个元素：类型描述符、有类型的剩余参数描述符、可选参数描述符，或旧式无类型剩余参数标志 "..."。
 */
export type ParamSpec = TypeDescriptor | RestDescriptor | OptionalDescriptor | "...";

/** 内部：表示“元素类型为 T 的数组”的描述符，仅用于决议比较。 */
export const ARRAY_ELEMENT: unique symbol = Symbol("overload.arrayElement");

/** 内部：数组类型描述符。 */
export interface ArrayOfDescriptor {
  /** 数组形参对应的元素类型描述符。 */
  readonly [ARRAY_ELEMENT]: TypeDescriptor;
}

/**
 * 构造用于比较有类型剩余参数正规形式的数组描述符。
 * @param element - 剩余参数中每个元素的类型描述符。
 * @returns 保留元素类型身份的内部描述符。
 */
export function arrayOf(element: TypeDescriptor): ArrayOfDescriptor {
  return {
    /** 数组形参对应的元素类型描述符。 */
    [ARRAY_ELEMENT]: element,
  };
}

/** 描述符类别。 */
export type Kind =
  | "number"
  | "string"
  | "boolean"
  | "symbol"
  | "bigint"
  | "function"
  | "array"
  | "object"
  | "typeof-object"
  | "any"
  | "null"
  | "undefined"
  | "class"
  | "matcher"
  | "union"
  | "arrayof"
  | "rest"
  | "unknown";

/** 将合法的 typeof 名称映射到内部类别。字符串 object 不等同于顶层 Object。 */
const TYPEOF_KINDS: Record<string, Kind> = {
  /** 数字基本类型。 */
  number: "number",

  /** 字符串类型。 */
  string: "string",

  /** 布尔基本类型。 */
  boolean: "boolean",

  /** 唯一符号类型。 */
  symbol: "symbol",

  /** 任意精度整数类型。 */
  bigint: "bigint",

  /** 函数类型。 */
  function: "function",

  /** 按 typeof 判断的对象类型，与顶层 Object 描述符不同。 */
  object: "typeof-object",

  /** 仅匹配未定义值。 */
  undefined: "undefined",
};

/**
 * 将构造器、字面量、联合类型或匹配器归类。
 * @param desc - 期望的类型描述符。
 * @returns 内部类型类别；不支持的值归为 unknown。
 */
export function kindOf(desc: unknown): Kind {
  if (desc === null) return "null";
  if (desc === undefined) return "undefined";

  if (typeof desc === "string") {
    if (desc === ANY_STR) return "any";
    if (desc === REST_STR) return "rest";
    const kind = TYPEOF_KINDS[desc];
    return kind ?? "unknown";
  }

  if (Array.isArray(desc)) return "union";

  if (typeof desc === "function") {
    if ((desc as unknown as Record<string, unknown>)[INNER_TYPE_FN]) return "matcher";
    switch (desc) {
      case Number:
        return "number";
      case String:
        return "string";
      case Boolean:
        return "boolean";
      case Symbol:
        return "symbol";
      case BigInt:
        return "bigint";
      case Function:
        return "function";
      case Array:
        return "array";
      case Object:
        return "object";
      default:
        return "class";
    }
  }

  if (typeof desc === "object") {
    if (ARRAY_ELEMENT in desc) return "arrayof";
    if (typeof (desc as Record<string, unknown>)[INNER_TYPE_FN] === "function") return "matcher";
    return "unknown";
  }

  return "unknown";
}

/**
 * 识别含自有 params 属性的剩余参数描述符。
 * @param raw - 尚未规范化的形参描述符。
 * @returns 可以按有类型的剩余参数读取时为 true。
 */
export function isRestDescriptor(raw: unknown): raw is RestDescriptor {
  return (
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    !(ARRAY_ELEMENT in raw) &&
    typeof (raw as Record<string, unknown>)[INNER_TYPE_FN] !== "function" &&
    Object.prototype.hasOwnProperty.call(raw, "params")
  );
}

/**
 * 识别显式标记为可选且包含 type 的参数。
 * @param raw - 尚未规范化的形参描述符。
 * @returns 符合可选参数结构时为 true。
 */
export function isOptionalDescriptor(raw: unknown): raw is OptionalDescriptor {
  return (
    typeof raw === "object" &&
    raw !== null &&
    !Array.isArray(raw) &&
    !(ARRAY_ELEMENT in raw) &&
    typeof (raw as Record<string, unknown>)[INNER_TYPE_FN] !== "function" &&
    (
      raw as {
        /** 必须为 true，声明该参数可以省略。之后不能再声明必选参数。 */
        optional?: unknown;
      }
    ).optional === true &&
    Object.prototype.hasOwnProperty.call(raw, "type")
  );
}

/**
 * 递归检查可用于单个形参或联合成员的类型描述符。
 * @param desc - 期望的类型描述符。
 * @returns 描述符有效时为 true。
 */
export function isValidTypeDescriptor(desc: unknown): desc is TypeDescriptor {
  if (desc === null || desc === undefined) return true;

  if (typeof desc === "string") {
    if (desc === REST_STR) return false;
    if (desc === ANY_STR) return true;
    return Object.prototype.hasOwnProperty.call(TYPEOF_KINDS, desc);
  }

  if (typeof desc === "function") return true;
  if (Array.isArray(desc))
    return (
      desc.length > 0 &&
      desc.every(
        /**
         * 验证联合类型的每个成员。
         * @param item - 当前数组元素或联合成员。
         */
        (item) => isValidTypeDescriptor(item),
      )
    );

  if (typeof desc === "object") {
    return typeof (desc as Record<string, unknown>)[INNER_TYPE_FN] === "function";
  }

  return false;
}
