import assert from 'node:assert/strict';
import overload from '@jyostudio/overload';
import JSONSchema from '@jyostudio/overload/json-schema';

/**
 * 调用 JSONSchema 的快速匹配方法。
 * @param schema - 待检查的 JSONSchema 实例。
 * @param value - 待校验的实参。
 */
const matches = (schema, value) => Boolean(schema['##INNER_TYPE_FN##'](value));

/**
 * 调用 JSONSchema 的完整错误说明方法。
 * @param schema - 待检查的 JSONSchema 实例。
 * @param value - 待校验的实参。
 */
const failure = (schema, value) => schema['##INNER_THROW_FN##'](value);

// 相同 $id 的深拷贝实例必须分别编译成功，各自独立校验。
const base = {
  $id: 'https://example.test/overload/shared-copy',
  type: 'object',
  properties: { value: { type: 'integer', minimum: 0 } },
  required: ['value'],
  additionalProperties: false,
};
const copyOne = new JSONSchema(structuredClone(base));
const copyTwo = new JSONSchema(structuredClone(base));
assert.equal(matches(copyOne, { value: 1 }), true);
assert.equal(matches(copyTwo, { value: 2 }), true);
assert.equal(matches(copyOne, { value: -1 }), false);
assert.equal(matches(copyTwo, { value: 1.5 }), false);
assert.equal(failure(copyOne, { value: 1 }), '');
assert.match(failure(copyTwo, { value: -1 }), /应当/);

// 相同 $id 但不同 $defs 的 $ref 不得相互串扰（旧全局 Ajv 会在此处报重复 $id）。
const numbers = new JSONSchema({
  $id: 'https://example.test/overload/ref',
  $defs: { item: { type: 'number', minimum: 10 } },
  $ref: '#/$defs/item',
});
const strings = new JSONSchema({
  $id: 'https://example.test/overload/ref',
  $defs: { item: { type: 'string', minLength: 2 } },
  $ref: '#/$defs/item',
});
assert.equal(matches(numbers, 12), true);
assert.equal(matches(numbers, 5), false);
assert.equal(matches(numbers, 'abc'), false);
assert.equal(matches(strings, 'abc'), true);
assert.equal(matches(strings, 'a'), false);
assert.equal(matches(strings, 12), false);
assert.match(failure(numbers, 'abc'), /应当是 number 类型/);
assert.match(failure(strings, 12), /应当是 string 类型/);

// JSONSchema 作为 overload 签名参数正常使用。
const classify = overload()
  .add([numbers], () => 'number')
  .add([strings], () => 'string')
  .any(() => 'none');
assert.equal(classify(12), 'number');
assert.equal(classify('abc'), 'string');
assert.equal(classify(5), 'none');
assert.equal(classify('a'), 'none');
assert.equal(classify(true), 'none');

const onlyNumbers = overload().add([numbers], () => 'number');
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => onlyNumbers('abc'),
  (error) =>
    error instanceof Error &&
    error.message.includes('附加信息') &&
    error.message.includes('JSON Schema 校验错误') &&
    error.message.includes('应当是 number 类型'),
);

// 同 $id 的两个深拷贝实例经 overload 分派时互不串扰。
const leftSchema = structuredClone(base);
leftSchema.properties = { left: { type: 'number' } };
leftSchema.required = ['left'];
const rightSchema = structuredClone(base);
rightSchema.properties = { right: { type: 'string' } };
rightSchema.required = ['right'];
const left = new JSONSchema(leftSchema);
const right = new JSONSchema(rightSchema);
const route = overload()
  .add([left], () => 'left')
  .add([right], () => 'right')
  .any(() => 'none');
assert.equal(route({ left: 1 }), 'left');
assert.equal(route({ right: 'x' }), 'right');
assert.equal(route({ left: 'x' }), 'none');
assert.equal(route({ right: 1 }), 'none');
assert.equal(route({ left: 1, right: 'x' }), 'none');
assert.equal(matches(left, { left: 1 }), true);
assert.equal(matches(left, { right: 'x' }), false);
assert.equal(matches(right, { right: 'x' }), true);
assert.equal(matches(right, { left: 1 }), false);

// 构造参数与坏 schema 报错，坏 schema 不污染后续实例。
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema(), /只能传入一个规则对象/);
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema({}, {}),
  /只能传入一个规则对象/,
);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema(null), /必须是非空对象/);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema([]), /必须是非空对象/);
assert.throws(/** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema('x'), /必须是非空对象/);
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema({ type: 'not-a-type' }),
  (error) =>
    error instanceof TypeError &&
    error.message.includes('无法编译 JSON Schema 规则') &&
    error.cause instanceof Error,
);
assert.throws(
  /** 触发待验证的异常，不在回调内捕获错误。 */ () => new JSONSchema({ $ref: '#/definitions/missing' }),
  (error) => error instanceof TypeError && /无法编译 JSON Schema 规则/.test(error.message),
);
const afterBad = new JSONSchema(structuredClone(base));
assert.equal(matches(afterBad, { value: 4 }), true);
console.log('JSONSchema isolation, diagnostics and overload integration passed');
