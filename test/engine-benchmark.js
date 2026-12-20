import assert from 'node:assert/strict';
import { build } from 'esbuild';
import plugin from '@jyostudio/overload/esbuild';
import overload from '@jyostudio/overload';
const jobs = [];
for (const enabled of [false, true]) {
  let report;
  const out = await build({
    /** 本次打包使用的入口文件。 */
    entryPoints: ['test/fixtures/math-consumer.js'],
    /** 是否合并依赖模块。 */
    bundle: true,
    /** 是否写入磁盘，关闭时直接检查内存中的产物。 */
    write: false,
    /** 产物的模块格式。 */
    format: 'esm',
    /** 是否压缩构建产物。 */
    minify: true,

    /** 参与本次构建的插件。 */
    plugins: enabled
      ? [
          plugin({
            /** 接收构建统计的回调。 */
            onReport: /** 执行向量或矩阵运算。 @param r - 当前结果记录。 */ (r) => {
              report = r;
            },
          }),
        ]
      : [],
  });
  const mod = await import(
    'data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].contents).toString('base64')
  );
  if (enabled) {
    assert.ok(report.crossFile > 0);
    console.log(report);
  }
  jobs.push([
    enabled ? 'guarded AOT' : 'runtime',
    /** 执行向量或矩阵运算。 @param n - 数字实参。 */ (n) => mod.batch(n),
  ]);
}
class V {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param x - 待检查的输入值。
   * @param y - 第二个输入值。
   * @param z - 第三个坐标分量。
   */
  constructor(x, y, z) {
    Object.assign(this, {
      /** 示例对象的横坐标或测试值。 */
      x,
      /** 纵坐标分量。 */
      y,
      /** 高度分量。 */
      z,
    });
  }
}
const list = Array.from(
  {
    /** 用于生成样本的元素数量。 */
    length: 1024,
  },
  /** 执行向量或矩阵运算。 @param _ - 未使用的元素值。 @param i - 当前索引。 */ (_, i) =>
    new V(Math.sin(i), Math.cos(i), i % 31),
);

/**
 * 计算两个三维向量的点积。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * 计算向量分量和与标量的乘积。
 * @param a - 左侧操作数。
 * @param s - 字符串实参。
 */
const scale = (a, s) => a.x * s + a.y * s + a.z * s;
const matrix = new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);

/**
 * 计算矩阵变换后的分量和。
 * @param v - 用于该分支的输入值。
 * @param m - 参与变换的矩阵。
 */
const transform = (v, m) => v.x * (m[0] + m[3] + m[6]) + v.y * (m[1] + m[4] + m[7]) + v.z * (m[2] + m[5] + m[8]);
const op = overload([V, V], dot).add([V, Number], scale).add([V, Float64Array], transform);
const fast = op.clone().compile();

/**
 * 循环执行点积、标量运算和矩阵变换并累加结果。
 * @param fn - 要执行的函数。
 * @param n - 数字实参。
 */
function loop(fn, n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const v = list[i & 1023];
    s += fn(v, list[(i + 7) & 1023]) + fn(v, 1.5) + fn(v, matrix);
  }
  return s;
}

/**
 * 按操作数类型选择原生计算函数。
 * @param v - 用于该分支的输入值。
 * @param b - 右侧操作数。
 */
const native = (v, b) => (typeof b === 'number' ? scale(v, b) : b instanceof V ? dot(v, b) : transform(v, b));
for (const [name, fn] of [
  ['native', native],
  ['dynamic', op],
  ['compiled', fast],
])
  jobs.push([name, /** 执行向量或矩阵运算。 @param n - 数字实参。 */ (n) => loop(fn, n)]);
const n = 16384,
  clock = process.threadCpuUsage;
const results = jobs.map(/** 执行向量或矩阵运算。 @param input - 当前场景的执行任务。 */ ([, job]) => job(n));
assert.equal(results[0], results[1]);
assert.equal(results[2], results[3]);
assert.equal(results[2], results[4]);
let sink = 0;
const times = jobs.map(/** 执行向量或矩阵运算。 */ () => []);
for (let r = 0; r < 14; r++)
  for (let i = 0; i < jobs.length; i++) {
    const j = (i + r) % jobs.length,
      start = clock ? clock() : performance.now();
    sink += jobs[j][1](n);
    const dt = clock ? clock(start) : performance.now() - start;
    if (r >= 3) times[j].push((clock ? (dt.user + dt.system) * 1000 : dt * 1e6) / n / (j < 2 ? 2 : 3));
  }
console.log(process.version, clock ? 'CPU ns/op' : 'wall ns/op');
for (let i = 0; i < jobs.length; i++)
  console.log(
    i < 2 ? 'cross-file' : 'vector/matrix',
    jobs[i][0],
    times[i]
      .sort(/** 按数值升序排列采样结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a - b)[5]
      .toFixed(2),
  );
console.log('checksum', sink);
