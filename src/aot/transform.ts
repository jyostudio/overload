/**
 * 从语法树提取重载声明，选择直接调用、带守卫调用或保留原调用。
 */

import { AOT_LINK } from "../constants.js";
import ts from "typescript";
import MagicString from "magic-string";

/** 可直接检查形参绑定的内联箭头函数或函数表达式。 */
type Inline = ts.ArrowFunction | ts.FunctionExpression;

/** 一条可以静态分析的固定参数分支。 */
type Branch = {
  /** 按参数位置排列的类型名称。 */
  types: string[];
  /** 注册时的实现表达式，保留原词法作用域。 */
  impl: ts.Expression;
  /** 首次提取后保存实现引用的变量名。 */
  raw?: string;
};

/** 调用点对应的本地声明或跨文件导入及其优化记录。 */
type Target = {
  /** 静态方法的接收类名；普通函数没有接收类。 */
  owner?: string;

  /** 本地声明的编译调用节点；跨模块引用不持有此节点。 */
  init?: ts.CallExpression;

  /** 存放运行时绑定信息的弱引用表变量名。 */
  registry?: string;

  /** 跨文件匹配所用的导出身份标识。 */
  remote?: string;

  /** 按分支复用已生成的守卫函数名。 */
  guards: Map<Branch, string>;

  /** 声明或导入所在的语句，用于定位辅助代码插入点。 */
  statement: ts.Statement;

  /** 按原始注册顺序记录的候选实现。 */
  branches: Branch[];

  /** 是否为未导出且仅被直接调用的局部常量。 */
  private: boolean;
};

/** 不依赖用户类声明即可识别的基本类型构造器名称。 */
const primitives = new Set(["Number", "String", "Boolean", "BigInt", "Symbol"]);

/** 根据 esbuild 加载器选择对应的 TypeScript 解析语法。 */
const kinds = {
  /** 普通 JavaScript 源码。 */
  js: ts.ScriptKind.JS,
  /** 包含 JSX 的 JavaScript 源码。 */
  jsx: ts.ScriptKind.JSX,
  /** 普通 TypeScript 源码。 */
  ts: ts.ScriptKind.TS,
  /** 包含 JSX 的 TypeScript 源码。 */
  tsx: ts.ScriptKind.TSX,
};

/**
 * 检查声明节点是否带指定修饰符。
 * @param node - 当前语法树节点。
 * @param kind - 要查找的修饰符种类。
 * @returns 具有该修饰符时为 true。
 */
function hasModifier(node: ts.HasModifiers, kind: ts.SyntaxKind): boolean {
  return !!ts.getModifiers(node)?.some(
    /**
     * 比较修饰符种类。
     * @param m - 当前修饰符节点。
     */
    (m) => m.kind === kind,
  );
}

/**
 * 按先序遍历语法树，包含起始节点本身。
 * @param node - 待遍历的根节点。
 * @param cb - 依次接收每个节点的访问函数。
 */
function visit(
  node: ts.Node,
  cb: /** 接收遍历到的语法节点。 @param node - 待遍历的根节点。 */ (node: ts.Node) => void,
): void {
  cb(node);
  ts.forEachChild(
    node,
    /**
     * 递归访问当前节点的子树。
     * @param child - 当前子节点。
     */
    (child) => visit(child, cb),
  );
}

/**
 * 从字面量语法判断基本类型，不执行表达式。
 * @param expr - 待分析的表达式节点。
 * @returns 对应的构造器名称；无法确定时返回 undefined。
 */
function literal(expr: ts.Expression): string | undefined {
  if (ts.isNumericLiteral(expr)) return "Number";
  if (ts.isStringLiteralLike(expr)) return "String";
  if (ts.isBigIntLiteral(expr)) return "BigInt";
  if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) return "Boolean";
  if (
    ts.isPrefixUnaryExpression(expr) &&
    ts.isNumericLiteral(expr.operand) &&
    (expr.operator === ts.SyntaxKind.MinusToken || expr.operator === ts.SyntaxKind.PlusToken)
  )
    return "Number";
}

/** 无法静态改写而留给运行时决议的调用点原因。 */
export type OverloadFallbackReason =
  | "optional-chain"
  | "explicit-type-arguments"
  | "spread-argument"
  | "competing-signatures"
  | "unknown-argument-type"
  | "no-matching-signature"
  | "before-declaration"
  | "declaration-internal"
  | "runtime-template"
  | "shadowed-intrinsics";

/** 全部回退原因名称，按固定顺序初始化报告字段。 */
export const FALLBACK_REASONS: readonly OverloadFallbackReason[] = [
  "optional-chain",
  "explicit-type-arguments",
  "spread-argument",
  "competing-signatures",
  "unknown-argument-type",
  "no-matching-signature",
  "before-declaration",
  "declaration-internal",
  "runtime-template",
  "shadowed-intrinsics",
];

/** 简单 TS 原始类型注解到描述符名称的映射；不推断联合、字面量或对象类型。 */
const TYPE_ANNOTATIONS: Partial<Record<ts.SyntaxKind, string>> = {
  [ts.SyntaxKind.NumberKeyword]: "Number",
  [ts.SyntaxKind.StringKeyword]: "String",
  [ts.SyntaxKind.BooleanKeyword]: "Boolean",
  [ts.SyntaxKind.BigIntKeyword]: "BigInt",
  [ts.SyntaxKind.SymbolKeyword]: "Symbol",
};

/**
 * 将简单 TS 类型注解映射为运行时分支名称。
 * @param type - 类型注解节点。
 * @returns 对应的构造器名称；不是受支持的原始类型注解时返回 undefined。
 */
function simpleType(type: ts.TypeNode | undefined): string | undefined {
  if (!type) return;
  while (ts.isParenthesizedTypeNode(type)) type = type.type;
  return TYPE_ANNOTATIONS[type.kind];
}

// 只解析从默认导入开始的完整固定签名链。任一分支依赖动态值时，放弃静态改写。

/**
 * 从 compile 调用逆向解析完整注册链。遇到动态参数或不支持的分支时放弃整条链。
 * @param expr - 待分析的表达式节点。
 * @param factories - 从本库默认导入的工厂名称集合。
 * @param allowed - 当前作用域中可静态识别的类型名集合。
 * @returns 按注册顺序排列的分支，或 undefined。
 */
function chain(expr: ts.Expression, factories: Set<string>, allowed: Set<string>): Branch[] | undefined {
  if (
    !ts.isCallExpression(expr) ||
    expr.questionDotToken ||
    expr.arguments.length ||
    !ts.isPropertyAccessExpression(expr.expression) ||
    expr.expression.name.text !== "compile"
  )
    return;
  let current = expr.expression.expression;
  const branches: Branch[] = [];
  while (ts.isCallExpression(current) && !current.questionDotToken) {
    const callee = current.expression;
    const root = ts.isIdentifier(callee) && factories.has(callee.text);
    if (
      !root &&
      (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken || callee.name.text !== "add")
    )
      return;
    if (current.arguments.length || !root) {
      const [spec, impl] = current.arguments;
      if (
        current.arguments.length !== 2 ||
        !ts.isArrayLiteralExpression(spec) ||
        !(ts.isArrowFunction(impl) || ts.isFunctionExpression(impl) || ts.isIdentifier(impl))
      )
        return;
      const types: string[] = [];
      for (const item of spec.elements) {
        if (!ts.isIdentifier(item) || !allowed.has(item.text)) return;
        types.push(item.text);
      }
      branches.unshift({
        /** 按参数位置排列的类型名称。 */
        types,
        /** 注册时的实现表达式，保留原词法作用域。 */
        impl,
      });
    }
    if (root) return branches.length ? branches : undefined;
    if (!ts.isPropertyAccessExpression(callee)) return;
    current = callee.expression;
  }
}

// 同名绑定可能造成遮蔽；无法证明唯一性时保留原始调用。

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
export const LINK_MODULE = "jyostudio-overload:bindings";

// 只分析声明，不导入或执行用户模块。

/**
 * 读取模块的具名重载导出及类静态字段，不执行用户模块。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @param id - 本次构建中用于区分模块的标识符。
 * @returns 可用于跨文件匹配的导出列表。
 */
export function exportsOf(text: string, loader: Loader, id: string): ExportInfo[] {
  const file = ts.createSourceFile("provider." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const factories = new Set<string>();
  const allowed = new Set(primitives);
  for (const s of file.statements) {
    if (
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === "@jyostudio/overload" &&
      s.importClause?.name &&
      !s.importClause.isTypeOnly
    )
      factories.add(s.importClause.name.text);
    if (ts.isClassDeclaration(s) && s.name) allowed.add(s.name.text);
  }
  const consts = new Map<string, ts.Expression>();
  const classes = new Map<string, ts.ClassDeclaration>();
  for (const s of file.statements) {
    if (
      ts.isVariableStatement(s) &&
      s.declarationList.flags & ts.NodeFlags.Const &&
      s.declarationList.declarations.length === 1
    ) {
      const d = s.declarationList.declarations[0];
      if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
    } else if (ts.isClassDeclaration(s) && s.name && !ts.getDecorators(s)?.length) {
      classes.set(s.name.text, s);
    }
  }
  const out: ExportInfo[] = [];

  /**
   * 登记可以静态解析的导出签名，保留原始分支顺序。
   * @param name - 模块对外导出的名称。
   * @param localName - 提供方模块内部声明名称。
   * @param init - 重载的初始化表达式。
   * @param member - 类的静态成员名；顶层常量无此值。
   */
  function record(name: string, localName: string, init: ts.Expression, member?: string) {
    const branches = chain(init, factories, allowed);
    if (branches)
      out.push({
        /** 模块对外导出的名称；默认导出使用 "default"。 */
        name,
        /** 类静态字段名；顶层重载常量不设置此项。 */
        member,
        /** 所有固定签名的参数类型名，按注册顺序排列。 */
        types: branches.map(
          /**
           * 读取分支声明中的形参类型名。
           * @param b - 从注册链解析出的一个分支。
           */
          (b) => b.types,
        ),
        /** 区分同名模块导出和静态字段的唯一标识。 */
        id: id + ":" + localName + (member ? "." + member : ""),
        /** 导出别名背后的本地声明名。 */
        localName,
      });
  }

  /**
   * 登记类声明中的静态重载字段。
   * @param name - 导出的类名或 "default"。
   * @param localName - 类在提供方模块内的本地名称。
   * @param cls - 类声明节点。
   */
  function recordClass(name: string, localName: string, cls: ts.ClassDeclaration) {
    for (const m of cls.members) {
      if (
        ts.isPropertyDeclaration(m) &&
        ts.isIdentifier(m.name) &&
        m.initializer &&
        hasModifier(m, ts.SyntaxKind.StaticKeyword) &&
        !ts.getDecorators(m)?.length
      )
        record(name, localName, m.initializer, m.name.text);
    }
  }

  /**
   * 按导出名登记本文件中的常量重载或类静态字段。
   * @param name - 模块对外导出的名称。
   * @param localName - 本文件内的声明名称。
   */
  function recordLocal(name: string, localName: string) {
    const init = consts.get(localName);
    if (init) {
      record(name, localName, init);
      return;
    }
    const cls = classes.get(localName);
    if (cls) recordClass(name, localName, cls);
  }

  for (const s of file.statements) {
    if (
      ts.isVariableStatement(s) &&
      hasModifier(s, ts.SyntaxKind.ExportKeyword) &&
      s.declarationList.flags & ts.NodeFlags.Const &&
      s.declarationList.declarations.length === 1
    ) {
      const d = s.declarationList.declarations[0];
      if (d.initializer && ts.isIdentifier(d.name)) record(d.name.text, d.name.text, d.initializer);
    } else if (
      ts.isClassDeclaration(s) &&
      s.name &&
      !ts.getDecorators(s)?.length &&
      (hasModifier(s, ts.SyntaxKind.ExportKeyword) || hasModifier(s, ts.SyntaxKind.DefaultKeyword))
    ) {
      const name = hasModifier(s, ts.SyntaxKind.DefaultKeyword) ? "default" : s.name.text;
      recordClass(name, s.name.text, s);
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly) {
      if (s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier)) {
        const path = s.moduleSpecifier.text;
        if (!s.exportClause) {
          out.push({
            /** 星号重导出占位，由构建插件展开目标模块的全部具名导出。 */
            name: "*",
            /** 所有固定签名的参数类型名；重导出解析前为空。 */
            types: [],
            /** 尚未解析的模块重导出标记。 */
            id: "",
            /** 目标模块路径与星号标记。 */
            reExport: {
              /** 被重导出的相对模块路径。 */
              path,
              /** 被重导出的导出名；`*` 表示全部具名成员。 */
              imported: "*",
            },
          });
        } else if (ts.isNamedExports(s.exportClause)) {
          for (const n of s.exportClause.elements) {
            if (n.isTypeOnly) continue;
            out.push({
              /** 当前模块对外使用的导出名。 */
              name: n.name.text,
              /** 所有固定签名的参数类型名；重导出解析前为空。 */
              types: [],
              /** 尚未解析的模块重导出标记。 */
              id: "",
              /** 目标模块路径与导入名。 */
              reExport: {
                /** 被重导出的相对模块路径。 */
                path,
                /** 被重导出的导出名。 */
                imported: (n.propertyName ?? n.name).text,
              },
            });
          }
        }
      } else if (s.exportClause && ts.isNamedExports(s.exportClause)) {
        for (const n of s.exportClause.elements) {
          if (n.isTypeOnly) continue;
          recordLocal(n.name.text, (n.propertyName ?? n.name).text);
        }
      }
    } else if (ts.isExportAssignment(s) && !s.isExportEquals && ts.isIdentifier(s.expression)) {
      recordLocal("default", s.expression.text);
    }
  }
  return out;
}

/**
 * 提取相对路径的具名值导入，跳过仅用于类型检查的导入。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @returns 依赖路径、导出名及其在当前模块中的绑定名。
 */
export function importsOf(text: string, loader: Loader) {
  const file = ts.createSourceFile("caller." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const list: {
    /** 依赖的模块路径。 */
    path: string;
    /** 模块导出的重载常量名或类名。 */
    name: string;
    /** 导入名称在调用方文件中的本地绑定名。 */
    local: string;
  }[] = [];
  for (const s of file.statements) {
    if (
      !ts.isImportDeclaration(s) ||
      !ts.isStringLiteral(s.moduleSpecifier) ||
      !s.moduleSpecifier.text.startsWith(".") ||
      !s.importClause ||
      s.importClause.isTypeOnly
    )
      continue;
    const names = s.importClause.namedBindings;
    if (s.importClause.name)
      list.push({
        /** 依赖的模块路径。 */
        path: s.moduleSpecifier.text,
        /** 被导入的默认导出名。 */
        name: "default",
        /** 导入名称在调用方文件中的本地绑定名。 */
        local: s.importClause.name.text,
      });
    if (names && ts.isNamedImports(names))
      for (const n of names.elements) {
        if (!n.isTypeOnly)
          list.push({
            /** 依赖的模块路径。 */
            path: s.moduleSpecifier.text,
            /** 模块导出的重载常量名或类名。 */
            name: (n.propertyName ?? n.name).text,
            /** 导入名称在调用方文件中的本地绑定名。 */
            local: n.name.text,
          });
      }
  }
  return list;
}

/**
 * 分析模块中的重载声明和调用，按可证明的类型信息选择直接调用、守卫或原始分派。
 * @param text - 当前模块未经转译的源码。
 * @param loader - 决定解析语法的源码加载器。
 * @param imports - 已解析的相对路径导入及其本地别名。
 * @param exports - 需要为跨文件调用提供绑定的导出声明。
 * @param profile - 是否在生成的守卫中统计命中与回退次数。
 * @returns 源码编辑结果及构建统计；无法可靠分析时返回 undefined。
 */
export function transform(
  text: string,
  loader: Loader,
  imports: ImportInfo[] = [],
  exports: ExportInfo[] = [],
  profile = false,
) {
  const file = ts.createSourceFile("input." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const bindings = new Map<string, number>();
  const refs = new Map<string, ts.Identifier[]>();
  const declarations = new Map<string, ts.Node[]>();
  const calls: ts.CallExpression[] = [];
  let dynamicScope = false;
  visit(
    file,
    /**
     * 记录调用、标识符引用和可能影响静态分析的动态作用域。
     * @param n - 当前访问的语法节点。
     */
    (n) => {
      if (ts.isCallExpression(n)) {
        calls.push(n);
      }
      if (ts.isWithStatement(n) || (ts.isIdentifier(n) && n.text === "eval")) dynamicScope = true;
      if (!ts.isIdentifier(n)) return;
      const p = n.parent;
      const list = refs.get(n.text) ?? [];
      list.push(n);
      refs.set(n.text, list);
      if (
        (ts.isVariableDeclaration(p) ||
          ts.isBindingElement(p) ||
          ts.isParameter(p) ||
          ts.isClassDeclaration(p) ||
          ts.isClassExpression(p) ||
          ts.isFunctionDeclaration(p) ||
          ts.isFunctionExpression(p) ||
          ts.isImportClause(p) ||
          ts.isImportSpecifier(p) ||
          ts.isNamespaceImport(p) ||
          ts.isImportEqualsDeclaration(p) ||
          ts.isEnumDeclaration(p) ||
          ts.isModuleDeclaration(p)) &&
        p.name === n
      ) {
        bindings.set(n.text, (bindings.get(n.text) ?? 0) + 1);
        const list = declarations.get(n.text) ?? [];
        list.push(p);
        declarations.set(n.text, list);
      }
    },
  );
  if (dynamicScope) return;

  /**
   * 检查名称在当前文件是否只有一处声明。
   * @param name - 待检查的类型或绑定名称。
   * @returns 仅有一个绑定时为 true。
   */
  const unique = (name: string) => bindings.get(name) === 1;
  const factories = new Set<string>();
  const allowed = new Set(
    [...primitives].filter(
      /**
       * 排除被局部声明遮蔽的内置类型名。
       * @param name - 待检查是否被局部绑定遮蔽的名称。
       */
      (name) => !bindings.has(name),
    ),
  );
  const classes = new Set<string>();
  for (const s of file.statements) {
    if (
      ts.isImportDeclaration(s) &&
      ts.isStringLiteral(s.moduleSpecifier) &&
      s.moduleSpecifier.text === "@jyostudio/overload" &&
      s.importClause &&
      !s.importClause.isTypeOnly
    ) {
      const name = s.importClause.name?.text;
      if (name && unique(name)) factories.add(name);
    }
    if (
      ts.isClassDeclaration(s) &&
      s.name &&
      !primitives.has(s.name.text) &&
      unique(s.name.text) &&
      !ts.getDecorators(s)?.length
    ) {
      classes.add(s.name.text);
      allowed.add(s.name.text);
    }
  }
  if (!factories.size && !imports.length) return;
  const targets = new Map<string, Target>();
  const callbacksWritten = new Set<Inline>();
  // 常量按所属词法块保存，避免不同方法中同名局部变量互相影响。

  const constants = new Map<ts.Node, Map<string, ts.Expression>>();
  visit(
    file,
    /**
     * 将常量初始化表达式登记在所属词法块中。
     * @param n - 当前访问的语法节点。
     */
    (n) => {
      if (!ts.isVariableStatement(n) || !(n.declarationList.flags & ts.NodeFlags.Const)) return;
      const block = n.parent;
      if (!ts.isBlock(block) && !ts.isSourceFile(block)) return;
      for (const d of n.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const locals = constants.get(block) ?? new Map<string, ts.Expression>();
        locals.set(d.name.text, d.initializer);
        constants.set(block, locals);
      }
    },
  );

  /**
   * 沿词法作用域查找调用点之前可见的常量初始化表达式。
   * @param arg - 需要查找绑定的常量标识符。
   * @returns 用于推断实参类型的表达式；有遮蔽风险时返回 undefined。
   */
  function initializer(arg: ts.Identifier): ts.Expression | undefined {
    // 分支语句也可能遮蔽外层常量；同名绑定只在直接所属的词法块内推断。

    const global = constants.get(file)?.get(arg.text);
    if (global && unique(arg.text) && global.end < arg.pos) return global;
    for (let s: ts.Node | undefined = arg.parent; s; s = s.parent) {
      const init = constants.get(s)?.get(arg.text);
      if (init) return init.end < arg.pos ? init : undefined;
      if (
        ts.isFunctionLike(s) ||
        ts.isCatchClause(s) ||
        ts.isForStatement(s) ||
        ts.isForInStatement(s) ||
        ts.isForOfStatement(s)
      )
        return;
      if ((ts.isBlock(s) || ts.isCaseBlock(s)) && !unique(arg.text)) return;
    }
  }
  const callbacks = new Map<Inline, Branch>();

  /**
   * 记录重载声明及其内联实现之间的对应关系。
   * @param name - 要登记的函数名或类静态字段名。
   * @param init - 重载的初始化表达式。
   * @param statement - 包含重载定义的顶层声明语句。
   * @param owner - 静态成员所属的类名；普通函数省略。
   */
  function register(name: ts.Identifier, init: ts.Expression, statement: ts.Statement, owner?: string) {
    const branches = chain(init, factories, allowed);
    if (!branches || !ts.isCallExpression(init)) return;
    const local =
      !owner &&
      !hasModifier(statement as ts.VariableStatement, ts.SyntaxKind.ExportKeyword) &&
      refs.get(name.text)!.every(
        /**
         * 确认名称只用于自身声明或直接调用。
         * @param id - 本地标识符的一次引用。
         */
        (id) => id === name || (ts.isCallExpression(id.parent) && id.parent.expression === id),
      );
    targets.set(owner ? owner + "." + name.text : name.text, {
      /** 静态方法的接收类名；普通函数没有接收类。 */
      owner,
      /** 声明或导入所在的语句，用于定位辅助代码插入点。 */
      statement,
      /** 本地声明的编译调用节点；跨模块引用不持有此节点。 */
      init,
      /** 按原始注册顺序记录的候选实现。 */
      branches,
      /** 是否为未导出且仅被直接调用的局部常量。 */
      private: local,
      /** 按分支复用已生成的守卫函数名。 */
      guards: new Map(),
    });
    for (const branch of branches) {
      if (ts.isArrowFunction(branch.impl) || ts.isFunctionExpression(branch.impl))
        callbacks.set(branch.impl, branch);
    }
  }
  for (const s of file.statements) {
    if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of s.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer || !unique(d.name.text)) continue;
        if (s.declarationList.declarations.length === 1) register(d.name, d.initializer, s);
      }
    }
    if (ts.isClassDeclaration(s) && s.name && classes.has(s.name.text)) {
      for (const member of s.members) {
        if (
          ts.isPropertyDeclaration(member) &&
          member.initializer &&
          ts.isIdentifier(member.name) &&
          hasModifier(member, ts.SyntaxKind.StaticKeyword) &&
          !ts.getDecorators(member)?.length
        ) {
          register(member.name, member.initializer, s, s.name.text);
        }
      }
    }
  }
  const localCount = targets.size;
  for (const entry of imports) {
    if (!unique(entry.local)) continue;
    const decl = file.statements.find(
      /**
       * 查找声明此本地别名的导入语句。
       * @param s - 准备检查的顶层语句。
       */
      (s): s is ts.ImportDeclaration =>
        ts.isImportDeclaration(s) &&
        !!s.importClause &&
        !s.importClause.isTypeOnly &&
        (s.importClause.name?.text === entry.local ||
          (!!s.importClause.namedBindings &&
            ts.isNamedImports(s.importClause.namedBindings) &&
            s.importClause.namedBindings.elements.some(
              /**
               * 匹配调用文件使用的导入名称。
               * @param n - 导入声明中的一个名称绑定。
               */
              (n) => !n.isTypeOnly && n.name.text === entry.local,
            ))),
    );
    if (!decl) continue;
    const key = entry.local + (entry.member ? "." + entry.member : "");
    if (entry.member) classes.add(entry.local);
    const branches = entry.types.map(
      /**
       * 将导出签名还原为调用方可识别的分支。
       * @param types - 提供方签名中按位置排列的类型名。
       */
      (types) => ({
        /** 按参数位置排列的类型名称。 */
        types: types.map(
          /**
           * 将提供方本地类名替换为调用方导入后的本地名称。
           * @param t - 提供方使用的类型名。
           */
          (t) => (t === (entry.localName ?? entry.name) ? entry.local : t),
        ),
        /** 注册时的实现表达式，保留原词法作用域。 */
        impl: decl.moduleSpecifier,
      }),
    );
    targets.set(key, {
      /** 是否为未导出且仅被直接调用的局部常量。 */
      private: false,
      /** 按原始注册顺序记录的候选实现。 */
      branches,
      /** 按分支复用已生成的守卫函数名。 */
      guards: new Map(),
      /** 声明或导入所在的语句，用于定位辅助代码插入点。 */
      statement: decl,

      /** 静态方法的接收类名；普通函数没有接收类。 */
      owner: entry.member ? entry.local : undefined,
      /** 跨文件匹配所用的导出身份标识。 */
      remote: entry.id,
    });
  }
  if (!targets.size) return;
  // 解构赋值、循环或嵌套写入可能使形参推断失效，发现写入就放弃该回调的推断。

  for (const callback of callbacks.keys()) {
    visit(
      callback,
      /**
       * 识别可能使回调参数推断失效的赋值或循环。
       * @param n - 当前访问的语法节点。
       */
      (n) => {
        if (
          (ts.isBinaryExpression(n) &&
            n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
          ts.isForInStatement(n) ||
          ts.isForOfStatement(n) ||
          ts.isPostfixUnaryExpression(n) ||
          (ts.isPrefixUnaryExpression(n) &&
            (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken))
        )
          callbacksWritten.add(callback);
      },
    );
  }

  /**
   * 读取最近词法绑定上的简单原始类型注解。
   * @param arg - 需要查找绑定注解的标识符。
   * @returns 受支持的原始类型名；没有注解、注解不受支持或绑定来自导入/函数时返回 undefined。
   */
  function annotationOf(arg: ts.Identifier): string | undefined {
    for (let scope: ts.Node | undefined = arg.parent; scope; scope = scope.parent) {
      if (ts.isBlock(scope) || ts.isModuleBlock(scope) || ts.isSourceFile(scope)) {
        for (const statement of scope.statements) {
          if (ts.isVariableStatement(statement)) {
            for (const d of statement.declarationList.declarations) {
              if (ts.isIdentifier(d.name) && d.name.text === arg.text) return simpleType(d.type);
            }
          } else if (ts.isFunctionDeclaration(statement) && statement.name?.text === arg.text) {
            return;
          } else if (ts.isClassDeclaration(statement) && statement.name?.text === arg.text) {
            return;
          } else if (ts.isImportDeclaration(statement) && statement.importClause) {
            if (statement.importClause.name?.text === arg.text) return;
            const names = statement.importClause.namedBindings;
            if (names && ts.isNamespaceImport(names) && names.name.text === arg.text) return;
            if (names && ts.isNamedImports(names) && names.elements.some((n) => n.name.text === arg.text))
              return;
          } else if (ts.isEnumDeclaration(statement) && statement.name.text === arg.text) {
            return;
          }
        }
      } else if (ts.isFunctionLike(scope)) {
        const parameters = (scope as ts.FunctionLikeDeclaration).parameters;
        if (parameters) {
          for (const p of parameters) {
            if (ts.isIdentifier(p.name) && p.name.text === arg.text) return simpleType(p.type);
          }
        }
      } else if (ts.isCatchClause(scope)) {
        const variable = scope.variableDeclaration;
        if (variable && ts.isIdentifier(variable.name) && variable.name.text === arg.text)
          return simpleType(variable.type);
      } else if (ts.isForStatement(scope) || ts.isForInStatement(scope) || ts.isForOfStatement(scope)) {
        const init = scope.initializer;
        if (init && ts.isVariableDeclarationList(init)) {
          for (const d of init.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === arg.text) return simpleType(d.type);
          }
        }
      }
    }
  }

  /**
   * 读取本地函数声明或函数表达式的简单返回类型注解。
   * @param callee - 调用表达式中的被调用者。
   * @returns 受支持的原始返回类型名；无法唯一确定本地函数时返回 undefined。
   */
  function returnAnnotation(callee: ts.Expression): string | undefined {
    if (!ts.isIdentifier(callee)) return;
    const decls = declarations.get(callee.text);
    if (decls?.length !== 1 || !unique(callee.text)) return;
    const decl = decls[0];
    if (ts.isFunctionDeclaration(decl) || ts.isFunctionExpression(decl)) return simpleType(decl.type);
    if (ts.isVariableDeclaration(decl) && decl.initializer) {
      const init = decl.initializer;
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return simpleType(init.type);
    }
  }

  /**
   * 结合字面量、局部常量、构造表达式及回调参数推断实参。
   * @param arg - 调用点的实参表达式。
   * @returns 候选类型名；需要运行时判断时返回 undefined。
   */
  function infer(arg: ts.Expression): string | undefined {
    while (ts.isParenthesizedExpression(arg) || ts.isNonNullExpression(arg)) arg = arg.expression;
    if (ts.isAsExpression(arg) || ts.isTypeAssertionExpression(arg)) return simpleType(arg.type);
    const primitive = literal(arg);
    if (primitive) return primitive;
    if (ts.isCallExpression(arg)) {
      const result = returnAnnotation(arg.expression);
      if (result) return result;
    }
    if (ts.isNewExpression(arg) && ts.isIdentifier(arg.expression) && classes.has(arg.expression.text))
      return arg.expression.text;
    if (!ts.isIdentifier(arg)) return;
    const init = initializer(arg);
    if (init && init.end < arg.pos) {
      if (literal(init) || ts.isNewExpression(init)) return infer(init);
      if (
        ts.isCallExpression(init) ||
        ts.isAsExpression(init) ||
        ts.isTypeAssertionExpression(init)
      ) {
        const fromInit = infer(init);
        if (fromInit) return fromInit;
      }
    }
    const annotation = annotationOf(arg);
    if (annotation) return annotation;
    // 描述符只能提示可能的类型。运行时仍要检查实际值，不能跨嵌套函数推断。

    for (let scope: ts.Node = arg.parent; scope; scope = scope.parent) {
      if (!ts.isFunctionLike(scope)) continue;
      if (!ts.isArrowFunction(scope) && !ts.isFunctionExpression(scope)) return;
      const branch = callbacks.get(scope);
      if (!branch || callbacksWritten.has(scope)) return;
      const index = scope.parameters.findIndex(
        /**
         * 寻找与实参同名且不收集剩余参数的形参。
         * @param p - 当前回调的形参节点。
         */
        (p) => !p.dotDotDotToken && ts.isIdentifier(p.name) && p.name.text === arg.text,
      );
      if (
        index < 0 ||
        scope.parameters.some(
          /**
           * 排除带显式接收者声明的回调。
           * @param p - 当前回调的形参节点。
           */
          (p) => ts.isIdentifier(p.name) && p.name.text === "this",
        )
      )
        return;
      // 不同方法可复用形参名，只检查当前回调内的遮蔽和写入。

      const param = scope.parameters[index];
      for (const id of refs.get(arg.text)!) {
        if (id === param.name || id.pos < scope.pos || id.end > scope.end) continue;
        const p = id.parent;
        if (
          (ts.isBindingElement(p) ||
            ts.isVariableDeclaration(p) ||
            ts.isParameter(p) ||
            ts.isClassDeclaration(p) ||
            ts.isFunctionDeclaration(p)) &&
          p.name === id
        )
          return;
        if (
          ts.isPostfixUnaryExpression(p) ||
          ts.isPrefixUnaryExpression(p) ||
          (ts.isBinaryExpression(p) &&
            p.left === id &&
            p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            p.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
        )
          return;
      }
      return branch.types[index];
    }
  }

  const code = new MagicString(text);
  const reasons = Object.fromEntries(
    FALLBACK_REASONS.map(
      /**
       * 初始化每种回退原因的计数。
       * @param reason - 回退原因名称。
       */
      (reason) => [reason, 0],
    ),
  ) as Record<OverloadFallbackReason, number>;
  let serial = 0,
    direct = 0,
    guarded = 0,
    fallback = 0,
    linked = 0,
    crossFile = 0;

  /**
   * 生成不与源码标识符冲突的辅助变量名。
   * @param prefix - 辅助标识符的前缀。
   * @returns 带唯一序号的名称。
   */
  function fresh(prefix: string): string {
    let name: string;
    do {
      name = prefix + serial++;
    } while (refs.has(name));
    return name;
  }

  let shared: string | undefined;

  /**
   * 按需插入虚拟模块的导入语句，同一文件只插入一次。
   * @returns 当前文件中共享弱引用表的变量名。
   */
  function sharedTable(): string {
    if (!shared) {
      shared = fresh("__jyoShared");
      const first = file.statements.find(
        /**
         * 跳过文件开头的指令字符串。
         * @param s - 模块顶层的一条语句。
         */
        (s) => !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)),
      )!;
      code.appendLeft(first.getStart(file), `import { slots as ${shared} } from '${LINK_MODULE}';\n`);
    }
    return shared;
  }

  /**
   * 在编译调用处插入运行时绑定回调，供守卫检查函数身份和生命周期。
   * @param target - 需要生成运行时绑定的重载声明。
   * @param table - 存放函数身份与实现读取器的弱引用表名称。
   */
  function link(target: Target, table: string): void {
    const open = target.init!.getChildren(file).find(
      /**
       * 定位编译参数列表的左括号。
       * @param c - 调用表达式的直接子节点。
       */
      (c) => c.kind === ts.SyntaxKind.OpenParenToken,
    )!;
    const data = target.remote ? `[${JSON.stringify(target.remote)}, read, fast]` : "[null, read, fast]";
    code.appendLeft(open.end, `${JSON.stringify(AOT_LINK)}, (fn, read, fast) => ${table}.set(fn, ${data})`);
  }
  // 虚拟模块仅由本次打包共享。克隆或替换后的函数不会继承原入口的弱引用记录。

  const linkedTargets = new Set<string>();
  for (const e of exports) {
    if (e.reExport) continue;
    const localName = e.localName ?? e.name;
    const key = localName + (e.member ? "." + e.member : "");
    if (linkedTargets.has(key)) continue;
    const target = targets.get(key);
    if (!target?.init || target.private) continue;
    target.remote = e.id;
    target.registry = sharedTable();
    link(target, target.registry);
    linkedTargets.add(key);
    linked++;
  }

  /**
   * 为指定分支生成守卫。先读取接收者和当前方法，再依次求值实参；失效时调用当前方法。
   * @param target - 调用点对应的重载声明。
   * @param branch - 待优化的固定签名分支。
   * @returns 生成的守卫函数名称。
   */
  function guard(target: Target, branch: Branch): string {
    const existing = target.guards.get(branch);
    if (existing) return existing;
    const start = target.statement.getStart(file);
    if (!target.registry) {
      if (target.remote) target.registry = sharedTable();
      else {
        const id = (target.registry = fresh("__jyoSlots"));
        code.appendLeft(start, `const ${id} = new WeakMap();\n`);
        link(target, id);
      }
    }
    const name = fresh("__jyoGuard");
    const args = branch.types.map(
      /**
       * 为守卫生成按位置编号的形参名。
       * @param _ - 该位置的描述符，仅使用其位置编号。
       * @param i - 当前元素的索引，从零开始。
       */
      (_, i) => `a${i}`,
    );
    const params = ["self", "current", ...args].join(", ");
    const index = target.branches.indexOf(branch);
    // 仅精确的基本类型分支能使用快速表。销毁时原地清空；旧版运行时没有该表。

    const primitive = target.branches.every(
      /**
       * 确认当前分支只包含基本类型。
       * @param b - 当前候选分支。
       */
      (b) =>
        b.types.every(
          /**
           * 检查该位置的类型名称是否属于内置基本类型。
           * @param t - 当前分支的形参类型名。
           */
          (t) => primitives.has(t),
        ),
    );
    const tests =
      branch.types
        .map(
          /**
           * 生成对应位置的原始值检查表达式。
           * @param t - 要生成类型检查的基本类型名。
           * @param i - 当前元素的索引，从零开始。
           */
          (t, i) => `typeof a${i} === '${t.toLowerCase()}'`,
        )
        .join(" && ") || "true";
    const identity = target.remote ? `slot && slot[0] === ${JSON.stringify(target.remote)}` : "slot";
    const select = primitive
      ? `slot[2] && ${tests} ? slot[2][${index}] : slot[1](${index}, arguments)`
      : `slot[1](${index}, arguments)`;
    const count = profile
      ? `  const stats = globalThis[Symbol.for('@jyostudio/overload:stats')] ??= {hits:0, misses:0};\n  if (kernel) stats.hits++; else stats.misses++;\n`
      : "";
    const values = args.join(", ");
    const invoke = target.owner
      ? `Reflect.apply(kernel || current, self, [${values}])`
      : `(kernel || current)(${values})`;
    // 先读取接收者和当前方法，再按原顺序求值用户实参。
    code.appendLeft(
      start,
      `function ${name}(${params}) {\n` +
        `  const slot = ${target.registry}.get(current);\n` +
        `  const kernel = ${identity} && (${select});\n` +
        count +
        `  return ${invoke};\n}\n`,
    );
    target.guards.set(branch, name);
    return name;
  }

  /**
   * 在原作用域捕获实现函数，不移动闭包，也不重复求值。
   * @param branch - 待优化的固定签名分支。
   * @param statement - 包含重载定义的顶层声明语句。
   * @returns 保存实现引用的局部变量名。
   */
  function capture(branch: Branch, statement: ts.Statement): string {
    if (branch.raw) return branch.raw;
    const raw = fresh("__jyoKernel");
    // 在原位置捕获实现。逗号表达式避免为匿名函数推断新名称，不移动闭包，也不重复求值。

    code.appendLeft(statement.getStart(file), `let ${raw};\n`);
    code.appendLeft(branch.impl.getStart(file), `(${raw} = (0, `);
    code.prependLeft(branch.impl.end, "))");
    return (branch.raw = raw);
  }
  for (const call of calls) {
    const callee = call.expression;
    const key = ts.isIdentifier(callee)
      ? callee.text
      : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
        ? callee.expression.text + "." + callee.name.text
        : undefined;
    if (!key) continue;
    const target = targets.get(key);
    if (!target) continue;
    fallback++;
    if (call.questionDotToken || callee.flags & ts.NodeFlags.OptionalChain) {
      reasons["optional-chain"]++;
      continue;
    }
    if (call.typeArguments) {
      reasons["explicit-type-arguments"]++;
      continue;
    }
    if (call.arguments.some(ts.isSpreadElement)) {
      reasons["spread-argument"]++;
      continue;
    }
    // 同类型双参数已有专用运行时模板，不重复生成守卫。

    const peers = target.branches.filter(
      /**
       * 筛选实参数量相同的竞争分支。
       * @param b - 当前候选分支。
       */
      (b) => b.types.length === call.arguments.length,
    );
    if (
      peers.length > 1 &&
      peers.some(
        /**
         * 检查分支是否含有需要运行时判断的类。
         * @param b - 当前候选分支。
         */
        (b) =>
          b.types.some(
            /**
             * 判断目标类型是否超出基本类型范围。
             * @param t - 竞争签名的形参类型名。
             */
            (t) => !primitives.has(t),
          ),
      )
    ) {
      reasons["competing-signatures"]++;
      continue;
    }
    const inferred = call.arguments.map(infer);
    const branch = target.branches.find(
      /**
       * 核对参数数量和每个位置的推断结果。
       * @param b - 当前候选分支。
       */
      (b) =>
        b.types.length === inferred.length &&
        b.types.every(
          /**
           * 逐项核对推断类型与声明类型。
           * @param t - 该位置的声明类型名。
           * @param i - 当前元素的索引，从零开始。
           */
          (t, i) => inferred[i] === t,
        ),
    );
    if (!branch) {
      reasons[inferred.some((t) => t === undefined) ? "unknown-argument-type" : "no-matching-signature"]++;
      continue;
    }
    // 后声明的绑定可能仍在暂时性死区，保留提前访问的原行为。
    if (call.pos < target.statement.pos) {
      reasons["before-declaration"]++;
      continue;
    }
    if (target.private && call.end <= target.statement.end) {
      reasons["declaration-internal"]++;
      continue;
    }
    // 静态初始化可能早于赋值。回调即使稍后执行，也需要读取当时的绑定。

    if (call.end <= target.statement.end) {
      let parent: ts.Node | undefined = call.parent;
      while (parent && !ts.isFunctionLike(parent)) parent = parent.parent;
      if (
        !parent ||
        !(ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) ||
        !callbacks.has(parent)
      ) {
        reasons["declaration-internal"]++;
        continue;
      }
    }
    // 只有未逃逸的局部常量和确定的基本类型实参才允许绕过生命周期检查。类名或回调标注不足以证明安全。

    const certain = call.arguments.every(
      /**
       * 判断实参是否来自可确定的基本类型字面量。
       * @param arg - 调用点的实参表达式。
       */
      (arg) => {
        if (literal(arg)) return true;
        const init = ts.isIdentifier(arg) && initializer(arg);
        return !!init && !!literal(init);
      },
    );
    if (
      target.private &&
      certain &&
      target.branches.every(
        /**
         * 检查直接调用是否只涉及基本类型分支。
         * @param b - 当前候选分支。
         */
        (b) =>
          b.types.every(
            /**
             * 确认当前位置不需要类或用户匹配器检查。
             * @param t - 当前形参的类型名。
             */
            (t) => primitives.has(t),
          ),
      )
    ) {
      code.overwrite(callee.getStart(file), callee.end, capture(branch, target.statement));
      direct++;
    } else {
      const [first, second] = branch.types;
      if (
        target.branches.length === 1 &&
        branch.types.length === 2 &&
        first === second &&
        (first === "Number" || classes.has(first))
      ) {
        reasons["runtime-template"]++;
        continue;
      }
      if (
        bindings.has("Reflect") ||
        bindings.has("WeakMap") ||
        (profile && (bindings.has("globalThis") || bindings.has("Symbol")))
      ) {
        reasons["shadowed-intrinsics"]++;
        continue;
      }
      const name = guard(target, branch);
      const open = call.getChildren(file).find(
        /**
         * 定位原始调用的左括号，保留实参求值顺序。
         * @param c - 原调用的直接子节点。
         */
        (c) => c.kind === ts.SyntaxKind.OpenParenToken,
      )!;
      const receiver = target.owner ?? "void 0";
      code.overwrite(callee.getStart(file), callee.end, name);
      code.appendLeft(open.end, `${receiver}, ${callee.getText(file)}${call.arguments.length ? ", " : ""}`);
      if (!target.init) crossFile++;
      guarded++;
    }
    fallback--;
  }
  return {
    /** 保存源码及位置映射的编辑结果。 */
    code,
    /** 识别到的本地固定签名重载声明数。 */
    declarations: localCount,
    /** 静态改写为原始实现的调用点数。 */
    direct,
    /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
    guarded,
    /** 识别到但交给原有分派器执行的调用点数。 */
    fallback,
    /** 跨文件守卫调用点数，已包含在 guarded 中。 */
    crossFile,
    /** 当前模块中已建立跨文件运行时绑定的声明数。 */
    linked,
    /** 各回退原因对应的调用点数，总和等于 fallback。 */
    reasons,
  };
}
