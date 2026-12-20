/**
 * 实现精确匹配、隐式转换、原型关系和诊断名称的推导。
 */

import {
  TYPE_CONVERT_STR,
  INNER_TYPE_FATHER,
  INNER_TYPE_SON,
  INNER_TYPE_FN,
  INNER_THROW_FN,
} from "../constants.js";
import { ARRAY_ELEMENT, kindOf } from "./descriptors.js";
import type {
  ArrayOfDescriptor,
  ConstructorLike,
  Kind,
  MatcherDescriptor,
  TypeDescriptor,
} from "./descriptors.js";

/** 允许空引用参与隐式转换的目标类别。 */
const REFERENCE_KINDS = new Set<Kind>([
  "string",
  "function",
  "array",
  "object",
  "typeof-object",
  "class",
  "arrayof",
]);

/** 可以整体归入非空通配符的类型类别。 */
const NON_NULL_KINDS = new Set<Kind>(["number", "boolean", "symbol", "bigint", "undefined", "any"]);

/**
 * 比较集合实例的元素类型标记与构造器的声明，不遍历集合内容。
 * @param value - 携带元素类型标记的集合实例。
 * @param ctor - 用于匹配的目标构造器。
 * @returns 不要求元素约束或标记相同时为 true。
 */
export function elementMatches(value: unknown, ctor: unknown): boolean {
  if (typeof ctor !== "function" || !(INNER_TYPE_FATHER in ctor) || value == null) return true;
  return (
    INNER_TYPE_SON in Object(value) &&
    (value as Record<string, unknown>)[INNER_TYPE_SON] === ctor[INNER_TYPE_FATHER]
  );
}

/**
 * 安全检查原型关系，避免无效构造器中断候选检查。
 * @param value - 本次调用中待匹配的实参。
 * @param ctor - 用于匹配的目标构造器。
 * @returns 实例检查成功时为 true，检查抛错时为 false。
 */
function safeInstanceof(value: unknown, ctor: unknown): boolean {
  if (typeof ctor !== "function") return false;
  try {
    return (
      value instanceof
      (ctor as /** 描述用于实例检查的构造器。 @param args - 构造器接受的参数列表。 */ new (
        ...args: any[]
      ) => unknown)
    );
  } catch {
    return false;
  }
}

/**
 * 判断实参能否精确匹配指定类型，不执行上转型、拆箱或用户转换。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @returns 实参精确匹配时为 true。
 */
export function isExactMatch(value: unknown, desc: TypeDescriptor): boolean {
  const kind = kindOf(desc);

  switch (kind) {
    case "union":
      return (desc as readonly TypeDescriptor[]).some(
        /**
         * 检查联合成员是否精确匹配。
         * @param member - 当前联合成员。
         */
        (member) => isExactMatch(value, member),
      );
    case "number":
      return typeof value === "number";
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "symbol":
      return typeof value === "symbol";
    case "bigint":
      return typeof value === "bigint";
    case "function":
      return typeof value === "function";
    case "array":
      return Array.isArray(value);
    case "null":
      return value === null;
    case "undefined":
      return value === undefined;
    case "arrayof": {
      if (!Array.isArray(value)) return false;
      const element = (desc as ArrayOfDescriptor)[ARRAY_ELEMENT];
      return value.every(
        /**
         * 检查元素是否精确匹配声明。
         * @param item - 当前数组元素或联合成员。
         */
        (item) => isExactMatch(item, element),
      );
    }
    case "class": {
      if (value === null) return false;
      if (typeof value !== "object" && typeof value !== "function") return false;
      const proto = (
        desc as {
          /** 用于比较构造器继承关系的原型对象。 */
          prototype?: unknown;
        }
      ).prototype;
      return proto !== undefined && Object.getPrototypeOf(value) === proto && elementMatches(value, desc);
    }
    default:
      return false;
  }
}

/**
 * 检查是否允许内置转换或自定义匹配，不调用用户转换钩子。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @returns 目标类型可以接收该值时为 true。
 */
export function canConvertBuiltin(value: unknown, desc: TypeDescriptor): boolean {
  const kind = kindOf(desc);

  switch (kind) {
    case "union":
      return (desc as readonly TypeDescriptor[]).some(
        /**
         * 检查联合成员能否通过内置转换。
         * @param member - 当前联合成员。
         */
        (member) => canConvertBuiltin(value, member),
      );
    case "any":
      // "*"：任意非 null 值（包括 undefined）
      return value !== null;
    case "object":
      // C# 的 object：除 undefined 外一切值均可（装箱 / 引用转换）
      return value !== undefined;
    case "typeof-object":
      return typeof value === "object";
    case "string":
      // C# 的 string 是引用类型：null 可隐式转换
      return typeof value === "string" || value === null || safeInstanceof(value, String);
    case "number":
      return typeof value === "number" || safeInstanceof(value, Number);
    case "boolean":
      return typeof value === "boolean" || safeInstanceof(value, Boolean);
    case "symbol":
      return typeof value === "symbol" || safeInstanceof(value, Symbol);
    case "bigint":
      return typeof value === "bigint" || safeInstanceof(value, BigInt);
    case "function":
      return typeof value === "function" || value === null;
    case "array":
      return Array.isArray(value) || value === null;
    case "null":
      return value === null;
    case "undefined":
      return value === undefined;
    case "class":
      return value === null || (safeInstanceof(value, desc) && elementMatches(value, desc));
    case "matcher":
      return Boolean((desc as MatcherDescriptor)[INNER_TYPE_FN](value));
    case "arrayof": {
      if (value === null) return true;
      if (!Array.isArray(value)) return false;
      const element = (desc as ArrayOfDescriptor)[ARRAY_ELEMENT];
      return value.every(
        /**
         * 检查数组元素能否转换到目标类型。
         * @param item - 当前数组元素或联合成员。
         */
        (item) => canConvertBuiltin(item, element),
      );
    }
    default:
      return false;
  }
}

/**
 * 比较描述符间的隐式转换方向，递归处理联合类型和数组元素。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 左侧可以隐式转换为右侧时为 true。
 */
export function descriptorSubtype(a: TypeDescriptor, b: TypeDescriptor): boolean {
  if (a === b) return true;

  const ka = kindOf(a);
  const kb = kindOf(b);

  if (ka === "unknown" || kb === "unknown" || ka === "rest" || kb === "rest") return false;

  if (ka === "union") {
    return (a as readonly TypeDescriptor[]).every(
      /**
       * 要求左侧联合的所有成员均能转换到右侧。
       * @param member - 当前联合成员。
       */
      (member) => descriptorSubtype(member, b),
    );
  }
  if (kb === "union") {
    return (b as readonly TypeDescriptor[]).some(
      /**
       * 寻找可以接收左侧类型的联合成员。
       * @param member - 当前联合成员。
       */
      (member) => descriptorSubtype(a, member),
    );
  }

  if (ka === "arrayof") {
    const element = (a as ArrayOfDescriptor)[ARRAY_ELEMENT];
    if (kb === "arrayof") return descriptorSubtype(element, (b as ArrayOfDescriptor)[ARRAY_ELEMENT]);
    if (kb === "array" || kb === "typeof-object" || kb === "object") return true;
    return false;
  }
  if (kb === "arrayof") return ka === "null";

  if (kb === "object") return ka !== "undefined" && ka !== "any";
  if (kb === "any") return NON_NULL_KINDS.has(ka);
  if (kb === "typeof-object") {
    return ka === "typeof-object" || ka === "array" || ka === "class" || ka === "null";
  }

  if (ka === "null") return REFERENCE_KINDS.has(kb);
  if (ka === "undefined") return false;

  if (ka === "class") {
    if (kb === "class") {
      if (typeof a !== "function" || typeof b !== "function") return false;
      if (
        INNER_TYPE_FATHER in b &&
        (!(INNER_TYPE_FATHER in a) || a[INNER_TYPE_FATHER] !== b[INNER_TYPE_FATHER])
      )
        return false;
      return a.prototype === b.prototype || isSubclass(a as ConstructorLike, b as ConstructorLike);
    }
    if (kb === "array") return isSubclass(a as ConstructorLike, Array as unknown as ConstructorLike);
    return false;
  }

  // 自定义匹配器只在引用相同时等价（a === b 已在最上方处理）
  if (ka === "matcher") return false;

  if (ka === kb) return true;

  return false;
}

/**
 * 通过原型链判断两个构造器之间的继承关系。
 * @param sub - 候选派生类构造器。
 * @param sup - 候选基类构造器。
 * @returns 类型相同或前者派生自后者时为 true。
 */
function isSubclass(sub: ConstructorLike, sup: ConstructorLike): boolean {
  if (sub === sup) return true;
  const subProto = (
    sub as {
      /** 用于比较构造器继承关系的原型对象。 */
      prototype?: unknown;
    }
  ).prototype;
  const supProto = (
    sup as {
      /** 用于比较构造器继承关系的原型对象。 */
      prototype?: unknown;
    }
  ).prototype;
  if (typeof subProto !== "object" || subProto === null) return false;
  if (typeof supProto !== "object" || supProto === null) return false;
  try {
    return Object.prototype.isPrototypeOf.call(supProto, subProto);
  } catch {
    return false;
  }
}

/**
 * 检查两个描述符能否双向隐式转换。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 两个描述符等价时为 true。
 */
export function descriptorEquivalent(a: TypeDescriptor, b: TypeDescriptor): boolean {
  return descriptorSubtype(a, b) && descriptorSubtype(b, a);
}

/**
 * 检查从左到右的单向隐式转换。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 左侧严格比右侧更具体时为 true。
 */
export function typeMoreSpecific(a: TypeDescriptor, b: TypeDescriptor): boolean {
  return descriptorSubtype(a, b) && !descriptorSubtype(b, a);
}

/**
 * 检查匹配是否只依赖内置类型且不涉及用户转换。
 * @param desc - 期望的类型描述符。
 * @returns 可以使用纯类型匹配时为 true。
 */
export function isPureDescriptor(desc: TypeDescriptor): boolean {
  const kind = kindOf(desc);

  switch (kind) {
    case "number":
    case "string":
    case "boolean":
    case "symbol":
    case "bigint":
    case "function":
    case "array":
    case "object":
    case "typeof-object":
    case "any":
    case "null":
    case "undefined": {
      const candidate = desc as {
        /** 目标类型提供的用户转换钩子。 */
        [TYPE_CONVERT_STR]?: unknown;
      };
      return typeof (candidate as Record<string, unknown> | null)?.[TYPE_CONVERT_STR] !== "function";
    }
    case "union":
      return (desc as readonly TypeDescriptor[]).every(
        /**
         * 检查联合成员是否只依赖内置类型。
         * @param member - 当前联合成员。
         */
        (member) => isPureDescriptor(member),
      );
    case "arrayof":
      return isPureDescriptor((desc as ArrayOfDescriptor)[ARRAY_ELEMENT]);
    default:
      return false;
  }
}

/**
 * 格式化声明类型，包括联合成员和数组元素。
 * @param desc - 期望的类型描述符。
 * @returns 供签名及诊断使用的类型名称。
 */
export function typeName(desc: TypeDescriptor): string {
  const kind = kindOf(desc);

  switch (kind) {
    case "union":
      return (desc as readonly TypeDescriptor[]).map(typeName).join("、");
    case "number":
      return "Number";
    case "string":
      return "String";
    case "boolean":
      return "Boolean";
    case "symbol":
      return "Symbol";
    case "bigint":
      return "BigInt";
    case "function":
      return "Function";
    case "array":
      return "Array";
    case "object":
      return "Object";
    case "typeof-object":
      return "Object";
    case "any":
      return "(任意)";
    case "null":
      return "null";
    case "undefined":
      return "undefined";
    case "arrayof":
      return `${typeName((desc as ArrayOfDescriptor)[ARRAY_ELEMENT])}[]`;
    case "matcher": {
      const name = (
        desc as {
          /** 用于获取实际类型名称的构造器。 */
          constructor?: {
            /** 构造器名称，供诊断信息显示。 */
            name?: string;
          };
        } | null
      )?.constructor?.name;
      return name && name !== "Object" ? name : "自定义匹配器";
    }
    case "class": {
      const name = (
        desc as {
          /** 构造器名称，供诊断信息显示。 */
          name?: string;
        }
      ).name;
      return name || "(匿名类)";
    }
    case "rest":
      return "...";
    default:
      return "(未知)";
  }
}

/**
 * 从原始值、构造器或集合标记提取实际类型。
 * @param value - 需要显示实际类型的值。
 * @returns 供错误信息显示的实参类型名称。
 */
export function valueTypeName(value: unknown): string {
  if (value === null) return "null";

  const type = typeof value;
  if (type !== "object" && type !== "function") {
    return type[0].toUpperCase() + type.slice(1);
  }

  if (type === "function") return "Function";

  const ctor = (
    value as {
      /** 用于获取实际类型名称的构造器。 */
      constructor?: {
        /** 构造器名称，供诊断信息显示。 */
        name?: string;
      };
    }
  ).constructor;
  let name = ctor?.name || "Object";
  name = name.split(" ").pop() || name;

  for (const key of ["##INNER_TYPE##", "@@INNER_TYPE@@"]) {
    const marker = (value as Record<string, unknown>)[key];
    if (marker) name += `<${valueTypeName(marker)}>`;
  }

  return name;
}

/**
 * 收集匹配器提供的附加诊断，忽略诊断钩子自身的异常。
 * @param desc - 期望的类型描述符。
 * @param value - 本次调用中待匹配的实参。
 * @returns 按行拼接的附加说明；没有说明时为空字符串。
 */
export function collectExtraInfo(desc: TypeDescriptor, value: unknown): string {
  const extras: string[] = [];

  /**
   * 递归收集当前描述符及联合成员提供的附加诊断。
   * @param current - 当前正在收集诊断的成员。
   */
  const visit = (current: TypeDescriptor): void => {
    if (Array.isArray(current)) {
      current.forEach(visit);
      return;
    }
    if (current === null || current === undefined) return;
    const fn = (
      current as {
        /** 返回匹配失败的补充说明。 */
        [INNER_THROW_FN]?: unknown;
      }
    )[INNER_THROW_FN];
    if (typeof fn === "function") {
      try {
        const info = (
          fn as /** 生成自定义匹配器的附加错误文本。 @param value - 本次调用中待匹配的实参。 */ (
            value: unknown,
          ) => unknown
        ).call(current, value);
        if (info) extras.push(String(info));
      } catch {
        // 诊断信息生成失败不影响主错误
      }
    }
  };

  visit(desc);
  return extras.join("\n");
}

/**
 * 检查描述符能否按内置类型或稳定的原型关系缓存。
 * @param desc - 期望的类型描述符。
 * @returns 不依赖元素标记、自定义实例检查或动态转换时为 true。
 */
export function isCacheableDescriptor(desc: TypeDescriptor): boolean {
  const kind = kindOf(desc);

  switch (kind) {
    case "union":
      return (desc as readonly TypeDescriptor[]).every(
        /**
         * 检查联合成员是否支持按形状缓存。
         * @param member - 当前联合成员。
         */
        (member) => isCacheableDescriptor(member),
      );
    case "arrayof":
      return isCacheableDescriptor((desc as ArrayOfDescriptor)[ARRAY_ELEMENT]);
    case "class": {
      const ctor = desc as unknown as Function;
      if (typeof (ctor as unknown as Record<string, unknown>)[TYPE_CONVERT_STR] === "function") {
        return false;
      }
      if (INNER_TYPE_FATHER in ctor || ctor[Symbol.hasInstance] !== Function.prototype[Symbol.hasInstance]) {
        return false;
      }
      return true;
    }
    default:
      return isPureDescriptor(desc);
  }
}
