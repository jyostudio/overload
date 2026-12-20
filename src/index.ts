/**
 * 对外提供重载工厂、形参描述符和转换标记，不加载构建期插件。
 */

import overload from "./overload/factory.js";

export { ANY_STR, REST_STR, TYPE_CONVERT_STR } from "./constants.js";
export type {
  ConstructorLike,
  MatcherDescriptor,
  OptionalDescriptor,
  ParamSpec,
  RestDescriptor,
  TypeDescriptor,
  TypeofName,
} from "./types/descriptors.js";
export type { CompiledOverload, OverloadBuilder } from "./types/overload.js";

export default overload;

export { NO_CONVERSION } from "./overload/conversion.js";
