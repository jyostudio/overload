import overload from '../dist/index.js';
import JSONSchema from '../dist/jsonSchema.js';

let total = 0;
let pass = 0;
let fail = 0;

/**
 * 记录断言结果，失败时输出具体用例。
 * @param condition - 断言是否成立。
 * @param message - 断言的用例说明。
 */
function assert(condition: unknown, message: string): void {
  total++;
  if (condition) {
    pass++;
  } else {
    fail++;
    console.log(`[失败] ${message}`);
  }
}

/**
 * 比较实际值与预期值并记录断言。
 * @param actual - 实际得到的结果。
 * @param expected - 预期值或错误消息片段。
 * @param message - 断言的用例说明。
 */
function assertEqual(actual: unknown, expected: unknown, message: string): void {
  assert(actual === expected, `${message}（期望 ${String(expected)}，实际 ${String(actual)}）`);
}

/**
 * 检查调用是否抛出包含指定信息的异常。
 * @param fn - 要执行的函数。
 * @param expected - 预期值或错误消息片段。
 * @param message - 断言的用例说明。
 */
function assertThrows(fn: /** 验证候选选择和返回值。 */ () => unknown, expected: string, message: string): void {
  total++;
  try {
    fn();
    fail++;
    console.log(`[失败] ${message} - 预期抛出错误但未抛出`);
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (text.includes(expected)) {
      pass++;
    } else {
      fail++;
      console.log(`[失败] ${message} - 预期包含 "${expected}"，实际: "${text}"`);
    }
  }
}

/* ---------- 1. 基础分派 ---------- */
const fnBasic = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => `Number:${n}`)
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => `String:${s}`)
  .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => `Boolean:${b}`)
  .add([], /** 处理签名 [] 的测试调用。 */ () => 'Empty')
  .add(
    [Number, Number],
    /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) =>
      `Sum:${a + b}`,
  );
assertEqual(fnBasic(123), 'Number:123', '基础 - Number');
assertEqual(fnBasic('abc'), 'String:abc', '基础 - String');
assertEqual(fnBasic(true), 'Boolean:true', '基础 - Boolean');
assertEqual(fnBasic(), 'Empty', '基础 - 空参数');
assertEqual(fnBasic(1, 2), 'Sum:3', '基础 - 参数个数重载');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnBasic(true, false, true),
  '不存在 3 个参数的重载',
  '基础 - 参数个数不匹配',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnBasic(1, 'x'),
  '预期 Number 但得到 String',
  '基础 - 类型不匹配错误信息',
);

/* ---------- 2. 更佳成员：与注册顺序无关 ---------- */
class A {}
class B extends A {}

const derivedFirst = overload()
  .add([A], /** 处理签名 [A] 的测试调用。 */ () => 'A')
  .add([B], /** 处理签名 [B] 的测试调用。 */ () => 'B');
const baseFirst = overload()
  .add([B], /** 处理签名 [B] 的测试调用。 */ () => 'B')
  .add([A], /** 处理签名 [A] 的测试调用。 */ () => 'A');
assertEqual(derivedFirst(new B()), 'B', '更佳成员 - 基类在前仍选派生类 B');
assertEqual(baseFirst(new B()), 'B', '更佳成员 - 派生类在前选派生类 B');
assertEqual(derivedFirst(new A()), 'A', '更佳成员 - A 实例选 A');
assertEqual(derivedFirst(null), 'B', '更佳成员 - null 选更具体的派生类 B 而非基类 A');

const fnObjFirst = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 'String');
const fnStrFirst = overload()
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 'String')
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object');
assertEqual(fnObjFirst('x'), 'String', '更佳成员 - Object 在前仍选 String（字符串实参）');
assertEqual(fnObjFirst(null), 'String', '更佳成员 - null 选更具体的 String 而非 Object');
assertEqual(fnStrFirst(null), 'String', '更佳成员 - String 在前选 String（null）');
assertEqual(fnObjFirst({}), 'Object', '更佳成员 - 普通对象只能落到 Object');

/* ---------- 3. 歧义 ---------- */
const fnAmbiguous = overload()
  .add([A, B], /** 处理签名 [A, B] 的测试调用。 */ () => 'sig1')
  .add([B, A], /** 处理签名 [B, A] 的测试调用。 */ () => 'sig2');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnAmbiguous(new B(), new B()),
  '歧义',
  '歧义 - (A,B) vs (B,A) 传 (B,B)',
);

const fnNullAmbiguous = overload()
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 'String')
  .add([Array], /** 处理签名 [Array] 的测试调用。 */ () => 'Array');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnNullAmbiguous(null),
  '歧义',
  '歧义 - null 在无继承关系的引用类型之间',
);

/* ---------- 4. Object 装箱与具体类型 ---------- */
const fnObject = overload().add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object');
assertEqual(fnObject(5), 'Object', 'Object 装箱 - number');
assertEqual(fnObject('s'), 'Object', 'Object 装箱 - string');
assertEqual(fnObject(true), 'Object', 'Object 装箱 - boolean');
assertEqual(fnObject(5n), 'Object', 'Object 装箱 - bigint');
assertEqual(fnObject(Symbol('x')), 'Object', 'Object 装箱 - symbol');
assertEqual(
  fnObject(/** 验证候选选择和返回值。 */ () => {}),
  'Object',
  'Object 装箱 - function',
);
assertEqual(fnObject(null), 'Object', 'Object - null');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnObject(undefined),
  '预期 Object 但得到 Undefined',
  'Object - undefined 不匹配',
);

const fnObjFunc = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
  .add([Function], /** 处理签名 [Function] 的测试调用。 */ () => 'Function');
assertEqual(
  fnObjFunc(/** 验证候选选择和返回值。 */ () => {}),
  'Function',
  '具体类型 - 函数选 Function 而非 Object',
);
assertEqual(fnObjFunc({}), 'Object', '具体类型 - 普通对象选 Object');
assertEqual(fnObjFunc(null), 'Function', '具体类型 - null 选更具体的 Function 而非 Object');
assertEqual(fnObjFunc(5), 'Object', '具体类型 - 原始值走 Object');

const fnObjNum = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 'Number');
assertEqual(fnObjNum(1), 'Number', '具体类型 - 数字选 Number');
assertEqual(fnObjNum('x'), 'Object', '具体类型 - 字符串走 Object');

/* ---------- 5. 联合类型 / typeof / 通配符 ---------- */
const fnUnion = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 'Number')
  .add([[String, Number]], /** 处理签名 [[String, Number]] 的测试调用。 */ () => 'Union');
assertEqual(fnUnion(1), 'Number', '联合类型 - Number 比 [String,Number] 更具体');
assertEqual(fnUnion('x'), 'Union', '联合类型 - String 由联合接收');

const fnTypeof = overload()
  .add(['number'], /** 处理签名 ["number"] 的测试调用。 */ () => 'typeof number')
  .add(['string'], /** 处理签名 ["string"] 的测试调用。 */ () => 'typeof string')
  .add(['object'], /** 处理签名 ["object"] 的测试调用。 */ () => 'typeof object');
assertEqual(fnTypeof(1), 'typeof number', 'typeof 字符串 - number');
assertEqual(fnTypeof('a'), 'typeof string', 'typeof 字符串 - string');
assertEqual(fnTypeof([]), 'typeof object', 'typeof 字符串 - array 也是 typeof object');

const fnTypeofObject = overload().add(['object'], /** 处理签名 ["object"] 的测试调用。 */ () => 'typeof object');
assertEqual(fnTypeofObject(null), 'typeof object', 'typeof 字符串 - 单独 object 描述符时 null 匹配 typeof object');

const fnStar = overload().add(
  ['*'],
  /** 处理签名 ["*"] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) =>
    v === undefined ? 'undefined' : typeof v,
);
assertEqual(fnStar(undefined), 'undefined', '通配符 * - 匹配 undefined');
assertEqual(fnStar(123), 'number', '通配符 * - 匹配数字');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnStar(null),
  '预期 (任意) 但得到 null',
  '通配符 * - 不匹配 null',
);

/* ---------- 6. 旧式剩余参数（保持兼容） ---------- */
const fnRest = overload().add(
  [String, '...'],
  /** 处理签名 [String, "..."] 的测试调用。 @param first - 首个固定参数。 @param rest - 首个参数之后的剩余实参。 */ (
    first,
    ...rest
  ) => `${first},${rest.length}`,
);
assertEqual(fnRest('a', 1, 2, 3), 'a,3', '旧式 rest - 收集剩余参数');
const fnRestZero = overload().add(
  ['...'],
  /** 处理签名 ["..."] 的测试调用。 @param rest - 首个参数之后的剩余实参。 */ (...rest) => rest.length,
);
assertEqual(fnRestZero(), 0, '旧式 rest - 单独使用可匹配 0 个参数');
assertEqual(fnRestZero(1, 'a', null), 3, '旧式 rest - 无类型限制');

/* ---------- 7. 有类型 params ---------- */
const sum = overload().add(
  [
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
  /** 处理签名 [{ params: Number }] 的测试调用。 @param nums - 参与运算的数字列表。 */ (...nums) =>
    nums.reduce(
      /** 将当前数值累加到已有结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
      0,
    ),
);
assertEqual(sum(), 0, '有类型 params - 0 个剩余实参');
assertEqual(sum(1, 2, 3), 6, '有类型 params - 展开形');
assertEqual(sum([4, 5]), 9, '有类型 params - 正规形传入数组（展开给实现函数）');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => sum('x'),
  '预期 Number 但得到 String',
  '有类型 params - 元素类型错误',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => sum([[1, 2]]),
  '预期 Number 但得到 Array',
  '有类型 params - 数组元素类型不匹配',
);

const arrVsParams = overload()
  .add([Array], /** 处理签名 [Array] 的测试调用。 @param a - 左侧操作数。 */ (a: unknown[]) => `array:${a.length}`)
  .add(
    [
      {
        /** 剩余参数的元素类型。 */
        params: Number,
      },
    ],
    /** 处理签名 [{ params: Number }] 的测试调用。 @param nums - 参与运算的数字列表。 */ (...nums: number[]) =>
      `params:${nums.join(',')}`,
  );
assertEqual(arrVsParams([1, 2]), 'params:1,2', 'params 正规形 vs Array - 更具体的 Num[] 胜出');
assertEqual(arrVsParams(['a']), 'array:1', 'params 正规形 vs Array - 元素类型不符时落到 Array');

const paramsObject = overload().add(
  [
    {
      /** 剩余参数的元素类型。 */
      params: Object,
    },
  ],
  /** 处理签名 [{ params: Object }] 的测试调用。 @param xs - 剩余实参序列。 */ (...xs: unknown[]) =>
    `params:${xs.length}`,
);
assertEqual(paramsObject([1, 2]), 'params:2', 'params 正规形 - 数组展开，而不是当成单个元素');

const paramsMixed = overload().add(
  [
    String,
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
  /** 处理签名 [String, { params: Number }] 的测试调用。 @param head - 固定的标签参数。 @param nums - 参与运算的数字列表。 */ (
    head: string,
    ...nums: number[]
  ) => `${head}:${nums.join('+')}`,
);
assertEqual(paramsMixed('x', 1, 2), 'x:1+2', '有类型 params - 固定参数 + 剩余参数');

/* ---------- 8. 可选参数 ---------- */
const fnOptional = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 'one')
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
      a: number,
      b: number,
    ) => `two:${a + b}`,
  );
assertEqual(fnOptional(1), 'one', '可选参数 - 不需要默认值的重载优先');
assertEqual(fnOptional(1, 2), 'two:3', '可选参数 - 提供了参数时选择双参数重载');

const fnDefault = overload().add(
  [
    String,
    {
      /** 形参或校验字段声明的类型。 */
      type: Number,
      /** 是否允许调用方省略这个位置。 */
      optional: true,
      /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
      default: 42,
    },
  ],
  /** 处理签名 [String, { type: Number, optional: true, default: 42 }] 的测试调用。 @param s - 字符串实参。 @param n - 数字实参。 */ (
    s: string,
    n: number,
  ) => `${s}:${n}`,
);
assertEqual(fnDefault('x'), 'x:42', '可选参数 - 省略时填入默认值');
assertEqual(fnDefault('x', 7), 'x:7', '可选参数 - 显式传值覆盖默认值');

const fnOptAmb = overload()
  .add(
    [
      Number,
      {
        /** 形参或校验字段声明的类型。 */
        type: Number,
        /** 是否允许调用方省略这个位置。 */
        optional: true,
      },
    ],
    /** 处理签名 [Number, { type: Number, optional: true }] 的测试调用。 */ () => 'opt1',
  )
  .add(
    [
      Number,
      {
        /** 形参或校验字段声明的类型。 */
        type: Number,
        /** 是否允许调用方省略这个位置。 */
        optional: true,
      },
      {
        /** 形参或校验字段声明的类型。 */
        type: Number,
        /** 是否允许调用方省略这个位置。 */
        optional: true,
      },
    ],
    /** 返回用于区分当前分支的测试值 "opt2"。 */ () => 'opt2',
  );
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnOptAmb(1),
  '歧义',
  '可选参数 - 都需要补默认值时歧义',
);
assertEqual(fnOptAmb(1, 2), 'opt1', '可选参数 - 有候选不需要补默认值时优先');

const fnOptRest = overload().add(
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
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
  /** 验证候选选择和返回值。 @param s - 字符串实参。 @param base - 计算基数。 @param nums - 参与运算的数字列表。 */ (
    s: string,
    base: number,
    ...nums: number[]
  ) =>
    `${s}:${base + nums.reduce(/** 将当前数值累加到已有结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b, 0)}`,
);
assertEqual(fnOptRest('x'), 'x:10', '可选参数 + params - 省略可选且 rest 为空');
assertEqual(fnOptRest('x', 2), 'x:2', '可选参数 + params - 提供可选、rest 为空');
assertEqual(fnOptRest('x', 2, 3, 4), 'x:9', '可选参数 + params - 展开形');
assertEqual(fnOptRest('x', 2, [3, 4]), 'x:9', '可选参数 + params - 正规形');

/* ---------- 9. rest 吸收元素更少的平局规则 ---------- */
const fnRestTie = overload()
  .add(
    [
      {
        /** 剩余参数的元素类型。 */
        params: Object,
      },
    ],
    /** 处理签名 [{ params: Object }] 的测试调用。 @param xs - 剩余实参序列。 */ (...xs: unknown[]) =>
      `a:${xs.length}`,
  )
  .add(
    [
      Object,
      {
        /** 剩余参数的元素类型。 */
        params: Object,
      },
    ],
    /** 处理签名 [Object, { params: Object }] 的测试调用。 @param _o - 未参与计算的首个对象。 @param xs - 剩余实参序列。 */ (
      _o: object,
      ...xs: unknown[]
    ) => `b:${xs.length}`,
  );
assertEqual(fnRestTie({}), 'b:0', 'params 平局规则 - rest 吸收元素更少者更好');

/* ---------- 9b. 零个剩余实参时的 rest 元素类型特异性 ---------- */
const restZeroElements = overload()
  .add([String, { params: Number }], () => 'number-rest')
  .add([String, { params: Object }], () => 'object-rest')
  .compile();
assertEqual(
  restZeroElements('x'),
  'number-rest',
  'rest 零元素 - 固定参数后 Number rest 比 Object rest 更具体',
);
const restZeroElementsReverse = overload()
  .add([String, { params: Object }], () => 'object-rest')
  .add([String, { params: Number }], () => 'number-rest')
  .compile();
assertEqual(
  restZeroElementsReverse('x'),
  'number-rest',
  'rest 零元素 - 相反注册顺序仍选择 Number rest',
);
assertEqual(restZeroElements('x', 1), 'number-rest', 'rest 单元素 - 展开形 Number 胜过 Object');
assertEqual(restZeroElementsReverse('x', 1), 'number-rest', 'rest 单元素 - 相反顺序仍选择 Number');
assertEqual(restZeroElements('x', [1, 2]), 'number-rest', 'rest 正规形数组 - Number 元素类型胜过 Object');
assertEqual(restZeroElements('x', { a: 1 }), 'object-rest', 'rest 单元素 - 对象匹配 Object rest');

const restNoFixed = overload()
  .add([{ params: Number }], () => 'number-rest')
  .add([{ params: Object }], () => 'object-rest')
  .compile();
assertEqual(restNoFixed(), 'number-rest', 'rest 零参数 - 无固定参数且零个 rest 元素比较元素类型');
assertEqual(restNoFixed(1), 'number-rest', 'rest 零参数 - 单个 rest 元素');
assertEqual(restNoFixed({ a: 1 }), 'object-rest', 'rest 零参数 - 对象走 Object rest');
const restNoFixedReverse = overload()
  .add([{ params: Object }], () => 'object-rest')
  .add([{ params: Number }], () => 'number-rest')
  .compile();
assertEqual(restNoFixedReverse(), 'number-rest', 'rest 零参数 - 相反顺序仍比较元素类型');

const normalVsRest = overload()
  .add([], () => 'normal')
  .add([{ params: Number }], () => 'rest')
  .compile();
assertEqual(normalVsRest(), 'normal', 'rest 零参数 - 无参正规签名优先于空 rest');

const restIncomparable = overload()
  .add([String, { params: Number }], () => 'number-rest')
  .add([String, { params: String }], () => 'string-rest')
  .compile();
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => restIncomparable('x'),
  '歧义',
  'rest 零元素 - 不可比较的元素类型仍保留歧义',
);

/* ---------- 10. 用户定义转换 ⇄ ---------- */
class C {
  /** 转换测试使用的数值。 */
  v: number;

  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param v - 用于该分支的输入值。
   */
  constructor(v: number) {
    this.v = v;
  }
}
class D {
  /** 转换测试使用的数值。 */
  v: number;

  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param v - 用于该分支的输入值。
   */
  constructor(v: number) {
    this.v = v;
  }
}
const CtorC = C as unknown as Record<string, unknown>;

/**
 * 验证候选选择和返回值。
 * @param x - 待检查的输入值。
 */
CtorC['⇄'] = (x: unknown) => (x instanceof D ? new C(x.v) : x);

const fnConvTarget = overload()
  .add([C], /** 处理签名 [C] 的测试调用。 @param c - 第三个实参。 */ (c: C) => `C:${c.v}`)
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object');
assertEqual(fnConvTarget(new D(7)), 'C:7', '用户定义转换 - 目标类型比 Object 更具体，优先转换');
assertEqual(
  fnConvTarget({
    /** 示例对象的横坐标或测试值。 */
    x: 1,
  }),
  'Object',
  '用户定义转换 - 转换失败时落到 Object',
);

const fnConvExact = overload()
  .add([C], /** 处理签名 [C] 的测试调用。 */ () => 'C')
  .add([D], /** 处理签名 [D] 的测试调用。 */ () => 'D');
assertEqual(fnConvExact(new D(7)), 'D', '用户定义转换 - 精确匹配胜过需要转换的候选');

class SideTarget {
  /** 转换测试使用的数值。 */
  v: number;

  /**
   * 初始化测试实例，保存后续校验或计算所需的值。
   * @param v - 用于该分支的输入值。
   */
  constructor(v: number) {
    this.v = v;
  }
}

/**
 * 验证候选选择和返回值。
 * @param x - 待检查的输入值。
 */
(SideTarget as unknown as Record<string, unknown>)['⇄'] = (x: unknown) =>
  typeof x === 'string' && x.trim() !== '' && !Number.isNaN(Number(x)) ? new SideTarget(Number(x)) : x;

const fnSideEffect = overload()
  .add([SideTarget, Number], /** 处理签名 [SideTarget, Number] 的测试调用。 */ () => 'Should not match')
  .add(
    [String, String],
    /** 处理签名 [String, String] 的测试调用。 @param s1 - 第一个字符串实参。 */ (s1: string) =>
      `Recovered:${typeof s1}`,
  );
assertEqual(fnSideEffect('123', 'abc'), 'Recovered:string', '用户定义转换 - 失败候选的试转换不污染后续候选');

class LateTarget {}
class LateSource {}
const fnLate = overload().add([LateTarget], /** 处理签名 [LateTarget] 的测试调用。 */ () => 'late');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => fnLate(new LateSource()),
  '预期 LateTarget 但得到 LateSource',
  '转换 - 未安装 ⇄ 时不适用',
);

/**
 * 验证候选选择和返回值。
 * @param x - 待检查的输入值。
 */
(LateTarget as unknown as Record<string, unknown>)['⇄'] = (x: unknown) =>
  x instanceof LateSource ? new LateTarget() : x;
assertEqual(fnLate(new LateSource()), 'late', '转换 - add() 之后晚安装的 ⇄ 也能生效');

class CachedTarget {}
class CachedSource {}
const fnCachedClass = overload()
  .add([CachedTarget], /** 处理签名 [CachedTarget] 的测试调用。 */ () => 'Target')
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object');
assertEqual(fnCachedClass(new CachedSource()), 'Object', '类缓存 - 安装转换前落到 Object 并写入缓存');

/**
 * 验证候选选择和返回值。
 * @param x - 待检查的输入值。
 */
(CachedTarget as unknown as Record<string, unknown>)['⇄'] = (x: unknown) =>
  x instanceof CachedSource ? new CachedTarget() : x;
assertEqual(
  fnCachedClass(new CachedSource()),
  'Target',
  '类缓存 - 之后动态安装 ⇄ 会使缓存失效并重新决议到更具体的转换目标',
);

/* ---------- 11. JSONSchema 自定义匹配器 ---------- */
const schema = new JSONSchema({
  /** 形参或校验字段声明的类型。 */
  type: 'object',

  /** 各字段的校验规则。 */
  properties: {
    /** 需要为整数的必填测试字段。 */
    foo: {
      /** 形参或校验字段声明的类型。 */
      type: 'integer',
    },
    /** 需要为字符串的可选测试字段。 */
    bar: {
      /** 形参或校验字段声明的类型。 */
      type: 'string',
    },
  },

  /** 不允许缺失的字段名称。 */
  required: ['foo'],

  /** 是否允许出现未声明的字段。 */
  additionalProperties: false,
});
const fnSchema = overload()
  .add([schema as never], /** 处理签名 [schema as never] 的测试调用。 */ () => 'schema')
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'object');
assertEqual(
  fnSchema({
    /** 需要为整数的必填测试字段。 */
    foo: 1,
    /** 需要为字符串的可选测试字段。 */
    bar: 'abc',
  }),
  'schema',
  'JSONSchema - 比 Object 更具体',
);
assertEqual(
  fnSchema({
    /** 需要为整数的必填测试字段。 */
    foo: 'x',
  }),
  'object',
  'JSONSchema - 校验失败时落到 Object',
);

const fnSchemaOnly = overload().add(
  [schema as never],
  /** 处理签名 [schema as never] 的测试调用。 */ () => 'schema',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    fnSchemaOnly({
      /** 需要为整数的必填测试字段。 */
      foo: 'x',
    }),
  '附加信息',
  'JSONSchema - 无匹配时附带校验错误',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    fnSchemaOnly({
      /** 需要为整数的必填测试字段。 */
      foo: 'x',
    }),
  'JSON Schema 校验错误',
  'JSONSchema - 校验错误文本存在',
);

/* ---------- 12. 缓存与失效 ---------- */
const fnMemo = overload()
  .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s: string) => `s:${s}`)
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n: number) => `n:${n}`)
  .add(
    [String, Number],
    /** 处理签名 [String, Number] 的测试调用。 @param s - 字符串实参。 @param n - 数字实参。 */ (
      s: string,
      n: number,
    ) => `sn:${s}${n}`,
  )
  .add([Array], /** 处理签名 [Array] 的测试调用。 @param a - 左侧操作数。 */ (a: unknown[]) => `arr:${a.length}`)
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'object');
const memoSeq = [fnMemo('a'), fnMemo(1), fnMemo('a', 1), fnMemo(2), fnMemo('b'), fnMemo([1, 2, 3]), fnMemo({})];
assertEqual(memoSeq.join('|'), 's:a|n:1|sn:a1|n:2|s:b|arr:3|object', '缓存 - 多种实参类型序列结果正确');

const fnDynamic = overload().add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object');
assertEqual(fnDynamic(5), 'Object', '缓存失效 - 新增签名前');
fnDynamic.add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 'Number');
assertEqual(fnDynamic(5), 'Number', '缓存失效 - add 后旧缓存被清除');

const fnWrapMemo = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 'Number');
assertEqual(fnWrapMemo({}), 'Object', '缓存 - 普通对象走 Object');
assertEqual(fnWrapMemo(new Number(1)), 'Number', '缓存 - 盒装 Number 不被 Object 缓存误伤');
assertEqual(fnWrapMemo({}), 'Object', '缓存 - 普通对象再次走 Object');
assertEqual(fnWrapMemo(new String('x')), 'Object', '缓存 - 盒装 String 仅匹配 Object 与 Number 时落到 Object');

const fnWrapString = overload()
  .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 'String');
assertEqual(fnWrapString(new String('x')), 'String', '具体类型 - 盒装 String 比 Object 更具体');
assertEqual(fnWrapString({}), 'Object', '具体类型 - 普通对象走 Object（String 重载不匹配）');
assertEqual(fnWrapString('x'), 'String', '具体类型 - 原始字符串走 String');

/* ---------- 13. this、any 兜底、工厂 ---------- */
const holder = {
  /** 对照计算的基数。 */
  base: 10,

  /** 依赖接收者状态的示例方法。 */
  fn: overload().add(
    [Number],
    /** 处理签名 [Number] 的测试调用。 @param this - 调用方提供的接收者，原样传递给实现函数。 @param n - 数字实参。 */ function (
      this: {
        /** 对照计算的基数。 */
        base: number;
      },
      n: number,
    ) {
      return this.base + n;
    },
  ),
};
assertEqual(holder.fn(5), 15, 'this - 保持调用时接收者');

const fnAny = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n: number) => `n:${n}`)
  .any(
    /** 在没有适用签名时返回兜底结果。 @param args - 本次调用的实参列表。 */ (...args: unknown[]) =>
      `any:${args.length}`,
  );
assertEqual(fnAny(1), 'n:1', 'any 兜底 - 有匹配时不触发兜底');
assertEqual(fnAny('x', true), 'any:2', 'any 兜底 - 无匹配时触发兜底');

const fnDefaultFactory = overload(
  [String],
  /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s: string) => `hello ${s}`,
);
assertEqual(fnDefaultFactory('a'), 'hello a', '默认导出工厂 - overload(types, fn)');

/* ---------- 14. 错误文本 ---------- */
const fnErr = overload().add([String], /** 处理签名 [String] 的测试调用。 */ () => undefined);
try {
  fnErr(123);
  assert(false, '错误文本 - 应抛出');
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  assert(message.startsWith('方法 (匿名) 调用错误'), '错误文本 - 头部');
  assert(message.includes('参数1：预期 String 但得到 Number'), '错误文本 - 参数描述');
}

const fnErrDedup = overload()
  .add([String, Number], /** 处理签名 [String, Number] 的测试调用。 */ () => 'sn')
  .add([String, Boolean], /** 处理签名 [String, Boolean] 的测试调用。 */ () => 'sb');
try {
  fnErrDedup(1, 1);
  assert(false, '错误去重 - 应抛出');
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  const repeated = (message.match(/参数1：预期 String/g) ?? []).length;
  assert(repeated === 1, '错误去重 - 同一位置相同预期类型只出现一次');
  assert(message.includes('参数2：预期 Boolean'), '错误去重 - 保留其他位置的失败');
  assert(!message.includes('参数2：预期 Number'), '错误去重 - 匹配成功的位置不出现失败');
}

const failingUnion = [Number, Boolean] as const;
const fnErrDedupUnion = overload()
  .add([failingUnion as never], /** 处理签名 [Number, Boolean] 的测试调用。 */ () => 'union')
  .add(
    [failingUnion as never, String],
    /** 处理签名 [Number, Boolean, String] 的测试调用。 */ () => 'union-string',
  );
try {
  fnErrDedupUnion(undefined);
  assert(false, '错误去重（联合）- 应抛出');
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  const repeated = (message.match(/参数1：预期 Number、Boolean/g) ?? []).length;
  assert(repeated === 1, '错误去重（联合）- 结构化比较合并相同联合预期');
}

const fnErrDistinct = overload()
  .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 1)
  .add([String], /** 处理签名 [String] 的测试调用。 */ () => 's');
try {
  fnErrDistinct(undefined);
  assert(false, '错误保留不同类型 - 应抛出');
} catch (e) {
  const message = e instanceof Error ? e.message : String(e);
  assert(message.includes('参数1：预期 Number'), '错误保留不同预期 Number');
  assert(message.includes('参数1：预期 String'), '错误保留不同预期 String');
}

console.log(`\n--- 测试统计 ---\n总计: ${total}, 通过: ${pass}, 失败: ${fail}`);
if (fail > 0) process.exitCode = 1;
