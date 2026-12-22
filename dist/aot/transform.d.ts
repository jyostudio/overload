/**
 * 从语法树提取重载声明，选择直接调用、带守卫调用或保留原调用。
 */
import ts from "typescript";
import MagicString from "magic-string";
/** 根据 esbuild 加载器选择对应的 TypeScript 解析语法。 */
declare const kinds: {
    /** 普通 JavaScript 源码。 */
    js: ts.ScriptKind;
    /** 包含 JSX 的 JavaScript 源码。 */
    jsx: ts.ScriptKind;
    /** 普通 TypeScript 源码。 */
    ts: ts.ScriptKind;
    /** 包含 JSX 的 TypeScript 源码。 */
    tsx: ts.ScriptKind;
};
/** 无法静态改写而留给运行时决议的调用点原因。 */
export type OverloadFallbackReason = "optional-chain" | "explicit-type-arguments" | "spread-argument" | "competing-signatures" | "unknown-argument-type" | "no-matching-signature" | "before-declaration" | "declaration-internal" | "runtime-template" | "shadowed-intrinsics";
/** 全部回退原因名称，按固定顺序初始化报告字段。 */
export declare const FALLBACK_REASONS: readonly OverloadFallbackReason[];
/** 语法分析器支持的源码加载器名称。 */
type Loader = keyof typeof kinds;
/** 可向其他模块提供的重载声明信息，不包含用户函数本身。 */
export interface ExportInfo {
    /** 模块对外导出的名称；默认导出使用 "default"。 */
    name: string;
    /** 类静态字段名；顶层重载常量不设置此项。 */
    member?: string;
    /** 所有固定签名的参数类型名，按注册顺序排列。 */
    types: string[][];
    /** 区分同名模块导出和静态字段的唯一标识。 */
    id: string;
    /** 导出别名背后的本地声明名；用于在提供方定位声明并在调用方改写类型名。 */
    localName?: string;
    /** 尚未解析的模块重导出信息，由构建插件解析成具体声明。 */
    reExport?: {
        /** 被重导出的相对模块路径。 */
        path: string;
        /** 被重导出的导出名；`*` 表示导出全部具名成员。 */
        imported: string;
    };
}
/** 调用模块可见的导出声明，附带导入后的本地名称。 */
export interface ImportInfo extends ExportInfo {
    /** 导入名称在调用方文件中的本地绑定名。 */
    local: string;
}
/** 由构建插件提供的虚拟模块标识，同一次打包共享一个弱引用表。 */
export declare const LINK_MODULE = "jyostudio-overload:bindings";
/**
 * 读取模块的具名重载导出及类静态字段，不执行用户模块。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @param id - 本次构建中用于区分模块的标识符。
 * @returns 可用于跨文件匹配的导出列表。
 */
export declare function exportsOf(text: string, loader: Loader, id: string): ExportInfo[];
/**
 * 提取相对路径的具名值导入，跳过仅用于类型检查的导入。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @returns 依赖路径、导出名及其在当前模块中的绑定名。
 */
export declare function importsOf(text: string, loader: Loader): {
    /** 依赖的模块路径。 */
    path: string;
    /** 模块导出的重载常量名或类名。 */
    name: string;
    /** 导入名称在调用方文件中的本地绑定名。 */
    local: string;
}[];
/**
 * 分析模块中的重载声明和调用，按可证明的类型信息选择直接调用、守卫或原始分派。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @param imports - 已解析的相对路径导入及其本地别名。
 * @param exports - 需要为跨文件调用提供绑定的导出声明。
 * @param profile - 是否在生成的守卫中统计命中与回退次数。
 * @returns 源码编辑结果及构建统计；无法可靠分析时返回 undefined。
 */
export declare function transform(text: string, loader: Loader, imports?: ImportInfo[], exports?: ExportInfo[], profile?: boolean): {
    /** 保存源码及位置映射的编辑结果。 */
    code: MagicString;
    /** 识别到的本地固定签名重载声明数。 */
    declarations: number;
    /** 静态改写为原始实现的调用点数。 */
    direct: number;
    /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
    guarded: number;
    /** 识别到但交给原有分派器执行的调用点数。 */
    fallback: number;
    /** 跨文件守卫调用点数，已包含在 guarded 中。 */
    crossFile: number;
    /** 当前模块中已建立跨文件运行时绑定的声明数。 */
    linked: number;
    /** 各回退原因对应的调用点数，总和等于 fallback。 */
    reasons: Record<OverloadFallbackReason, number>;
} | undefined;
export {};
