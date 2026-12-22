/**
 * 通过 JSON Schema 判断重载实参是否匹配，并提供中文校验详情。
 */

import Ajv, { type ValidateFunction } from "ajv";
import localize from "ajv-i18n/localize/zh";
import { INNER_TYPE_FN, INNER_THROW_FN } from "../constants.js";

/**
 * 可作为重载参数类型的 JSON Schema 校验器。
 */
export default class JSONSchema<T extends Record<string, any> = Record<string, any>> {
  /** 命中第一个错误即停止的参数检查函数。 */
  readonly #validateFast: ValidateFunction;

  /** 仅在构造诊断信息时执行的完整校验函数。 */
  readonly #validateFull: ValidateFunction;

  /**
   * 为同一份 JSON Schema 编译快速校验器和完整诊断校验器。
   * @param params - 只传一个 JSON Schema 规则对象。
   * @throws 未提供唯一的有效规则对象时抛出错误。
   */
  constructor(...params: unknown[]) {
    if (params.length !== 1) {
      throw new Error("创建 JSON Schema 校验器时只能传入一个规则对象。");
    }

    const def = params[0];
    if (typeof def !== "object" || def === null || Array.isArray(def)) {
      throw new TypeError("JSON Schema 规则必须是非空对象。");
    }

    try {
      // 每个 JSONSchema 实例持有独立的 Ajv 上下文：相同 $id 的规则互不冲突，
      // $ref 解析不会串扰到其他实例，实例释放后编译结果也可以被回收。
      const ajvFast = new Ajv({
        /** 是否收集全部错误；快速检查关闭此项，详细诊断开启此项。 */
        allErrors: false,
      });
      const ajvFull = new Ajv({
        /** 是否收集全部错误；快速检查关闭此项，详细诊断开启此项。 */
        allErrors: true,
      });
      this.#validateFast = ajvFast.compile(def as Record<string, any>);
      this.#validateFull = ajvFull.compile(def as Record<string, any>);
    } catch (cause) {
      throw new TypeError("无法编译 JSON Schema 规则，请检查字段类型、约束和引用。", {
        /** 保留底层校验器的原始异常，便于定位出错的规则。 */
        cause,
      });
    }
  }

  /**
   * 快速判断实参是否符合规则。
   * @param obj - 待校验的实参值。
   * @returns 校验通过时为 true。
   */
  [INNER_TYPE_FN](obj: unknown): boolean {
    return Boolean(this.#validateFast(obj));
  }

  /**
   * 重新执行完整校验并将每条诊断本地化。
   * @param obj - 待校验的实参值。
   * @returns 中文错误详情；校验通过时返回空字符串。
   */
  [INNER_THROW_FN](obj: unknown): string {
    if (!this.#validateFull(obj)) {
      localize(this.#validateFull.errors);
      return "JSON Schema 校验错误：\n" + JSON.stringify(this.#validateFull.errors, null, 2);
    }
    return "";
  }
}
