/**
 * 在构建阶段分析重载调用，输出统计并保持源码映射。
 */
import type { Plugin } from "esbuild";
import { type OverloadFallbackReason } from "./transform.js";
export type { OverloadFallbackReason } from "./transform.js";
/** 单次构建的调用点统计。增量构建开始时重新计数。 */
export interface OverloadReport {
    /** 本轮识别到重载声明或导入的模块数。 */
    modules: number;
    /** 识别到的本地固定签名重载声明数。 */
    declarations: number;
    /** 静态改写为原始实现的调用点数。 */
    direct: number;
    /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
    guarded: number;
    /** 跨文件守卫调用点数，已包含在 guarded 中。 */
    crossFile: number;
    /** 识别到但交给原有分派器执行的调用点数。 */
    fallback: number;
    /** 各回退原因对应的调用点数。所有原因计数之和等于 fallback。 */
    reasons: Readonly<Record<OverloadFallbackReason, number>>;
}
/** 可选的构建范围、统计和调试配置。所有字段均可省略。 */
export interface OverloadOptions {
    /** 仅处理绝对路径匹配此正则的源码；省略时不限制目录。 */
    include?: RegExp;
    /** 是否生成运行时命中与回退计数。默认关闭，以免影响基准测试。 */
    profile?: boolean;
    /** 排除匹配的绝对路径，优先于 include。 */
    exclude?: RegExp;
    /**
     * 接收本次构建完成时的统计快照。
     * @param report - 本轮构建中识别到的模块、声明及调用点统计。
     */
    onReport?: (report: Readonly<OverloadReport>) => void;
}
/**
 * 创建 esbuild 重载优化插件。插件仅在构建阶段运行，不要求调用方修改重载声明。
 * @param options - 插件选项。省略时自动选择优化路径，不生成运行时计数代码。
 * @returns 供 esbuild 的 build 或 context 使用的插件。
 * @throws 传入已移除的 mode 选项时抛出 TypeError。
 * @example
 * ```js
 * await build({ entryPoints: ["src/index.ts"], bundle: true, plugins: [overloadPlugin()] });
 * ```
 */
export default function overloadPlugin(options?: OverloadOptions): Plugin;
