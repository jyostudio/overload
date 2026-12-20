/**
 * 管理签名注册、候选选择、实例生命周期和可撤销的构建期绑定。
 */
import type { OverloadFactory } from "../types/overload.js";
/** 创建可按参数数量与类型分派的重载函数。可以直接传入首个签名，也可以从空构建器开始。 */
declare const overload: OverloadFactory;
export default overload;
