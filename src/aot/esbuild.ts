/**
 * 在构建阶段分析重载调用，输出统计并保持源码映射。
 */

import { readFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import type { Plugin } from "esbuild";
import {
  transform,
  exportsOf,
  importsOf,
  LINK_MODULE,
  FALLBACK_REASONS,
  type ExportInfo,
  type ImportInfo,
  type OverloadFallbackReason,
} from "./transform.js";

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
 * 从字符串开头重新执行路径筛选，避免全局正则的上次匹配位置影响下一文件。
 * @param pattern - 用于筛选文件路径的正则表达式。
 * @param path - 待处理源文件的绝对路径。
 * @returns 路径是否匹配。
 */
function test(pattern: RegExp, path: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(path);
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
export default function overloadPlugin(options: OverloadOptions = {}): Plugin {
  const { include, exclude, onReport } = options;
  if ("mode" in options) throw new TypeError("构建插件已自动选择优化方式，请移除 mode 选项。");
  return {
    /** esbuild 日志中显示的插件名称。 */
    name: "jyostudio-overload",

    /**
     * 为本次构建注册模块解析、源码转换与统计回调。
     * @param build - 当前 esbuild 构建上下文。
     */
    setup(build) {
      let report: OverloadReport;
      let reasons: Record<OverloadFallbackReason, number>;
      const bundle = !!build.initialOptions.bundle;
      const ids = new Map<string, string>();
      const rawProviders = new Map<string, Promise<ExportInfo[]>>();
      const providers = new Map<string, Promise<ExportInfo[]>>();
      const dependencies = new Map<string, Set<string>>();

      /**
       * 排除依赖、声明文件以及用户明确排除的路径。
       * @param path - 待处理源文件的绝对路径。
       * @returns 是否允许分析此文件。
       */
      const eligible = (path: string) =>
        !/[\\/]node_modules[\\/]/.test(path) &&
        !/\.d\.[cm]?ts$/.test(path) &&
        (!include || test(include, path)) &&
        (!exclude || !test(exclude, path));

      /**
       * 优先使用构建配置中的加载器，否则按扩展名推断。
       * @param path - 待处理源文件的绝对路径。
       * @returns 源码解析方式；不支持的文件返回 undefined。
       */
      function loaderOf(path: string): "js" | "jsx" | "ts" | "tsx" | undefined {
        const ext = extname(path);
        const loader = build.initialOptions.loader?.[ext] ?? ext.slice(1).replace(/^[cm]/, "");
        if (loader === "js" || loader === "ts" || loader === "jsx" || loader === "tsx") return loader;
      }

      /**
       * 缓存同一轮构建中的声明分析任务，避免重复读取被多个模块引用的文件。
       * @param path - 待处理源文件的绝对路径。
       * @param source - 已读取的源码文本；省略时按路径读取。
       * @returns 此模块可参与跨文件优化的导出声明。
       */
      function rawInspect(path: string, source?: string): Promise<ExportInfo[]> {
        if (!rawProviders.has(path)) {
          if (!ids.has(path)) ids.set(path, String(ids.size));
          rawProviders.set(
            path,
            /**
             * 按加载器筛选并解析提供方源码。
             * @returns 可跨模块使用的导出声明。
             */
            (async () => {
              const loader = loaderOf(path);
              if (!loader || !eligible(path)) return [];
              const text = source ?? (await readFile(path, "utf8"));
              if (/[#@]\s*sourceMappingURL=/.test(text)) return [];
              const mayDeclare = text.includes("@jyostudio/overload") && text.includes("compile");
              const mayExportBindings =
                /\bexport\s*(?:\{[^}]*\}|default\b)/.test(text) ||
                /\bexport\s*\*\s*(?:as\s+\w+\s*)?from\s*['"]/.test(text);
              if (!mayDeclare && !mayExportBindings) return [];
              return exportsOf(text, loader, ids.get(path)!);
            })(),
          );
        }
        return rawProviders.get(path)!;
      }

      /**
       * 解析模块导出，展开 `export ... from` 重导出链，并缓存结果与传递依赖。
       * @param path - 提供方源文件的绝对路径。
       * @param chain - 当前解析路径链，用于防止循环重导出。
       * @param source - 已读取的源码文本；省略时按路径读取。
       * @returns 展开后的可跨模块导出声明。
       */
      function resolve(path: string, chain: string[], source?: string): Promise<ExportInfo[]> {
        const cached = providers.get(path);
        if (cached) return cached;
        const pending = (async () => {
          const raw = await rawInspect(path, source);
          const out: ExportInfo[] = [];
          const deps = new Set<string>();
          let cyclic = false;
          for (const entry of raw) {
            if (!entry.reExport) {
              out.push(entry);
              continue;
            }
            const { path: spec, imported } = entry.reExport;
            if (!spec.startsWith(".")) continue;
            const result = await build.resolve(spec, {
              /** 触发模块解析的导入方式。 */
              kind: "import-statement",
              /** 发起重导出的源码文件绝对路径。 */
              importer: path,
              /** 解析相对路径时使用的基准目录。 */
              resolveDir: dirname(path),
              /** 区分磁盘文件和插件虚拟模块的命名空间。 */
              namespace: "file",
            });
            if (
              result.errors.length ||
              result.external ||
              result.namespace !== "file" ||
              !eligible(result.path)
            )
              continue;
            if (chain.includes(result.path)) {
              cyclic = true;
              continue;
            }
            deps.add(result.path);
            const nested = await resolve(result.path, [...chain, result.path]);
            for (const dep of dependencies.get(result.path) ?? []) deps.add(dep);
            for (const item of nested) {
              if (imported === "*") {
                if (item.name === "default") continue;
                out.push(item);
              } else if (item.name === imported) {
                out.push({
                  ...item,
                  /** 当前模块对外使用的导出名。 */
                  name: entry.name,
                  /** 原始提供方模块中的本地声明名。 */
                  localName: item.localName ?? item.name,
                });
              }
            }
          }
          dependencies.set(path, deps);
          return { out, cyclic };
        })();
        const resolved = pending.then(
          /**
           * 循环重导出不写入全局缓存，避免其他入口读到不完整的结果。
           * @param value - 本次解析结果及是否存在循环标记。
           */
          ({ out, cyclic }) => {
            if (cyclic) providers.delete(path);
            return out;
          },
        );
        providers.set(path, resolved);
        return resolved;
      }

      /**
       * 读取模块导出并展开重导出链。
       * @param path - 提供方源文件的绝对路径。
       * @param source - 已读取的源码文本；省略时按路径读取。
       * @returns 可跨模块使用的导出声明。
       */
      function inspect(path: string, source?: string): Promise<ExportInfo[]> {
        return resolve(path, [path], source);
      }
      build.onResolve(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /^jyostudio-overload:bindings$/,
        },
        /** 为共享绑定表分配独立命名空间。 */
        () => ({
          /** 依赖的模块路径。 */
          path: LINK_MODULE,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "overload-link",
        }),
      );
      build.onLoad(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /.*/,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "overload-link",
        },
        /** 提供仅在本次打包中共享的弱引用表。 */
        () => ({
          /** 交给 esbuild 继续处理的模块源码。 */
          contents: "export const slots = new WeakMap();",
          /** 用于解析此模块的加载器。 */
          loader: "js",
        }),
      );
      build.onStart(
        /** 清空上轮分析并重置统计。 */
        () => {
          rawProviders.clear();
          providers.clear();
          dependencies.clear();
          reasons = Object.fromEntries(
            FALLBACK_REASONS.map(
              /**
               * 初始化每种回退原因的计数。
               * @param reason - 回退原因名称。
               */
              (reason) => [reason, 0],
            ),
          ) as Record<OverloadFallbackReason, number>;
          report = {
            /** 本轮识别到重载声明或导入的模块数。 */
            modules: 0,
            /** 识别到的本地固定签名重载声明数。 */
            declarations: 0,
            /** 静态改写为原始实现的调用点数。 */
            direct: 0,
            /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
            guarded: 0,
            /** 跨文件守卫调用点数，已包含在 guarded 中。 */
            crossFile: 0,
            /** 识别到但交给原有分派器执行的调用点数。 */
            fallback: 0,
            /** 各回退原因对应的调用点数。 */
            reasons,
          };
        },
      );
      build.onEnd(
        /** 向调用方报告本轮统计的副本。 */
        () => {
          onReport?.({ ...report, reasons: { ...reasons } });
        },
      );
      build.onLoad(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /\.[cm]?[jt]sx?$/,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "file",
        },
        /**
         * 加载源码并在存在可优化调用或导出时提交编辑结果。
         * @param input - 本次加载的文件信息，仅读取绝对路径 path。
         * @returns 包含源码、加载器及依赖路径的加载结果；未改写时交还后续加载器。
         */
        async ({ path }) => {
          const loader = loaderOf(path);
          if (!loader || !eligible(path)) return;
          const text = await readFile(path, "utf8");
          if (/[#@]\s*sourceMappingURL=/.test(text)) return;
          const imports: ImportInfo[] = [];
          const watchFiles = new Set([path]);
          const exports = bundle ? await inspect(path, text) : [];
          if (bundle && text.includes("import")) {
            const resolved = new Map<string, string>();
            for (const dep of importsOf(text, loader)) {
              let file = resolved.get(dep.path);
              if (!file) {
                const result = await build.resolve(dep.path, {
                  /** 触发模块解析的导入方式。 */
                  kind: "import-statement",
                  /** 发起导入的源码文件绝对路径。 */
                  importer: path,
                  /** 解析相对路径时使用的基准目录。 */
                  resolveDir: dirname(path),
                  /** 区分磁盘文件和插件虚拟模块的命名空间。 */
                  namespace: "file",
                });
                if (
                  result.errors.length ||
                  result.external ||
                  result.namespace !== "file" ||
                  !eligible(result.path)
                )
                  continue;
                file = result.path;
                resolved.set(dep.path, file);
              }
              watchFiles.add(file);
              const entries = await inspect(file);
              for (const nestedDep of dependencies.get(file) ?? []) watchFiles.add(nestedDep);
              for (const entry of entries) {
                if (entry.name === dep.name)
                  imports.push({
                    ...entry,
                    /** 导入名称在调用方文件中的本地绑定名。 */
                    local: dep.local,
                  });
              }
            }
          }
          if (!imports.length && !text.includes("@jyostudio/overload")) return;
          const result = transform(text, loader, imports, exports, options.profile);
          if (!result) return;
          report.modules++;
          report.declarations += result.declarations;
          report.direct += result.direct;
          report.guarded += result.guarded;
          report.crossFile += result.crossFile;
          report.fallback += result.fallback;
          for (const reason of FALLBACK_REASONS) reasons[reason] += result.reasons[reason];
          if (!result.direct && !result.guarded && !result.linked) return;
          let contents = result.code.toString();
          if (build.initialOptions.sourcemap) {
            const map = result.code.generateMap({
              /** 源码映射中记录的原始文件名。 */
              source: basename(path),
              /** 将原始文本嵌入源码映射，便于调试。 */
              includeContent: true,
              /** 按字符保留位置映射，便于定位改写前的调用。 */
              hires: true,
            });
            contents += "\n//# sourceMappingURL=" + map.toUrl() + "\n";
          }
          return {
            /** 交给 esbuild 继续处理的模块源码。 */
            contents,
            /** 用于解析此模块的加载器。 */
            loader,
            /** 解析相对路径时使用的基准目录。 */
            resolveDir: dirname(path),
            /** 增量构建时需要监视的源文件与依赖路径。 */
            watchFiles: [...watchFiles],
          };
        },
      );
    },
  };
}
