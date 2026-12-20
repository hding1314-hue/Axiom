// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
function isType(type, v) {
  switch (type) {
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    case 'array': return Array.isArray(v);
    case 'string': return typeof v === 'string';
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'integer': return typeof v === 'number' && Number.isInteger(v);
    case 'boolean': return typeof v === 'boolean';
    case 'null': return v === null;
    default: return true;
  }
}

export function validateSchema(schema, value, rootName = 'arguments') {
  const errors = [];
  const walk = (s, v, loc) => {
    if (!s || typeof s !== 'object') return;
    if (s.type) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some(t => isType(t, v))) {
        const got = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
        errors.push(loc + ' 类型应为 ' + types.join(' | ') + '，实际为 ' + got);
        return;
      }
    }
    if (Array.isArray(s.enum) && !s.enum.some(x => x === v)) errors.push(loc + ' 必须是枚举值之一: ' + s.enum.slice(0, 20).join(', '));
    if (typeof v === 'number') {
      if (s.minimum !== undefined && v < s.minimum) errors.push(loc + ' 必须 ≥ ' + s.minimum);
      if (s.maximum !== undefined && v > s.maximum) errors.push(loc + ' 必须 ≤ ' + s.maximum);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) errors.push(loc + ' 至少需要 ' + s.minItems + ' 项');
      if (s.maxItems !== undefined && v.length > s.maxItems) errors.push(loc + ' 最多 ' + s.maxItems + ' 项');
      if (s.items) v.slice(0, 500).forEach((x, i) => walk(s.items, x, loc + '[' + i + ']'));
      if (v.length > 500) errors.push(loc + ' 项数过多');
    }
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      if (Array.isArray(s.required)) for (const k of s.required) if (!(k in v)) errors.push(loc + ' 缺少必填字段 ' + k);
      if (s.properties) {
        for (const k of Object.keys(v)) {
          if (k in s.properties) walk(s.properties[k], v[k], loc + '.' + k);
          else if (s.additionalProperties === false) errors.push(loc + ' 含未声明字段 ' + k);
        }
      }
    }
  };
  walk(schema, value, rootName);
  return [...new Set(errors)];
}
