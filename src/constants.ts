/**
 * 运行时和构建插件使用的匹配标记与协议版本。
 */

/** 匹配任意非 null 实参，包括 undefined。其他具体类型匹配时优先选择具体分支。 */
export const ANY_STR = "*" as const;

/** 接受零个或多个任意实参。此标记只能放在签名末尾。 */
export const REST_STR = "..." as const;

/** 用户转换钩子的静态属性名。可通过目标类的 `static ["⇄"]` 声明。 */
export const TYPE_CONVERT_STR = "⇄" as const;

/** 集合构造器声明的元素类型标记。 */
export const INNER_TYPE_FATHER = "##INNER_TYPE##" as const;

/** 集合实例携带的元素类型标记，按引用身份与构造器声明比较。 */
export const INNER_TYPE_SON = "@@INNER_TYPE@@" as const;

/** 匹配器用于生成附加错误说明的属性名。 */
export const INNER_THROW_FN = "##INNER_THROW_FN##" as const;

/** 匹配器用于检查实参的属性名。 */
export const INNER_TYPE_FN = "##INNER_TYPE_FN##" as const;

/** 重载工厂与构建插件共用的内部绑定协议版本。 */
export const AOT_LINK = "@jyostudio/overload:aot:1";
