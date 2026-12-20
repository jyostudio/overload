/**
 * 通过 JSON Schema 判断重载实参是否匹配，并提供中文校验详情。
 */
import { INNER_TYPE_FN, INNER_THROW_FN } from "../constants.js";
/**
 * 可作为重载参数类型的 JSON Schema 校验器。
 */
export default class JSONSchema<T extends Record<string, any> = Record<string, any>> {
    #private;
    /**
     * 为同一份 JSON Schema 编译快速校验器和完整诊断校验器。
     * @param params - 只传一个 JSON Schema 规则对象。
     * @throws 未提供唯一的有效规则对象时抛出错误。
     */
    constructor(...params: unknown[]);
    /**
     * 快速判断实参是否符合规则。
     * @param obj - 待校验的实参值。
     * @returns 校验通过时为 true。
     */
    [INNER_TYPE_FN](obj: unknown): boolean;
    /**
     * 重新执行完整校验并将每条诊断本地化。
     * @param obj - 待校验的实参值。
     * @returns 中文错误详情；校验通过时返回空字符串。
     */
    [INNER_THROW_FN](obj: unknown): string;
}
