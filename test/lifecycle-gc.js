import assert from 'node:assert/strict';
import overload from '@jyostudio/overload';
import JSONSchema from '@jyostudio/overload/json-schema';
assert.ok(global.gc, '请使用 node --expose-gc 启用垃圾回收');
const retained = [];
const retainedReaders = [];

/**
 * 建立共享实现的原实例和克隆，销毁后只用弱引用跟踪待回收对象。
 * @param multi - 是否增加第二个签名。
 */
function setup(multi) {
  const payload = {
    /** 用于检测闭包是否释放的缓冲区。 */
    data: new Uint8Array(256 * 1024),
  };
  class Vec {
    /** 示例对象的横坐标或测试值。 */
    x = 1;
  }

  /**
   * 检查重载释放后的引用状态（kernel）。
   * @param a - 左侧操作数。
   * @param b - 右侧操作数。
   */
  const kernel = (a, b) => payload.data[0] + a.x + b.x;
  const owner = overload([Vec, Vec], kernel);
  if (multi) owner.add([Number], /** 处理签名 [Number] 的测试调用。 @param x - 待检查的输入值。 */ (x) => x + 1);
  const next = owner.clone().compile();
  const fn = owner.compile(
    '@jyostudio/overload:aot:1',
    /** 检查重载释放后的引用状态。 @param current - 当前已编译的重载函数。 @param read - 按分支编号和实参取得可用实现的读取器。 @param fast - 可撤销的基本类型实现表，销毁时清空。 */ (
      current,
      read,
      fast,
    ) => {
      retainedReaders.push(read, fast);
    },
  );
  assert.equal(fn(new Vec(), new Vec()), 2);
  owner.destroy();
  assert.equal(next(new Vec(), new Vec()), 2);
  next.destroy();
  retained.push(owner, fn, next);
  return [new WeakRef(payload), new WeakRef(kernel), new WeakRef(Vec)];
}
const refs = Array.from(
  {
    /** 用于生成样本的元素数量。 */
    length: 32,
  },
  /** 检查重载释放后的引用状态。 @param _ - 未使用的元素值。 @param i - 当前索引。 */ (_, i) => setup(i % 2),
).flat();
let remaining = refs.length;
for (let i = 0; i < 20 && remaining; i++) {
  await new Promise(
    /** 检查重载释放后的引用状态。 @param resolve - 用于结束本次异步等待的回调。 */ (resolve) =>
      setImmediate(resolve),
  );
  global.gc();
  remaining = refs.filter(
    /** 检查重载释放后的引用状态。 @param r - 当前结果记录。 */ (r) => r.deref() !== undefined,
  ).length;
}
console.log(
  'Retained destroyed entry points:',
  retained.length,
  'released weak targets:',
  refs.length - remaining,
  '/',
  refs.length,
);
assert.equal(remaining, 0);
for (const f of retained) assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => f(), /已销毁/);

for (const item of retainedReaders) if (Array.isArray(item)) assert.equal(item.length, 0);
const primitive = overload([Number], /** 处理签名 [Number] 的测试调用。 @param n - 数字实参。 */ (n) => n + 1);
let table;
primitive.compile(
  '@jyostudio/overload:aot:1',
  /** 检查重载释放后的引用状态。 @param fn - 要执行的函数。 @param read - 按分支编号和实参取得可用实现的读取器。 @param fast - 可撤销的基本类型实现表，销毁时清空。 */ (
    fn,
    read,
    fast,
  ) => {
    table = fast;
  },
);
assert.equal(table[0](2), 3);
primitive.destroy();
assert.equal(table.length, 0);

// JSONSchema 每个实例使用独立的 Ajv 上下文；销毁重载并释放实例后，规则与校验器可被回收。
/**
 * 创建并销毁一个使用 JSONSchema 的重载实例，返回其弱引用。
 * @param i - 用于生成唯一 $id 的序号。
 */
function schemaFixture(i) {
  const input = {
    /** 规则标识。 */
    $id: `https://example.test/overload/gc/${i}`,
    /** 校验对象类型。 */
    type: 'object',
    /** 字段校验规则。 */
    properties: { value: { type: 'integer', minimum: 0 } },
    /** 必填字段。 */
    required: ['value'],
  };
  const schema = new JSONSchema(input);
  const fn = overload([schema], /** 处理签名 [schema] 的测试调用。 */ () => 'ok').compile();
  assert.equal(fn({ value: i }), 'ok');
  fn.destroy();
  return [new WeakRef(schema), new WeakRef(input)];
}
const schemaRefs = [];
for (let i = 0; i < 16; i++) schemaRefs.push(...schemaFixture(i));
let schemasRemaining = schemaRefs.length;
for (let i = 0; i < 30 && schemasRemaining; i++) {
  await new Promise(
    /** 让出一轮事件循环以触发垃圾回收。 @param resolve - 恢复执行的回调。 */ (resolve) => setImmediate(resolve),
  );
  global.gc();
  schemasRemaining = schemaRefs.filter(
    /** 检查 JSONSchema 实例或输入规则是否仍被保留。 @param ref - 弱引用。 */ (ref) => ref.deref() !== undefined,
  ).length;
}
assert.equal(schemasRemaining, 0, `JSONSchema 实例及其输入规则应被回收，剩余 ${schemasRemaining}`);
console.log('JSONSchema per-instance Ajv context garbage collection passed');
