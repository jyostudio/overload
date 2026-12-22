import def, { named, renamed, Box, ReBox } from './aot-exports.js';
import plusOne from './aot-default-alias.js';
import widget, { helper } from './aot-default-class.js';
import barrelDefault, {
  named as viaBarrel,
  renamed as renamedViaBarrel,
  Box as BarrelBox,
  ReBox as BarrelBox2,
  helper as helperViaBarrel,
  widgetClass,
} from './aot-barrel.js';

export const namedCall = () => named(1);
export const renamedCall = () => renamed('x');
export const defaultCall = () => def(true);
export const boxCall = () => Box.score(3);
export const reBoxCall = () => ReBox.label('a');
export const aliasDefaultCall = () => plusOne(4);
export const widgetCall = () => widget.make(new widget(2));
export const helperCall = () => helper('abcd');
export const barrelWidgetCall = () => widgetClass.make(new widgetClass(3));
export const barrelCalls = () => [
  viaBarrel(2),
  renamedViaBarrel('y'),
  BarrelBox.score(4),
  BarrelBox2.label('z'),
  barrelDefault(false),
  helperViaBarrel('abc'),
];
export const exposed = {
  named,
  renamed,
  def,
  Box,
  ReBox,
  plusOne,
  widget,
  helper,
  barrelDefault,
  widgetClass,
};
