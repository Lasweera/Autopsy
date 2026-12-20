import { ImportError } from './common.js';

/**
 * Just enough of HCL to find blocks, their simple attributes and references.
 * Nothing is evaluated.
 */
export interface Token {
  kind: 'name' | 'string' | 'number' | 'punct';
  value: string;
  line: number;
  /** `type.name` references written inside a string or heredoc. */
  refs?: string[];
}

export interface Block {
  type: string;
  labels: string[];
  line: number;
  body: Token[];
}

const REFERENCE = /(?<![\w.])([a-z]+_\w+)\.([A-Za-z_][\w-]*)/g;
const referencesIn = (value: string) =>
  [...value.matchAll(/\$\{([^}]*)/g)].flatMap(([, inner]) =>
    [...inner.matchAll(REFERENCE)].map((m) => `${m[1]}.${m[2]}`),
  );

const bad = (line: number, what: string): never => {
  throw new ImportError('INVALID_HCL', `${what} at line ${line}`);
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  let i = 0;
  const push = (kind: Token['kind'], value: string, refs?: string[]) =>
    tokens.push({ kind, value, line, refs });
  const advance = (to: number) => {
    for (; i < to; i++) if (source[i] === '\n') line++;
  };
  const sticky = (pattern: RegExp) => {
    pattern.lastIndex = i;
    return pattern.exec(source);
  };

  while (i < source.length) {
    const c = source[i];
    const two = source.slice(i, i + 2);
    if (/\s/.test(c)) {
      advance(i + 1);
    } else if (c === '#' || two === '//') {
      const end = source.indexOf('\n', i);
      advance(end < 0 ? source.length : end);
    } else if (two === '/*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) bad(line, 'Unclosed comment');
      advance(end + 2);
    } else if (c === '"') {
      const end = closingQuote(source, i);
      if (end < 0) bad(line, 'Unclosed string');
      const value = source.slice(i + 1, end);
      push('string', value, referencesIn(value));
      advance(end + 1);
    } else if (two === '<<') {
      const start = sticky(/<<-?([A-Za-z_]\w*)\r?\n/y) ?? bad(line, 'Bad <<');
      const close = new RegExp(`^[ \\t]*${start[1]}[ \\t]*\\r?$`, 'gm');
      close.lastIndex = i + start[0].length;
      const end = close.exec(source) ?? bad(line, 'Unclosed heredoc');
      const value = source.slice(i + start[0].length, end.index);
      push('string', '', referencesIn(value));
      advance(end.index + end[0].length);
    } else {
      const name = sticky(/[A-Za-z_][\w-]*/y);
      const number = name ? null : sticky(/\d+(\.\d+)?/y);
      const value = name?.[0] ?? number?.[0] ?? c;
      push(name ? 'name' : number ? 'number' : 'punct', value);
      advance(i + value.length);
    }
  }
  return tokens;
}

/** The quote that ends the string at `start`, skipping `${ "..." }`. */
function closingQuote(source: string, start: number): number {
  // Each entry is the brace depth of an open interpolation.
  const open: number[] = [];
  let inString = true;
  for (let i = start + 1; i < source.length; i++) {
    const c = source[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '\n' && !open.length) return -1;
      else if (c === '$' && source[i + 1] === '{') {
        open.push(0);
        inString = false;
        i++;
      } else if (c === '"') {
        if (!open.length) return i;
        inString = false;
      }
    } else if (c === '"') inString = true;
    else if (c === '{') open[open.length - 1]++;
    else if (c === '}') {
      if (open[open.length - 1] === 0) {
        open.pop();
        inString = true;
      } else open[open.length - 1]--;
    }
  }
  return -1;
}

/** The top-level blocks of a file. */
export function parseBlocks(source: string): Block[] {
  const tokens = tokenize(source);
  const blocks: Block[] = [];
  let i = 0;
  while (i < tokens.length) {
    const first = tokens[i];
    if (first.kind !== 'name') bad(first.line, 'Expected a block');
    const labels: string[] = [];
    let at = i + 1;
    while (tokens[at]?.kind === 'string' || tokens[at]?.kind === 'name') {
      labels.push(tokens[at++].value);
    }
    if (tokens[at]?.value !== '{') bad(first.line, 'Expected a block');
    let depth = 0;
    let end = at;
    for (; end < tokens.length; end++) {
      if (tokens[end].kind !== 'punct') continue;
      if (tokens[end].value === '{') depth++;
      else if (tokens[end].value === '}' && --depth === 0) break;
    }
    if (depth) bad(first.line, 'Unclosed block');
    blocks.push({
      type: first.value,
      labels,
      line: first.line,
      body: tokens.slice(at + 1, end),
    });
    i = end + 1;
  }
  return blocks;
}

/** `name = literal` written directly in the block, not in a nested one. */
export function literal(block: Block, name: string): string | undefined {
  let depth = 0;
  const { body } = block;
  for (let i = 0; i < body.length; i++) {
    const { kind, value } = body[i];
    if (kind === 'punct') {
      if ('{[('.includes(value)) depth++;
      else if ('}])'.includes(value)) depth--;
      continue;
    }
    if (depth || value !== name || body[i + 1]?.value !== '=') continue;
    const given = body[i + 2];
    const after = body[i + 3];
    // Part of a longer expression, so its value is not known.
    if (after && after.kind === 'punct') return undefined;
    return given?.kind === 'name' || given?.kind === 'number'
      ? given.value
      : undefined;
  }
  return undefined;
}

/** Every `type.name` the block mentions. */
export function references(block: Block): Set<string> {
  const found = new Set<string>();
  const { body } = block;
  body.forEach((token, i) => {
    token.refs?.forEach((ref) => found.add(ref));
    if (
      token.kind === 'name' &&
      body[i + 1]?.value === '.' &&
      body[i + 2]?.kind === 'name' &&
      body[i - 1]?.value !== '.'
    ) {
      found.add(`${token.value}.${body[i + 2].value}`);
    }
  });
  return found;
}
