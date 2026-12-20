import overload from '../dist/index.js';
import { ANY_STR, REST_STR } from '../dist/index.js';

// 测试框架工具
const container = document.getElementById('test-container');
const consoleOutput = document.getElementById('console-output');
const stats = {
  /** 执行过的断言总数。 */
  total: 0,
  /** 通过的断言数。 */
  pass: 0,
  /** 失败的断言数。 */
  fail: 0,
};

/** 刷新页面上的用例总数和通过、失败计数。 */
function updateStats() {
  document.getElementById('total-count').textContent = stats.total;
  document.getElementById('pass-count').textContent = stats.pass;
  document.getElementById('fail-count').textContent = stats.fail;
}

/**
 * 将测试消息同时写入页面和控制台。
 * @param msg - 需要显示的测试消息。
 */
function log(msg) {
  consoleOutput.textContent += msg + '\n';
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
  console.log(msg);
}

/**
 * 创建并挂载一组相关测试的容器。
 * @param title - 测试分组标题。
 */
function createGroup(title) {
  const div = document.createElement('div');
  div.className = 'test-group';
  div.innerHTML = `<h3>${title}</h3>`;
  container.appendChild(div);
  return div;
}

/**
 * 记录断言结果，失败时输出具体用例。
 * @param condition - 断言是否成立。
 * @param name - 用于展示的场景名称。
 * @param groupEl - 显示结果的分组容器。
 */
function assert(condition, name, groupEl) {
  stats.total++;
  const el = document.createElement('div');
  el.className = `test-case ${condition ? 'pass' : 'fail'}`;
  el.innerHTML = `
        <span class="test-name">${name}</span>
        <span class="test-result">${condition ? 'PASS' : 'FAIL'}</span>
    `;
  groupEl.appendChild(el);

  if (condition) {
    stats.pass++;
  } else {
    stats.fail++;
    log(`[失败] ${name}`);
  }
  updateStats();
}

/**
 * 重复执行测试任务并显示耗时及吞吐量。
 * @param name - 用于展示的场景名称。
 * @param fn - 要执行的函数。
 * @param iterations - 重复调用次数。
 * @param groupEl - 显示结果的分组容器。
 */
function perfTest(name, fn, iterations = 100000, groupEl) {
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    fn();
  }
  const end = performance.now();
  const duration = (end - start).toFixed(2);
  const ops = Math.floor(iterations / ((end - start) / 1000)).toLocaleString();

  const el = document.createElement('div');
  el.className = 'test-case perf';
  el.innerHTML = `
        <span class="test-name">${name} (${iterations} ops)</span>
        <span class="test-result">${duration}ms | ${ops} ops/sec</span>
    `;
  groupEl.appendChild(el);
  log(`[性能] ${name}: ${duration}ms`);
}

/** 依次运行浏览器功能、异常和性能测试。 */
async function runTests() {
  log('开始运行测试...');

  // --- 功能测试 ---
  const funcGroup = createGroup('功能测试 (Functional Tests)');

  // 1. 基础类型重载
  const fnBasic = overload()
    .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => `Number: ${n}`)
    .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => `String: ${s}`)
    .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => `Boolean: ${b}`);

  assert(fnBasic(123) === 'Number: 123', '基础类型 - Number', funcGroup);
  assert(fnBasic('abc') === 'String: abc', '基础类型 - String', funcGroup);
  assert(fnBasic(true) === 'Boolean: true', '基础类型 - Boolean', funcGroup);

  // 2. 参数个数重载
  const fnCount = overload()
    .add([], /** 处理签名 [] 的测试调用。 */ () => '0 args')
    .add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => '1 arg')
    .add(
      [Number, Number],
      /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) =>
        '2 args',
    );

  assert(fnCount() === '0 args', '参数个数 - 0个', funcGroup);
  assert(fnCount(1) === '1 arg', '参数个数 - 1个', funcGroup);
  assert(fnCount(1, 2) === '2 args', '参数个数 - 2个', funcGroup);

  // 3. Object 与 Function 区分 (验证之前的修复)
  const fnObjFunc = overload()
    .add([Object], /** 处理签名 [Object] 的测试调用。 @param o - 测试对象。 */ (o) => 'Object')
    .add([Function], /** 处理签名 [Function] 的测试调用。 @param f - 测试函数。 */ (f) => 'Function');

  assert(fnObjFunc({}) === 'Object', '类型区分 - {} 匹配 Object', funcGroup);
  assert(
    fnObjFunc(/** 返回浏览器测试的分派结果。 */ () => {}) === 'Function',
    '类型区分 - () => {} 匹配 Function',
    funcGroup,
  );
  // 验证 Function 不会错误匹配到 Object
  assert(
    fnObjFunc(/** 返回浏览器测试的分派结果。 */ function () {}) === 'Function',
    '类型区分 - function(){} 匹配 Function',
    funcGroup,
  );

  // 4. Null 匹配 Object (验证之前的需求)
  const fnNull = overload().add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object matched');
  assert(fnNull(null) === 'Object matched', '特殊类型 - null 匹配 Object', funcGroup);

  // 5. 任意类型与剩余参数
  const fnRest = overload().add(
    [String, REST_STR],
    /** 处理签名 [String, REST_STR] 的测试调用。 @param first - 首个固定参数。 @param rest - 首个参数之后的剩余实参。 */ (
      first,
      ...rest
    ) => `${first}, ${rest.length} others`,
  );

  assert(fnRest('a', 1, 2, 3) === 'a, 3 others', 'REST_STR - 剩余参数匹配', funcGroup);

  const fnAny = overload().add(
    [ANY_STR, Number],
    /** 处理签名 [ANY_STR, Number] 的测试调用。 */ () => 'Any + Number',
  );
  assert(fnAny('text', 123) === 'Any + Number', 'ANY_STR - 匹配 String', funcGroup);
  assert(fnAny({}, 123) === 'Any + Number', 'ANY_STR - 匹配 Object', funcGroup);

  // 6. 自定义类匹配
  class User {}
  class Admin extends User {}
  const fnClass = overload()
    .add([Admin], /** 处理签名 [Admin] 的测试调用。 */ () => 'Admin')
    .add([User], /** 处理签名 [User] 的测试调用。 */ () => 'User'); // 父类在后

  assert(fnClass(new Admin()) === 'Admin', '类继承 - 精确匹配子类', funcGroup);
  assert(fnClass(new User()) === 'User', '类继承 - 匹配父类', funcGroup);

  // 7. 数组类型 (联合类型)
  const fnUnion = overload().add(
    [[String, Number]],
    /** 处理签名 [[String, Number]] 的测试调用。 @param val - 待转换的值。 */ (val) => `Union: ${typeof val}`,
  );
  assert(fnUnion(123) === 'Union: number', '联合类型 - Number', funcGroup);
  assert(fnUnion('abc') === 'Union: string', '联合类型 - String', funcGroup);

  // 8. 参数转换副作用测试：候选收集阶段允许试转换，但失败候选不得污染后续候选的实参
  class ConvertedNumber {
    /**
     * 初始化测试实例，保存后续校验或计算所需的值。
     * @param value - 本次测试输入。
     */
    constructor(value) {
      this.value = value;
    }

    /**
     * 模拟目标类型的用户转换，验证失败与异常传播。
     * @param val - 待转换的值。
     */
    static ['⇄'](val) {
      const n = typeof val === 'string' && val.trim() !== '' ? Number(val) : NaN;
      return Number.isNaN(n) ? val : new ConvertedNumber(n);
    }
  }

  const fnSideEffect2 = overload()
    .add(
      [ConvertedNumber, Number],
      /** 处理签名 [ConvertedNumber, Number] 的测试调用。 @param n - 数字实参。 @param num - 数字参数。 */ (
        n,
        num,
      ) => 'Should not match',
    ) // 第一个参数可转换，但第二个参数 String != Number，不适用
    .add(
      [String, String],
      /** 处理签名 [String, String] 的测试调用。 @param s1 - 第一个字符串实参。 @param s2 - 第二个字符串实参。 */ (
        s1,
        s2,
      ) => `Recovered: ${typeof s1}`,
    ); // 应命中这里，且 s1 仍为原始字符串

  try {
    const res = fnSideEffect2('123', 'abc');
    assert(res === 'Recovered: string', '副作用 - 失败候选的参数转换不应污染后续重载匹配', funcGroup);
  } catch (e) {
    assert(false, `副作用测试抛出异常: ${e.message}`, funcGroup);
  }

  // 9. C# 式更佳成员：注册顺序不再决定结果
  const fnSpecific = overload()
    .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'Object')
    .add([String], /** 处理签名 [String] 的测试调用。 */ () => 'String');
  assert(fnSpecific(null) === 'String', '更佳成员 - null 选择更具体的 String 而非 Object', funcGroup);

  try {
    const res = fnSideEffect2('123', 'abc');
    assert(res === 'Recovered: string', '副作用 - 参数转换不应污染后续重载匹配', funcGroup);
  } catch (e) {
    assert(false, `副作用测试抛出异常: ${e.message}`, funcGroup);
  }

  // --- 错误处理测试 ---
  const errGroup = createGroup('错误处理 (Error Handling)');

  const fnErr = overload().add([String], /** 占位实现，仅验证签名 [String] 的测试调用。 */ () => {});
  try {
    fnErr(123);
    assert(false, '错误捕获 - 应该抛出错误', errGroup);
  } catch (e) {
    assert(e.message.includes('预期 String 但得到 Number'), '错误捕获 - 错误信息正确', errGroup);
  }

  // --- 性能测试 ---
  const perfGroup = createGroup('性能测试 (Performance Tests)');

  // 基准：原生函数

  /**
   * 返回两个数之和作为原生基线。
   * @param a - 左侧操作数。
   * @param b - 右侧操作数。
   */
  function nativeAdd(a, b) {
    return a + b;
  }

  // 重载函数：简单
  const overloadAdd = overload().add(
    [Number, Number],
    /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
  );

  // 重载函数：复杂 (多个重载)
  const overloadComplex = overload()
    .add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s)
    .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 @param b - 右侧操作数。 */ (b) => b)
    .add(
      [Number, Number],
      /** 处理签名 [Number, Number] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) =>
        a + b,
    );

  perfTest(
    '原生函数调用 (Native)',
    /** 返回浏览器测试的分派结果。 */ () => {
      nativeAdd(1, 2);
    },
    1000000,
    perfGroup,
  );

  perfTest(
    '重载函数调用 (Simple)',
    /** 返回浏览器测试的分派结果。 */ () => {
      overloadAdd(1, 2);
    },
    1000000,
    perfGroup,
  );

  perfTest(
    '重载函数调用 (Complex - Last Match)',
    /** 返回浏览器测试的分派结果。 */ () => {
      overloadComplex(1, 2);
    },
    1000000,
    perfGroup,
  );

  perfTest(
    '重载创建 (Create Overload)',
    /** 返回浏览器测试的分派结果。 */ () => {
      overload().add([Number], /** 占位实现，仅验证签名 [Number] 的测试调用。 */ () => {});
    },
    10000,
    perfGroup,
  );

  log('测试完成。');
}

// 延迟一点执行以确保 DOM 渲染
setTimeout(runTests, 100);
