import * as lib from './aot-exports.js';
import defaultExpr from './aot-default-expr.js';

export const namespaceCall = () => lib.named(1);
export const namespaceHelperCall = () => lib.ReBox.label('a');
export const defaultExprCall = () => defaultExpr(2);
