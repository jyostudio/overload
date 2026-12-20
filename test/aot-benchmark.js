import assert from 'node:assert/strict';
import { build } from 'esbuild';
import plugin from '@jyostudio/overload/esbuild';

// 使用相同浏览器产物配置和公共调用入口，对照插件启用前后的实际开销。

/**
 * 按指定优化设置构建向量样例并返回可重复执行的计时任务。
 * @param enabled - 是否启用构建期优化。
 */
async function load(enabled) {
  const output = await build({
    /** 本次打包使用的入口文件。 */
    entryPoints: ['test/fixtures/aot-vector.ts'],
    /** 产物的模块格式。 */
    format: 'esm',
    /** 产物需要兼容的运行环境。 */
    target: 'es2022',

    /** 是否合并依赖模块。 */
    bundle: true,
    /** 是否压缩构建产物。 */
    minify: true,
    /** 是否写入磁盘，关闭时直接检查内存中的产物。 */
    write: false,
    /** 构建目标平台。 */
    platform: 'browser',

    /** 参与本次构建的插件。 */
    plugins: enabled
      ? [
          plugin({
            /** 接收构建统计的回调。 */
            onReport: /** 比较启用与关闭构建优化的结果。 @param r - 当前结果记录。 */ (r) =>
              console.log('auto', r),
          }),
        ]
      : [],
  });
  const code = Buffer.from(output.outputFiles[0].contents).toString('base64');
  const { Vec, workload } = await import('data:text/javascript;base64,' + code + '#' + enabled);
  const vectors = Array.from(
    {
      /** 用于生成样本的元素数量。 */
      length: 1024,
    },
    /** 比较启用与关闭构建优化的结果。 @param _ - 未使用的元素值。 @param i - 当前索引。 */ (_, i) =>
      new Vec(Math.sin(i), Math.cos(i * 2), (i % 317) / 317),
  );
  return /** 比较启用与关闭构建优化的结果。 @param k - 右侧向量数组的索引偏移量。 */ (k) => workload(vectors, k);
}
const jobs = [await load(false), await load(true)];
for (let k = 0; k < 1024; k++) assert.equal(jobs[0](k), jobs[1](k));
const clock = process.threadCpuUsage;
const samples = [[], []];
let sink = 0;
for (let round = 0; round < 14; round++) {
  for (const index of [round & 1, 1 - (round & 1)]) {
    const run = jobs[index];
    const start = clock ? clock() : performance.now();
    let sum = 0;
    for (let k = 0; k < 512; k++) sum += run(k);
    const dt = clock ? clock(start) : performance.now() - start;
    const ns = clock ? (dt.user + dt.system) * 1000 : dt * 1e6;
    if (round >= 3) samples[index].push(ns / (512 * 1024));
    sink += sum;
  }
}
const [base, auto] = samples.map(
  /** 比较启用与关闭构建优化的结果。 @param row - 当前采样数据行。 */ (row) =>
    row.sort(/** 按数值升序排列采样结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a - b)[5],
);
console.log(process.version, process.arch, clock ? 'CPU ns/vector' : 'wall ns/vector', {
  /** 未启用优化时的单次平均耗时。 */
  base,
  /** 自动优化后的平均单次耗时。 */
  auto,
  /** 对照耗时与优化后耗时的比值。 */
  speedup: base / auto,
  /** 防止无用计算被消除的累加值。 */
  sink,
});
