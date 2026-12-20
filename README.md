# @jyostudio/overload

`@jyostudio/overload` 为 JavaScript 和 TypeScript 提供运行时函数重载。你可以为同一个函数注册多种参数组合。调用时，库会根据实参的数量和类型选择最匹配的实现。

## 引用

浏览器

```HTML
<script type="importmap">
  {
    "imports": {
      "@jyostudio/overload": "https://unpkg.com/@jyostudio/overload"
    }
  }
</script>
```

Node.js / TypeScript

```bash
npm install @jyostudio/overload
```

库使用 TypeScript 编写，发布产物是 ESM（`dist/*.js` + `dist/*.d.ts`），浏览器与 Node.js 引用方式一致。

## 可选：使用 esbuild 优化重载调用

在构建项目中安装 `npm i -D esbuild@^0.25 typescript@^5.6`。插件使用 TypeScript 解析 JavaScript 和 TypeScript 源码，仅在构建时运行。使用打包产物的项目无需安装插件。

通过 esbuild 的 `build()` 或 `context()` 接入插件：

```js
import { build } from 'esbuild';
import overloadPlugin from '@jyostudio/overload/esbuild';

await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/index.js',
  sourcemap: true,
  plugins: [overloadPlugin()],
});
```

插件识别从 `@jyostudio/overload` 默认导入、以 `.compile()` 结束的固定签名注册链。启用 `bundle: true` 后，还可以分析通过相对路径具名导入的重载常量和类静态字段，包括使用 `as` 声明的别名。

构建报告将识别到的调用点分为三类：

- `direct`：仅对没有导出、别名或生命周期操作的局部常量重载，在基本类型实参可确定时直接调用实现。假设未篡改 JS 内置构造器。
- `guarded`：对可以预测分支的公开函数、静态方法等，调用时核对原函数身份、存活状态和实参类型。如果方法已替换、销毁或有动态类型钩子，就按普通 JS 调用规则执行本次读到的函数。接收者、属性读取和参数求值顺序与原调用一致。
- `fallback`：类型未知、展开实参、同参数个数的类签名竞争等情况保留运行时决议。已有双数字或同类双对象专用模板的单签名也可以直接保留，避免重复检查。

使用 `overloadPlugin({ onReport: console.log })` 查看构建统计。`modules` 和 `declarations` 分别统计识别到的模块和声明。`crossFile` 是 `guarded` 中的跨文件调用点数。未识别的声明和间接调用不计入报告。

- **运行时统计**：设置 `profile: true` 后，首次执行守卫时会创建 `globalThis[Symbol.for("@jyostudio/overload:stats")]`。读取其中的 `hits` 和 `misses` 可查看实际命中和回退次数。默认关闭统计。
- **文件范围**：`include` 和 `exclude` 匹配绝对路径，排除规则优先。插件跳过 `node_modules`、声明文件和已有 `sourceMappingURL` 的文件。多个插件处理同一文件时，esbuild 采用首个返回内容的 `onLoad`。

```js
import overload from '@jyostudio/overload';
export class Vec {
  constructor(x, y) { this.x = x; this.y = y; }
  static dot = overload([Vec, Vec], (a, b) => a.x*b.x + a.y*b.y).compile();
  static square = overload([Vec], v => Vec.dot(v, v)).compile();
}
```

此例的 `dot` 已有双对象专用模板，插件保留 `Vec.dot(v, v)`。给 `Vec.dot` 赋新函数后，`Vec.square` 会调用新实现；若仍指向已销毁的函数，调用会抛出相同的错误。

运行 `npm run build` 后用 `npm run test:aot` 验证压缩、作用域、生命周期、Source Map 和增量构建，用 `npm run bench:aot` 比较同一向量样例打包后的调用成本。计时不含构建时间。

## 用法

### 基础

```ts
import overload from "@jyostudio/overload";

const fn = overload()
  .add([], () => "空参数调用")
  .add([String], (str) => `字符串调用: ${str}`)
  .add([Number], (num) => `数字调用: ${num}`)
  .add([String, Number], (str, num) => `字符串 + 数字: ${str}, ${num}`);

fn();              // 空参数调用
fn("abc");         // 字符串调用: abc
fn(123);           // 数字调用: 123
fn("abc", 123);    // 字符串 + 数字: abc, 123

fn(true);
// Error: 方法 (匿名) 调用错误
// 参数1：预期 String 但得到 Boolean。

fn(123, "abc");
// Error: 方法 (匿名) 调用错误
// 参数1：预期 String 但得到 Number。
// 参数2：预期 Number 但得到 String。

fn("abc", 123, true);
// Error: 方法 (匿名) 不存在 3 个参数的重载。
```

也可以用 `overload(types, fn)` 一步创建带默认签名的重载：

```ts
const fn = overload([String], (s) => `hello ${s}`);
```

### 纯 JavaScript、运行时特化与原始函数

浏览器可直接在 `<script type="module">` 中使用下面的代码（从仓库根目录提供静态文件）。Node.js ESM 或配置了 import map 时，也可以从 `@jyostudio/overload` 导入。调用方无需 TypeScript、打包器或编译插件。

```js
import overload from "./dist/index.js";

class Vec3 {
  constructor(x, y, z) { Object.assign(this, { x, y, z }); }
}
function dotKernel(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
const builder = overload([Vec3, Vec3], dotKernel);
const dot = builder.compile();
const a = new Vec3(1, 2, 3);
console.log(dot(a, a)); // 14

// 在已知参数类型的内层循环之外，取一次原始函数。
const rawDot = dot.get(Vec3, Vec3);
console.log(rawDot === dotKernel, rawDot(a, a)); // true 14
```

- 普通重载可继续 `.add()`，注册新签名会清除历史命中。常见 0～4 参数调用保留最近命中及最多 3 个其他形状；纯原始值调用还有有界缓存。数组与函数实参回到完整决议，避免数组元素、数组子类或可调用对象互相污染。
- `.compile()` 在运行时锁定当前注册集合，包括原 builder 的别名；之后 `.add()`、`.any()` 抛出 `TypeError`。使用它的返回值，重复调用返回同一函数。固定签名按参数个数分组，简单签名使用预设模板或提前填充缓存，复杂匹配仍保留完整决议。核心分派不使用 `eval` 或 `new Function`；可选 JSON Schema 模块的 Ajv 有自己的代码生成要求。
- `.get(...types)` 按注册签名查找，不按实参选最佳候选；找不到抛出 `RangeError`，不调用 `.any()`。例如 `.get()` 查空签名，`.get([String, Number])` 查一个联合参数，`.get({ params: Number })` 查有类型的剩余参数。原函数没有绑定 `this`，也不会校验、转换、补默认值或展开数组。仅在调用方能保证输入时使用。
- 自定义匹配器和已声明的转换钩子走完整决议。请保持已注册类型的原型链稳定。数学库建议对外暴露重载，内部直接调用计算函数，或让一次调用处理整批数据。

### 从已编译的重载扩展新版本

`clone()` 复制当前注册的签名和 `.any()` 兜底，始终返回可继续 `.add()` 的构建器。普通构建器和 `.compile()` 的返回值都可以克隆。副本有自己的注册表、缓存和编译状态；实现函数、匹配器和对象类型的默认值仍按引用共享。

```js
const oldAdd = overload([Number, Number], (a, b) => a + b).compile();
const nextAdd = oldAdd.clone()
  .add([String, String], (a, b) => a + b)
  .compile();

// 仅当旧版本归自己管理、所有调用方都已切换后才销毁它。
oldAdd.destroy();
nextAdd(1, 2);     // 3
nextAdd('a', 'b'); // 'ab'
```

`destroy()` 一次销毁整个重载实例，释放它持有的签名、处理函数、兜底和缓存引用。原构建器及其编译入口同时失效，调用或操作它们会抛出 `TypeError`；重复销毁无副作用。已克隆的副本及先前由 `.get()` 取得的原始函数仍然有效。扩展第三方共享重载时只需 `.clone()`，保留原实例给其他调用方使用。

### 兜底函数

没有任何签名适用时，可以落到 `any` 兜底：

```ts
const fn = overload()
  .add([], () => "空参数调用")
  .any((...params) => `兜底: ${params.length} 个参数`);

fn();               // 空参数调用
fn(123, "abc");     // 兜底: 2 个参数
```

`.any()` 只在没有签名匹配时调用。如果多个签名匹配但无法确定唯一的最佳实现，调用仍会抛出歧义错误。

### 自定义类型与继承

```ts
class A {}
class B extends A {}

const fn = overload()
  .add([A], () => "用 A 调用")
  .add([B], () => "用 B 调用")
  .add([A, B], (a, b) => "用 A + B 调用");

fn(new A());         // 用 A 调用
fn(new B());         // 用 B 调用（B 比 A 更具体，与注册顺序无关）
fn(new A(), new B()); // 用 A + B 调用

fn(new B(), new A());
// Error: 方法 (匿名) 调用错误
// 参数2：预期 B 但得到 A。
```

`B` 继承自 `A`，所以 `new B()` 可以匹配 `[A]` 和 `[B]`。即使先注册 `[A]`，调用 `fn(new B())` 时也会优先选择精确匹配的 `[B]`。

### 通配符 `*` 与联合类型

```ts
const fn = overload().add(["*", String], (any, str) => "任意类型 + 字符串调用");
fn(1, "abc");
fn(true, "abc");
fn(1, 1); // Error: 参数2：预期 String 但得到 Number。
```

```ts
const fn = overload().add(
  [
    [String, Number],
    [Boolean, null],
    ["*", null],
  ],
  function (strOrNum, boolOrNull, anyOrNull) {
    console.log(strOrNum, boolOrNull, anyOrNull);
  }
);

fn("abc", true, 1);
fn(1, false, "abc");
fn("abc", null, 1);
fn("abc", null, null);

fn(true, 1, null);
// Error: 方法 (匿名) 调用错误
// 参数1：预期 String、Number 但得到 Boolean。
// 参数2：预期 Boolean、null 但得到 Number。
```

- `"*"`：匹配任意**非 null** 值（包括 `undefined`）。
- `[T1, T2]`：联合类型，实参匹配任一成员即可。
- `null`：单独匹配 `null`；`undefined`：单独匹配 `undefined`。

### 参数类型描述符

| 写法 | 含义 |
| --- | --- |
| `Number` / `String` / `Boolean` / `Symbol` / `BigInt` | JS 原始类型（`Number` 也接受 `NaN`/`Infinity`；`"number"` 等 typeof 名称与对应构造器等价） |
| `Function` / `Array` / `Object` | 函数 / 数组 / 顶层对象类型 |
| 自定义类（`A`、`B`） | `instanceof` 匹配，支持子类向上转型与“更具体者优先” |
| `null` / `undefined` | 仅匹配对应值 |
| `"*"` | 任意非 `null` 值 |
| `"number"` 等 typeof 名称 | `"number"`、`"string"` 等与对应构造器等价；`"object"` 按 `typeof` 匹配 |
| `[String, Number]` | 联合类型 |
| `{ params: T }` | 有类型的 `params`（元素类型为 `T`） |
| `{ type: T, optional: true, default?: ... }` | 可选参数（可带默认值） |
| `"..."` | 接受任意数量、任意类型的剩余参数 |
| 带 `##INNER_TYPE_FN##` 方法的对象 | 自定义匹配器（如内置 `JSONSchema`） |

#### `null` 与 `undefined` 的匹配规则

- `Object` 接受除 `undefined` 外的所有值，包括原始值、函数和 `null`。字符串描述符 `"object"` 只接受 `typeof value === "object"` 的值。
- `"*"` 接受除 `null` 外的所有值，包括 `undefined`。
- `String`、`Function`、`Array` 和自定义类接受 `null`，由实现函数处理。
- `Number`、`Boolean`、`Symbol` 和 `BigInt` 不接受 `null`。

### 不定参数与 `params`

用 `"..."` 接收任意类型的剩余参数，必须放在签名末尾：

```ts
const fn = overload().add([String, "..."], (first, ...rest) => console.log(first, rest));

fn("abc", 1, 2, 3); // "abc" [1, 2, 3]
fn("abc", "bcd", 1, 2); // "abc" ["bcd", 1, 2]
```

有类型的 `params` 使用 `{ params: T }`（必须放在最后）：

```ts
const sum = overload().add(
  [String, { params: Number }],
  (label, ...nums) => `${label}: ${nums.reduce((a, b) => a + b, 0)}`
);

sum("sum", 1, 2, 3); // sum: 6 —— 展开形
sum("sum", [4, 5]);  // sum: 9 —— 正规形（传入元素类型匹配的数组）

sum("sum", 1, "x");
// Error: 参数3：预期 Number 但得到 String。
```

传入元素类型匹配的数组时，库会先展开数组，再将元素逐个传给实现函数。因此上例中的两种调用都能在 `nums` 中直接取得数字。

### 可选参数

```ts
const fn = overload()
  .add(
    [String],
    (s) => `Hello ${s}`
  )
  .add(
    [String, { type: String, optional: true, default: "!" }],
    (s, suffix) => `Hello ${s}${suffix}`
  );

fn("nivk");      // Hello nivk（不需要补默认值的重载优先）
fn("nivk", "?"); // Hello nivk?
```

- 可选参数后不能再出现必选参数（注册时抛 `SyntaxError`）。
- 省略可选参数时，实现函数收到 `default` 指定的值；未提供 `default` 时收到 `undefined`。
- 如果多个签名都需要补默认值，库不会根据省略参数的数量决定优先级。

### 如何选择重载

当多个签名都能接收实参时，库会逐个位置比较匹配情况。具体类型优先于通配符，精确匹配优先于需要转换的匹配。如果一个签名在所有位置上都不比另一个差，并且至少有一个位置更匹配，就优先选择它。

如果逐项比较仍然平手，库会依次考虑以下条件：

1. 优先选择无需展开剩余参数的签名。
2. 如果都需要展开，优先选择由剩余参数接收的实参更少的签名。
3. 优先选择参数类型更具体的签名。
4. 优先选择不需要补默认值的签名。

下面两个签名各有一个位置精确匹配，另一个位置只匹配基类。两者互有优势，调用会抛出歧义错误：

```ts
class A {}
class B extends A {}

const fn = overload()
  .add([A, B], () => "候选一")
  .add([B, A], () => "候选二");

fn(new B(), new B());
// Error: 方法 (匿名) 的调用存在歧义，无法确定最佳重载：
// 候选 1：(A, B)
// 候选 2：(B, A)
```

传入 `null` 时，`[String]` 比 `[Object]` 更具体，因此优先选择 `[String]`。如果候选是 `[String]` 和 `[Array]`，两者都接受 `null`，但没有一个更具体，调用会抛出歧义错误。

### 用户定义转换 `⇄`

当实参不能直接匹配目标类型时，若目标类型定义了静态 `"⇄"` 转换函数，会尝试用它转换；转换结果必须真正匹配目标类型，否则该候选不适用：

```ts
class A {
  constructor(value) {
    this.value = value;
  }

  static ["⇄"](...params) {
    // 首次调用时把 ⇄ 换成一个真正的重载转换器
    A["⇄"] = overload([B], function (b) {
      return new A(b.aaa);
    });

    return A["⇄"].apply(this, params);
  }
}

class B {
  aaa = 123;
}

const fn = overload().add([A], (a) => console.log(a instanceof A, a.value));
fn(new B()); // true 123
```

决议器先记录转换计划。以本库重载函数实现的 `⇄` 可以按输入签名排除不适用的转换。精确签名胜出时不执行其他候选的转换函数。普通 JS 转换器可以返回从主入口导入的 `NO_CONVERSION` 表示不适用，返回不匹配的结果也会淘汰该候选。用户代码主动抛出的异常会正常传播。多个按值判断的候选无法区分时，仍可能需要试转换；同一次调用按参数位置和目标类型复用转换结果，生成诊断不会再次执行转换器。

### 运行时类型与 TS 提示

- `Number`、`String`、`Boolean`、`BigInt`、`Symbol` 形参收到对应原始值（包括有类型 `params` 的数组元素）。`Object` 和 `*` 保留原对象。`*` 在具体类型可用时让位。
- 可选参数显式声明 `default` 时，注册阶段校验其类型，连显式 `default: undefined` 也要满足描述符。没有声明默认值时，省略的参数仍补 `undefined`。
- 类接受 `null`，由实现函数自行处理。带 `##INNER_TYPE##` 标记的集合构造器要求实例的 `@@INNER_TYPE@@` 与声明的元素类型身份一致；不扫描集合内容，不缓存依赖实例标记的判定。
- TS 对适用签名按类型包含关系选择更具体的返回值；无法区分的签名会保留联合类型。TS 的结构类型无法完全表达 JS 原型身份、动态转换和按值判断的自定义匹配器，最终结果由运行时决定。

### JSON Schema 支持（使用 ajv）

```ts
import overload from "@jyostudio/overload";
import JSONSchema from "@jyostudio/overload/json-schema";

const schema = new JSONSchema({
  type: "object",
  properties: {
    foo: { type: "integer" },
    bar: { type: "string" },
  },
  required: ["foo"],
  additionalProperties: false,
});

const fn = overload().add([schema], (obj) => {
  console.log("验证通过了！", obj);
});

fn({ foo: 1, bar: "abc" }); // 验证通过了！

fn({ foo: "abcdef", bar: true });
// Error: 方法 (匿名) 调用错误
// 参数1：预期 JSONSchema 但得到 Object。
// 附加信息：
// JSON Schema 校验错误：
// [ ... ]
```

`JSONSchema` 作为自定义匹配器比 `Object` 更具体，因此当同时注册 `[schema]` 与 `[Object]` 时，通过 schema 校验的实参优先走 `[schema]`，校验失败时落到 `[Object]`。

### 在类中使用

```js
import overload from "@jyostudio/overload";

class A {
  // 惰性创建，避免解析期外部类型尚未初始化的问题
  fn1(...params) {
    A.prototype.fn1 = overload()
      .add([], function () {})
      .add([String], function (s) {});

    return A.prototype.fn1.apply(this, params);
  }

  static staticFn1(...params) {
    A.staticFn1 = overload().add([], function () {});
    return A.staticFn1.apply(this, params);
  }
}
```

### TypeScript

```ts
import overload from "@jyostudio/overload";

const fn = overload()
  .add([String], (s) => s.toUpperCase())
  .add([Number, Number], (a, b) => a + b)
  .add([String, { params: Number }], (label, ...nums) => `${label}: ${nums.length}`)
  .add([String, { type: Number, optional: true, default: 1 }], (s, n) => s + (n ?? 0));

const a: number = fn(1, 2);
const b: string = fn("x");
const c: string = fn("x", 1, 2, 3);
```

`add` 的 `const` 泛型会保留数组/描述符字面量类型，`MapArgs` 据此推导实现函数的参数类型。类型定义随包发布（入口 `dist/index.d.ts`；内部模块声明位于 `dist/types/`、`dist/overload/`、`dist/matchers/`、`dist/decorators/`）。

按需从 `@jyostudio/overload/json-schema` 导入 JSON Schema 校验器，从 `@jyostudio/overload/decorator` 导入设置器装饰器。

#### setter 类型校验装饰器

```ts
import { checkSetterType, lazyCheckSetterType } from "@jyostudio/overload/decorator";

class A {
  #value = 0;

  @checkSetterType(Number)
  set value(v) {
    this.#value = v;
  }

  @lazyCheckSetterType(() => Number)
  set lazyValue(v) {
    this.#value = v;
  }
}
```

`lazyCheckSetterType` 在 setter 第一次被调用时才计算类型。

## 目录结构

```
src/
├── index.ts                 # 包入口：默认导出与公共再导出
├── constants.ts             # 匹配器标记常量
├── aot/                     # esbuild 插件和源码转换
├── types/
│   ├── descriptors.ts       # 类型描述符定义、校验与类别判定
│   ├── type-system.ts       # 精确匹配、隐式转换、子类型、特异性、用户转换
│   └── overload.ts          # MapRuntimeType / MapArgs / OverloadBuilder 等类型级推导
├── overload/
│   ├── conversion.ts        # 内置匹配、延迟转换和转换结果复用
│   ├── parameters.ts        # 签名规范化（params / 可选参数 / 重复签名判定）
│   ├── resolution.ts        # 筛选适用签名、比较候选并选择最佳实现
│   ├── diagnostics.ts       # 调用错误与歧义错误信息
│   ├── memo.ts              # 运行时特化、单态及多态缓存
│   └── factory.ts           # createOverload / overload 工厂与分派器
├── matchers/
│   └── json-schema.ts       # JSONSchema 自定义匹配器（ajv）
└── decorators/
    └── setter-check.ts      # setter 参数类型检查装饰器
```

构建产物：

- `dist/index.js`、`dist/jsonSchema.js`、`dist/decorator.js`：esbuild 打包的 ESM 入口
- `dist/aot/esbuild.js`：可选的 esbuild 构建插件
- `dist/index.d.ts` 及 `dist/types/`、`dist/overload/`、`dist/matchers/`、`dist/decorators/`：`tsc` 生成的声明文件

## 开发

```bash
npm run typecheck   # tsc --noEmit 类型检查
npm run build       # esbuild 打包 dist/*.js + tsc 生成 dist/**/*.d.ts
npm test            # Node 测试（test/test_add_method.ts、test/resolution.test.ts）
npm run test:diff   # 普通 / compile / esbuild 构建差分测试
npm run test:gc     # Node --expose-gc 验证销毁和克隆后的引用释放
npm run bench:engine # 跨文件调用与向量、标量、矩阵混合签名基准
npm run bench:math  # Vec3 点积：直接、动态、compile、get、批量
npm run bench       # 性能基准：原生实现 vs 重载实现（23 种调用方式，median ns/op + 倍率）
npm run doc         # typedoc 生成 docs/
```

性能基准脚本在 [test/benchmark.js](test/benchmark.js)：覆盖固定签名、Object/自定义类/继承、typeof 分派、类型轮换、多签名、参数个数、联合类型、通配符、null 最具体类型、无类型剩余参数、有类型 params 展开/正规形、可选参数、any 兜底、用户定义转换、JSONSchema、this 绑定、失败路径与冷启动等场景；每个场景与等价手写原生函数对比，自动校准迭代次数、7 次采样取中位数，并同时输出 ns/op、ops/s 与倍率。

`test/test.js` 是可在浏览器中通过 `test/index.html` 运行的测试；Node 测试文件使用 Node 原生 TypeScript 类型擦除（Node.js ≥ 22.18 / 23.6 可直接运行 `.ts`）。

## 许可证

MIT License

Copyright (c) 2024 nivk
