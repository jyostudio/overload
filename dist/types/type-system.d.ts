/**
 * 实现精确匹配、隐式转换、原型关系和诊断名称的推导。
 */
import type { TypeDescriptor } from "./descriptors.js";
/**
 * 比较集合实例的元素类型标记与构造器的声明，不遍历集合内容。
 * @param value - 携带元素类型标记的集合实例。
 * @param ctor - 用于匹配的目标构造器。
 * @returns 不要求元素约束或标记相同时为 true。
 */
export declare function elementMatches(value: unknown, ctor: unknown): boolean;
/**
 * 判断实参能否精确匹配指定类型，不执行上转型、拆箱或用户转换。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @returns 实参精确匹配时为 true。
 */
export declare function isExactMatch(value: unknown, desc: TypeDescriptor): boolean;
/**
 * 检查是否允许内置转换或自定义匹配，不调用用户转换钩子。
 * @param value - 本次调用中待匹配的实参。
 * @param desc - 期望的类型描述符。
 * @returns 目标类型可以接收该值时为 true。
 */
export declare function canConvertBuiltin(value: unknown, desc: TypeDescriptor): boolean;
/**
 * 比较描述符间的隐式转换方向，递归处理联合类型和数组元素。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 左侧可以隐式转换为右侧时为 true。
 */
export declare function descriptorSubtype(a: TypeDescriptor, b: TypeDescriptor): boolean;
/**
 * 检查两个描述符能否双向隐式转换。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 两个描述符等价时为 true。
 */
export declare function descriptorEquivalent(a: TypeDescriptor, b: TypeDescriptor): boolean;
/**
 * 检查从左到右的单向隐式转换。
 * @param a - 左侧类型描述符。
 * @param b - 右侧类型描述符。
 * @returns 左侧严格比右侧更具体时为 true。
 */
export declare function typeMoreSpecific(a: TypeDescriptor, b: TypeDescriptor): boolean;
/**
 * 检查匹配是否只依赖内置类型且不涉及用户转换。
 * @param desc - 期望的类型描述符。
 * @returns 可以使用纯类型匹配时为 true。
 */
export declare function isPureDescriptor(desc: TypeDescriptor): boolean;
/**
 * 格式化声明类型，包括联合成员和数组元素。
 * @param desc - 期望的类型描述符。
 * @returns 供签名及诊断使用的类型名称。
 */
export declare function typeName(desc: TypeDescriptor): string;
/**
 * 从原始值、构造器或集合标记提取实际类型。
 * @param value - 需要显示实际类型的值。
 * @returns 供错误信息显示的实参类型名称。
 */
export declare function valueTypeName(value: unknown): string;
/**
 * 收集匹配器提供的附加诊断，忽略诊断钩子自身的异常。
 * @param desc - 期望的类型描述符。
 * @param value - 本次调用中待匹配的实参。
 * @returns 按行拼接的附加说明；没有说明时为空字符串。
 */
export declare function collectExtraInfo(desc: TypeDescriptor, value: unknown): string;
/**
 * 检查描述符能否按内置类型或稳定的原型关系缓存。
 * @param desc - 期望的类型描述符。
 * @returns 不依赖元素标记、自定义实例检查或动态转换时为 true。
 */
export declare function isCacheableDescriptor(desc: TypeDescriptor): boolean;
