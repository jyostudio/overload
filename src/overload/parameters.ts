/**
 * 将调用方声明规范化为可比较、可复用的签名快照。
 */

import { builtin } from "./conversion.js";
import { REST_STR } from "../constants.js";
import { isOptionalDescriptor, isRestDescriptor, isValidTypeDescriptor } from "../types/descriptors.js";
import type { OptionalDescriptor, ParamSpec, RestDescriptor, TypeDescriptor } from "../types/descriptors.js";
import { descriptorEquivalent, isCacheableDescriptor, typeName } from "../types/type-system.js";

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
 * 将形参描述符格式化为诊断用文本。
 * @param raw - 尚未规范化的形参描述符。
 * @returns 含可选或剩余参数标记的名称。
 */
function formatParamSpec(raw: ParamSpec): string {
  if (raw === REST_STR) return "...";
  if (isRestDescriptor(raw)) return `...${typeName(raw.params)}`;
  if (isOptionalDescriptor(raw)) return `${typeName(raw.type)}?`;
  return typeName(raw as TypeDescriptor);
}

/**
 * 检查参数顺序及描述符有效性，区分必选、可选和剩余参数。
 * @param types - 按形参顺序排列的类型描述符；空数组表示无参签名。
 * @returns 按声明顺序排列的规范化形参。
 * @throws 描述符无效或参数顺序不合法时抛出错误。
 */
function normalizeParamSpecs(types: readonly ParamSpec[]): ParamInfo[] {
  const params: ParamInfo[] = [];
  let seenOptional = false;

  for (let i = 0; i < types.length; i++) {
    const raw = types[i] as unknown;

    if (raw === REST_STR) {
      if (i !== types.length - 1) {
        throw new SyntaxError(`${REST_STR} 必须是最后一个参数。`);
      }
      params.push({
        /** 普通形参或末尾剩余参数。 */
        kind: "rest",

        /** 普通参数类型或剩余参数元素类型；旧式剩余参数用 null 占位。 */
        type: null,

        /** 是否允许调用方省略这个位置。 */
        optional: false,

        /** 是否显式声明了 default，用于区分省略与显式传入 undefined。 */
        hasDefault: false,

        /** 省略参数时补入的值，对象按引用传递。 */
        defaultValue: undefined,

        /** 是否使用不检查元素类型的旧式剩余参数标记。 */
        legacyRest: true,
      });
      continue;
    }

    if (isRestDescriptor(raw)) {
      if (i !== types.length - 1) {
        throw new SyntaxError("剩余参数 params 必须是最后一个参数。");
      }
      const element = (raw as RestDescriptor).params;
      if (!isValidTypeDescriptor(element)) {
        throw new TypeError("剩余参数 params 的元素类型无效。");
      }
      params.push({
        /** 普通形参或末尾剩余参数。 */
        kind: "rest",

        /** 普通参数类型或剩余参数元素类型；旧式剩余参数用 null 占位。 */
        type: element,

        /** 是否允许调用方省略这个位置。 */
        optional: false,

        /** 是否显式声明了 default，用于区分省略与显式传入 undefined。 */
        hasDefault: false,

        /** 省略参数时补入的值，对象按引用传递。 */
        defaultValue: undefined,

        /** 是否使用不检查元素类型的旧式剩余参数标记。 */
        legacyRest: false,
      });
      continue;
    }

    if (isOptionalDescriptor(raw)) {
      const inner = (raw as OptionalDescriptor).type;
      if (!isValidTypeDescriptor(inner)) {
        throw new TypeError("可选参数的类型无效。");
      }
      params.push({
        /** 普通形参或末尾剩余参数。 */
        kind: "normal",

        /** 普通参数类型或剩余参数元素类型；旧式剩余参数用 null 占位。 */
        type: inner,

        /** 是否允许调用方省略这个位置。 */
        optional: true,

        /** 是否显式声明了 default，用于区分省略与显式传入 undefined。 */
        hasDefault: Object.prototype.hasOwnProperty.call(raw, "default"),

        /** 省略参数时补入的值，对象按引用传递。 */
        defaultValue: (
          raw as {
            /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
            default?: unknown;
          }
        ).default,

        /** 是否使用不检查元素类型的旧式剩余参数标记。 */
        legacyRest: false,
      });
      seenOptional = true;
      continue;
    }

    if (!isValidTypeDescriptor(raw)) {
      throw new TypeError("无效的类型描述符。");
    }

    if (seenOptional) {
      throw new SyntaxError("必选参数不能位于可选参数之后。");
    }

    params.push({
      /** 普通形参或末尾剩余参数。 */
      kind: "normal",

      /** 普通参数类型或剩余参数元素类型；旧式剩余参数用 null 占位。 */
      type: raw,

      /** 是否允许调用方省略这个位置。 */
      optional: false,

      /** 是否显式声明了 default，用于区分省略与显式传入 undefined。 */
      hasDefault: false,

      /** 省略参数时补入的值，对象按引用传递。 */
      defaultValue: undefined,

      /** 是否使用不检查元素类型的旧式剩余参数标记。 */
      legacyRest: false,
    });
  }

  return params;
}

/**
 * 为注册或精确查找构建签名，复制联合类型并验证显式默认值。
 * @param types - 按形参顺序排列的类型描述符；空数组表示无参签名。
 * @returns 包含参数数量、缓存条件和显示名称的签名。
 */
export function buildSignature(types: readonly ParamSpec[]): Signature {
  const params = normalizeParamSpecs(types);
  // 复制调用方提供的联合数组，同时保持类和匹配器的引用身份。

  /**
   * 递归复制联合类型数组，保留原构造器和匹配器的身份。
   * @param t - 正在检查的类型描述符。
   * @returns 与调用方数组隔离的描述符。
   */
  function snapshot(t: TypeDescriptor): TypeDescriptor {
    return Array.isArray(t) ? t.map(snapshot) : t;
  }
  for (const p of params) {
    p.type = snapshot(p.type);
    if (p.hasDefault) {
      const result = builtin(p.defaultValue, p.type);
      if (!result) throw new TypeError(`默认值不符合 ${typeName(p.type)}。`);
      p.defaultValue = result.value;
    }
  }

  let fixedCount = 0;
  while (fixedCount < params.length && params[fixedCount].kind === "normal") {
    fixedCount++;
  }

  const restParam = fixedCount < params.length ? params[fixedCount] : null;
  const hasRest = restParam !== null;
  const restTyped = hasRest && restParam.kind === "rest" && !restParam.legacyRest;
  const restLegacy = hasRest && restParam.kind === "rest" && restParam.legacyRest;
  const restElement = restTyped ? restParam.type : null;

  let requiredCount = 0;
  for (const param of params) {
    if (param.kind === "normal" && !param.optional) requiredCount++;
  }

  let cacheable = true;
  for (const param of params) {
    if (param.kind === "rest" && param.legacyRest) continue;
    if (!isCacheableDescriptor(param.type!)) {
      cacheable = false;
      break;
    }
  }

  const display = types.map(formatParamSpec).join(", ");

  return {
    /** 按声明顺序保存的规范化形参。 */
    params,

    /** 剩余参数之前的形参数量，包含可选参数。 */
    fixedCount,

    /** 调用所需的最少实参数量，不包含可选和剩余参数。 */
    requiredCount,

    /** 签名末尾是否含有剩余参数。 */
    hasRest,

    /** 剩余参数是否声明了元素类型。 */
    restTyped,

    /** 是否使用旧式无类型剩余参数。 */
    restLegacy,

    /** 有类型剩余参数的元素描述符；通过 restTyped 区分未声明与显式 null。 */
    restElement,

    /** 是否允许依据实参的类型或原型缓存决议结果。 */
    cacheable,

    /** 错误信息中展示的参数签名。 */
    display,
  };
}

/**
 * 逐项比较两个规范化签名，忽略默认值本身。
 * @param a - 左侧签名的规范化参数列表。
 * @param b - 右侧签名的规范化参数列表。
 * @returns 形参种类、可选性和类型均等价时为 true。
 */
export function paramsEquivalent(a: ParamInfo[], b: ParamInfo[]): boolean {
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (pa.kind !== pb.kind || pa.optional !== pb.optional || pa.legacyRest !== pb.legacyRest) {
      return false;
    }
    if (pa.legacyRest) continue;
    if (!descriptorEquivalent(pa.type!, pb.type!)) return false;
  }

  return true;
}
