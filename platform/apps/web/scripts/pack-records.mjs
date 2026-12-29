import { deflateRawSync, inflateRawSync } from "node:zlib";

/** Shorter records stay as they are: unpacking them would save little. */
const SMALLEST = 8 * 1024;
const UNPACK = "gefiUnpackRecord";
const LITERAL = /JSON\.parse\(('(?:[^'\\]|\\[^])*'|"(?:[^"\\]|\\[^])*"|`(?:[^`\\$]|\\[^]|\$(?!\{))*`)\)/g;

/**
 * Compress the large JSON records in the server code, which the bundler stores as JSON.parse("…").
 * A page unpacks its record when it first loads it, and JSON.parse then gets the same text as before.
 * @param {string} code An ES module.
 * @returns {{ code: string, records: number }}
 */
export function packRecords(code) {
  if (code.includes(UNPACK)) throw new Error(`The server code already contains ${UNPACK}.`);
  let records = 0;
  const packed = code.replace(LITERAL, (whole, literal) => {
    if (literal.length < SMALLEST) return whole;
    const text = new Function(`"use strict";return ${literal}`)();
    JSON.parse(text);
    const bytes = deflateRawSync(text, { level: 9 });
    // Text that UTF-8 cannot carry stays as it is.
    if (inflateRawSync(bytes).toString("utf8") !== text) return whole;
    records++;
    return `JSON.parse(${UNPACK}("${bytes.toString("base64")}"))`;
  });
  if (!records) return { code, records };
  return { records, code: `import{Buffer as ${UNPACK}Buffer}from"node:buffer";import{inflateRawSync as ${UNPACK}Inflate}from"node:zlib";`
    + `const ${UNPACK}=(text)=>${UNPACK}Inflate(${UNPACK}Buffer.from(text,"base64")).toString("utf8");\n${packed}` };
}
