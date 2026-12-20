import assert from 'node:assert/strict';
import overload from '../dist/index.js';

// 使用相同输入和独立调用位置，让引擎有机会内联原始内核。
class Vec3 {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param i - 当前索引。
   */
  constructor(i) {
    this.x = Math.sin(i);
    this.y = Math.cos(2 * i);
    this.z = (i % 317) / 317;
  }
}
const size = 1024;
const left = Array.from(
  {
    /** 用于生成样本的元素数量。 */
    length: size,
  },
  /** 计算向量测试数据。 @param _ - 未使用的元素值。 @param i - 当前索引。 */ (_, i) => new Vec3(i + 1),
);
const right = Array.from(
  {
    /** 用于生成样本的元素数量。 */
    length: size,
  },
  /** 计算向量测试数据。 @param _ - 未使用的元素值。 @param i - 当前索引。 */ (_, i) => new Vec3(i + 2),
);

/**
 * 计算两个三维向量的点积。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
const dynamic = overload([Vec3, Vec3], dot);
const fast = overload([Vec3, Vec3], dot).compile();
const raw = dynamic.get(Vec3, Vec3);

/**
 * 累加直接调用原生计算内核的点积结果。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 * @param k - 右侧向量数组的索引偏移量。
 */
function nativeLoop(a, b, k) {
  let s = 0;
  for (let i = 0; i < size; i++) s += dot(a[i], b[(k + i) & 1023]);
  return s;
}

/**
 * 累加普通重载入口的点积结果。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 * @param k - 右侧向量数组的索引偏移量。
 */
function dynamicLoop(a, b, k) {
  let s = 0;
  for (let i = 0; i < size; i++) s += dynamic(a[i], b[(k + i) & 1023]);
  return s;
}

/**
 * 累加编译入口的点积结果。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 * @param k - 右侧向量数组的索引偏移量。
 */
function compiledLoop(a, b, k) {
  let s = 0;
  for (let i = 0; i < size; i++) s += fast(a[i], b[(k + i) & 1023]);
  return s;
}

/**
 * 累加通过 get 取得的原始函数的点积结果。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 * @param k - 右侧向量数组的索引偏移量。
 */
function rawLoop(a, b, k) {
  let s = 0;
  for (let i = 0; i < size; i++) s += raw(a[i], b[(k + i) & 1023]);
  return s;
}
const cases = {
  /** 直接调用原生点积函数。 */
  native: nativeLoop,
  /** 使用动态重载分派。 */
  dynamic: dynamicLoop,

  /** 使用编译后的分派入口。 */
  compiled: compiledLoop,
  /** 直接调用已取出的实现。 */
  raw: rawLoop,

  /** 每批仅进行一次重载分派。 */
  batch: overload([Array, Array, Number], nativeLoop),
};
const jobs = Object.entries(cases);
const clock = process.threadCpuUsage;
console.log(process.version, process.arch, clock ? 'thread CPU ns/dot' : 'wall ns/dot');
const samples = jobs.map(/** 计算向量测试数据。 */ () => []);
let checksum = 0;
for (let k = 0; k < size; k++) {
  const expected = nativeLoop(left, right, k);
  for (const [, fn] of jobs) assert.equal(fn(left, right, k), expected);
}
for (let round = 0; round < 14; round++) {
  for (let i = 0; i < jobs.length; i++) {
    const id = (i + round) % jobs.length;
    const fn = jobs[id][1];
    const start = clock ? clock() : performance.now();
    let sum = 0;
    for (let k = 0; k < size; k++) sum += fn(left, right, k);
    const elapsed = clock ? clock(start) : performance.now() - start;
    const ns = clock ? (elapsed.user + elapsed.system) * 1000 : elapsed * 1e6;
    checksum += sum;
    if (round >= 3) samples[id].push(ns / (size * size));
  }
}
for (const [i, [name]] of jobs.entries()) {
  const row = samples[i].sort(
    /** 按数值升序排列采样结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a - b,
  );
  console.log(
    name,
    'p25/median/p75',
    ...[2, 5, 8].map(/** 计算向量测试数据。 @param j - 采样序号。 */ (j) => row[j].toFixed(2)),
  );
}
console.log({
  /** 校验计算结果的累加值。 */
  checksum,
});
