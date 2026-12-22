import assert from 'node:assert/strict';
import { SourceMap } from 'node:module';
import { readFile } from 'node:fs/promises';
import { build, context } from 'esbuild';
import plugin from '@jyostudio/overload/esbuild';

const js = 'test/fixtures/aot-safe.js';
const ts = 'test/fixtures/aot-vector.ts';
const settings = {
  /** 是否合并依赖模块。 */
  bundle: true,
  /** 产物的模块格式。 */
  format: 'esm',
  /** 构建目标平台。 */
  platform: 'browser',
  /** 是否写入磁盘，关闭时直接检查内存中的产物。 */
  write: false,

  /** 产物需要兼容的运行环境。 */
  target: 'es2022',
  /** 用于确定输出和映射位置的文件名。 */
  outfile: 'dist/aot-test.js',
  /** 源码映射生成方式。 */
  sourcemap: 'external',
  /** 是否生成用于检查模块依赖的元数据。 */
  metafile: true,
};
let instance = 0;

/**
 * 汇总报告中各回退原因计数。
 * @param report - 构建报告。
 */
const sumReasons = (report) => Object.values(report.reasons).reduce((a, b) => a + b, 0);

/**
 * 打包测试入口，检查源码映射并加载生成的模块。
 * @param entry - 构建入口文件路径。
 * @param options - 插件选项；为空时只执行原生构建。
 * @param minify - 是否压缩生成代码。
 */
async function compile(entry, options, minify = false) {
  let report;
  const plugins = options
    ? [
        plugin({
          ...options,
          /** 接收构建统计的回调。 */
          onReport: /** 验证构建产物的调用行为。 @param r - 本轮构建的调用点统计。 */ (r) => {
            report = r;
          },
        }),
      ]
    : [];
  const result = await build({
    ...settings,
    /** 本次打包使用的入口文件。 */
    entryPoints: [entry],
    /** 参与本次构建的插件。 */
    plugins,
    /** 是否压缩构建产物。 */
    minify,
  });
  const code = result.outputFiles.find(
    /** 验证构建产物的调用行为。 @param f - 测试函数。 */ (f) => f.path.endsWith('.js'),
  ).text;
  const map = JSON.parse(
    result.outputFiles.find(/** 验证构建产物的调用行为。 @param f - 测试函数。 */ (f) => f.path.endsWith('.map'))
      .text,
  );
  const url = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64') + '#' + instance++;
  const mod = await import(url);
  assert.ok(
    !Object.keys(result.metafile.inputs).some(
      /** 验证构建产物的调用行为。 @param k - 右侧向量数组的索引偏移量。 */ (k) =>
        /typescript|magic-string|aot\/esbuild/.test(k),
    ),
  );
  const original = await readFile(entry, 'utf8');
  const index = map.sources.findIndex(
    /** 验证构建产物的调用行为。 @param s - 字符串实参。 */ (s) => s.endsWith(entry.split('/').pop()),
  );
  assert.ok(index >= 0);
  assert.equal(map.sourcesContent[index], original);
  if (entry === js) {
    const offset = code.indexOf('aot-source-probe');
    assert.ok(offset > 0);
    const lines = code.slice(0, offset).split('\n');
    const mapping = new SourceMap(map).findEntry(lines.length - 1, lines.at(-1).length);
    assert.equal(
      mapping.originalLine,
      original
        .split('\n')
        .findIndex(
          /** 验证构建产物的调用行为。 @param l - 待检查的源码行。 */ (l) => l.includes('aot-source-probe'),
        ),
    );
  }
  return {
    /** 已加载的测试模块。 */
    mod,
    /** 打包后的代码文本。 */
    code,
    /** 本次构建的插件统计。 */
    report,
  };
}

for (const mode of ['safe', 'engine'])
  assert.throws(
    /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
      plugin({
        /** 用于检查旧模式配置是否会被拒绝。 */
        mode,
      }),
    /mode/,
  );
for (const minify of [false, true]) {
  const native = await compile(js, null, minify);
  const safe = await compile(js, {}, minify);
  assert.equal(safe.report.direct, 5);
  assert.equal(safe.report.guarded, 2);
  assert.ok(safe.report.fallback >= 2);
  assert.equal(sumReasons(safe.report), safe.report.fallback);
  if (!minify) assert.match(safe.code, /__jyoKernel[1-9]\d*\(3, step\)/);
  for (const { mod } of [native, safe]) {
    assert.deepEqual(mod.values(), [7, 'a:b', 0, -1, 8]);
    assert.equal(mod.dynamic('x'), 'x:x');
    assert.equal(mod.spread([3, 4]), 7);
    assert.equal(
      mod.shadow(/** 验证构建产物的调用行为。 @param n - 数字实参。 */ (n) => n + 1),
      3,
    );
    assert.equal(mod.mutable(), 7);
    assert.equal(mod.optionalCall(), 8);
    assert.throws(mod.fail, /aot-source-probe/);
    assert.equal(mod.publicCall(), 6);
    const fork = mod.exposed
      .clone()
      .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length)
      .compile();
    mod.exposed.destroy();
    mod.alias.destroy();
    assert.throws(mod.publicCall, /已销毁/);
    assert.throws(mod.aliasCall, /已销毁/);
    assert.equal(fork('ab'), 2);
  }
  const baseline = await compile(ts, null, minify);
  const guarded = await compile(
    ts,
    {
      /** 需要优化的文件路径规则。 */
      include: /aot-vector/,
    },
    minify,
  );
  assert.equal(guarded.report.direct, 0);
  assert.ok(guarded.report.guarded >= 3);
  assert.ok(guarded.report.fallback >= 2);
  assert.equal(sumReasons(guarded.report), guarded.report.fallback);
  assert.ok(guarded.report.reasons['competing-signatures'] >= 1);
  assert.ok(guarded.report.reasons['no-matching-signature'] >= 1);
  assert.ok(guarded.report.reasons['runtime-template'] >= 1);
  if (!minify) {
    assert.match(guarded.code, /__jyoGuard\d+\([^)]*\.scale, 3\)/);
    assert.match(guarded.code, /\.dot\((\w+), \1\)/);
  }
  for (const { mod } of [baseline, guarded]) {
    assert.deepEqual(mod.run(), [14, 6, 6, 1]);
    assert.equal(mod.derived(), 'child');
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => mod.check('no'), /预期/);
    assert.equal(mod.Vec.dot.get(mod.Vec, mod.Vec)(new mod.Vec(1, 0, 0), new mod.Vec(3, 1, 1)), 3);
    assert.equal(mod.check(3), 6);
    const { Vec } = mod;
    const v = new Vec(1, 2, 3);
    const original = Vec.dot;
    const clone = original
      .clone()
      .add([String, String], /** 处理签名 [String, String] 的测试调用。 */ () => 42)
      .compile();

    /**
     * 验证构建产物的调用行为。
     * @param a - 左侧操作数。
     * @param b - 右侧操作数。
     */
    Vec.dot = function (a, b) {
      assert.equal(this, Vec);
      return a.x + b.z + 100;
    };
    assert.equal(Vec.square(v), 104);
    Vec.dot = clone;
    original.destroy();
    assert.equal(Vec.square(v), 14);
    Vec.dot = original;
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => Vec.square(v), /已销毁/);
    Vec.dot = clone;
    let reads = 0;
    Object.defineProperty(Vec, 'dot', {
      /** 是否允许再次替换该属性描述符。 */
      configurable: true,
      /** 记录获取静态方法时的读取次数。 */
      get() {
        reads++;
        return clone;
      },
    });
    assert.equal(Vec.square(v), 14);
    assert.equal(reads, 1);
    clone.destroy();
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => Vec.square(v), /已销毁/);
    const previous = Vec.scale;

    /**
     * 验证构建产物的调用行为。
     * @param n - 数字实参。
     */
    Vec.scale = function (n) {
      return this.bias + n;
    };
    assert.equal(mod.scaleCall(), 5);
    Vec.scale = previous
      .clone()
      .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length)
      .compile();
    previous.destroy();
    assert.equal(mod.scaleCall(), 6);
    Vec.scale = previous;
    assert.throws(mod.scaleCall, /已销毁/);
    mod.Vec.scale.destroy();
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => mod.check(3), /已销毁/);
  }
  console.log('AOT minify=%s JS=%j TS=%j', minify, safe.report, guarded.report);
}
for (const minify of [false, true]) {
  const file = 'test/fixtures/aot-guards.js';
  const original = await compile(file, null, minify);
  const transformed = await compile(file, {}, minify);
  assert.ok(transformed.report.guarded >= 2);
  for (const { mod } of [original, transformed]) {
    const { Box, events, invoke, inner } = mod;
    const initial = Box.read;
    assert.equal(invoke(), 17);
    assert.deepEqual(events.splice(0), ['argument', 'kernel']);
    const clone = initial
      .clone()
      .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length)
      .compile();
    let current = initial;
    Object.defineProperty(Box, 'read', {
      /** 记录获取静态方法时的读取次数。 */
      get() {
        events.push('getter');
        return current;
      },
    });
    mod.setHook(
      /** 验证构建产物的调用行为。 */ () => {
        /**
         * 验证构建产物的调用行为。
         * @param x - 待检查的输入值。
         */
        current = function (x) {
          return this.bias + x.n + 1;
        };
      },
    );
    assert.equal(invoke(), 17);
    assert.deepEqual(events.splice(0), ['getter', 'argument', 'kernel']);
    assert.equal(invoke(), 18);
    assert.deepEqual(events.splice(0), ['getter', 'argument']);
    current = clone;
    mod.setHook(/** 验证构建产物的调用行为。 */ () => clone.destroy());
    assert.throws(invoke, /已销毁/);
    assert.deepEqual(events.splice(0), ['getter', 'argument']);
    current = initial;
    mod.setHook(undefined);
    assert.equal(
      inner.get(Box)({
        /** 测试数据中的数字字段。 */
        n: 7,
      }),
      110,
    );
    assert.deepEqual(events.splice(0), ['getter', 'convert', 'argument', 'kernel']);
    assert.equal(invoke(), 17);
    assert.equal(inner(null), -1);
    initial.destroy();
    assert.throws(invoke, /已销毁/);
  }
}
for (const minify of [false, true]) {
  const file = 'test/fixtures/aot-consumer.ts';
  const native = await compile(file, null, minify);
  const optimized = await compile(file, {}, minify);
  assert.equal(optimized.report.direct, 0);
  assert.equal(optimized.report.guarded, 15);
  assert.equal(optimized.report.fallback, 0);
  assert.equal(sumReasons(optimized.report), optimized.report.fallback);
  for (const { mod } of [native, optimized]) {
    assert.equal(mod.namedCall(), 'named:1');
    assert.equal(mod.renamedCall(), 'aliased:x');
    assert.equal(mod.defaultCall(), 'default:true');
    assert.equal(mod.boxCall(), 6);
    assert.equal(mod.reBoxCall(), 'box:a');
    assert.equal(mod.aliasDefaultCall(), 5);
    assert.equal(mod.widgetCall(), 4);
    assert.equal(mod.helperCall(), 4);
    assert.equal(mod.barrelWidgetCall(), 6);
    assert.deepEqual(mod.barrelCalls(), ['named:2', 'aliased:y', 8, 'box:z', 'default:false', 3]);
  }
  const { exposed } = optimized.mod;
  const previousScore = exposed.Box.score;
  exposed.Box.score = function (n) {
    assert.equal(this, exposed.Box);
    return n + 100;
  };
  assert.equal(optimized.mod.boxCall(), 103);
  exposed.Box.score = previousScore;
  assert.equal(optimized.mod.boxCall(), 6);
  exposed.named.destroy();
  assert.throws(optimized.mod.namedCall, /已销毁/);
  // 桶重导出指向同一运行时函数，销毁后通过另一别名调用同样会被拒绝。
  assert.throws(optimized.mod.barrelCalls, /已销毁/);
  const typedFile = 'test/fixtures/aot-typed.ts';
  const typedNative = await compile(typedFile, null, minify);
  const typed = await compile(typedFile, {}, minify);
  assert.equal(typed.report.direct, 0);
  assert.equal(typed.report.guarded, 6);
  assert.equal(typed.report.fallback, 0);
  assert.equal(sumReasons(typed.report), typed.report.fallback);
  for (const { mod } of [typedNative, typed]) {
    assert.equal(mod.viaParam(3), 'n:3');
    assert.equal(mod.viaParam('x'), 's:x');
    assert.equal(mod.viaAnnotation(), 'n:2');
    assert.equal(mod.viaAs('ok'), 's:ok');
    assert.equal(mod.viaAs(5), 'n:5');
    assert.equal(mod.viaReturn(), 's:ok:n:41');
    assert.equal(mod.viaLet(), 'n:5');
  }
  const unsupportedFile = 'test/fixtures/aot-unsupported.ts';
  const unsupportedNative = await compile(unsupportedFile, null, minify);
  const unsupported = await compile(unsupportedFile, {}, minify);
  assert.equal(unsupported.report.direct, 0);
  assert.equal(unsupported.report.guarded, 0);
  assert.equal(unsupported.report.fallback, 6);
  assert.equal(unsupported.report.reasons['optional-chain'], 1);
  assert.equal(unsupported.report.reasons['explicit-type-arguments'], 1);
  assert.equal(unsupported.report.reasons['spread-argument'], 1);
  assert.equal(unsupported.report.reasons['unknown-argument-type'], 2);
  assert.equal(unsupported.report.reasons['runtime-template'], 1);
  assert.equal(sumReasons(unsupported.report), unsupported.report.fallback);
  for (const { mod } of [unsupportedNative, unsupported]) {
    assert.equal(mod.optionalCall(2), 'n:2');
    assert.equal(mod.genericCall(3), 'n:3');
    assert.equal(mod.spreadCall([4]), 'n:4');
    assert.equal(mod.unknownArg('a'), 's:a');
    assert.equal(mod.unknownArg(5), 'n:5');
    assert.equal(mod.propertyArg({ n: 6 }), 'n:6');
    assert.equal(mod.templateCall(7), 8);
  }
  const shadowedFile = 'test/fixtures/aot-shadowed.ts';
  const shadowed = await compile(shadowedFile, {}, minify);
  assert.equal(shadowed.report.direct, 0);
  assert.equal(shadowed.report.guarded, 0);
  assert.equal(shadowed.report.fallback, 1);
  assert.equal(shadowed.report.reasons['shadowed-intrinsics'], 1);
  assert.equal(shadowed.mod.call(2), 4);
  // 命名空间导入与 `export default <表达式>` 不在支持矩阵内，保持原调用且运行时正确。
  const namespaceFile = 'test/fixtures/aot-namespace.ts';
  const namespaceNative = await compile(namespaceFile, null, minify);
  const namespace = await compile(namespaceFile, {}, minify);
  assert.equal(namespace.report.direct, 0);
  assert.equal(namespace.report.guarded, 0);
  assert.equal(namespace.report.fallback, 0);
  for (const { mod } of [namespaceNative, namespace]) {
    assert.equal(mod.namespaceCall(), 'named:1');
    assert.equal(mod.namespaceHelperCall(), 'box:a');
    assert.equal(mod.defaultExprCall(), 3);
  }
}
const skip = await compile(js, {
  /** 不参与优化的文件路径规则。 */
  exclude: /aot-safe/,
});
assert.equal(skip.report.direct, 0);
const reports = [];
const ctx = await context({
  ...settings,
  /** 本次打包使用的入口文件。 */
  entryPoints: [js],
  /** 参与本次构建的插件。 */
  plugins: [
    plugin({
      /** 接收构建统计的回调。 */
      onReport: /** 验证构建产物的调用行为。 @param r - 本轮构建的调用点统计。 */ (r) => reports.push(r),
    }),
  ],
});
try {
  await ctx.rebuild();
  await ctx.rebuild();
} finally {
  await ctx.dispose();
}
assert.equal(reports.length, 2);
assert.deepEqual(reports[0], reports[1]);
console.log('AOT integration: JS, TS, lifecycle, inheritance, sourcemaps and rebuilds passed');
