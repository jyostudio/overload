import { performance } from 'node:perf_hooks';
import os from 'node:os';
import Ajv from 'ajv';
import overload from '../dist/index.js';
import JSONSchema from '../dist/jsonSchema.js';

/**
 * 性能对比基准：每个场景分别测“手写原生 JS 实现”与“overload 重载实现”，
 * 两者执行相同的业务逻辑并传入相同实参，用纳秒/次（ns/op）与倍率对比。
 *
 * 运行：node --expose-gc test/benchmark.js
 */

const TARGET_SAMPLE_MS = 40;
const SAMPLES = 7;
const MAX_ITERATIONS = 20_000_000;
const MIN_ITERATIONS = 500;
const CALIBRATION_ITERATIONS = 4096;

let sink = 0;

/**
 * 执行指定次数并累加结果，返回总毫秒数。
 * @param fn - 要执行的函数。
 * @param iterations - 重复调用次数。
 */
function runFor(fn, iterations) {
  let local = 0;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) local += fn();
  const elapsed = performance.now() - start;
  sink += local;
  return elapsed;
}

/**
 * 将样本排序后取中位数。
 * @param values - 待处理的样本列表。
 */
function median(values) {
  const sorted = [...values].sort(
    /** 按数值升序排列采样结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a - b,
  );
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * 按实测耗时估算单轮采样的迭代次数。
 * @param fn - 要执行的函数。
 */
function calibrate(fn) {
  // 用三次测量的中位数估算单次成本，避免偶发 GC/调度毛刺影响迭代次数
  const samples = [
    runFor(fn, CALIBRATION_ITERATIONS),
    runFor(fn, CALIBRATION_ITERATIONS),
    runFor(fn, CALIBRATION_ITERATIONS),
  ];
  const perOp = Math.max(median(samples), 0.000001) / CALIBRATION_ITERATIONS;
  return Math.min(MAX_ITERATIONS, Math.max(MIN_ITERATIONS, Math.round(TARGET_SAMPLE_MS / perOp)));
}

/**
 * 预热待测函数并丢弃预热结果。
 * @param fn - 要执行的函数。
 * @param iterations - 重复调用次数。
 */
function warmup(fn, iterations) {
  // 至少预热 ~100ms（或 4 轮），保证 V8 进入优化代码
  for (let round = 0; round < 4; round++) {
    if (runFor(fn, iterations) * 1 >= 100) break;
  }
}

const cases = [];

/**
 * 登记使用相同输入的原生与重载对照任务。
 * @param name - 用于展示的场景名称。
 * @param nativeRun - 原生对照实现。
 * @param oursRun - 重载版本的对照实现。
 */
function addCase(name, nativeRun, oursRun) {
  cases.push({
    /** 性能测试场景名称。 */
    name,
    /** 原生基准任务。 */
    nativeRun,
    /** 重载对照任务。 */
    oursRun,
  });
}

/* -------------------------------------------------------------------------- */
/*                                场景定义                                     */
/* -------------------------------------------------------------------------- */

// 1. 固定签名

/**
 * 计算两个数字之和作为对照基线。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
const nativeAdd = (a, b) => a + b;
const oursAdd = overload().add(
  [Number, Number],
  /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
);
addCase(
  '固定签名 (Number, Number)',
  /** 执行当前性能场景的对照运算。 */ () => nativeAdd(1, 2),
  /** 执行当前性能场景的对照运算。 */ () => oursAdd(1, 2),
);

// 2. 单签名 Object

/**
 * 执行当前性能场景的对照运算（nativeObject）。
 * @param o - 测试对象。
 */
const nativeObject = (o) => o.val;
const oursObject = overload().add(
  [Object],
  /** 处理签名 [Object] 的测试调用。 @param o - 测试对象。 */ (o) => o.val,
);
const sampleObject = {
  /** 示例对象保存的数字。 */
  val: 1,
};
addCase(
  '单签名 Object',
  /** 执行当前性能场景的对照运算。 */ () => nativeObject(sampleObject),
  /** 执行当前性能场景的对照运算。 */ () => oursObject(sampleObject),
);

// 3. 自定义类（静态类层级，稳态命中缓存）
class User {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param id - 示例用户的编号。
   */
  constructor(id) {
    this.id = id;
  }
}

/**
 * 执行当前性能场景的对照运算（nativeUser）。
 * @param u - 用户实例。
 */
const nativeUser = (u) => u.id;
const oursUser = overload().add([User], /** 处理签名 [User] 的测试调用。 @param u - 用户实例。 */ (u) => u.id);
const sampleUser = new User(1);
addCase(
  '自定义类（单签名，稳态）',
  /** 执行当前性能场景的对照运算。 */ () => nativeUser(sampleUser),
  /** 执行当前性能场景的对照运算。 */ () => oursUser(sampleUser),
);

// 4. 按 typeof 分派（3 个签名，稳态）

/**
 * 按原始值类型执行手写分派。
 * @param v - 用于该分支的输入值。
 */
function nativeTyped(v) {
  if (typeof v === 'number') return v + 1;
  if (typeof v === 'string') return v.length;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return -1;
}
const oursTyped = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n + 1)
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length)
  .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => (b ? 1 : 0));
addCase(
  'typeof 分派（3 签名，稳态）',
  /** 执行当前性能场景的对照运算。 */ () => nativeTyped(42),
  /** 执行当前性能场景的对照运算。 */ () => oursTyped(42),
);

// 5. 同一重载函数在 3 种类型之间轮换（多态调用）
const typedValues = [42, 'abcd', true];
let nativeTypedIndex = 0;
let oursTypedIndex = 0;
addCase(
  '类型轮换（3 种类型多态）',
  /** 执行当前性能场景的对照运算。 */ () => nativeTyped(typedValues[nativeTypedIndex++ % 3]),
  /** 执行当前性能场景的对照运算。 */ () => oursTyped(typedValues[oursTypedIndex++ % 3]),
);

// 6. 多签名末尾命中（5 个签名）

/**
 * 模拟五个签名的手写分派。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 * @param c - 第三个实参。
 */
function nativeFive(a, b, c) {
  if (arguments.length === 3 && typeof a === 'number' && typeof b === 'number' && typeof c === 'number') {
    return a + b + c;
  }
  if (typeof a === 'string') return a.length;
  if (typeof a === 'boolean') return a ? 1 : 0;
  if (Array.isArray(a)) return a.length;
  if (typeof a === 'function') return 4;
  return -1;
}
const oursFive = overload()
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length)
  .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => (b ? 1 : 0))
  .add([Array], /** 处理签名 [Array] 的测试调用。 @param a - 左侧操作数。 */ (a) => a.length)
  .add([Function], /** 处理签名 [Function] 的测试调用。 */ () => 4)
  .add(
    [Number, Number, Number],
    /** 处理签名 [Number, Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 @param c - 第三个实参。 */ (
      a,
      b,
      c,
    ) => a + b + c,
  );
addCase(
  '多签名末尾命中（5 签名）',
  /** 执行当前性能场景的对照运算。 */ () => nativeFive(1, 2, 3),
  /** 执行当前性能场景的对照运算。 */ () => oursFive(1, 2, 3),
);

// 7. 按参数个数分派

/** 读取调用时的实际参数数量。 */
function nativeCount() {
  return arguments.length;
}
const oursCount = overload()
  .add([], /** 处理签名 [] 的测试调用。 */ () => 0)
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 1)
  .add([Number, Number], /** 处理签名 [Number, Number] 的测试调用。 */ () => 2)
  .add([Number, Number, Number], /** 处理签名 [Number, Number, Number] 的测试调用。 */ () => 3);
addCase(
  '按参数个数分派（2 参数）',
  /** 执行当前性能场景的对照运算。 */ () => nativeCount(1, 2),
  /** 执行当前性能场景的对照运算。 */ () => oursCount(1, 2),
);

// 8. 联合类型

/**
 * 执行当前性能场景的对照运算（nativeUnion）。
 * @param v - 用于该分支的输入值。
 */
const nativeUnion = (v) => (typeof v === 'string' ? v.length : v + 1);
const oursUnion = overload().add(
  [[String, Number]],
  /** 处理签名 [[String, Number]] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) =>
    typeof v === 'string' ? v.length : v + 1,
);
addCase(
  '联合类型 [String, Number]',
  /** 执行当前性能场景的对照运算。 */ () => nativeUnion(41),
  /** 执行当前性能场景的对照运算。 */ () => oursUnion(41),
);

// 9. 通配符 *

/**
 * 执行当前性能场景的对照运算（nativeWildcard）。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
const nativeWildcard = (a, b) => b;
const oursWildcard = overload().add(
  ['*', Number],
  /** 处理签名 ["*", Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => b,
);
const wildcardObject = {};
addCase(
  '通配符 *',
  /** 执行当前性能场景的对照运算。 */ () => nativeWildcard(wildcardObject, 1),
  /** 执行当前性能场景的对照运算。 */ () => oursWildcard(wildcardObject, 1),
);

// 10. null 的最具体类型

/**
 * 执行当前性能场景的对照运算（nativeNull）。
 * @param v - 用于该分支的输入值。
 */
const nativeNull = (v) => (v === null ? 1 : 0);
const oursNull = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 0)
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 1);
addCase(
  'null 最具体类型（String > Object）',
  /** 执行当前性能场景的对照运算。 */ () => nativeNull(null),
  /** 执行当前性能场景的对照运算。 */ () => oursNull(null),
);

// 11. 类继承更具体优先
class A {}
class B extends A {}
const instanceB = new B();

/**
 * 执行当前性能场景的对照运算（nativeInherit）。
 * @param v - 用于该分支的输入值。
 */
const nativeInherit = (v) => (v instanceof B ? 2 : 1);
const oursInherit = overload()
  .add([A], /** 处理签名 [A] 的测试调用。 */ () => 1)
  .add([B], /** 处理签名 [B] 的测试调用。 */ () => 2);
addCase(
  '类继承更具体优先（A/B）',
  /** 执行当前性能场景的对照运算。 */ () => nativeInherit(instanceB),
  /** 执行当前性能场景的对照运算。 */ () => oursInherit(instanceB),
);

// 12. 旧式无类型 rest

/**
 * 执行当前性能场景的对照运算（nativeRest）。
 * @param s - 字符串实参。
 * @param rest - 首个参数之后的剩余实参。
 */
const nativeRest = (s, ...rest) => rest.length;
const oursRest = overload().add(
  [String, '...'],
  /** 处理签名 [String, "..."] 的测试调用。 @param s - 字符串实参。 @param rest - 首个参数之后的剩余实参。 */ (
    s,
    ...rest
  ) => rest.length,
);
addCase(
  '旧式 rest（String + "..."）',
  /** 执行当前性能场景的对照运算。 */ () => nativeRest('sum', 1, 2, 3),
  /** 执行当前性能场景的对照运算。 */ () => oursRest('sum', 1, 2, 3),
);

// 13. 有类型 params 展开形

/**
 * 执行当前性能场景的对照运算（nativeParamsExpanded）。
 * @param s - 字符串实参。
 * @param nums - 参与运算的数字列表。
 */
const nativeParamsExpanded = (s, ...nums) => nums.length;
const oursParams = overload().add(
  [
    String,
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
  /** 处理签名 [String, { params: Number }] 的测试调用。 @param s - 字符串实参。 @param nums - 参与运算的数字列表。 */ (
    s,
    ...nums
  ) => nums.length,
);
addCase(
  '有类型 params 展开形',
  /** 执行当前性能场景的对照运算。 */ () => nativeParamsExpanded('sum', 1, 2, 3),
  /** 执行当前性能场景的对照运算。 */ () => oursParams('sum', 1, 2, 3),
);

// 14. 有类型 params 正规形（传数组）

/**
 * 执行当前性能场景的对照运算（nativeParamsNormal）。
 * @param s - 字符串实参。
 * @param arr - 测试数组。
 */
const nativeParamsNormal = (s, arr) => arr.length;
const numberArray = [1, 2, 3];
addCase(
  '有类型 params 正规形（数组）',
  /** 执行当前性能场景的对照运算。 */ () => nativeParamsNormal('sum', numberArray),
  /** 执行当前性能场景的对照运算。 */ () => oursParams('sum', numberArray),
);

// 15. 可选参数：省略默认值

/**
 * 执行当前性能场景的对照运算（nativeOptional）。
 * @param s - 字符串实参。
 * @param n - 数字实参。
 */
const nativeOptional = (s, n = 10) => n;
const oursOptional = overload().add(
  [
    String,
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: 10,
    },
  ],
  /** 处理签名 [String, { type: Number, optional: true, default: 10 }] 的测试调用。 @param s - 字符串实参。 @param n - 数字实参。 */ (
    s,
    n,
  ) => n,
);
addCase(
  '可选参数：省略默认值',
  /** 执行当前性能场景的对照运算。 */ () => nativeOptional('x'),
  /** 执行当前性能场景的对照运算。 */ () => oursOptional('x'),
);

// 16. 可选参数：显式传值
addCase(
  '可选参数：显式传值',
  /** 执行当前性能场景的对照运算。 */ () => nativeOptional('x', 7),
  /** 执行当前性能场景的对照运算。 */ () => oursOptional('x', 7),
);

// 17. 可选参数决议：单参重载优先

/**
 * 按可选参数是否提供选择原生分支。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
function nativeOptionalResolve(a, b) {
  return b === undefined ? a : a + b;
}
const oursOptionalResolve = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n)
  .add(
    [
      Number,
      {
        /** 形参或校验字段声明的类型。 */
        type: Number,
        /** 是否允许调用方省略这个位置。 */
        optional: true,
        /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
        default: 10,
      },
    ],
    /** 处理签名 [Number, { type: Number, optional: true, default: 10 }] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (
      a,
      b,
    ) => a + b,
  );
addCase(
  '可选参数决议：单参重载优先',
  /** 执行当前性能场景的对照运算。 */ () => nativeOptionalResolve(5),
  /** 执行当前性能场景的对照运算。 */ () => oursOptionalResolve(5),
);

// 18. any 兜底（未命中任何签名）

/**
 * 执行当前性能场景的对照运算（nativeFallback）。
 * @param args - 本次调用的实参列表。
 */
const nativeFallback = (...args) => args.length;
const oursFallback = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n)
  .any(/** 在没有适用签名时返回兜底结果。 @param args - 本次调用的实参列表。 */ (...args) => args.length);
addCase(
  'any 兜底（未命中签名）',
  /** 执行当前性能场景的对照运算。 */ () => nativeFallback('x', true, 3),
  /** 执行当前性能场景的对照运算。 */ () => oursFallback('x', true, 3),
);

// 19. 用户定义转换 ⇄（非纯路径）
class ConvertSource {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param v - 用于该分支的输入值。
   */
  constructor(v) {
    this.v = v;
  }
}
class ConvertTarget {
  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param v - 用于该分支的输入值。
   */
  constructor(v) {
    this.v = v;
  }
}

/**
 * 执行当前性能场景的对照运算。
 * @param x - 待检查的输入值。
 */
ConvertTarget['⇄'] = (x) => (x instanceof ConvertSource ? new ConvertTarget(x.v) : x);

/**
 * 执行当前性能场景的对照运算（nativeConvert）。
 * @param x - 待检查的输入值。
 */
const nativeConvert = (x) => (x instanceof ConvertSource ? x.v : 0);
const oursConvert = overload()
  .add([ConvertTarget], /** 处理签名 [ConvertTarget] 的测试调用。 @param t - 目标类型或转换结果。 */ (t) => t.v)
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 0);
const convertSource = new ConvertSource(1);
addCase(
  '用户定义转换 ⇄（非纯路径）',
  /** 执行当前性能场景的对照运算。 */ () => nativeConvert(convertSource),
  /** 执行当前性能场景的对照运算。 */ () => oursConvert(convertSource),
);

// 20. JSONSchema 匹配器（与直接使用 ajv 对比）
const schemaDef = {
  /** 形参或校验字段声明的类型。 */
  type: 'object',

  /** 各字段的校验规则。 */
  properties: {
    /** 测试数据中的数字字段。 */
    n: {
      /** 形参或校验字段声明的类型。 */
      type: 'integer',
    },
  },

  /** 不允许缺失的字段名称。 */
  required: ['n'],

  /** 是否允许出现未声明的字段。 */
  additionalProperties: false,
};
const schema = new JSONSchema(schemaDef);
const ajv = new Ajv({
  /** 是否收集全部错误；快速检查关闭此项，详细诊断开启此项。 */
  allErrors: false,
});
const validate = ajv.compile(schemaDef);

/**
 * 执行当前性能场景的对照运算（nativeSchema）。
 * @param obj - 待校验对象。
 */
const nativeSchema = (obj) => (validate(obj) ? obj.n : -1);
const oursSchema = overload().add(
  [schema],
  /** 处理签名 [schema] 的测试调用。 @param obj - 待校验对象。 */ (obj) => obj.n,
);
const schemaObject = {
  /** 测试数据中的数字字段。 */
  n: 1,
};
addCase(
  'JSONSchema（vs 直接 ajv.validate）',
  /** 执行当前性能场景的对照运算。 */ () => nativeSchema(schemaObject),
  /** 执行当前性能场景的对照运算。 */ () => oursSchema(schemaObject),
);

// 21. 方法调用（this 绑定）
const nativeHolder = {
  /** 对照计算的基数。 */
  base: 10,

  /**
   * 验证方法调用的接收者绑定。
   * @param n - 数字实参。
   */
  fn(n) {
    return this.base + n;
  },
};
const oursHolder = {
  /** 对照计算的基数。 */
  base: 10,

  /** 依赖接收者状态的示例方法。 */
  fn: overload().add(
    [Number],
    /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ function (n) {
      return this.base + n;
    },
  ),
};
addCase(
  '方法调用（this 绑定）',
  /** 执行当前性能场景的对照运算。 */ () => nativeHolder.fn(5),
  /** 执行当前性能场景的对照运算。 */ () => oursHolder.fn(5),
);

// 22. 失败路径：无适用重载，抛错并捕获

/**
 * 执行当前性能场景的对照运算（nativeError）。
 * @param x - 待检查的输入值。
 */
const nativeError = (x) => {
  if (typeof x !== 'string') throw new Error('参数1：预期 String 但得到 Number。');
  return x.length;
};
const oursError = overload().add(
  [String],
  /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length,
);
addCase(
  '失败路径：抛错并捕获',
  /** 执行当前性能场景的对照运算。 */ () => {
    try {
      nativeError(123);
      return 0;
    } catch {
      return 1;
    }
  },
  /** 执行当前性能场景的对照运算。 */ () => {
    try {
      oursError(123);
      return 0;
    } catch {
      return 1;
    }
  },
);

// 23. 构建 + 首次调用（冷启动）
addCase(
  '构建 + 首次调用（冷启动）',
  /** 执行当前性能场景的对照运算。 */ () => {
    /**
     * 执行当前性能场景的对照运算（fn）。
     * @param n - 数字实参。
     */
    const fn = (n) => n + 1;
    return fn(1);
  },
  /** 执行当前性能场景的对照运算。 */ () => {
    const fn = overload().add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n + 1);
    return fn(1);
  },
);

/* -------------------------------------------------------------------------- */
/*                                  运行                                       */
/* -------------------------------------------------------------------------- */

console.log(
  `Node ${process.version} | ${process.arch} | ${os.cpus()[0]?.model ?? 'unknown CPU'} | ` +
    `samples=${SAMPLES}, target=${TARGET_SAMPLE_MS}ms, median`,
);
console.log('');

const rows = [];

for (const testCase of cases) {
  const nativeIterations = calibrate(testCase.nativeRun);
  const oursIterations = calibrate(testCase.oursRun);

  // 预热（丢弃），保证两种实现都已进入优化代码
  warmup(testCase.nativeRun, nativeIterations);
  warmup(testCase.oursRun, oursIterations);

  const nativeSamples = [];
  const oursSamples = [];

  for (let sample = 0; sample < SAMPLES; sample++) {
    // 交替顺序，抵消负载漂移
    if (sample % 2 === 0) {
      nativeSamples.push((runFor(testCase.nativeRun, nativeIterations) * 1e6) / nativeIterations);
      oursSamples.push((runFor(testCase.oursRun, oursIterations) * 1e6) / oursIterations);
    } else {
      oursSamples.push((runFor(testCase.oursRun, oursIterations) * 1e6) / oursIterations);
      nativeSamples.push((runFor(testCase.nativeRun, nativeIterations) * 1e6) / nativeIterations);
    }
  }

  const nativeNs = median(nativeSamples);
  const oursNs = median(oursSamples);
  rows.push({
    /** 性能测试场景名称。 */
    name: testCase.name,

    /** 原生实现每次调用的纳秒数。 */
    nativeNs,

    /** 重载实现每次调用的纳秒数。 */
    oursNs,

    /** 重载耗时与原生耗时的比值。 */
    ratio: oursNs / nativeNs,

    /** 按单次耗时折算的每秒调用次数。 */
    ops: 1e9 / oursNs,
  });
}

/**
 * 按数量级格式化纳秒耗时。
 * @param value - 本次测试输入。
 */
function formatNs(value) {
  if (value < 10) return value.toFixed(2);
  if (value < 1000) return value.toFixed(1);
  if (value < 1e6) return Math.round(value).toLocaleString('en-US');
  return value.toExponential(2);
}

const nameWidth =
  Math.max(
    ...rows.map(/** 执行当前性能场景的对照运算。 @param r - 当前结果记录。 */ (r) => [...r.name].length * 2),
  ) + 2;
const header = `${'场景'.padEnd(34)} ${'原生 ns/op'.padStart(12)} ${'本库 ns/op'.padStart(12)} ${'本库 ops/s'.padStart(15)} ${'倍率(本库/原生)'.padStart(14)}`;
console.log(header);
console.log('-'.repeat(98));

for (const row of rows) {
  console.log(
    `${row.name.padEnd(34)} ${formatNs(row.nativeNs).padStart(12)} ${formatNs(row.oursNs).padStart(12)} ${Math.round(row.ops).toLocaleString('en-US').padStart(15)} ${(row.ratio.toFixed(1) + 'x').padStart(14)}`,
  );
}

console.log('-'.repeat(98));
console.log(`sink=${sink}`);
