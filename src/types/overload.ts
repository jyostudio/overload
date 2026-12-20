/**
 * 推导调用方允许的参数、实现接收的实参及最佳候选的返回值。
 */

/**
 * 将一个描述符映射为实现函数接收的参数类型，联合描述符映射为成员的联合。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type MapRuntimeType<T> = T extends NumberConstructor
  ? number
  : T extends StringConstructor
    ? string
    : T extends BooleanConstructor
      ? boolean
      : T extends SymbolConstructor
        ? symbol
        : T extends BigIntConstructor
          ? bigint
          : T extends ArrayConstructor
            ? any[]
            : T extends FunctionConstructor
              ? Function
              : T extends ObjectConstructor
                ? {} | null
                : T extends "number"
                  ? number
                  : T extends "string"
                    ? string
                    : T extends "boolean"
                      ? boolean
                      : T extends "symbol"
                        ? symbol
                        : T extends "bigint"
                          ? bigint
                          : T extends "function"
                            ? Function
                            : T extends "object"
                              ? object | null
                              : T extends "undefined"
                                ? undefined
                                : T extends null
                                  ? null
                                  : T extends undefined
                                    ? undefined
                                    : T extends "*"
                                      ? {} | undefined
                                      : T extends readonly (infer U)[]
                                        ? MapRuntimeType<U>
                                        : T extends {
                                              /** 从剩余参数声明中推断的元素类型。 */
                                              readonly params: infer E;
                                            }
                                          ? MapRuntimeType<E>[]
                                          : T extends {
                                                /** 该位置的类型描述符。 */
                                                readonly type: infer U;
                                                /** 仅匹配标记为可省略的形参。 */
                                                readonly optional: true;
                                              }
                                            ? MapRuntimeType<U> | undefined
                                            : T extends /** 从具体构造器推断实例类型。 @param args - 具体类的构造参数。 */ new (
                                                  ...args: any[]
                                                ) => infer R
                                              ? R
                                              : T extends /** 从抽象构造器推断实例类型。 @param args - 抽象类的构造参数。 */ abstract new (
                                                    ...args: any[]
                                                  ) => infer R
                                                ? R
                                                : T extends object
                                                  ? any
                                                  : T;

/**
 * 将参数列表映射为实现参数元组。剩余参数会展开，省略可选参数时可能收到 undefined。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type MapArgs<T extends readonly unknown[]> = T extends readonly [infer Head, ...infer Tail]
  ? Head extends "..."
    ? any[]
    : Head extends {
          /** 从剩余参数声明中推断的元素类型。 */
          readonly params: infer E;
        }
      ? [...MapRuntimeType<E>[], ...MapArgs<Tail>]
      : [MapRuntimeType<Head>, ...MapArgs<Tail>]
  : [];

/**
 * 将累积的调用签名合并为可调用的交叉类型。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type TupleToIntersection<T extends any[]> = T extends [infer Head, ...infer Tail]
  ? Head & TupleToIntersection<Tail>
  : unknown;

// 调用方可以传盒装值和空引用；基本类型匹配后，实际实现收到拆箱后的值。

/**
 * 调用方允许传入的类型。基本类型可传盒装值，引用类型可传 null。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type Input<T> = T extends readonly (infer V)[]
  ? Input<V>
  : T extends NumberConstructor | "number"
    ? Number
    : T extends BooleanConstructor | "boolean"
      ? Boolean
      : T extends BigIntConstructor | "bigint"
        ? BigInt
        : T extends SymbolConstructor | "symbol"
          ? Symbol
          : T extends StringConstructor | "string"
            ? String | null
            : T extends
                  | "function"
                  | /** 识别可接收空引用的构造器。 @param args - 目标类的构造参数。 */ (abstract new (
                      ...args: any[]
                    ) => any)
              ? MapRuntimeType<T> | null
              : MapRuntimeType<T>;

/**
 * 调用方可使用的参数列表，包含省略可选参数、展开传值和传数组三种情况。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type CallArgs<T extends readonly unknown[]> = T extends readonly [infer H, ...infer Rest]
  ? H extends "..."
    ? unknown[]
    : H extends {
          /** 从剩余参数声明中推断的元素类型。 */
          readonly params: infer E;
        }
      ? Input<E>[] | [readonly Input<E>[]]
      : H extends {
            /** 仅匹配标记为可省略的形参。 */
            readonly optional: true;
            /** 该位置的类型描述符。 */
            readonly type: infer V;
          }
        ? [] | [Input<V>, ...CallArgs<Rest>]
        : [Input<H>, ...CallArgs<Rest>]
  : [];

/**
 * 提取默认值与形参类型不相容的可选参数声明。
 * @typeParam P - 待检查默认值的形参声明。
 */
type InvalidDefault<P> = P extends {
  /** 该位置的类型描述符。 */
  readonly type: infer V;
  /** 仅匹配标记为可省略的形参。 */
  readonly optional: true;
  /** 用于静态检查的显式默认值。 */
  readonly default: infer D;
}
  ? [D] extends [Input<V>]
    ? never
    : P
  : never;

/**
 * 将不合法的默认值映射为不可满足的参数约束，使注册处产生类型错误。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type Validate<T extends readonly unknown[]> = [InvalidDefault<T[number]>] extends [never]
  ? []
  : [invalidDefault: never];

// 从适用签名的并集中选择更具体的返回类型，无法区分时保留联合类型。

/**
 * 合并所有已登记签名可接收的实参元组。
 * @typeParam E - 参与类型推导的签名条目集合。
 */
type Allowed<E> = E extends [infer T extends readonly unknown[], unknown] ? CallArgs<T> : never;

/**
 * 按当前实参元组筛选可用的签名及其返回值。
 * @typeParam E - 参与类型推导的签名条目集合。
 * @typeParam A - 本次调用实际提供的参数元组。
 */
type Applicable<E, A> = E extends [infer T extends readonly unknown[], unknown]
  ? A extends CallArgs<T>
    ? E
    : never
  : never;

/**
 * 计算用于比较签名具体程度的元组，通配符按最宽类型处理。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type Specific<T> = T extends readonly [infer H, ...infer R]
  ? H extends "..."
    ? unknown[]
    : H extends {
          /** 从剩余参数声明中推断的元素类型。 */
          readonly params: infer V;
        }
      ? MapRuntimeType<V>[]
      : H extends {
            /** 仅匹配标记为可省略的形参。 */
            readonly optional: true;
            /** 该位置的类型描述符。 */
            readonly type: infer V;
          }
        ? [] | [MapRuntimeType<V>, ...Specific<R>]
        : [
            H extends "*" ? unknown : H extends ObjectConstructor ? {} | null : MapRuntimeType<H>,
            ...Specific<R>,
          ]
  : [];

/**
 * 判断是否存在比该签名更具体且反向不成立的候选。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 * @typeParam All - 用于比较具体程度的全部适用候选。
 */
type Outranked<T, All> = All extends [infer K, unknown]
  ? [Specific<K>] extends [Specific<T>]
    ? [Specific<T>] extends [Specific<K>]
      ? never
      : true
    : never
  : never;

/**
 * 保留未被其他候选压过的返回值，无法区分时使用联合类型。
 * @typeParam E - 参与类型推导的签名条目集合。
 * @typeParam All - 用于比较具体程度的全部适用候选。
 */
type Winners<E, All = E> = E extends [infer T, infer R]
  ? [Outranked<T, All>] extends [never]
    ? R
    : never
  : never;

/**
 * 从匹配的条目中取最佳返回值，没有匹配项时使用兜底类型。
 * @typeParam E - 参与类型推导的签名条目集合。
 * @typeParam A - 本次调用实际提供的参数元组。
 * @typeParam F - 兜底函数的返回类型；未配置时为 never。
 */
type Resolve<E, A, F> = A extends unknown
  ? [Applicable<E, A>] extends [never]
    ? F
    : Winners<Applicable<E, A>>
  : never;

/**
 * 根据实际传入的参数推断重载返回值，而不是按注册顺序选择签名。
 * @typeParam S - 已有的重载签名列表。
 * @typeParam E - 参与类型推导的签名条目集合。
 * @typeParam F - 兜底函数的返回类型；未配置时为 never。
 */
type Calls<S extends any[], E, F> = [E] extends [never]
  ? TupleToIntersection<S>
  : /** 按调用参数选择最佳签名。 @typeParam A - 本次调用实际提供的参数元组。 @param args - 按照调用顺序传入的实际参数。 @returns 匹配分支的返回值；无法静态区分时保留联合类型。 */ <
      const A extends [F] extends [never] ? Allowed<E> : unknown[],
    >(
      ...args: A
    ) => Resolve<E, A, F>;

/**
 * 以展开后的参数直接调用注册实现。
 * @param args - 已匹配并按需展开的实现参数。
 * @returns 实现函数的返回值。
 */
type Raw<T extends readonly unknown[], R> = (...args: MapArgs<T>) => R;

/**
 * 按描述符元组的双向兼容性精确查询返回类型。
 * @typeParam Entries - 描述符元组和对应返回类型组成的联合。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type ExactReturn<Entries, T extends readonly unknown[]> = Entries extends [infer Key, infer R]
  ? Key extends readonly unknown[]
    ? [...Key] extends [...T]
      ? [...T] extends [...Key]
        ? R
        : never
      : never
    : never
  : never;

/**
 * 优先查找精确声明，没有精确项时按实现参数类型查找。
 * @typeParam Entries - 描述符元组和对应返回类型组成的联合。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type Lookup<Entries, T extends readonly unknown[]> = [ExactReturn<Entries, T>] extends [never]
  ? CompatibleReturn<Entries, T>
  : ExactReturn<Entries, T>;

/**
 * 查找映射后参数元组相同的实现返回类型。
 * @typeParam Entries - 描述符元组和对应返回类型组成的联合。
 * @typeParam T - 用于当前声明的类型描述符或形参元组。
 */
type CompatibleReturn<Entries, T extends readonly unknown[]> = Entries extends [infer Key, infer R]
  ? Key extends readonly unknown[]
    ? MapArgs<Key> extends MapArgs<T>
      ? MapArgs<T> extends MapArgs<Key>
        ? R
        : never
      : never
    : never
  : never;

/**
 * 已锁定签名的可调用重载。可查询实现、克隆或销毁，但不能直接追加签名。
 * @typeParam Sigs - 按注册过程累积的可调用签名列表。
 * @typeParam Entries - 描述符元组和对应返回类型组成的联合。
 * @typeParam F - 兜底函数的返回类型；未配置时为 never。
 */
export type CompiledOverload<Sigs extends any[], Entries = never, F = never> = Calls<Sigs, Entries, F> & {
  /**
   * 按声明的描述符逐项查找原始实现，不执行重载决议、类型转换或默认值补齐。
   * @typeParam T - 用于当前声明的类型描述符或形参元组。
   * @param types - 逐个传入注册时的描述符。例如 get(Number, String) 查找双参数实现。
   * @returns 未绑定接收者的原始函数，适合在循环外获取。
   * @throws 未注册该签名时抛出 RangeError；实例已销毁时抛出 TypeError。
   */
  get<const T extends readonly unknown[]>(...types: T): Raw<T, Lookup<Entries, T>>;
  /**
   * 锁定当前签名和兜底函数，选择适合该签名集合的运行时分派模板。
   * @returns 已编译的可调用函数。重复调用返回同一个入口。
   * @throws 实例已销毁时抛出 TypeError。
   */
  compile(): CompiledOverload<Sigs, Entries, F>;
  /**
   * 复制签名与兜底函数，保留实现引用，但不共享缓存、锁定状态或生命周期。
   * @returns 可以继续注册签名的新构建器。
   * @throws 实例已销毁时抛出 TypeError。
   */
  clone(): OverloadBuilder<Sigs, Entries, F>;
  /** 释放当前实例持有的注册表、缓存和分派引用。原构建器与编译入口一起失效，副本不受影响。可重复调用。 */
  destroy(): void;
};

/**
 * 可继续注册和编译的重载函数。链式调用会累积各签名的参数及返回类型。
 * @typeParam Sigs - 按注册过程累积的可调用签名列表。
 * @typeParam Entries - 描述符元组和对应返回类型组成的联合。
 * @typeParam F - 兜底函数的返回类型；未配置时为 never。
 */
export type OverloadBuilder<Sigs extends any[] = [], Entries = never, F = never> = CompiledOverload<
  Sigs,
  Entries,
  F
> & {
  /**
   * 注册一个重载签名。签名由形参描述符决定，与实现函数的返回类型无关。
   * @typeParam T - 用于当前声明的类型描述符或形参元组。
   * @typeParam R - 匹配成功后实现函数的返回类型。
   * @param types - 按形参顺序排列的类型描述符；空数组表示无参签名。
   * @param fn - 签名胜出时调用的实现函数。
   * @param check - 仅供 TypeScript 校验显式默认值，调用时无需传入。
   * @returns 同一个构建器，可继续链式注册。
   * @throws 签名无效、重复，或实例已编译、已销毁时抛出错误。
   * @example
   * ```ts
   * const double = overload().add([Number], n => n * 2);
   * double(3); // 返回 6
   * ```
   */
  add<const T extends readonly any[], R>(
    types: readonly [...T],
    fn: Raw<T, R>,
    ...check: Validate<NoInfer<T>>
  ): OverloadBuilder<
    [
      /** 调用已登记的重载分支。 @param args - 按照调用顺序传入的实际参数。 */ (...args: CallArgs<T>) => R,
      ...Sigs,
    ],
    Entries | [T, R],
    F
  >;
  /**
   * 设置兜底函数。仅在没有适用签名时调用，不处理歧义。
   * @typeParam R - 匹配成功后实现函数的返回类型。
   * @param fn - 接收原始实参的兜底函数；每个重载实例只能设置一次。
   * @returns 包含兜底签名的当前构建器。
   * @throws 重复设置、传入非函数或实例不可修改时抛出错误。
   */
  any<R>(
    fn: /** 处理未命中任何签名的实参。 @param args - 未命中任何签名时的原始参数。 */ (...args: any[]) => R,
  ): OverloadBuilder<
    [
      ...Sigs,
      /** 保留兜底分支的返回类型。 @param args - 未命中任何签名时的原始参数。 */ (...args: any[]) => R,
    ],
    Entries,
    R
  >;
};

/** 创建重载函数。既可以从空构建器开始，也可以直接注册第一个签名。 */
export interface OverloadFactory {
  /**
   * 创建尚未注册任何签名的重载函数。
   * @returns 可通过 add 注册首个签名的构建器。
   */
  (): OverloadBuilder<[]>;

  /**
   * 创建重载函数并注册第一个实现。
   * @typeParam T - 用于当前声明的类型描述符或形参元组。
   * @typeParam R - 匹配成功后实现函数的返回类型。
   * @param defaultTypes - 首个签名的形参描述符数组。
   * @param defaultFn - 首个签名对应的实现函数。
   * @param check - 仅供 TypeScript 校验显式默认值，调用时无需传入。
   * @returns 已包含首个签名的构建器。
   * @throws 参数描述符无效或实现不是函数时抛出错误。
   */
  <const T extends readonly any[], R>(
    defaultTypes: readonly [...T],
    defaultFn: Raw<T, R>,
    ...check: Validate<NoInfer<T>>
  ): OverloadBuilder<
    [/** 调用首个声明对应的分支。 @param args - 按照调用顺序传入的实际参数。 */ (...args: CallArgs<T>) => R],
    [T, R]
  >;
}
