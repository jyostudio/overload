import overload, { REST_STR } from '../dist/index.js';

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
    console.log(`[通过] ${message}`);
  } else {
    fail++;
    console.log(`[失败] ${message}`);
  }
}

/**
 * 检查调用是否抛出包含指定信息的异常。
 * @param fn - 要执行的函数。
 * @param expected - 预期值或错误消息片段。
 * @param message - 断言的用例说明。
 */
function assertThrows(fn: /** 验证签名注册条件。 */ () => unknown, expected: string, message: string): void {
  total++;
  try {
    fn();
    fail++;
    console.log(`[失败] ${message} - 预期抛出错误但未抛出`);
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (text.includes(expected)) {
      pass++;
      console.log(`[通过] ${message}`);
    } else {
      fail++;
      console.log(`[失败] ${message} - 预期包含 "${expected}"，实际: "${text}"`);
    }
  }
}

// 1. 参数合法性
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add('not array' as any, /** 占位实现，仅验证签名 "not array" as any 的测试调用。 */ () => {}),
  'types 必须是数组',
  '校验 types 必须是数组',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => overload().add([] as any, 'not function' as any),
  'fn 必须是函数',
  '校验 fn 必须是函数',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => (overload() as any).add([], undefined),
  'fn 必须是函数',
  '校验 fn 为 undefined',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add([1] as any, /** 占位实现，仅验证签名 [1] as any 的测试调用。 */ () => {}),
  '无效的类型描述符',
  '校验非法描述符：数字',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      ['not-a-typeof-kind'] as any,
      /** 占位实现，仅验证签名 ["not-a-typeof-kind"] as any 的测试调用。 */ () => {},
    ),
  '无效的类型描述符',
  '校验非法描述符：未知字符串',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add([{}] as any, /** 占位实现，仅验证签名 [{}] as any 的测试调用。 */ () => {}),
  '无效的类型描述符',
  '校验非法描述符：普通对象',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add([Symbol('x')] as any, /** 占位实现，仅验证签名 [Symbol("x")] as any 的测试调用。 */ () => {}),
  '无效的类型描述符',
  '校验非法描述符：Symbol',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add([[]] as any, /** 占位实现，仅验证空联合描述符会被拒绝。 */ () => {}),
  '无效的类型描述符',
  '校验非法描述符：空联合 []',
);
try {
  overload().add([[]] as any, /** 占位实现，仅验证空联合抛出 TypeError。 */ () => {});
  assert(false, '空联合应抛出 TypeError');
} catch (error) {
  assert(error instanceof TypeError, '空联合在注册时抛出 TypeError');
}
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [[[Number], []]] as any,
      /** 占位实现，仅验证嵌套空联合描述符会被拒绝。 */ () => {},
    ),
  '无效的类型描述符',
  '校验非法描述符：联合中嵌套空联合',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [
        {
          /** 剩余参数的元素类型。 */
          params: [],
        },
      ] as any,
      /** 占位实现，仅验证 rest 的空联合元素类型会被拒绝。 */ () => {},
    ),
  '剩余参数 params 的元素类型无效',
  '校验非法描述符：rest 空联合元素类型',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [
        {
          /** 形参或校验字段声明的类型。 */
          type: [],
          /** 是否允许调用方省略这个位置。 */
          optional: true,
        },
      ] as any,
      /** 占位实现，仅验证可选参数的空联合类型会被拒绝。 */ () => {},
    ),
  '可选参数的类型无效',
  '校验非法描述符：可选参数空联合类型',
);
try {
  const zeroArgs = overload().add(
    [],
    /** 处理无参签名。 */ () => 'empty',
  );
  assert(zeroArgs() === 'empty', '空参数列表仍表示无参签名');
} catch (e) {
  assert(false, `空参数列表不应被拒绝: ${(e as Error).message}`);
}

// 2. rest 位置
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [REST_STR, Number] as any,
      /** 占位实现，仅验证签名 [REST_STR, Number] as any 的测试调用。 */ () => {},
    ),
  '必须是最后一个参数',
  '校验旧式 REST 必须在最后',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [
        {
          /** 剩余参数的元素类型。 */
          params: Number,
        },
        String,
      ] as any,
      /** 占位实现，仅验证签名 [{ params: Number }, String] as any 的测试调用。 */ () => {},
    ),
  '必须是最后一个参数',
  '校验有类型 params 必须在最后',
);

// 3. 可选参数顺序
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [
        {
          /** 形参或校验字段声明的类型。 */
          type: Number,
          /** 是否允许调用方省略这个位置。 */
          optional: true,
        },
        String,
      ] as any,
      /** 占位实现，仅验证签名 [{ type: Number, optional: true }, String] as any 的测试调用。 */ () => {},
    ),
  '必选参数不能位于可选参数之后',
  '可选参数之后不允许必选参数',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload().add(
      [
        {
          /** 形参或校验字段声明的类型。 */
          type: Number,
          /** 是否允许调用方省略这个位置。 */
          optional: false,
        },
      ] as any,
      /** 占位实现，仅验证签名 [{ type: Number, optional: false }] as any 的测试调用。 */ () => {},
    ),
  '无效的类型描述符',
  'optional 必须为 true',
);

// 4. 合法描述符
for (const [desc, name] of [
  [null, 'null'],
  [undefined, 'undefined'],
  ['*', '*'],
  ['number', 'typeof number'],
  ['string', 'typeof string'],
  ['object', 'typeof object'],
  [Number, 'Number'],
  [String, 'String'],
  [Boolean, 'Boolean'],
  [Array, 'Array'],
  [Object, 'Object'],
  [Function, 'Function'],
] as const) {
  try {
    overload().add([desc] as any, /** 占位实现，仅验证签名 [desc] as any 的测试调用。 */ () => {});
    assert(true, `合法描述符：${name}`);
  } catch (e) {
    assert(false, `合法描述符：${name} 抛出异常 ${(e as Error).message}`);
  }
}

// 5. 有类型 params / 可选参数
try {
  const fn = overload().add(
    [
      String,
      {
        /** 剩余参数的元素类型。 */
        params: Number,
      },
    ] as any,
    /** 处理签名 [String, { params: Number }] as any 的测试调用。 */ () => 'ok',
  );
  assert(fn('a', 1, 2) === 'ok', '有类型 params 可用');
} catch (e) {
  assert(false, `有类型 params 创建失败: ${(e as Error).message}`);
}
try {
  const fn = overload().add(
    [
      {
        /** 形参或校验字段声明的类型。 */
        type: Number,
        /** 是否允许调用方省略这个位置。 */
        optional: true,
        /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
        default: 1,
      },
    ] as any,
    /** 处理签名 [{ type: Number, optional: true, default: 1 }] as any 的测试调用。 */ () => 'ok',
  );
  assert(fn() === 'ok', '可选参数可省略');
} catch (e) {
  assert(false, `可选参数创建失败: ${(e as Error).message}`);
}

// 6. 重复签名检测
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload()
      .add([String], /** 处理签名 [String] 的测试调用。 */ () => 1)
      .add([String], /** 处理签名 [String] 的测试调用。 */ () => 2),
  '已存在此签名的重载',
  '重复签名被拒绝',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload()
      .add([String], /** 处理签名 [String] 的测试调用。 */ () => 1)
      .add(['string'], /** 处理签名 ["string"] 的测试调用。 */ () => 2),
  '已存在此签名的重载',
  '等价别名签名被拒绝：String vs "string"',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload()
      .add([[String, Number]], /** 处理签名 [[String, Number]] 的测试调用。 */ () => 1)
      .add([[Number, String]], /** 处理签名 [[Number, String]] 的测试调用。 */ () => 2),
  '已存在此签名的重载',
  '等价联合签名被拒绝（成员顺序无关）',
);
try {
  overload()
    .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 1)
    .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 2);
  assert(true, '可隐式转换但不等价的签名允许共存：Number / Object');
} catch (e) {
  assert(false, `Number / Object 不应视为重复: ${(e as Error).message}`);
}

// 七、兜底函数
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload()
      .any(/** 在没有适用签名时返回兜底结果。 */ () => 1)
      .any(/** 在没有适用签名时返回兜底结果。 */ () => 2),
  'any 函数已存在',
  'any 只能设置一次',
);
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => (overload() as any).any('x'),
  'fn 必须是函数',
  'any 校验函数参数',
);

// 8. 默认导出工厂
const f = overload([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => `hello ${s}`);
assert(f('a') === 'hello a', 'overload(types, fn) 工厂可用');
assertThrows(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
    overload()
      .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 1)
      .add([Number], /** 处理签名 [Number] 的测试调用。 */ () => 2),
  '已存在此签名',
  '链式 add 重复检测',
);

console.log(`\n--- 测试统计 ---\n总计: ${total}, 通过: ${pass}, 失败: ${fail}`);
if (fail > 0) process.exitCode = 1;
