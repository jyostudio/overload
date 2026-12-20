/**
 * 管理精确形状缓存和固定参数分派模板。
 */
import type { Signature } from "./parameters.js";
/**
 * 在指定接收者上执行分支。
 * @param this - 调用方提供的接收者，原样传递给实现函数。
 * @param args - 传给实现或兜底函数的实参。
 */
export type Handler = (this: any, ...args: any[]) => any;
/**
 * 执行完整重载决议。
 * @param self - 调用重载时的接收者。
 * @param args - 按照调用顺序传入的实际参数。
 */
export type Resolve = (self: unknown, args: IArguments) => unknown;
/**
 * 按实参数量选择固定调用形式，保留原始接收者。
 * @param fn - 已选中的实现或兜底函数。
 * @param self - 调用重载时的接收者。
 * @param args - 按照调用顺序传入的实际参数。
 * @returns 目标函数的返回值。
 */
export declare function invoke(fn: Handler, self: unknown, args: IArguments): unknown;
/** 每个重载实例独享的分派缓存。签名改变时清空，销毁后不再复用。 */
export declare class DispatchCache {
    /** 最近命中的参数形状及处理函数。 */
    private first?;
    /** 其余可复用形状，最多保留三项。 */
    private readonly others;
    /** 原始值参数的二级缓存，最多保留八个键。 */
    private readonly fallback;
    /** 需要监测类型钩子变化的构造器列表。 */
    private readonly watched;
    /** 注册时记录的原型，与构造器按索引对应。 */
    private readonly prototypes;
    /** 当前实例是否仍能安全使用形状缓存。 */
    private enabled;
    /** 销毁时清空专用模板捕获的函数和原型引用。 */
    private release?;
    /** 清除全部缓存和原型引用，并通知分派模板释放闭包持有的实现。 */
    dispose(): void;
    /**
     * 递归登记需要监测的构造器，避免重复保存同一原型。
     * @param type - 可能包含自定义构造器的类型描述符。
     */
    private watch;
    /**
     * 登记新增签名的构造器并使已有缓存失效。
     * @param sig - 新增的签名；注册后丢弃旧命中记录。
     */
    register(sig: Signature): void;
    /**
     * 检查注册后的类型钩子、原型或集合标记是否发生变化。
     * @returns 仍可按实参形状复用决议时为 true。
     */
    stable(): boolean;
    /**
     * 先查最近命中的参数形状，再查其他形状和原始值缓存。
     * @param args - 按照调用顺序传入的实际参数。
     * @returns 可直接调用的处理函数；未命中时返回 undefined。
     */
    lookup(args: IArguments): Handler | undefined;
    /**
     * 将新条目置于首位，保留上一次命中的条目。
     * @param entry - 记录参数形状和目标实现的缓存条目。
     */
    private insert;
    /**
     * 记录已决议的调用。复杂对象只缓存精确形状，不使用宽泛的原始值键。
     * @param args - 按照调用顺序传入的实际参数。
     * @param fn - 下次相同参数形状可直接调用的实现。
     */
    remember(args: IArguments, fn: Handler): void;
    /**
     * 为固定签名预填缓存，能确定分派方式时选择预制模板。
     * @param signatures - 按注册顺序排列的规范化签名。
     * @param fns - 与签名按索引一一对应的实现函数。
     * @param slow - 快速检查未命中时执行完整决议的函数。
     * @returns 专用入口；不适合特化时返回 undefined。
     */
    specialize(signatures: Signature[], fns: Handler[], slow: Resolve): Handler | undefined;
    /**
     * 构造零至四个参数的单签名入口，未通过快速检查时回退到完整决议。
     * @param entry - 记录参数形状和目标实现的缓存条目。
     * @param signature - 与缓存条目对应的规范化签名。
     * @param slow - 快速检查未命中时执行完整决议的函数。
     * @returns 与签名匹配的专用函数，或 undefined。
     */
    private template;
}
