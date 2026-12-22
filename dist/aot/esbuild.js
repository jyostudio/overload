// src/aot/esbuild.ts
import { readFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";

// src/constants.ts
var AOT_LINK = "@jyostudio/overload:aot:1";

// src/aot/transform.ts
import ts from "typescript";

// node_modules/@jridgewell/sourcemap-codec/dist/sourcemap-codec.mjs
var comma = ",".charCodeAt(0);
var semicolon = ";".charCodeAt(0);
var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var intToChar = new Uint8Array(64);
var charToInt = new Uint8Array(128);
for (let i = 0; i < chars.length; i++) {
  const c = chars.charCodeAt(i);
  intToChar[i] = c;
  charToInt[c] = i;
}
function encodeInteger(builder, num) {
  do {
    let clamped = num & 31;
    num >>>= 5;
    if (num > 0) clamped |= 32;
    builder.write(intToChar[clamped]);
  } while (num > 0);
}
function encodeSign(num) {
  return num < 0 ? -num << 1 | 1 : num << 1;
}
var bufLength = 1024 * 16;
var td = typeof TextDecoder !== "undefined" ? /* @__PURE__ */ new TextDecoder() : typeof Buffer !== "undefined" ? {
  decode(buf) {
    const out = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
    return out.toString();
  }
} : {
  decode(buf) {
    let out = "";
    for (let i = 0; i < buf.length; i++) {
      out += String.fromCharCode(buf[i]);
    }
    return out;
  }
};
var StringWriter = class {
  constructor() {
    this.pos = 0;
    this.out = "";
    this.buffer = new Uint8Array(bufLength);
  }
  write(v) {
    const { buffer } = this;
    buffer[this.pos++] = v;
    if (this.pos === bufLength) {
      this.out += td.decode(buffer);
      this.pos = 0;
    }
  }
  flush() {
    const { buffer, out, pos } = this;
    return pos > 0 ? out + td.decode(buffer.subarray(0, pos)) : out;
  }
};
function encode(decoded) {
  const writer = new StringWriter();
  let sourcesIndex = 0;
  let sourceLine = 0;
  let sourceColumn = 0;
  let namesIndex = 0;
  for (let i = 0; i < decoded.length; i++) {
    const line = decoded[i];
    if (i > 0) writer.write(semicolon);
    if (line.length === 0) continue;
    let genColumn = 0;
    for (let j = 0; j < line.length; j++) {
      const segment = line[j];
      if (j > 0) writer.write(comma);
      encodeInteger(writer, encodeSign(segment[0] - genColumn));
      genColumn = segment[0];
      if (segment.length === 1) continue;
      encodeInteger(writer, encodeSign(segment[1] - sourcesIndex));
      encodeInteger(writer, encodeSign(segment[2] - sourceLine));
      encodeInteger(writer, encodeSign(segment[3] - sourceColumn));
      sourcesIndex = segment[1];
      sourceLine = segment[2];
      sourceColumn = segment[3];
      if (segment.length === 4) continue;
      encodeInteger(writer, encodeSign(segment[4] - namesIndex));
      namesIndex = segment[4];
    }
  }
  return writer.flush();
}

// node_modules/magic-string/dist/magic-string.es.mjs
var BitSet = class _BitSet {
  constructor(arg) {
    this.bits = arg instanceof _BitSet ? arg.bits.slice() : [];
  }
  add(n2) {
    this.bits[n2 >> 5] |= 1 << (n2 & 31);
  }
  has(n2) {
    return !!(this.bits[n2 >> 5] & 1 << (n2 & 31));
  }
};
var Chunk = class _Chunk {
  constructor(start, end, content) {
    this.start = start;
    this.end = end;
    this.original = content;
    this.intro = "";
    this.outro = "";
    this.content = content;
    this.storeName = false;
    this.edited = false;
    {
      this.previous = null;
      this.next = null;
    }
  }
  appendLeft(content) {
    this.outro += content;
  }
  appendRight(content) {
    this.intro = this.intro + content;
  }
  clone() {
    const chunk = new _Chunk(this.start, this.end, this.original);
    chunk.intro = this.intro;
    chunk.outro = this.outro;
    chunk.content = this.content;
    chunk.storeName = this.storeName;
    chunk.edited = this.edited;
    return chunk;
  }
  contains(index) {
    return this.start < index && index < this.end;
  }
  eachNext(fn) {
    let chunk = this;
    while (chunk) {
      fn(chunk);
      chunk = chunk.next;
    }
  }
  eachPrevious(fn) {
    let chunk = this;
    while (chunk) {
      fn(chunk);
      chunk = chunk.previous;
    }
  }
  edit(content, storeName, contentOnly) {
    this.content = content;
    if (!contentOnly) {
      this.intro = "";
      this.outro = "";
    }
    this.storeName = storeName;
    this.edited = true;
    return this;
  }
  prependLeft(content) {
    this.outro = content + this.outro;
  }
  prependRight(content) {
    this.intro = content + this.intro;
  }
  reset() {
    this.intro = "";
    this.outro = "";
    if (this.edited) {
      this.content = this.original;
      this.storeName = false;
      this.edited = false;
    }
  }
  split(index) {
    const sliceIndex = index - this.start;
    const originalBefore = this.original.slice(0, sliceIndex);
    const originalAfter = this.original.slice(sliceIndex);
    this.original = originalBefore;
    const newChunk = new _Chunk(index, this.end, originalAfter);
    newChunk.outro = this.outro;
    this.outro = "";
    this.end = index;
    if (this.edited) {
      newChunk.edit("", false);
      this.content = "";
    } else {
      this.content = originalBefore;
    }
    newChunk.next = this.next;
    if (newChunk.next) newChunk.next.previous = newChunk;
    newChunk.previous = this;
    this.next = newChunk;
    return newChunk;
  }
  toString() {
    return this.intro + this.content + this.outro;
  }
  trimEnd(rx) {
    this.outro = this.outro.replace(rx, "");
    if (this.outro.length) return true;
    const trimmed = this.content.replace(rx, "");
    if (trimmed.length) {
      if (trimmed !== this.content) {
        this.split(this.start + trimmed.length).edit("", void 0, true);
        if (this.edited) {
          this.edit(trimmed, this.storeName, true);
        }
      }
      return true;
    } else {
      this.edit("", void 0, true);
      this.intro = this.intro.replace(rx, "");
      if (this.intro.length) return true;
    }
  }
  trimStart(rx) {
    this.intro = this.intro.replace(rx, "");
    if (this.intro.length) return true;
    const trimmed = this.content.replace(rx, "");
    if (trimmed.length) {
      if (trimmed !== this.content) {
        const newChunk = this.split(this.end - trimmed.length);
        if (this.edited) {
          newChunk.edit(trimmed, this.storeName, true);
        }
        this.edit("", void 0, true);
      }
      return true;
    } else {
      this.edit("", void 0, true);
      this.outro = this.outro.replace(rx, "");
      if (this.outro.length) return true;
    }
  }
};
function getBtoa() {
  if (typeof globalThis !== "undefined" && typeof globalThis.btoa === "function") {
    return (str) => globalThis.btoa(unescape(encodeURIComponent(str)));
  } else if (typeof Buffer === "function") {
    return (str) => Buffer.from(str, "utf-8").toString("base64");
  } else {
    return () => {
      throw new Error("Unsupported environment: `window.btoa` or `Buffer` should be supported.");
    };
  }
}
var btoa = /* @__PURE__ */ getBtoa();
var SourceMap = class {
  constructor(properties) {
    this.version = 3;
    this.file = properties.file;
    this.sources = properties.sources;
    this.sourcesContent = properties.sourcesContent;
    this.names = properties.names;
    this.mappings = encode(properties.mappings);
    if (typeof properties.x_google_ignoreList !== "undefined") {
      this.x_google_ignoreList = properties.x_google_ignoreList;
    }
    if (typeof properties.debugId !== "undefined") {
      this.debugId = properties.debugId;
    }
  }
  toString() {
    return JSON.stringify(this);
  }
  toUrl() {
    return "data:application/json;charset=utf-8;base64," + btoa(this.toString());
  }
};
function guessIndent(code) {
  const lines = code.split("\n");
  const tabbed = lines.filter((line) => /^\t+/.test(line));
  const spaced = lines.filter((line) => /^ {2,}/.test(line));
  if (tabbed.length === 0 && spaced.length === 0) {
    return null;
  }
  if (tabbed.length >= spaced.length) {
    return "	";
  }
  const min = spaced.reduce((previous, current) => {
    const numSpaces = /^ +/.exec(current)[0].length;
    return Math.min(numSpaces, previous);
  }, Infinity);
  return new Array(min + 1).join(" ");
}
function getRelativePath(from, to) {
  const fromParts = from.split(/[/\\]/);
  const toParts = to.split(/[/\\]/);
  fromParts.pop();
  while (fromParts[0] === toParts[0]) {
    fromParts.shift();
    toParts.shift();
  }
  if (fromParts.length) {
    let i = fromParts.length;
    while (i--) fromParts[i] = "..";
  }
  return fromParts.concat(toParts).join("/");
}
var toString = Object.prototype.toString;
function isObject(thing) {
  return toString.call(thing) === "[object Object]";
}
function getLocator(source) {
  const originalLines = source.split("\n");
  const lineOffsets = [];
  for (let i = 0, pos = 0; i < originalLines.length; i++) {
    lineOffsets.push(pos);
    pos += originalLines[i].length + 1;
  }
  return function locate(index) {
    let i = 0;
    let j = lineOffsets.length;
    while (i < j) {
      const m = i + j >> 1;
      if (index < lineOffsets[m]) {
        j = m;
      } else {
        i = m + 1;
      }
    }
    const line = i - 1;
    const column = index - lineOffsets[line];
    return { line, column };
  };
}
var wordRegex = /\w/;
var Mappings = class {
  constructor(hires) {
    this.hires = hires;
    this.generatedCodeLine = 0;
    this.generatedCodeColumn = 0;
    this.raw = [];
    this.rawSegments = this.raw[this.generatedCodeLine] = [];
    this.pending = null;
  }
  addEdit(sourceIndex, content, loc, nameIndex) {
    if (content.length) {
      const contentLengthMinusOne = content.length - 1;
      let contentLineEnd = content.indexOf("\n", 0);
      let previousContentLineEnd = -1;
      while (contentLineEnd >= 0 && contentLengthMinusOne > contentLineEnd) {
        const segment2 = [this.generatedCodeColumn, sourceIndex, loc.line, loc.column];
        if (nameIndex >= 0) {
          segment2.push(nameIndex);
        }
        this.rawSegments.push(segment2);
        this.generatedCodeLine += 1;
        this.raw[this.generatedCodeLine] = this.rawSegments = [];
        this.generatedCodeColumn = 0;
        previousContentLineEnd = contentLineEnd;
        contentLineEnd = content.indexOf("\n", contentLineEnd + 1);
      }
      const segment = [this.generatedCodeColumn, sourceIndex, loc.line, loc.column];
      if (nameIndex >= 0) {
        segment.push(nameIndex);
      }
      this.rawSegments.push(segment);
      this.advance(content.slice(previousContentLineEnd + 1));
    } else if (this.pending) {
      this.rawSegments.push(this.pending);
      this.advance(content);
    }
    this.pending = null;
  }
  addUneditedChunk(sourceIndex, chunk, original, loc, sourcemapLocations) {
    let originalCharIndex = chunk.start;
    let first = true;
    let charInHiresBoundary = false;
    while (originalCharIndex < chunk.end) {
      if (original[originalCharIndex] === "\n") {
        loc.line += 1;
        loc.column = 0;
        this.generatedCodeLine += 1;
        this.raw[this.generatedCodeLine] = this.rawSegments = [];
        this.generatedCodeColumn = 0;
        first = true;
        charInHiresBoundary = false;
      } else {
        if (this.hires || first || sourcemapLocations.has(originalCharIndex)) {
          const segment = [this.generatedCodeColumn, sourceIndex, loc.line, loc.column];
          if (this.hires === "boundary") {
            if (wordRegex.test(original[originalCharIndex])) {
              if (!charInHiresBoundary) {
                this.rawSegments.push(segment);
                charInHiresBoundary = true;
              }
            } else {
              this.rawSegments.push(segment);
              charInHiresBoundary = false;
            }
          } else {
            this.rawSegments.push(segment);
          }
        }
        loc.column += 1;
        this.generatedCodeColumn += 1;
        first = false;
      }
      originalCharIndex += 1;
    }
    this.pending = null;
  }
  advance(str) {
    if (!str) return;
    const lines = str.split("\n");
    if (lines.length > 1) {
      for (let i = 0; i < lines.length - 1; i++) {
        this.generatedCodeLine++;
        this.raw[this.generatedCodeLine] = this.rawSegments = [];
      }
      this.generatedCodeColumn = 0;
    }
    this.generatedCodeColumn += lines[lines.length - 1].length;
  }
};
var n = "\n";
var warned = {
  insertLeft: false,
  insertRight: false,
  storeName: false
};
var MagicString = class _MagicString {
  constructor(string, options = {}) {
    const chunk = new Chunk(0, string.length, string);
    Object.defineProperties(this, {
      original: { writable: true, value: string },
      outro: { writable: true, value: "" },
      intro: { writable: true, value: "" },
      firstChunk: { writable: true, value: chunk },
      lastChunk: { writable: true, value: chunk },
      lastSearchedChunk: { writable: true, value: chunk },
      byStart: { writable: true, value: {} },
      byEnd: { writable: true, value: {} },
      filename: { writable: true, value: options.filename },
      indentExclusionRanges: { writable: true, value: options.indentExclusionRanges },
      sourcemapLocations: { writable: true, value: new BitSet() },
      storedNames: { writable: true, value: {} },
      indentStr: { writable: true, value: void 0 },
      ignoreList: { writable: true, value: options.ignoreList },
      offset: { writable: true, value: options.offset || 0 }
    });
    this.byStart[0] = chunk;
    this.byEnd[string.length] = chunk;
  }
  addSourcemapLocation(char) {
    this.sourcemapLocations.add(char);
  }
  append(content) {
    if (typeof content !== "string") throw new TypeError("outro content must be a string");
    this.outro += content;
    return this;
  }
  appendLeft(index, content) {
    index = index + this.offset;
    if (typeof content !== "string") throw new TypeError("inserted content must be a string");
    this._split(index);
    const chunk = this.byEnd[index];
    if (chunk) {
      chunk.appendLeft(content);
    } else {
      this.intro += content;
    }
    return this;
  }
  appendRight(index, content) {
    index = index + this.offset;
    if (typeof content !== "string") throw new TypeError("inserted content must be a string");
    this._split(index);
    const chunk = this.byStart[index];
    if (chunk) {
      chunk.appendRight(content);
    } else {
      this.outro += content;
    }
    return this;
  }
  clone() {
    const cloned = new _MagicString(this.original, { filename: this.filename, offset: this.offset });
    let originalChunk = this.firstChunk;
    let clonedChunk = cloned.firstChunk = cloned.lastSearchedChunk = originalChunk.clone();
    while (originalChunk) {
      cloned.byStart[clonedChunk.start] = clonedChunk;
      cloned.byEnd[clonedChunk.end] = clonedChunk;
      const nextOriginalChunk = originalChunk.next;
      const nextClonedChunk = nextOriginalChunk && nextOriginalChunk.clone();
      if (nextClonedChunk) {
        clonedChunk.next = nextClonedChunk;
        nextClonedChunk.previous = clonedChunk;
        clonedChunk = nextClonedChunk;
      }
      originalChunk = nextOriginalChunk;
    }
    cloned.lastChunk = clonedChunk;
    if (this.indentExclusionRanges) {
      cloned.indentExclusionRanges = this.indentExclusionRanges.slice();
    }
    cloned.sourcemapLocations = new BitSet(this.sourcemapLocations);
    cloned.intro = this.intro;
    cloned.outro = this.outro;
    return cloned;
  }
  generateDecodedMap(options) {
    options = options || {};
    const sourceIndex = 0;
    const names = Object.keys(this.storedNames);
    const mappings = new Mappings(options.hires);
    const locate = getLocator(this.original);
    if (this.intro) {
      mappings.advance(this.intro);
    }
    this.firstChunk.eachNext((chunk) => {
      const loc = locate(chunk.start);
      if (chunk.intro.length) mappings.advance(chunk.intro);
      if (chunk.edited) {
        mappings.addEdit(
          sourceIndex,
          chunk.content,
          loc,
          chunk.storeName ? names.indexOf(chunk.original) : -1
        );
      } else {
        mappings.addUneditedChunk(sourceIndex, chunk, this.original, loc, this.sourcemapLocations);
      }
      if (chunk.outro.length) mappings.advance(chunk.outro);
    });
    if (this.outro) {
      mappings.advance(this.outro);
    }
    return {
      file: options.file ? options.file.split(/[/\\]/).pop() : void 0,
      sources: [
        options.source ? getRelativePath(options.file || "", options.source) : options.file || ""
      ],
      sourcesContent: options.includeContent ? [this.original] : void 0,
      names,
      mappings: mappings.raw,
      x_google_ignoreList: this.ignoreList ? [sourceIndex] : void 0
    };
  }
  generateMap(options) {
    return new SourceMap(this.generateDecodedMap(options));
  }
  _ensureindentStr() {
    if (this.indentStr === void 0) {
      this.indentStr = guessIndent(this.original);
    }
  }
  _getRawIndentString() {
    this._ensureindentStr();
    return this.indentStr;
  }
  getIndentString() {
    this._ensureindentStr();
    return this.indentStr === null ? "	" : this.indentStr;
  }
  indent(indentStr, options) {
    const pattern = /^[^\r\n]/gm;
    if (isObject(indentStr)) {
      options = indentStr;
      indentStr = void 0;
    }
    if (indentStr === void 0) {
      this._ensureindentStr();
      indentStr = this.indentStr || "	";
    }
    if (indentStr === "") return this;
    options = options || {};
    const isExcluded = {};
    if (options.exclude) {
      const exclusions = typeof options.exclude[0] === "number" ? [options.exclude] : options.exclude;
      exclusions.forEach((exclusion) => {
        for (let i = exclusion[0]; i < exclusion[1]; i += 1) {
          isExcluded[i] = true;
        }
      });
    }
    let shouldIndentNextCharacter = options.indentStart !== false;
    const replacer = (match) => {
      if (shouldIndentNextCharacter) return `${indentStr}${match}`;
      shouldIndentNextCharacter = true;
      return match;
    };
    this.intro = this.intro.replace(pattern, replacer);
    let charIndex = 0;
    let chunk = this.firstChunk;
    while (chunk) {
      const end = chunk.end;
      if (chunk.edited) {
        if (!isExcluded[charIndex]) {
          chunk.content = chunk.content.replace(pattern, replacer);
          if (chunk.content.length) {
            shouldIndentNextCharacter = chunk.content[chunk.content.length - 1] === "\n";
          }
        }
      } else {
        charIndex = chunk.start;
        while (charIndex < end) {
          if (!isExcluded[charIndex]) {
            const char = this.original[charIndex];
            if (char === "\n") {
              shouldIndentNextCharacter = true;
            } else if (char !== "\r" && shouldIndentNextCharacter) {
              shouldIndentNextCharacter = false;
              if (charIndex === chunk.start) {
                chunk.prependRight(indentStr);
              } else {
                this._splitChunk(chunk, charIndex);
                chunk = chunk.next;
                chunk.prependRight(indentStr);
              }
            }
          }
          charIndex += 1;
        }
      }
      charIndex = chunk.end;
      chunk = chunk.next;
    }
    this.outro = this.outro.replace(pattern, replacer);
    return this;
  }
  insert() {
    throw new Error(
      "magicString.insert(...) is deprecated. Use prependRight(...) or appendLeft(...)"
    );
  }
  insertLeft(index, content) {
    if (!warned.insertLeft) {
      console.warn(
        "magicString.insertLeft(...) is deprecated. Use magicString.appendLeft(...) instead"
      );
      warned.insertLeft = true;
    }
    return this.appendLeft(index, content);
  }
  insertRight(index, content) {
    if (!warned.insertRight) {
      console.warn(
        "magicString.insertRight(...) is deprecated. Use magicString.prependRight(...) instead"
      );
      warned.insertRight = true;
    }
    return this.prependRight(index, content);
  }
  move(start, end, index) {
    start = start + this.offset;
    end = end + this.offset;
    index = index + this.offset;
    if (index >= start && index <= end) throw new Error("Cannot move a selection inside itself");
    this._split(start);
    this._split(end);
    this._split(index);
    const first = this.byStart[start];
    const last = this.byEnd[end];
    const oldLeft = first.previous;
    const oldRight = last.next;
    const newRight = this.byStart[index];
    if (!newRight && last === this.lastChunk) return this;
    const newLeft = newRight ? newRight.previous : this.lastChunk;
    if (oldLeft) oldLeft.next = oldRight;
    if (oldRight) oldRight.previous = oldLeft;
    if (newLeft) newLeft.next = first;
    if (newRight) newRight.previous = last;
    if (!first.previous) this.firstChunk = last.next;
    if (!last.next) {
      this.lastChunk = first.previous;
      this.lastChunk.next = null;
    }
    first.previous = newLeft;
    last.next = newRight || null;
    if (!newLeft) this.firstChunk = first;
    if (!newRight) this.lastChunk = last;
    return this;
  }
  overwrite(start, end, content, options) {
    options = options || {};
    return this.update(start, end, content, { ...options, overwrite: !options.contentOnly });
  }
  update(start, end, content, options) {
    start = start + this.offset;
    end = end + this.offset;
    if (typeof content !== "string") throw new TypeError("replacement content must be a string");
    if (this.original.length !== 0) {
      while (start < 0) start += this.original.length;
      while (end < 0) end += this.original.length;
    }
    if (end > this.original.length) throw new Error("end is out of bounds");
    if (start === end)
      throw new Error(
        "Cannot overwrite a zero-length range \u2013 use appendLeft or prependRight instead"
      );
    this._split(start);
    this._split(end);
    if (options === true) {
      if (!warned.storeName) {
        console.warn(
          "The final argument to magicString.overwrite(...) should be an options object. See https://github.com/rich-harris/magic-string"
        );
        warned.storeName = true;
      }
      options = { storeName: true };
    }
    const storeName = options !== void 0 ? options.storeName : false;
    const overwrite = options !== void 0 ? options.overwrite : false;
    if (storeName) {
      const original = this.original.slice(start, end);
      Object.defineProperty(this.storedNames, original, {
        writable: true,
        value: true,
        enumerable: true
      });
    }
    const first = this.byStart[start];
    const last = this.byEnd[end];
    if (first) {
      let chunk = first;
      while (chunk !== last) {
        if (chunk.next !== this.byStart[chunk.end]) {
          throw new Error("Cannot overwrite across a split point");
        }
        chunk = chunk.next;
        chunk.edit("", false);
      }
      first.edit(content, storeName, !overwrite);
    } else {
      const newChunk = new Chunk(start, end, "").edit(content, storeName);
      last.next = newChunk;
      newChunk.previous = last;
    }
    return this;
  }
  prepend(content) {
    if (typeof content !== "string") throw new TypeError("outro content must be a string");
    this.intro = content + this.intro;
    return this;
  }
  prependLeft(index, content) {
    index = index + this.offset;
    if (typeof content !== "string") throw new TypeError("inserted content must be a string");
    this._split(index);
    const chunk = this.byEnd[index];
    if (chunk) {
      chunk.prependLeft(content);
    } else {
      this.intro = content + this.intro;
    }
    return this;
  }
  prependRight(index, content) {
    index = index + this.offset;
    if (typeof content !== "string") throw new TypeError("inserted content must be a string");
    this._split(index);
    const chunk = this.byStart[index];
    if (chunk) {
      chunk.prependRight(content);
    } else {
      this.outro = content + this.outro;
    }
    return this;
  }
  remove(start, end) {
    start = start + this.offset;
    end = end + this.offset;
    if (this.original.length !== 0) {
      while (start < 0) start += this.original.length;
      while (end < 0) end += this.original.length;
    }
    if (start === end) return this;
    if (start < 0 || end > this.original.length) throw new Error("Character is out of bounds");
    if (start > end) throw new Error("end must be greater than start");
    this._split(start);
    this._split(end);
    let chunk = this.byStart[start];
    while (chunk) {
      chunk.intro = "";
      chunk.outro = "";
      chunk.edit("");
      chunk = end > chunk.end ? this.byStart[chunk.end] : null;
    }
    return this;
  }
  reset(start, end) {
    start = start + this.offset;
    end = end + this.offset;
    if (this.original.length !== 0) {
      while (start < 0) start += this.original.length;
      while (end < 0) end += this.original.length;
    }
    if (start === end) return this;
    if (start < 0 || end > this.original.length) throw new Error("Character is out of bounds");
    if (start > end) throw new Error("end must be greater than start");
    this._split(start);
    this._split(end);
    let chunk = this.byStart[start];
    while (chunk) {
      chunk.reset();
      chunk = end > chunk.end ? this.byStart[chunk.end] : null;
    }
    return this;
  }
  lastChar() {
    if (this.outro.length) return this.outro[this.outro.length - 1];
    let chunk = this.lastChunk;
    do {
      if (chunk.outro.length) return chunk.outro[chunk.outro.length - 1];
      if (chunk.content.length) return chunk.content[chunk.content.length - 1];
      if (chunk.intro.length) return chunk.intro[chunk.intro.length - 1];
    } while (chunk = chunk.previous);
    if (this.intro.length) return this.intro[this.intro.length - 1];
    return "";
  }
  lastLine() {
    let lineIndex = this.outro.lastIndexOf(n);
    if (lineIndex !== -1) return this.outro.substr(lineIndex + 1);
    let lineStr = this.outro;
    let chunk = this.lastChunk;
    do {
      if (chunk.outro.length > 0) {
        lineIndex = chunk.outro.lastIndexOf(n);
        if (lineIndex !== -1) return chunk.outro.substr(lineIndex + 1) + lineStr;
        lineStr = chunk.outro + lineStr;
      }
      if (chunk.content.length > 0) {
        lineIndex = chunk.content.lastIndexOf(n);
        if (lineIndex !== -1) return chunk.content.substr(lineIndex + 1) + lineStr;
        lineStr = chunk.content + lineStr;
      }
      if (chunk.intro.length > 0) {
        lineIndex = chunk.intro.lastIndexOf(n);
        if (lineIndex !== -1) return chunk.intro.substr(lineIndex + 1) + lineStr;
        lineStr = chunk.intro + lineStr;
      }
    } while (chunk = chunk.previous);
    lineIndex = this.intro.lastIndexOf(n);
    if (lineIndex !== -1) return this.intro.substr(lineIndex + 1) + lineStr;
    return this.intro + lineStr;
  }
  slice(start = 0, end = this.original.length - this.offset) {
    start = start + this.offset;
    end = end + this.offset;
    if (this.original.length !== 0) {
      while (start < 0) start += this.original.length;
      while (end < 0) end += this.original.length;
    }
    let result = "";
    let chunk = this.firstChunk;
    while (chunk && (chunk.start > start || chunk.end <= start)) {
      if (chunk.start < end && chunk.end >= end) {
        return result;
      }
      chunk = chunk.next;
    }
    if (chunk && chunk.edited && chunk.start !== start)
      throw new Error(`Cannot use replaced character ${start} as slice start anchor.`);
    const startChunk = chunk;
    while (chunk) {
      if (chunk.intro && (startChunk !== chunk || chunk.start === start)) {
        result += chunk.intro;
      }
      const containsEnd = chunk.start < end && chunk.end >= end;
      if (containsEnd && chunk.edited && chunk.end !== end)
        throw new Error(`Cannot use replaced character ${end} as slice end anchor.`);
      const sliceStart = startChunk === chunk ? start - chunk.start : 0;
      const sliceEnd = containsEnd ? chunk.content.length + end - chunk.end : chunk.content.length;
      result += chunk.content.slice(sliceStart, sliceEnd);
      if (chunk.outro && (!containsEnd || chunk.end === end)) {
        result += chunk.outro;
      }
      if (containsEnd) {
        break;
      }
      chunk = chunk.next;
    }
    return result;
  }
  // TODO deprecate this? not really very useful
  snip(start, end) {
    const clone = this.clone();
    clone.remove(0, start);
    clone.remove(end, clone.original.length);
    return clone;
  }
  _split(index) {
    if (this.byStart[index] || this.byEnd[index]) return;
    let chunk = this.lastSearchedChunk;
    let previousChunk = chunk;
    const searchForward = index > chunk.end;
    while (chunk) {
      if (chunk.contains(index)) return this._splitChunk(chunk, index);
      chunk = searchForward ? this.byStart[chunk.end] : this.byEnd[chunk.start];
      if (chunk === previousChunk) return;
      previousChunk = chunk;
    }
  }
  _splitChunk(chunk, index) {
    if (chunk.edited && chunk.content.length) {
      const loc = getLocator(this.original)(index);
      throw new Error(
        `Cannot split a chunk that has already been edited (${loc.line}:${loc.column} \u2013 "${chunk.original}")`
      );
    }
    const newChunk = chunk.split(index);
    this.byEnd[index] = chunk;
    this.byStart[index] = newChunk;
    this.byEnd[newChunk.end] = newChunk;
    if (chunk === this.lastChunk) this.lastChunk = newChunk;
    this.lastSearchedChunk = chunk;
    return true;
  }
  toString() {
    let str = this.intro;
    let chunk = this.firstChunk;
    while (chunk) {
      str += chunk.toString();
      chunk = chunk.next;
    }
    return str + this.outro;
  }
  isEmpty() {
    let chunk = this.firstChunk;
    do {
      if (chunk.intro.length && chunk.intro.trim() || chunk.content.length && chunk.content.trim() || chunk.outro.length && chunk.outro.trim())
        return false;
    } while (chunk = chunk.next);
    return true;
  }
  length() {
    let chunk = this.firstChunk;
    let length = 0;
    do {
      length += chunk.intro.length + chunk.content.length + chunk.outro.length;
    } while (chunk = chunk.next);
    return length;
  }
  trimLines() {
    return this.trim("[\\r\\n]");
  }
  trim(charType) {
    return this.trimStart(charType).trimEnd(charType);
  }
  trimEndAborted(charType) {
    const rx = new RegExp((charType || "\\s") + "+$");
    this.outro = this.outro.replace(rx, "");
    if (this.outro.length) return true;
    let chunk = this.lastChunk;
    do {
      const end = chunk.end;
      const aborted = chunk.trimEnd(rx);
      if (chunk.end !== end) {
        if (this.lastChunk === chunk) {
          this.lastChunk = chunk.next;
        }
        this.byEnd[chunk.end] = chunk;
        this.byStart[chunk.next.start] = chunk.next;
        this.byEnd[chunk.next.end] = chunk.next;
      }
      if (aborted) return true;
      chunk = chunk.previous;
    } while (chunk);
    return false;
  }
  trimEnd(charType) {
    this.trimEndAborted(charType);
    return this;
  }
  trimStartAborted(charType) {
    const rx = new RegExp("^" + (charType || "\\s") + "+");
    this.intro = this.intro.replace(rx, "");
    if (this.intro.length) return true;
    let chunk = this.firstChunk;
    do {
      const end = chunk.end;
      const aborted = chunk.trimStart(rx);
      if (chunk.end !== end) {
        if (chunk === this.lastChunk) this.lastChunk = chunk.next;
        this.byEnd[chunk.end] = chunk;
        this.byStart[chunk.next.start] = chunk.next;
        this.byEnd[chunk.next.end] = chunk.next;
      }
      if (aborted) return true;
      chunk = chunk.next;
    } while (chunk);
    return false;
  }
  trimStart(charType) {
    this.trimStartAborted(charType);
    return this;
  }
  hasChanged() {
    return this.original !== this.toString();
  }
  _replaceRegexp(searchValue, replacement) {
    function getReplacement(match, str) {
      if (typeof replacement === "string") {
        return replacement.replace(/\$(\$|&|\d+)/g, (_, i) => {
          if (i === "$") return "$";
          if (i === "&") return match[0];
          const num = +i;
          if (num < match.length) return match[+i];
          return `$${i}`;
        });
      } else {
        return replacement(...match, match.index, str, match.groups);
      }
    }
    function matchAll(re, str) {
      let match;
      const matches = [];
      while (match = re.exec(str)) {
        matches.push(match);
      }
      return matches;
    }
    if (searchValue.global) {
      const matches = matchAll(searchValue, this.original);
      matches.forEach((match) => {
        if (match.index != null) {
          const replacement2 = getReplacement(match, this.original);
          if (replacement2 !== match[0]) {
            this.overwrite(match.index, match.index + match[0].length, replacement2);
          }
        }
      });
    } else {
      const match = this.original.match(searchValue);
      if (match && match.index != null) {
        const replacement2 = getReplacement(match, this.original);
        if (replacement2 !== match[0]) {
          this.overwrite(match.index, match.index + match[0].length, replacement2);
        }
      }
    }
    return this;
  }
  _replaceString(string, replacement) {
    const { original } = this;
    const index = original.indexOf(string);
    if (index !== -1) {
      if (typeof replacement === "function") {
        replacement = replacement(string, index, original);
      }
      if (string !== replacement) {
        this.overwrite(index, index + string.length, replacement);
      }
    }
    return this;
  }
  replace(searchValue, replacement) {
    if (typeof searchValue === "string") {
      return this._replaceString(searchValue, replacement);
    }
    return this._replaceRegexp(searchValue, replacement);
  }
  _replaceAllString(string, replacement) {
    const { original } = this;
    const stringLength = string.length;
    for (let index = original.indexOf(string); index !== -1; index = original.indexOf(string, index + stringLength)) {
      const previous = original.slice(index, index + stringLength);
      let _replacement = replacement;
      if (typeof replacement === "function") {
        _replacement = replacement(previous, index, original);
      }
      if (previous !== _replacement) this.overwrite(index, index + stringLength, _replacement);
    }
    return this;
  }
  replaceAll(searchValue, replacement) {
    if (typeof searchValue === "string") {
      return this._replaceAllString(searchValue, replacement);
    }
    if (!searchValue.global) {
      throw new TypeError(
        "MagicString.prototype.replaceAll called with a non-global RegExp argument"
      );
    }
    return this._replaceRegexp(searchValue, replacement);
  }
};

// src/aot/transform.ts
var primitives = /* @__PURE__ */ new Set(["Number", "String", "Boolean", "BigInt", "Symbol"]);
var kinds = {
  /** 普通 JavaScript 源码。 */
  js: ts.ScriptKind.JS,
  /** 包含 JSX 的 JavaScript 源码。 */
  jsx: ts.ScriptKind.JSX,
  /** 普通 TypeScript 源码。 */
  ts: ts.ScriptKind.TS,
  /** 包含 JSX 的 TypeScript 源码。 */
  tsx: ts.ScriptKind.TSX
};
function hasModifier(node, kind) {
  return !!ts.getModifiers(node)?.some(
    /**
     * 比较修饰符种类。
     * @param m - 当前修饰符节点。
     */
    (m) => m.kind === kind
  );
}
function visit(node, cb) {
  cb(node);
  ts.forEachChild(
    node,
    /**
     * 递归访问当前节点的子树。
     * @param child - 当前子节点。
     */
    (child) => visit(child, cb)
  );
}
function literal(expr) {
  if (ts.isNumericLiteral(expr)) return "Number";
  if (ts.isStringLiteralLike(expr)) return "String";
  if (ts.isBigIntLiteral(expr)) return "BigInt";
  if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) return "Boolean";
  if (ts.isPrefixUnaryExpression(expr) && ts.isNumericLiteral(expr.operand) && (expr.operator === ts.SyntaxKind.MinusToken || expr.operator === ts.SyntaxKind.PlusToken))
    return "Number";
}
var FALLBACK_REASONS = [
  "optional-chain",
  "explicit-type-arguments",
  "spread-argument",
  "competing-signatures",
  "unknown-argument-type",
  "no-matching-signature",
  "before-declaration",
  "declaration-internal",
  "runtime-template",
  "shadowed-intrinsics"
];
var TYPE_ANNOTATIONS = {
  [ts.SyntaxKind.NumberKeyword]: "Number",
  [ts.SyntaxKind.StringKeyword]: "String",
  [ts.SyntaxKind.BooleanKeyword]: "Boolean",
  [ts.SyntaxKind.BigIntKeyword]: "BigInt",
  [ts.SyntaxKind.SymbolKeyword]: "Symbol"
};
function simpleType(type) {
  if (!type) return;
  while (ts.isParenthesizedTypeNode(type)) type = type.type;
  return TYPE_ANNOTATIONS[type.kind];
}
function chain(expr, factories, allowed) {
  if (!ts.isCallExpression(expr) || expr.questionDotToken || expr.arguments.length || !ts.isPropertyAccessExpression(expr.expression) || expr.expression.name.text !== "compile")
    return;
  let current = expr.expression.expression;
  const branches = [];
  while (ts.isCallExpression(current) && !current.questionDotToken) {
    const callee = current.expression;
    const root = ts.isIdentifier(callee) && factories.has(callee.text);
    if (!root && (!ts.isPropertyAccessExpression(callee) || callee.questionDotToken || callee.name.text !== "add"))
      return;
    if (current.arguments.length || !root) {
      const [spec, impl] = current.arguments;
      if (current.arguments.length !== 2 || !ts.isArrayLiteralExpression(spec) || !(ts.isArrowFunction(impl) || ts.isFunctionExpression(impl) || ts.isIdentifier(impl)))
        return;
      const types = [];
      for (const item of spec.elements) {
        if (!ts.isIdentifier(item) || !allowed.has(item.text)) return;
        types.push(item.text);
      }
      branches.unshift({
        /** 按参数位置排列的类型名称。 */
        types,
        /** 注册时的实现表达式，保留原词法作用域。 */
        impl
      });
    }
    if (root) return branches.length ? branches : void 0;
    if (!ts.isPropertyAccessExpression(callee)) return;
    current = callee.expression;
  }
}
var LINK_MODULE = "jyostudio-overload:bindings";
function exportsOf(text, loader, id) {
  const file = ts.createSourceFile("provider." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const factories = /* @__PURE__ */ new Set();
  const allowed = new Set(primitives);
  for (const s of file.statements) {
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === "@jyostudio/overload" && s.importClause?.name && !s.importClause.isTypeOnly)
      factories.add(s.importClause.name.text);
    if (ts.isClassDeclaration(s) && s.name) allowed.add(s.name.text);
  }
  const consts = /* @__PURE__ */ new Map();
  const classes = /* @__PURE__ */ new Map();
  for (const s of file.statements) {
    if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const && s.declarationList.declarations.length === 1) {
      const d = s.declarationList.declarations[0];
      if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
    } else if (ts.isClassDeclaration(s) && s.name && !ts.getDecorators(s)?.length) {
      classes.set(s.name.text, s);
    }
  }
  const out = [];
  function record(name, localName, init, member) {
    const branches = chain(init, factories, allowed);
    if (branches)
      out.push({
        /** 模块对外导出的名称；默认导出使用 "default"。 */
        name,
        /** 类静态字段名；顶层重载常量不设置此项。 */
        member,
        /** 所有固定签名的参数类型名，按注册顺序排列。 */
        types: branches.map(
          /**
           * 读取分支声明中的形参类型名。
           * @param b - 从注册链解析出的一个分支。
           */
          (b) => b.types
        ),
        /** 区分同名模块导出和静态字段的唯一标识。 */
        id: id + ":" + localName + (member ? "." + member : ""),
        /** 导出别名背后的本地声明名。 */
        localName
      });
  }
  function recordClass(name, localName, cls) {
    for (const m of cls.members) {
      if (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name) && m.initializer && hasModifier(m, ts.SyntaxKind.StaticKeyword) && !ts.getDecorators(m)?.length)
        record(name, localName, m.initializer, m.name.text);
    }
  }
  function recordLocal(name, localName) {
    const init = consts.get(localName);
    if (init) {
      record(name, localName, init);
      return;
    }
    const cls = classes.get(localName);
    if (cls) recordClass(name, localName, cls);
  }
  for (const s of file.statements) {
    if (ts.isVariableStatement(s) && hasModifier(s, ts.SyntaxKind.ExportKeyword) && s.declarationList.flags & ts.NodeFlags.Const && s.declarationList.declarations.length === 1) {
      const d = s.declarationList.declarations[0];
      if (d.initializer && ts.isIdentifier(d.name)) record(d.name.text, d.name.text, d.initializer);
    } else if (ts.isClassDeclaration(s) && s.name && !ts.getDecorators(s)?.length && (hasModifier(s, ts.SyntaxKind.ExportKeyword) || hasModifier(s, ts.SyntaxKind.DefaultKeyword))) {
      const name = hasModifier(s, ts.SyntaxKind.DefaultKeyword) ? "default" : s.name.text;
      recordClass(name, s.name.text, s);
    } else if (ts.isExportDeclaration(s) && !s.isTypeOnly) {
      if (s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier)) {
        const path = s.moduleSpecifier.text;
        if (!s.exportClause) {
          out.push({
            /** 星号重导出占位，由构建插件展开目标模块的全部具名导出。 */
            name: "*",
            /** 所有固定签名的参数类型名；重导出解析前为空。 */
            types: [],
            /** 尚未解析的模块重导出标记。 */
            id: "",
            /** 目标模块路径与星号标记。 */
            reExport: {
              /** 被重导出的相对模块路径。 */
              path,
              /** 被重导出的导出名；`*` 表示全部具名成员。 */
              imported: "*"
            }
          });
        } else if (ts.isNamedExports(s.exportClause)) {
          for (const n2 of s.exportClause.elements) {
            if (n2.isTypeOnly) continue;
            out.push({
              /** 当前模块对外使用的导出名。 */
              name: n2.name.text,
              /** 所有固定签名的参数类型名；重导出解析前为空。 */
              types: [],
              /** 尚未解析的模块重导出标记。 */
              id: "",
              /** 目标模块路径与导入名。 */
              reExport: {
                /** 被重导出的相对模块路径。 */
                path,
                /** 被重导出的导出名。 */
                imported: (n2.propertyName ?? n2.name).text
              }
            });
          }
        }
      } else if (s.exportClause && ts.isNamedExports(s.exportClause)) {
        for (const n2 of s.exportClause.elements) {
          if (n2.isTypeOnly) continue;
          recordLocal(n2.name.text, (n2.propertyName ?? n2.name).text);
        }
      }
    } else if (ts.isExportAssignment(s) && !s.isExportEquals && ts.isIdentifier(s.expression)) {
      recordLocal("default", s.expression.text);
    }
  }
  return out;
}
function importsOf(text, loader) {
  const file = ts.createSourceFile("caller." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const list = [];
  for (const s of file.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || !s.moduleSpecifier.text.startsWith(".") || !s.importClause || s.importClause.isTypeOnly)
      continue;
    const names = s.importClause.namedBindings;
    if (s.importClause.name)
      list.push({
        /** 依赖的模块路径。 */
        path: s.moduleSpecifier.text,
        /** 被导入的默认导出名。 */
        name: "default",
        /** 导入名称在调用方文件中的本地绑定名。 */
        local: s.importClause.name.text
      });
    if (names && ts.isNamedImports(names))
      for (const n2 of names.elements) {
        if (!n2.isTypeOnly)
          list.push({
            /** 依赖的模块路径。 */
            path: s.moduleSpecifier.text,
            /** 模块导出的重载常量名或类名。 */
            name: (n2.propertyName ?? n2.name).text,
            /** 导入名称在调用方文件中的本地绑定名。 */
            local: n2.name.text
          });
      }
  }
  return list;
}
function transform(text, loader, imports = [], exports = [], profile = false) {
  const file = ts.createSourceFile("input." + loader, text, ts.ScriptTarget.Latest, true, kinds[loader]);
  const bindings = /* @__PURE__ */ new Map();
  const refs = /* @__PURE__ */ new Map();
  const declarations = /* @__PURE__ */ new Map();
  const calls = [];
  let dynamicScope = false;
  visit(
    file,
    /**
     * 记录调用、标识符引用和可能影响静态分析的动态作用域。
     * @param n - 当前访问的语法节点。
     */
    (n2) => {
      if (ts.isCallExpression(n2)) {
        calls.push(n2);
      }
      if (ts.isWithStatement(n2) || ts.isIdentifier(n2) && n2.text === "eval") dynamicScope = true;
      if (!ts.isIdentifier(n2)) return;
      const p = n2.parent;
      const list = refs.get(n2.text) ?? [];
      list.push(n2);
      refs.set(n2.text, list);
      if ((ts.isVariableDeclaration(p) || ts.isBindingElement(p) || ts.isParameter(p) || ts.isClassDeclaration(p) || ts.isClassExpression(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isImportClause(p) || ts.isImportSpecifier(p) || ts.isNamespaceImport(p) || ts.isImportEqualsDeclaration(p) || ts.isEnumDeclaration(p) || ts.isModuleDeclaration(p)) && p.name === n2) {
        bindings.set(n2.text, (bindings.get(n2.text) ?? 0) + 1);
        const list2 = declarations.get(n2.text) ?? [];
        list2.push(p);
        declarations.set(n2.text, list2);
      }
    }
  );
  if (dynamicScope) return;
  const unique = (name) => bindings.get(name) === 1;
  const factories = /* @__PURE__ */ new Set();
  const allowed = new Set(
    [...primitives].filter(
      /**
       * 排除被局部声明遮蔽的内置类型名。
       * @param name - 待检查是否被局部绑定遮蔽的名称。
       */
      (name) => !bindings.has(name)
    )
  );
  const classes = /* @__PURE__ */ new Set();
  for (const s of file.statements) {
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.moduleSpecifier.text === "@jyostudio/overload" && s.importClause && !s.importClause.isTypeOnly) {
      const name = s.importClause.name?.text;
      if (name && unique(name)) factories.add(name);
    }
    if (ts.isClassDeclaration(s) && s.name && !primitives.has(s.name.text) && unique(s.name.text) && !ts.getDecorators(s)?.length) {
      classes.add(s.name.text);
      allowed.add(s.name.text);
    }
  }
  if (!factories.size && !imports.length) return;
  const targets = /* @__PURE__ */ new Map();
  const callbacksWritten = /* @__PURE__ */ new Set();
  const constants = /* @__PURE__ */ new Map();
  visit(
    file,
    /**
     * 将常量初始化表达式登记在所属词法块中。
     * @param n - 当前访问的语法节点。
     */
    (n2) => {
      if (!ts.isVariableStatement(n2) || !(n2.declarationList.flags & ts.NodeFlags.Const)) return;
      const block = n2.parent;
      if (!ts.isBlock(block) && !ts.isSourceFile(block)) return;
      for (const d of n2.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const locals = constants.get(block) ?? /* @__PURE__ */ new Map();
        locals.set(d.name.text, d.initializer);
        constants.set(block, locals);
      }
    }
  );
  function initializer(arg) {
    const global = constants.get(file)?.get(arg.text);
    if (global && unique(arg.text) && global.end < arg.pos) return global;
    for (let s = arg.parent; s; s = s.parent) {
      const init = constants.get(s)?.get(arg.text);
      if (init) return init.end < arg.pos ? init : void 0;
      if (ts.isFunctionLike(s) || ts.isCatchClause(s) || ts.isForStatement(s) || ts.isForInStatement(s) || ts.isForOfStatement(s))
        return;
      if ((ts.isBlock(s) || ts.isCaseBlock(s)) && !unique(arg.text)) return;
    }
  }
  const callbacks = /* @__PURE__ */ new Map();
  function register(name, init, statement, owner) {
    const branches = chain(init, factories, allowed);
    if (!branches || !ts.isCallExpression(init)) return;
    const local = !owner && !hasModifier(statement, ts.SyntaxKind.ExportKeyword) && refs.get(name.text).every(
      /**
       * 确认名称只用于自身声明或直接调用。
       * @param id - 本地标识符的一次引用。
       */
      (id) => id === name || ts.isCallExpression(id.parent) && id.parent.expression === id
    );
    targets.set(owner ? owner + "." + name.text : name.text, {
      /** 静态方法的接收类名；普通函数没有接收类。 */
      owner,
      /** 声明或导入所在的语句，用于定位辅助代码插入点。 */
      statement,
      /** 本地声明的编译调用节点；跨模块引用不持有此节点。 */
      init,
      /** 按原始注册顺序记录的候选实现。 */
      branches,
      /** 是否为未导出且仅被直接调用的局部常量。 */
      private: local,
      /** 按分支复用已生成的守卫函数名。 */
      guards: /* @__PURE__ */ new Map()
    });
    for (const branch of branches) {
      if (ts.isArrowFunction(branch.impl) || ts.isFunctionExpression(branch.impl))
        callbacks.set(branch.impl, branch);
    }
  }
  for (const s of file.statements) {
    if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of s.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer || !unique(d.name.text)) continue;
        if (s.declarationList.declarations.length === 1) register(d.name, d.initializer, s);
      }
    }
    if (ts.isClassDeclaration(s) && s.name && classes.has(s.name.text)) {
      for (const member of s.members) {
        if (ts.isPropertyDeclaration(member) && member.initializer && ts.isIdentifier(member.name) && hasModifier(member, ts.SyntaxKind.StaticKeyword) && !ts.getDecorators(member)?.length) {
          register(member.name, member.initializer, s, s.name.text);
        }
      }
    }
  }
  const localCount = targets.size;
  for (const entry of imports) {
    if (!unique(entry.local)) continue;
    const decl = file.statements.find(
      /**
       * 查找声明此本地别名的导入语句。
       * @param s - 准备检查的顶层语句。
       */
      (s) => ts.isImportDeclaration(s) && !!s.importClause && !s.importClause.isTypeOnly && (s.importClause.name?.text === entry.local || !!s.importClause.namedBindings && ts.isNamedImports(s.importClause.namedBindings) && s.importClause.namedBindings.elements.some(
        /**
         * 匹配调用文件使用的导入名称。
         * @param n - 导入声明中的一个名称绑定。
         */
        (n2) => !n2.isTypeOnly && n2.name.text === entry.local
      ))
    );
    if (!decl) continue;
    const key = entry.local + (entry.member ? "." + entry.member : "");
    if (entry.member) classes.add(entry.local);
    const branches = entry.types.map(
      /**
       * 将导出签名还原为调用方可识别的分支。
       * @param types - 提供方签名中按位置排列的类型名。
       */
      (types) => ({
        /** 按参数位置排列的类型名称。 */
        types: types.map(
          /**
           * 将提供方本地类名替换为调用方导入后的本地名称。
           * @param t - 提供方使用的类型名。
           */
          (t) => t === (entry.localName ?? entry.name) ? entry.local : t
        ),
        /** 注册时的实现表达式，保留原词法作用域。 */
        impl: decl.moduleSpecifier
      })
    );
    targets.set(key, {
      /** 是否为未导出且仅被直接调用的局部常量。 */
      private: false,
      /** 按原始注册顺序记录的候选实现。 */
      branches,
      /** 按分支复用已生成的守卫函数名。 */
      guards: /* @__PURE__ */ new Map(),
      /** 声明或导入所在的语句，用于定位辅助代码插入点。 */
      statement: decl,
      /** 静态方法的接收类名；普通函数没有接收类。 */
      owner: entry.member ? entry.local : void 0,
      /** 跨文件匹配所用的导出身份标识。 */
      remote: entry.id
    });
  }
  if (!targets.size) return;
  for (const callback of callbacks.keys()) {
    visit(
      callback,
      /**
       * 识别可能使回调参数推断失效的赋值或循环。
       * @param n - 当前访问的语法节点。
       */
      (n2) => {
        if (ts.isBinaryExpression(n2) && n2.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n2.operatorToken.kind <= ts.SyntaxKind.LastAssignment || ts.isForInStatement(n2) || ts.isForOfStatement(n2) || ts.isPostfixUnaryExpression(n2) || ts.isPrefixUnaryExpression(n2) && (n2.operator === ts.SyntaxKind.PlusPlusToken || n2.operator === ts.SyntaxKind.MinusMinusToken))
          callbacksWritten.add(callback);
      }
    );
  }
  function annotationOf(arg) {
    for (let scope = arg.parent; scope; scope = scope.parent) {
      if (ts.isBlock(scope) || ts.isModuleBlock(scope) || ts.isSourceFile(scope)) {
        for (const statement of scope.statements) {
          if (ts.isVariableStatement(statement)) {
            for (const d of statement.declarationList.declarations) {
              if (ts.isIdentifier(d.name) && d.name.text === arg.text) return simpleType(d.type);
            }
          } else if (ts.isFunctionDeclaration(statement) && statement.name?.text === arg.text) {
            return;
          } else if (ts.isClassDeclaration(statement) && statement.name?.text === arg.text) {
            return;
          } else if (ts.isImportDeclaration(statement) && statement.importClause) {
            if (statement.importClause.name?.text === arg.text) return;
            const names = statement.importClause.namedBindings;
            if (names && ts.isNamespaceImport(names) && names.name.text === arg.text) return;
            if (names && ts.isNamedImports(names) && names.elements.some((n2) => n2.name.text === arg.text))
              return;
          } else if (ts.isEnumDeclaration(statement) && statement.name.text === arg.text) {
            return;
          }
        }
      } else if (ts.isFunctionLike(scope)) {
        const parameters = scope.parameters;
        if (parameters) {
          for (const p of parameters) {
            if (ts.isIdentifier(p.name) && p.name.text === arg.text) return simpleType(p.type);
          }
        }
      } else if (ts.isCatchClause(scope)) {
        const variable = scope.variableDeclaration;
        if (variable && ts.isIdentifier(variable.name) && variable.name.text === arg.text)
          return simpleType(variable.type);
      } else if (ts.isForStatement(scope) || ts.isForInStatement(scope) || ts.isForOfStatement(scope)) {
        const init = scope.initializer;
        if (init && ts.isVariableDeclarationList(init)) {
          for (const d of init.declarations) {
            if (ts.isIdentifier(d.name) && d.name.text === arg.text) return simpleType(d.type);
          }
        }
      }
    }
  }
  function returnAnnotation(callee) {
    if (!ts.isIdentifier(callee)) return;
    const decls = declarations.get(callee.text);
    if (decls?.length !== 1 || !unique(callee.text)) return;
    const decl = decls[0];
    if (ts.isFunctionDeclaration(decl) || ts.isFunctionExpression(decl)) return simpleType(decl.type);
    if (ts.isVariableDeclaration(decl) && decl.initializer) {
      const init = decl.initializer;
      if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return simpleType(init.type);
    }
  }
  function infer(arg) {
    while (ts.isParenthesizedExpression(arg) || ts.isNonNullExpression(arg)) arg = arg.expression;
    if (ts.isAsExpression(arg) || ts.isTypeAssertionExpression(arg)) return simpleType(arg.type);
    const primitive = literal(arg);
    if (primitive) return primitive;
    if (ts.isCallExpression(arg)) {
      const result = returnAnnotation(arg.expression);
      if (result) return result;
    }
    if (ts.isNewExpression(arg) && ts.isIdentifier(arg.expression) && classes.has(arg.expression.text))
      return arg.expression.text;
    if (!ts.isIdentifier(arg)) return;
    const init = initializer(arg);
    if (init && init.end < arg.pos) {
      if (literal(init) || ts.isNewExpression(init)) return infer(init);
      if (ts.isCallExpression(init) || ts.isAsExpression(init) || ts.isTypeAssertionExpression(init)) {
        const fromInit = infer(init);
        if (fromInit) return fromInit;
      }
    }
    const annotation = annotationOf(arg);
    if (annotation) return annotation;
    for (let scope = arg.parent; scope; scope = scope.parent) {
      if (!ts.isFunctionLike(scope)) continue;
      if (!ts.isArrowFunction(scope) && !ts.isFunctionExpression(scope)) return;
      const branch = callbacks.get(scope);
      if (!branch || callbacksWritten.has(scope)) return;
      const index = scope.parameters.findIndex(
        /**
         * 寻找与实参同名且不收集剩余参数的形参。
         * @param p - 当前回调的形参节点。
         */
        (p) => !p.dotDotDotToken && ts.isIdentifier(p.name) && p.name.text === arg.text
      );
      if (index < 0 || scope.parameters.some(
        /**
         * 排除带显式接收者声明的回调。
         * @param p - 当前回调的形参节点。
         */
        (p) => ts.isIdentifier(p.name) && p.name.text === "this"
      ))
        return;
      const param = scope.parameters[index];
      for (const id of refs.get(arg.text)) {
        if (id === param.name || id.pos < scope.pos || id.end > scope.end) continue;
        const p = id.parent;
        if ((ts.isBindingElement(p) || ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isClassDeclaration(p) || ts.isFunctionDeclaration(p)) && p.name === id)
          return;
        if (ts.isPostfixUnaryExpression(p) || ts.isPrefixUnaryExpression(p) || ts.isBinaryExpression(p) && p.left === id && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment)
          return;
      }
      return branch.types[index];
    }
  }
  const code = new MagicString(text);
  const reasons = Object.fromEntries(
    FALLBACK_REASONS.map(
      /**
       * 初始化每种回退原因的计数。
       * @param reason - 回退原因名称。
       */
      (reason) => [reason, 0]
    )
  );
  let serial = 0, direct = 0, guarded = 0, fallback = 0, linked = 0, crossFile = 0;
  function fresh(prefix) {
    let name;
    do {
      name = prefix + serial++;
    } while (refs.has(name));
    return name;
  }
  let shared;
  function sharedTable() {
    if (!shared) {
      shared = fresh("__jyoShared");
      const first = file.statements.find(
        /**
         * 跳过文件开头的指令字符串。
         * @param s - 模块顶层的一条语句。
         */
        (s) => !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression))
      );
      code.appendLeft(first.getStart(file), `import { slots as ${shared} } from '${LINK_MODULE}';
`);
    }
    return shared;
  }
  function link(target, table) {
    const open = target.init.getChildren(file).find(
      /**
       * 定位编译参数列表的左括号。
       * @param c - 调用表达式的直接子节点。
       */
      (c) => c.kind === ts.SyntaxKind.OpenParenToken
    );
    const data = target.remote ? `[${JSON.stringify(target.remote)}, read, fast]` : "[null, read, fast]";
    code.appendLeft(open.end, `${JSON.stringify(AOT_LINK)}, (fn, read, fast) => ${table}.set(fn, ${data})`);
  }
  const linkedTargets = /* @__PURE__ */ new Set();
  for (const e of exports) {
    if (e.reExport) continue;
    const localName = e.localName ?? e.name;
    const key = localName + (e.member ? "." + e.member : "");
    if (linkedTargets.has(key)) continue;
    const target = targets.get(key);
    if (!target?.init || target.private) continue;
    target.remote = e.id;
    target.registry = sharedTable();
    link(target, target.registry);
    linkedTargets.add(key);
    linked++;
  }
  function guard(target, branch) {
    const existing = target.guards.get(branch);
    if (existing) return existing;
    const start = target.statement.getStart(file);
    if (!target.registry) {
      if (target.remote) target.registry = sharedTable();
      else {
        const id = target.registry = fresh("__jyoSlots");
        code.appendLeft(start, `const ${id} = new WeakMap();
`);
        link(target, id);
      }
    }
    const name = fresh("__jyoGuard");
    const args = branch.types.map(
      /**
       * 为守卫生成按位置编号的形参名。
       * @param _ - 该位置的描述符，仅使用其位置编号。
       * @param i - 当前元素的索引，从零开始。
       */
      (_, i) => `a${i}`
    );
    const params = ["self", "current", ...args].join(", ");
    const index = target.branches.indexOf(branch);
    const primitive = target.branches.every(
      /**
       * 确认当前分支只包含基本类型。
       * @param b - 当前候选分支。
       */
      (b) => b.types.every(
        /**
         * 检查该位置的类型名称是否属于内置基本类型。
         * @param t - 当前分支的形参类型名。
         */
        (t) => primitives.has(t)
      )
    );
    const tests = branch.types.map(
      /**
       * 生成对应位置的原始值检查表达式。
       * @param t - 要生成类型检查的基本类型名。
       * @param i - 当前元素的索引，从零开始。
       */
      (t, i) => `typeof a${i} === '${t.toLowerCase()}'`
    ).join(" && ") || "true";
    const identity = target.remote ? `slot && slot[0] === ${JSON.stringify(target.remote)}` : "slot";
    const select = primitive ? `slot[2] && ${tests} ? slot[2][${index}] : slot[1](${index}, arguments)` : `slot[1](${index}, arguments)`;
    const count = profile ? `  const stats = globalThis[Symbol.for('@jyostudio/overload:stats')] ??= {hits:0, misses:0};
  if (kernel) stats.hits++; else stats.misses++;
` : "";
    const values = args.join(", ");
    const invoke = target.owner ? `Reflect.apply(kernel || current, self, [${values}])` : `(kernel || current)(${values})`;
    code.appendLeft(
      start,
      `function ${name}(${params}) {
  const slot = ${target.registry}.get(current);
  const kernel = ${identity} && (${select});
` + count + `  return ${invoke};
}
`
    );
    target.guards.set(branch, name);
    return name;
  }
  function capture(branch, statement) {
    if (branch.raw) return branch.raw;
    const raw = fresh("__jyoKernel");
    code.appendLeft(statement.getStart(file), `let ${raw};
`);
    code.appendLeft(branch.impl.getStart(file), `(${raw} = (0, `);
    code.prependLeft(branch.impl.end, "))");
    return branch.raw = raw;
  }
  for (const call of calls) {
    const callee = call.expression;
    const key = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) ? callee.expression.text + "." + callee.name.text : void 0;
    if (!key) continue;
    const target = targets.get(key);
    if (!target) continue;
    fallback++;
    if (call.questionDotToken || callee.flags & ts.NodeFlags.OptionalChain) {
      reasons["optional-chain"]++;
      continue;
    }
    if (call.typeArguments) {
      reasons["explicit-type-arguments"]++;
      continue;
    }
    if (call.arguments.some(ts.isSpreadElement)) {
      reasons["spread-argument"]++;
      continue;
    }
    const peers = target.branches.filter(
      /**
       * 筛选实参数量相同的竞争分支。
       * @param b - 当前候选分支。
       */
      (b) => b.types.length === call.arguments.length
    );
    if (peers.length > 1 && peers.some(
      /**
       * 检查分支是否含有需要运行时判断的类。
       * @param b - 当前候选分支。
       */
      (b) => b.types.some(
        /**
         * 判断目标类型是否超出基本类型范围。
         * @param t - 竞争签名的形参类型名。
         */
        (t) => !primitives.has(t)
      )
    )) {
      reasons["competing-signatures"]++;
      continue;
    }
    const inferred = call.arguments.map(infer);
    const branch = target.branches.find(
      /**
       * 核对参数数量和每个位置的推断结果。
       * @param b - 当前候选分支。
       */
      (b) => b.types.length === inferred.length && b.types.every(
        /**
         * 逐项核对推断类型与声明类型。
         * @param t - 该位置的声明类型名。
         * @param i - 当前元素的索引，从零开始。
         */
        (t, i) => inferred[i] === t
      )
    );
    if (!branch) {
      reasons[inferred.some((t) => t === void 0) ? "unknown-argument-type" : "no-matching-signature"]++;
      continue;
    }
    if (call.pos < target.statement.pos) {
      reasons["before-declaration"]++;
      continue;
    }
    if (target.private && call.end <= target.statement.end) {
      reasons["declaration-internal"]++;
      continue;
    }
    if (call.end <= target.statement.end) {
      let parent = call.parent;
      while (parent && !ts.isFunctionLike(parent)) parent = parent.parent;
      if (!parent || !(ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) || !callbacks.has(parent)) {
        reasons["declaration-internal"]++;
        continue;
      }
    }
    const certain = call.arguments.every(
      /**
       * 判断实参是否来自可确定的基本类型字面量。
       * @param arg - 调用点的实参表达式。
       */
      (arg) => {
        if (literal(arg)) return true;
        const init = ts.isIdentifier(arg) && initializer(arg);
        return !!init && !!literal(init);
      }
    );
    if (target.private && certain && target.branches.every(
      /**
       * 检查直接调用是否只涉及基本类型分支。
       * @param b - 当前候选分支。
       */
      (b) => b.types.every(
        /**
         * 确认当前位置不需要类或用户匹配器检查。
         * @param t - 当前形参的类型名。
         */
        (t) => primitives.has(t)
      )
    )) {
      code.overwrite(callee.getStart(file), callee.end, capture(branch, target.statement));
      direct++;
    } else {
      const [first, second] = branch.types;
      if (target.branches.length === 1 && branch.types.length === 2 && first === second && (first === "Number" || classes.has(first))) {
        reasons["runtime-template"]++;
        continue;
      }
      if (bindings.has("Reflect") || bindings.has("WeakMap") || profile && (bindings.has("globalThis") || bindings.has("Symbol"))) {
        reasons["shadowed-intrinsics"]++;
        continue;
      }
      const name = guard(target, branch);
      const open = call.getChildren(file).find(
        /**
         * 定位原始调用的左括号，保留实参求值顺序。
         * @param c - 原调用的直接子节点。
         */
        (c) => c.kind === ts.SyntaxKind.OpenParenToken
      );
      const receiver = target.owner ?? "void 0";
      code.overwrite(callee.getStart(file), callee.end, name);
      code.appendLeft(open.end, `${receiver}, ${callee.getText(file)}${call.arguments.length ? ", " : ""}`);
      if (!target.init) crossFile++;
      guarded++;
    }
    fallback--;
  }
  return {
    /** 保存源码及位置映射的编辑结果。 */
    code,
    /** 识别到的本地固定签名重载声明数。 */
    declarations: localCount,
    /** 静态改写为原始实现的调用点数。 */
    direct,
    /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
    guarded,
    /** 识别到但交给原有分派器执行的调用点数。 */
    fallback,
    /** 跨文件守卫调用点数，已包含在 guarded 中。 */
    crossFile,
    /** 当前模块中已建立跨文件运行时绑定的声明数。 */
    linked,
    /** 各回退原因对应的调用点数，总和等于 fallback。 */
    reasons
  };
}

// src/aot/esbuild.ts
function test(pattern, path) {
  pattern.lastIndex = 0;
  return pattern.test(path);
}
function overloadPlugin(options = {}) {
  const { include, exclude, onReport } = options;
  if ("mode" in options) throw new TypeError("\u6784\u5EFA\u63D2\u4EF6\u5DF2\u81EA\u52A8\u9009\u62E9\u4F18\u5316\u65B9\u5F0F\uFF0C\u8BF7\u79FB\u9664 mode \u9009\u9879\u3002");
  return {
    /** esbuild 日志中显示的插件名称。 */
    name: "jyostudio-overload",
    /**
     * 为本次构建注册模块解析、源码转换与统计回调。
     * @param build - 当前 esbuild 构建上下文。
     */
    setup(build) {
      let report;
      let reasons;
      const bundle = !!build.initialOptions.bundle;
      const ids = /* @__PURE__ */ new Map();
      const rawProviders = /* @__PURE__ */ new Map();
      const providers = /* @__PURE__ */ new Map();
      const dependencies = /* @__PURE__ */ new Map();
      const eligible = (path) => !/[\\/]node_modules[\\/]/.test(path) && !/\.d\.[cm]?ts$/.test(path) && (!include || test(include, path)) && (!exclude || !test(exclude, path));
      function loaderOf(path) {
        const ext = extname(path);
        const loader = build.initialOptions.loader?.[ext] ?? ext.slice(1).replace(/^[cm]/, "");
        if (loader === "js" || loader === "ts" || loader === "jsx" || loader === "tsx") return loader;
      }
      function rawInspect(path, source) {
        if (!rawProviders.has(path)) {
          if (!ids.has(path)) ids.set(path, String(ids.size));
          rawProviders.set(
            path,
            /**
             * 按加载器筛选并解析提供方源码。
             * @returns 可跨模块使用的导出声明。
             */
            (async () => {
              const loader = loaderOf(path);
              if (!loader || !eligible(path)) return [];
              const text = source ?? await readFile(path, "utf8");
              if (/[#@]\s*sourceMappingURL=/.test(text)) return [];
              const mayDeclare = text.includes("@jyostudio/overload") && text.includes("compile");
              const mayExportBindings = /\bexport\s*(?:\{[^}]*\}|default\b)/.test(text) || /\bexport\s*\*\s*(?:as\s+\w+\s*)?from\s*['"]/.test(text);
              if (!mayDeclare && !mayExportBindings) return [];
              return exportsOf(text, loader, ids.get(path));
            })()
          );
        }
        return rawProviders.get(path);
      }
      function resolve(path, chain2, source) {
        const cached = providers.get(path);
        if (cached) return cached;
        const pending = (async () => {
          const raw = await rawInspect(path, source);
          const out = [];
          const deps = /* @__PURE__ */ new Set();
          let cyclic = false;
          for (const entry of raw) {
            if (!entry.reExport) {
              out.push(entry);
              continue;
            }
            const { path: spec, imported } = entry.reExport;
            if (!spec.startsWith(".")) continue;
            const result = await build.resolve(spec, {
              /** 触发模块解析的导入方式。 */
              kind: "import-statement",
              /** 发起重导出的源码文件绝对路径。 */
              importer: path,
              /** 解析相对路径时使用的基准目录。 */
              resolveDir: dirname(path),
              /** 区分磁盘文件和插件虚拟模块的命名空间。 */
              namespace: "file"
            });
            if (result.errors.length || result.external || result.namespace !== "file" || !eligible(result.path))
              continue;
            if (chain2.includes(result.path)) {
              cyclic = true;
              continue;
            }
            deps.add(result.path);
            const nested = await resolve(result.path, [...chain2, result.path]);
            for (const dep of dependencies.get(result.path) ?? []) deps.add(dep);
            for (const item of nested) {
              if (imported === "*") {
                if (item.name === "default") continue;
                out.push(item);
              } else if (item.name === imported) {
                out.push({
                  ...item,
                  /** 当前模块对外使用的导出名。 */
                  name: entry.name,
                  /** 原始提供方模块中的本地声明名。 */
                  localName: item.localName ?? item.name
                });
              }
            }
          }
          dependencies.set(path, deps);
          return { out, cyclic };
        })();
        const resolved = pending.then(
          /**
           * 循环重导出不写入全局缓存，避免其他入口读到不完整的结果。
           * @param value - 本次解析结果及是否存在循环标记。
           */
          ({ out, cyclic }) => {
            if (cyclic) providers.delete(path);
            return out;
          }
        );
        providers.set(path, resolved);
        return resolved;
      }
      function inspect(path, source) {
        return resolve(path, [path], source);
      }
      build.onResolve(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /^jyostudio-overload:bindings$/
        },
        /** 为共享绑定表分配独立命名空间。 */
        () => ({
          /** 依赖的模块路径。 */
          path: LINK_MODULE,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "overload-link"
        })
      );
      build.onLoad(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /.*/,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "overload-link"
        },
        /** 提供仅在本次打包中共享的弱引用表。 */
        () => ({
          /** 交给 esbuild 继续处理的模块源码。 */
          contents: "export const slots = new WeakMap();",
          /** 用于解析此模块的加载器。 */
          loader: "js"
        })
      );
      build.onStart(
        /** 清空上轮分析并重置统计。 */
        () => {
          rawProviders.clear();
          providers.clear();
          dependencies.clear();
          reasons = Object.fromEntries(
            FALLBACK_REASONS.map(
              /**
               * 初始化每种回退原因的计数。
               * @param reason - 回退原因名称。
               */
              (reason) => [reason, 0]
            )
          );
          report = {
            /** 本轮识别到重载声明或导入的模块数。 */
            modules: 0,
            /** 识别到的本地固定签名重载声明数。 */
            declarations: 0,
            /** 静态改写为原始实现的调用点数。 */
            direct: 0,
            /** 生成运行时守卫的调用点数，不代表实际命中次数。 */
            guarded: 0,
            /** 跨文件守卫调用点数，已包含在 guarded 中。 */
            crossFile: 0,
            /** 识别到但交给原有分派器执行的调用点数。 */
            fallback: 0,
            /** 各回退原因对应的调用点数。 */
            reasons
          };
        }
      );
      build.onEnd(
        /** 向调用方报告本轮统计的副本。 */
        () => {
          onReport?.({ ...report, reasons: { ...reasons } });
        }
      );
      build.onLoad(
        {
          /** 由 esbuild 用于筛选模块路径的正则表达式。 */
          filter: /\.[cm]?[jt]sx?$/,
          /** 区分磁盘文件和插件虚拟模块的命名空间。 */
          namespace: "file"
        },
        /**
         * 加载源码并在存在可优化调用或导出时提交编辑结果。
         * @param input - 本次加载的文件信息，仅读取绝对路径 path。
         * @returns 包含源码、加载器及依赖路径的加载结果；未改写时交还后续加载器。
         */
        async ({ path }) => {
          const loader = loaderOf(path);
          if (!loader || !eligible(path)) return;
          const text = await readFile(path, "utf8");
          if (/[#@]\s*sourceMappingURL=/.test(text)) return;
          const imports = [];
          const watchFiles = /* @__PURE__ */ new Set([path]);
          const exports = bundle ? await inspect(path, text) : [];
          if (bundle && text.includes("import")) {
            const resolved = /* @__PURE__ */ new Map();
            for (const dep of importsOf(text, loader)) {
              let file = resolved.get(dep.path);
              if (!file) {
                const result2 = await build.resolve(dep.path, {
                  /** 触发模块解析的导入方式。 */
                  kind: "import-statement",
                  /** 发起导入的源码文件绝对路径。 */
                  importer: path,
                  /** 解析相对路径时使用的基准目录。 */
                  resolveDir: dirname(path),
                  /** 区分磁盘文件和插件虚拟模块的命名空间。 */
                  namespace: "file"
                });
                if (result2.errors.length || result2.external || result2.namespace !== "file" || !eligible(result2.path))
                  continue;
                file = result2.path;
                resolved.set(dep.path, file);
              }
              watchFiles.add(file);
              const entries = await inspect(file);
              for (const nestedDep of dependencies.get(file) ?? []) watchFiles.add(nestedDep);
              for (const entry of entries) {
                if (entry.name === dep.name)
                  imports.push({
                    ...entry,
                    /** 导入名称在调用方文件中的本地绑定名。 */
                    local: dep.local
                  });
              }
            }
          }
          if (!imports.length && !text.includes("@jyostudio/overload")) return;
          const result = transform(text, loader, imports, exports, options.profile);
          if (!result) return;
          report.modules++;
          report.declarations += result.declarations;
          report.direct += result.direct;
          report.guarded += result.guarded;
          report.crossFile += result.crossFile;
          report.fallback += result.fallback;
          for (const reason of FALLBACK_REASONS) reasons[reason] += result.reasons[reason];
          if (!result.direct && !result.guarded && !result.linked) return;
          let contents = result.code.toString();
          if (build.initialOptions.sourcemap) {
            const map = result.code.generateMap({
              /** 源码映射中记录的原始文件名。 */
              source: basename(path),
              /** 将原始文本嵌入源码映射，便于调试。 */
              includeContent: true,
              /** 按字符保留位置映射，便于定位改写前的调用。 */
              hires: true
            });
            contents += "\n//# sourceMappingURL=" + map.toUrl() + "\n";
          }
          return {
            /** 交给 esbuild 继续处理的模块源码。 */
            contents,
            /** 用于解析此模块的加载器。 */
            loader,
            /** 解析相对路径时使用的基准目录。 */
            resolveDir: dirname(path),
            /** 增量构建时需要监视的源文件与依赖路径。 */
            watchFiles: [...watchFiles]
          };
        }
      );
    }
  };
}
export {
  overloadPlugin as default
};
//# sourceMappingURL=esbuild.js.map
