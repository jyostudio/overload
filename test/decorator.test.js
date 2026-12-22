import assert from 'node:assert/strict';
import { checkSetterType, lazyCheckSetterType } from '@jyostudio/overload/decorator';

const context = { kind: 'setter', name: 'value' };

// checkSetterType：正常赋值、拒绝错误类型并保留 this。
const received = [];
const target = { value: 0 };
const wrapped = checkSetterType(Number)(
  /** 测试用原始设置器。 @param v - 待写入的值。 */ function (v) {
    received.push([this, v]);
    this.value = v;
    return `set:${v}`;
  },
  context,
);
assert.equal(wrapped.call(target, 4), 'set:4');
assert.equal(target.value, 4);
assert.deepEqual(received, [[target, 4]]);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => wrapped.call(target, 'bad'), /预期 Number 但得到 String/);
assert.equal(target.value, 4);
assert.equal(received.length, 1);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => wrapped.call(target, 1, 2), /不存在 2 个参数的重载/);
assert.equal(received.length, 1);

// 同一装饰器生成的包装可重复用于多次赋值；联合描述符缓存同样生效。
for (let i = 0; i < 3; i++) {
  assert.equal(wrapped.call(target, i), `set:${i}`);
}
assert.equal(target.value, 2);
const union = [Number, String];
const unionSetter = checkSetterType(union)(
  /** 测试用联合类型设置器。 @param v - 待写入的值。 */ function (v) {
    this.value = v;
  },
  context,
);
assert.equal(unionSetter.call(target, 5), undefined);
assert.equal(target.value, 5);
unionSetter.call(target, 'text');
assert.equal(target.value, 'text');
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => unionSetter.call(target, true), /预期 Number、String/);
assert.equal(target.value, 'text');

// lazyCheckSetterType：首次赋值才解析类型，之后缓存检查器（包括首次赋值被拒绝）。
let resolved = 0;
let setterCalls = 0;
const lazyTarget = { value: 0 };
const lazyWrapped = lazyCheckSetterType(
  /** 首次赋值时解析类型。 */ () => {
    resolved++;
    return Number;
  },
)(/** 测试用延迟设置器。 @param v - 待写入的值。 */ function (v) {
  setterCalls++;
  this.value = v;
}, context);
assert.equal(resolved, 0);
assert.equal(lazyWrapped.call(lazyTarget, 1), undefined);
assert.equal(resolved, 1);
assert.equal(setterCalls, 1);
assert.equal(lazyTarget.value, 1);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => lazyWrapped.call(lazyTarget, 'bad'), /预期 Number/);
assert.equal(resolved, 1);
assert.equal(setterCalls, 1);
assert.equal(lazyTarget.value, 1);
lazyWrapped.call(lazyTarget, 7);
assert.equal(resolved, 1);
assert.equal(setterCalls, 2);
assert.equal(lazyTarget.value, 7);

// 首次赋值即失败时也不重复解析，且不调用原设置器。
let firstResolved = 0;
let firstSetterCalls = 0;
const rejectFirst = lazyCheckSetterType(
  /** 首次赋值时解析类型。 */ () => {
    firstResolved++;
    return String;
  },
)(/** 测试用延迟设置器。 @param v - 待写入的值。 */ function (v) {
  firstSetterCalls++;
  this.value = v;
}, context);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => rejectFirst.call(lazyTarget, 42), /预期 String/);
assert.equal(firstResolved, 1);
assert.equal(firstSetterCalls, 0);
rejectFirst.call(lazyTarget, 'ok');
assert.equal(firstResolved, 1);
assert.equal(firstSetterCalls, 1);
assert.equal(lazyTarget.value, 'ok');
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => rejectFirst.call(lazyTarget, 42), /预期 String/);
assert.equal(firstResolved, 1);

// 两个延迟装饰器各自缓存，互不共享解析结果。
let aResolved = 0;
let bResolved = 0;
const wrapperA = lazyCheckSetterType(
  /** 首次赋值时解析类型。 */ () => {
    aResolved++;
    return Number;
  },
)(/** 测试用延迟设置器。 @param v - 待写入的值。 */ function (v) {
  this.value = v;
}, context);
const wrapperB = lazyCheckSetterType(
  /** 首次赋值时解析类型。 */ () => {
    bResolved++;
    return String;
  },
)(/** 测试用延迟设置器。 @param v - 待写入的值。 */ function (v) {
  this.value = v;
}, context);
const shared = { value: 0 };
wrapperA.call(shared, 1);
wrapperB.call(shared, 'x');
wrapperA.call(shared, 2);
wrapperB.call(shared, 'y');
assert.equal(aResolved, 1);
assert.equal(bResolved, 1);
assert.equal(shared.value, 'y');

// 以真实类设置器协议应用包装，验证私有字段与装饰后原型访问器。
class Box {
  #value = 0;

  /** 当前保存的值。 */
  get value() {
    return this.#value;
  }

  /** 写入当前值。 */
  set value(v) {
    this.#value = v;
  }
}
const descriptor = Object.getOwnPropertyDescriptor(Box.prototype, 'value');
Object.defineProperty(Box.prototype, 'value', {
  ...descriptor,
  set: checkSetterType(Number)(descriptor.set, context),
});
const box = new Box();
box.value = 9;
assert.equal(box.value, 9);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => {
  box.value = 'bad';
}, /预期 Number/);
assert.equal(box.value, 9);

class LazyBox {
  #value = '';

  /** 当前保存的值。 */
  get value() {
    return this.#value;
  }

  /** 写入当前值。 */
  set value(v) {
    this.#value = v;
  }
}
const lazyDescriptor = Object.getOwnPropertyDescriptor(LazyBox.prototype, 'value');
let classResolved = 0;
Object.defineProperty(LazyBox.prototype, 'value', {
  ...lazyDescriptor,
  set: lazyCheckSetterType(
    /** 首次赋值时解析类型。 */ () => {
      classResolved++;
      return String;
    },
  )(lazyDescriptor.set, context),
});
const lazyBox = new LazyBox();
assert.equal(classResolved, 0);
lazyBox.value = 'hello';
assert.equal(lazyBox.value, 'hello');
assert.equal(classResolved, 1);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => {
  lazyBox.value = 1;
}, /预期 String/);
assert.equal(lazyBox.value, 'hello');
assert.equal(classResolved, 1);
console.log('Setter decorators: eager, lazy, caching, rejection and receiver checks passed');
