import overload from '../dist/index.js';

const ITERATIONS = 1_000_000;
const WARMUP_ITERATIONS = 100_000;

/** 读取堆内存、外部内存及进程驻留内存快照。 */
function getMemoryUsage() {
  const used = process.memoryUsage();
  return {
    /** 当前堆内已使用的字节数。 */
    heapUsed: used.heapUsed,

    /** 运行时管理的堆外内存字节数。 */
    external: used.external,

    /** 进程当前驻留内存的字节数。 */
    rss: used.rss,
  };
}

/**
 * 按数量级将字节数转换为可读文本。
 * @param bytes - 待格式化的字节数。
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(Math.abs(bytes)) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * 测量预热后调用期间和垃圾回收后的内存变化。
 * @param name - 用于展示的场景名称。
 * @param fn - 要执行的函数。
 * @param iterations - 重复调用次数。
 */
function runMemoryBenchmark(name, fn, iterations = ITERATIONS) {
  // 预热
  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    fn();
  }

  // 强制 GC (如果启用)
  if (global.gc) {
    global.gc();
  }

  const startMem = getMemoryUsage();
  const start = performance.now();

  // 记录过程中的最大内存波动
  let maxHeapDiff = 0;

  for (let i = 0; i < iterations; i++) {
    fn();
    // 每 10000 次采样一次，避免采样本身影响性能
    if (i % 10000 === 0) {
      const currentMem = process.memoryUsage().heapUsed;
      const diff = currentMem - startMem.heapUsed;
      if (diff > maxHeapDiff) maxHeapDiff = diff;
    }
  }

  const end = performance.now();
  const endMem = getMemoryUsage();

  // 强制 GC 后再次检查，看是否有内存泄漏
  if (global.gc) {
    global.gc();
  }
  const finalMem = getMemoryUsage();

  const heapDiff = endMem.heapUsed - startMem.heapUsed;
  const leakCheck = finalMem.heapUsed - startMem.heapUsed;

  console.log(`[${name.padEnd(35)}]`);
  console.log(
    `  Heap Delta (Start -> End): ${formatBytes(heapDiff).padStart(10)} ${heapDiff > 0 ? '(Growth)' : '(Shrink)'}`,
  );
  console.log(`  Max Heap Surge (Peak):     ${formatBytes(maxHeapDiff).padStart(10)}`);
  console.log(`  Leak Check (After GC):     ${formatBytes(leakCheck).padStart(10)}`);
  console.log(`  Time: ${(end - start).toFixed(2)}ms`);
  console.log('-'.repeat(60));
}

console.log(`\nStarting Memory Benchmark (Iterations: ${ITERATIONS.toLocaleString()})...\n`);
console.log("Note: Run with 'node --expose-gc test/memory_benchmark.js' for best results.\n");
console.log('-'.repeat(60));

// 一、原生函数基线

/**
 * 返回两个数之和作为原生基线。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
function nativeAdd(a, b) {
  return a + b;
}
runMemoryBenchmark('Native Function (a + b)', /** 执行本轮内存测试任务。 */ () => nativeAdd(1, 2));

// 二、简单重载的快速路径
const simpleOverload = overload().add(
  [Number, Number],
  /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
);

runMemoryBenchmark('Overload: Simple (Number, Number)', /** 执行本轮内存测试任务。 */ () => simpleOverload(1, 2));

// 三、多签名重载命中末尾分支
const complexOverload = overload()
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s)
  .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => b)
  .add([Array], /** 处理签名 [Array] 的测试调用。 @param a - 左侧操作数。 */ (a) => a)
  .add([Function], /** 处理签名 [Function] 的测试调用。 @param f - 测试函数。 */ (f) => f)
  .add(
    [Number, Number, Number],
    /** 处理签名 [Number, Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 @param c - 第三个实参。 */ (
      a,
      b,
      c,
    ) => a + b + c,
  );

runMemoryBenchmark(
  'Overload: Complex (Last Match 5th)',
  /** 执行本轮内存测试任务。 */ () => complexOverload(1, 2, 3),
);

// 四、对象参数的优化路径
const objectOverload = overload().add(
  [Object],
  /** 处理签名 [Object] 的测试调用。 @param o - 测试对象。 */ (o) => o.val,
);
const testObj = {
  /** 示例对象保存的数字。 */
  val: 1,
};

runMemoryBenchmark(
  'Overload: Object (Optimized Path)',
  /** 执行本轮内存测试任务。 */ () => objectOverload(testObj),
);

// 五、创建重载的内存成本
// 减少迭代次数，因为创建对象肯定会消耗内存
runMemoryBenchmark(
  'Creation: overload() (100k ops)',
  /** 执行本轮内存测试任务。 */ () => {
    overload().add([Number], /** 占位实现，仅验证签名 [Number] 的测试调用。 */ () => {});
  },
  100_000,
);

console.log('Memory Benchmark finished.\n');
