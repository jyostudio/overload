import assert from 'node:assert/strict';
import overload from '@jyostudio/overload';
import direct from '../dist/index.js';
assert.equal(overload, direct);
class Vec extends Array {}
class A {}
class B extends A {}
class C extends B {}

/**
 * 用接收者的比例系数缩放两个实参的和。
 * @param a - 左侧操作数。
 * @param b - 右侧操作数。
 */
const raw = function (a, b) {
  return this.scale * (a + b);
};
const source = overload([Number, Number], raw).any(/** 在没有适用签名时返回兜底结果。 */ () => -1);
const { add, any } = source;
const fast = source.compile();
assert.equal(fast.compile(), fast);
assert.equal(source.compile(), fast);
assert.equal(fast.get(Number, Number), raw);
assert.equal(fast.get('number', Number), raw);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => fast.get(String), RangeError);
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => add([], /** 返回用于区分当前分支的测试值 0。 */ () => 0),
  TypeError,
);
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => any(/** 返回用于区分当前分支的测试值 0。 */ () => 0),
  TypeError,
);
assert.equal(
  fast.call(
    {
      /** 缩放系数或测试缩放方法。 */
      scale: 3,
    },
    1,
    2,
  ),
  9,
);
assert.equal(fast(1, 2, 3), -1);
assert.equal(fast('1', 2), -1);
const growing = overload([A], /** 处理签名 [A] 的测试调用。 */ () => 'a');
assert.equal(growing(new B()), 'a');
growing.add([B], /** 处理签名 [B] 的测试调用。 */ () => 'b');
assert.equal(growing(new B()), 'b');
for (const finish of [
  /** 检查运行时调用与生命周期。 @param f - 测试函数。 */ (f) => f,
  /** 检查运行时调用与生命周期。 @param f - 测试函数。 */ (f) => f.compile(),
]) {
  const arrays = finish(
    overload([Array], /** 处理签名 [Array] 的测试调用。 */ () => 'array').add(
      [
        {
          /** 剩余参数的元素类型。 */
          params: Number,
        },
      ],
      /** 处理签名 [{ params: Number }] 的测试调用。 @param xs - 剩余实参序列。 */ (...xs) => xs.length,
    ),
  );
  const xs = ['x'];
  assert.equal(arrays(xs), 'array');
  xs[0] = 7;
  assert.equal(arrays(xs), 1);
  xs.push('a');
  assert.equal(arrays(xs), 'array');
  assert.equal(arrays([1, 2]), 2);
  const subclass = finish(
    overload([Array], /** 处理签名 [Array] 的测试调用。 */ () => 'array').add(
      [Vec],
      /** 处理签名 [Vec] 的测试调用。 */ () => 'vec',
    ),
  );
  for (let i = 0; i < 5; i++) {
    assert.equal(subclass([]), 'array');
    assert.equal(subclass(new Vec(1, 2)), 'vec');
  }
  const inherited = finish(
    overload([A], /** 处理签名 [A] 的测试调用。 */ () => 'a').add([B], /** 处理签名 [B] 的测试调用。 */ () => 'b'),
  );
  for (const x of [new A(), new B(), new C(), null, new C(), new A()]) {
    assert.equal(inherited(x), x?.constructor === A ? 'a' : 'b');
  }
  const ambiguous = finish(
    overload([A, B], /** 处理签名 [A, B] 的测试调用。 */ () => 1)
      .add([B, A], /** 处理签名 [B, A] 的测试调用。 */ () => 2)
      .any(/** 在没有适用签名时返回兜底结果。 */ () => 3),
  );
  assert.equal(ambiguous(new A(), new B()), 1);
  assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => ambiguous(new B(), new B()), /歧义/);
  const def = {
    /** 形参或校验字段声明的类型。 */
    type: Number,
    /** 是否允许调用方省略这个位置。 */
    optional: true,
    /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
    default: 5,
  };
  const opt = finish(
    overload(
      [Number, def],
      /** 处理签名 [Number, def] 的测试调用。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
    ),
  );
  assert.equal(opt(2), 7);
  assert.equal(opt(3), 8);
  assert.equal(opt(8, 2), 10);
  assert.equal(opt(7, 1), 8);
  assert.ok(Number.isNaN(opt.get(Number, def)(3)));
  const rest = finish(
    overload(
      [
        {
          /** 剩余参数的元素类型。 */
          params: Number,
        },
      ],
      /** 处理签名 [{ params: Number }] 的测试调用。 @param ns - 数字实参序列。 */ (...ns) =>
        ns.reduce(
          /** 将当前数值累加到已有结果。 @param a - 左侧操作数。 @param b - 右侧操作数。 */ (a, b) => a + b,
          0,
        ),
    ),
  );
  assert.equal(rest([1, 2]), 3);
  assert.equal(rest(4, 5), 9);
  assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => rest([false]), /预期/);
  const union = finish(
    overload(
      [[Number, String]],
      /** 处理签名 [[Number, String]] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x,
    ),
  );
  assert.equal(union.get([String, Number])('x'), 'x');
  const poly = finish(
    overload(
      ['...'],
      /** 处理签名 ['...'] 的测试调用。 @param args - 本次调用的实参列表。 */ (...args) => args[0],
    ).add([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n * 2),
  );
  for (let round = 0; round < 3; round++) {
    for (const value of [1, 'text', false, undefined, null, 3n, Symbol(), {}, [], new A()]) {
      assert.equal(poly(value), typeof value === 'number' ? 2 * value : value);
    }
  }
  for (let n = 0; n < 18; n++) {
    const fn = finish(
      overload(
        Array(n).fill(Number),
        /** 处理签名 Array(n).fill(Number) 的测试调用。 @param args - 本次调用的实参列表。 */ function (...args) {
          return this.x + args.length;
        },
      ),
    );
    for (let j = 0; j < 3; j++)
      assert.equal(
        fn.call(
          {
            /** 示例对象的横坐标或测试值。 */
            x: j,
          },
          ...Array(n).fill(1),
        ),
        n + j,
      );
    assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => fn(...Array(n + 1).fill(1)), /不存在/);
  }
  class Late {}
  const late = finish(
    overload([Object], /** 处理签名 [Object] 的测试调用。 */ () => 0).add(
      [Late],
      /** 处理签名 [Late] 的测试调用。 @param t - 目标类型或转换结果。 */ (t) => t.x,
    ),
  );
  assert.equal(
    late({
      /** 示例对象的横坐标或测试值。 */
      x: 1,
    }),
    0,
  );

  /**
   * 检查运行时调用与生命周期。
   * @param obj - 待校验对象。
   */
  Late['⇄'] = (obj) => Object.assign(new Late(), obj);
  assert.equal(
    late({
      /** 示例对象的横坐标或测试值。 */
      x: 2,
    }),
    2,
  );
  assert.equal(
    late({
      /** 示例对象的横坐标或测试值。 */
      x: 3,
    }),
    3,
  );
  const matcher = {
    /** 按实例内容判断是否匹配。 */
    '##INNER_TYPE_FN##': /** 检查运行时调用与生命周期。 @param v - 用于该分支的输入值。 */ (v) => v.x === 1,
  };
  const check = finish(
    overload([matcher], /** 处理签名 [matcher] 的测试调用。 */ () => true).any(
      /** 在没有适用签名时返回兜底结果。 */ () => false,
    ),
  );
  const obj = {
    /** 示例对象的横坐标或测试值。 */
    x: 1,
  };
  assert.equal(check(obj), true);
  obj.x = 2;
  assert.equal(check(obj), false);
  const pair = finish(
    overload([B, B], /** 处理签名 [B, B] 的测试调用。 */ () => 'pair').any(
      /** 在没有适用签名时返回兜底结果。 */ () => 'other',
    ),
  );
  assert.equal(pair(new B(), new C()), 'pair');
  assert.equal(pair(new A(), new C()), 'other');
  assert.equal(pair(null, null), 'pair');
  assert.equal(pair(new B()), 'other');
}
// 原实例和副本在编译前就应当有各自独立的注册表。
{
  const original = overload(
    [Number],
    /** 处理签名 [Number] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x + 1,
  );
  const copy = original.clone();
  original.add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.length);
  copy.add([String], /** 处理签名 [String] 的测试调用。 @param s - 字符串实参。 */ (s) => s.toUpperCase());
  assert.equal(original('abc'), 3);
  assert.equal(copy('abc'), 'ABC');
  copy.destroy();
  assert.equal(original(1), 2);
  original.destroy();
  assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => original(1), /已销毁/);
  const empty = overload();
  const independent = empty.clone().add([], /** 处理签名 [] 的测试调用。 */ () => 42);
  empty.destroy();
  assert.equal(independent(), 42);
}

// 即使曾命中专用模板，销毁后两个入口都必须拒绝调用。
for (const specs of [
  [],
  [Number],
  [Number, Number],
  [B, B],
  [Number, Number, Number],
  [Number, Number, Number, Number],
  [Object],
  [
    {
      /** 剩余参数的元素类型。 */
      params: Number,
    },
  ],
]) {
  const values = specs.map(
    /** 检查运行时调用与生命周期。 @param t - 目标类型或转换结果。 */ (t) => (t === B ? new B() : 1),
  );

  /**
   * 检查运行时调用与生命周期（kernel）。
   * @param xs - 剩余实参序列。
   */
  const kernel = function (...xs) {
    return this.base + xs.length;
  };
  const owner = overload(specs, kernel).any(
    /** 在没有适用签名时返回兜底结果。 */ function () {
      return this.base;
    },
  );
  const published = owner.compile();
  const { add, any, clone, get, compile, destroy } = owner;
  assert.equal(
    published.call(
      {
        /** 对照计算的基数。 */
        base: 5,
      },
      ...values,
    ),
    5 + values.length,
  );
  const rawFn = published.get(...specs);
  const next = published
    .clone()
    .add([Boolean], /** 处理签名 [Boolean] 的测试调用。 */ () => 99)
    .compile();
  assert.equal(next(true), 99);
  assert.equal(
    published.call(
      {
        /** 对照计算的基数。 */
        base: 3,
      },
      'x',
      false,
    ),
    3,
  );
  published.destroy();
  destroy();
  for (const action of [
    /** 检查运行时调用与生命周期。 */ () => owner(...values),
    /** 检查运行时调用与生命周期。 */ () => published(...values),
    /** 检查运行时调用与生命周期。 */ () => published('no match'),
    /** 检查运行时调用与生命周期。 */ () => add([], kernel),
    /** 检查运行时调用与生命周期。 */ () => any(kernel),
    /** 检查运行时调用与生命周期。 */ () => get(...specs),
    clone,
    compile,
  ])
    assert.throws(action, /已销毁/);
  assert.equal(
    next.call(
      {
        /** 对照计算的基数。 */
        base: 5,
      },
      ...values,
    ),
    5 + values.length,
  );
  assert.equal(
    next.call(
      {
        /** 对照计算的基数。 */
        base: 3,
      },
      'x',
      false,
    ),
    3,
  );
  assert.equal(next.get(...specs), kernel);
  assert.equal(
    rawFn.call(
      {
        /** 对照计算的基数。 */
        base: 1,
      },
      ...values,
    ),
    1 + values.length,
  );
}

{
  const owner = overload(
    [Number, Number],
    /** 处理签名 [Number, Number] 的测试调用。 @param x - 待检查的输入值。 @param y - 第二个输入值。 */ (x, y) =>
      x + y,
  );
  const fast = owner.compile();
  const copy = owner.clone();
  owner.destroy();
  assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => fast(1, 2), /已销毁/);
  assert.equal(copy(1, 2), 3);
  const base = overload([A], /** 处理签名 [A] 的测试调用。 */ () => 'base').compile();
  assert.equal(base(new B()), 'base');
  const child = base
    .clone()
    .add([B], /** 处理签名 [B] 的测试调用。 */ () => 'child')
    .compile();
  assert.equal(child(new B()), 'child');
  assert.equal(base(new B()), 'base');
  const spec = {
    /** 形参或校验字段声明的类型。 */
    type: Number,
    /** 是否允许调用方省略这个位置。 */
    optional: true,
    /** 省略该参数时补入的默认值，显式设置时会在注册时检查类型。 */
    default: 7,
  };
  const source = overload(
    [String, spec],
    /** 处理签名 [String, spec] 的测试调用。 @param s - 字符串实参。 @param n - 数字实参。 */ (s, n) => s + n,
  ).compile();
  spec.default = 100;
  const fork = source.clone();
  source.destroy();
  assert.equal(fork('a'), 'a7');
  assert.equal(fork('b'), 'b7');
}
console.log('Runtime JS: dynamic, compiled and lifecycle cases passed');
