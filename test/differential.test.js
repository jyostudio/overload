import assert from 'node:assert/strict';
import { build } from 'esbuild';
import plugin from '@jyostudio/overload/esbuild';
import overload from '@jyostudio/overload';

/**
 * 使用指定的压缩和优化选项构建差分测试模块。
 * @param entry - 构建入口文件路径。
 * @param optimized - 是否安装重载优化插件。
 * @param minify - 是否压缩生成代码。
 */
async function bundle(entry, optimized, minify) {
  let report;
  const output = await build({
    /** 本次打包使用的入口文件。 */
    entryPoints: [entry],
    /** 是否合并依赖模块。 */
    bundle: true,
    /** 产物的模块格式。 */
    format: 'esm',
    /** 是否写入磁盘，关闭时直接检查内存中的产物。 */
    write: false,
    /** 是否压缩构建产物。 */
    minify,

    /** 参与本次构建的插件。 */
    plugins: optimized
      ? [
          plugin({
            /** 是否生成运行时命中与回退计数。默认关闭，以免影响基准测试。 */
            profile: true,
            /** 接收构建统计的回调。 */
            onReport: /** 比较不同分派入口的可观察结果。 @param r - 当前结果记录。 */ (r) => {
              report = r;
            },
          }),
        ]
      : [],
  });
  const mod = await import(
    'data:text/javascript;base64,' +
      Buffer.from(output.outputFiles[0].contents).toString('base64') +
      '#' +
      Math.random()
  );
  return {
    /** 已加载的测试模块。 */
    mod,
    /** 本次构建的插件统计。 */
    report,
  };
}
const dynamic = overload(
  [Number],
  /** 处理签名 [Number] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) => v + 1,
).add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => (s == null ? -1 : s.length));
const compiled = dynamic.clone().compile();

/**
 * 将执行结果或异常转换为可对照的数据。
 * @param fn - 要执行的函数。
 * @param x - 待检查的输入值。
 */
const run = (fn, x) => {
  try {
    return ['ok', fn(x)];
  } catch (e) {
    return ['error', e.name, e.message.split('\n')[0]];
  }
};
let comparisons = 0;
for (const minify of [false, true]) {
  const base = await bundle('test/fixtures/math-consumer.js', false, minify);
  const statKey = Symbol.for('@jyostudio/overload:stats');
  delete globalThis[statKey];
  const optimized = await bundle('test/fixtures/math-consumer.js', true, minify);
  assert.ok(optimized.report.crossFile >= 3, JSON.stringify(optimized.report));
  for (const { mod } of [base, optimized]) {
    const { measure, V, score, constants, batch } = mod;
    const numberSite = mod.viaNumber.get(Number);
    const stringSite = mod.viaString.get(String);
    assert.deepEqual(constants(), [2, 4]);
    assert.equal(batch(1000), 6000);
    for (let i = 0; i < 64; i++)
      for (const value of [i, 'x'.repeat(i), null, undefined, false, new Number(i), new String('x'), [], {}]) {
        const expected = run(dynamic, value);
        assert.deepEqual(run(compiled, value), expected);
        assert.deepEqual(run(measure, value), expected);
        assert.deepEqual(run(numberSite, value), expected);
        assert.deepEqual(run(stringSite, value), expected);
        comparisons += 4;
      }
    assert.equal(score(), 12);
    const old = V.score;

    /**
     * 比较不同分派入口的可观察结果。
     * @param v - 用于该分支的输入值。
     */
    V.score = function (v) {
      return this.scalar + v.x;
    };
    assert.equal(score(), 3);
    V.score = old
      .clone()
      .add([Number], /** 处理签名 [Number] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x)
      .compile();
    old.destroy();
    assert.equal(score(), 12);
    V.score.destroy();
    assert.throws(score, /已销毁/);
    measure.destroy();
    assert.throws(constants, /已销毁/);
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => numberSite(2), /已销毁/);
  }
  const stats = globalThis[statKey];
  assert.ok(stats.hits >= 2000 && stats.misses >= 3, JSON.stringify(stats));
  console.log('cross-module', optimized.report, stats);
  delete globalThis[statKey];
}
console.log('Dispatch comparisons passed:', comparisons);
