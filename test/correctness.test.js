import assert from 'node:assert/strict';
import overload, { NO_CONVERSION } from '@jyostudio/overload';
import './decorator.test.js';
import './json-schema.test.js';
for (const finish of [
  /** 检查匹配和转换结果。 @param x - 待检查的输入值。 */ (x) => x,
  /** 检查匹配和转换结果。 @param x - 待检查的输入值。 */ (x) => x.compile(),
]) {
  class A {}
  class B {}
  class C extends B {}
  let calls = 0;
  A['⇄'] = finish(
    overload(
      [B],
      /** 处理签名 [B] 的测试调用。 */ () => {
        calls++;
        return new A();
      },
    ),
  );
  const pick = finish(
    overload([A], /** 处理签名 [A] 的测试调用。 */ () => 'a')
      .add([C], /** 处理签名 [C] 的测试调用。 */ () => 'c')
      .add([Object], /** 处理签名 [Object] 的测试调用。 */ () => 'o'),
  );
  assert.equal(pick(new C()), 'c');
  assert.equal(pick({}), 'o');
  assert.equal(calls, 0);
  assert.equal(pick(new B()), 'a');
  assert.equal(calls, 1);
  class Bad {
    /**
     * 模拟目标类型的用户转换，验证失败与异常传播。
     * @param x - 待检查的输入值。
     */
    static ['⇄'](x) {
      calls++;
      return x;
    }
  }
  calls = 0;
  const bad = finish(overload([Bad], /** 处理签名 [Bad] 的测试调用。 */ () => 1));
  assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => bad(42), /预期/);
  assert.equal(calls, 1);
  const partial = finish(
    overload([Bad, String], /** 处理签名 [Bad, String] 的测试调用。 */ () => 1).any(
      /** 在没有适用签名时返回兜底结果。 */ () => 0,
    ),
  );
  assert.equal(partial(1, 2), 0);
  assert.equal(calls, 1);
  const failed = finish(
    overload([Bad], /** 处理签名 [Bad] 的测试调用。 */ () => 'bad').add(
      [Object],
      /** 处理签名 [Object] 的测试调用。 */ () => 'object',
    ),
  );
  assert.equal(failed({}), 'object');
  class Declines {
    /** 模拟目标类型的用户转换，验证失败与异常传播。 */
    static ['⇄']() {
      return NO_CONVERSION;
    }
  }
  assert.equal(
    finish(
      overload([Declines], /** 处理签名 [Declines] 的测试调用。 */ () => 1).any(
        /** 在没有适用签名时返回兜底结果。 */ () => 2,
      ),
    )(3),
    2,
  );
  for (const spec of [
    [Object, Boolean],
    [Boolean, Object],
  ]) {
    assert.equal(
      finish(overload([spec], /** 处理签名 [spec] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x))(
        new Boolean(false),
      ),
      false,
    );
  }
  class Throws {
    /** 模拟目标类型的用户转换，验证失败与异常传播。 */
    static ['⇄']() {
      throw new RangeError('计算内核执行失败');
    }
  }
  assert.throws(
    /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
      finish(overload([Throws], /** 处理签名 [Throws] 的测试调用。 */ () => 0))(2),
    /计算内核执行失败/,
  );
  assert.throws(
    /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
      overload(
        [
          {
            /** 形参或校验字段声明的类型。 */
            type: Number,
            /** 是否允许调用方省略这个位置。 */
            optional: true,
            /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
            default: 'oops',
          },
        ],
        /** 处理签名 [{type:Number, optional:true, default:'oops'}] 的测试调用。 @param n - 数字实参。 */ (n) => n,
      ),
    /默认值/,
  );
  assert.throws(
    /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
      overload(
        [
          {
            /** 形参或校验字段声明的类型。 */
            type: Number,
            /** 是否允许调用方省略这个位置。 */
            optional: true,
            /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
            default: undefined,
          },
        ],
        /** 处理签名 [{type:Number, optional:true, default:undefined}] 的测试调用。 @param n - 数字实参。 */ (n) =>
          n,
      ),
    /默认值/,
  );
  assert.equal(
    finish(
      overload(
        [
          {
            /** 形参或校验字段声明的类型。 */
            type: B,
            /** 是否允许调用方省略这个位置。 */
            optional: true,
            /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
            default: null,
          },
        ],
        /** 处理签名 [{type:B,optional:true,default:null}] 的测试调用。 @param v - 用于该分支的输入值。 */ (v) =>
          v,
      ),
    )(),
    null,
  );
  const star = finish(
    overload(['*'], /** 处理签名 ['*'] 的测试调用。 */ () => '*').add(
      [B],
      /** 处理签名 [B] 的测试调用。 */ () => 'base',
    ),
  );
  assert.equal(star(new C()), 'base');
  assert.equal(star(null), 'base');
  for (const [ctor, value] of [
    [Boolean, false],
    [Number, 4],
    [String, 'v'],
    [BigInt, 2n],
    [Symbol, Symbol()],
  ]) {
    const unbox = finish(
      overload([ctor], /** 处理签名 [ctor] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x).add(
        [Object],
        /** 处理签名 [Object] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x,
      ),
    );
    for (let i = 0; i < 3; i++) assert.equal(unbox(Object(value)), value);
    const box = Object(value);
    assert.equal(
      finish(overload([Object], /** 处理签名 [Object] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x))(box),
      box,
    );
  }
  for (const type of [null, undefined]) {
    const rest = finish(
      overload(
        [
          {
            /** 剩余参数的元素类型。 */
            params: type,
          },
        ],
        /** 处理签名 [{params:type}] 的测试调用。 @param xs - 剩余实参序列。 */ (...xs) => xs.length,
      ),
    );
    assert.equal(rest([type, type]), 2);
    assert.throws(
      /** 触发待验证的异常，不在回调内捕获错误。 */ () =>
        finish(overload([type], /** 处理签名 [type] 的测试调用。 */ () => 0))(1),
      new RegExp('预期 ' + String(type)),
    );
  }
  class List {
    /**
     * 初始化测试实例，保存后续校验或计算所需的值。
     * @param t - 目标类型或转换结果。
     */
    constructor(t) {
      this['@@INNER_TYPE@@'] = t;
    }
  }

  /**
   * 创建携带指定元素类型的集合构造器。
   * @param t - 目标类型或转换结果。
   */
  function listOf(t) {
    class L extends List {
      /** 该集合约束的元素类型。 */
      static ['##INNER_TYPE##'] = t;
      /**
       * 模拟不同元素类型共用基础集合原型的实例检查。
       * @param x - 待检查的输入值。
       */
      static [Symbol.hasInstance](x) {
        return x instanceof List;
      }
    }
    return L;
  }
  const byElement = finish(
    overload([listOf(Number)], /** 处理签名 [listOf(Number)] 的测试调用。 */ () => 1)
      .add([listOf(String)], /** 处理签名 [listOf(String)] 的测试调用。 */ () => 2)
      .any(/** 在没有适用签名时返回兜底结果。 */ () => 0),
  );
  for (const t of [Number, String, Number, Boolean])
    assert.equal(byElement(new List(t)), t === Number ? 1 : t === String ? 2 : 0);
  class Typed extends List {
    /** 该集合约束的元素类型。 */
    static ['##INNER_TYPE##'] = Number;
  }
  const sameProto = finish(
    overload([Typed], /** 处理签名 [Typed] 的测试调用。 */ () => true).any(
      /** 在没有适用签名时返回兜底结果。 */ () => false,
    ),
  );
  const mutable = new Typed(Number);
  assert.equal(sameProto(mutable), true);
  mutable['@@INNER_TYPE@@'] = String;
  assert.equal(sameProto(mutable), false);
  assert.equal(sameProto(new List(String)), false);
}
console.log('Conversion plans, defaults, collections, boxing and null regression checks passed');
