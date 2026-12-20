/**
 * Lightweight, zero-dependency CSS block & value tokenizer for the userland
 * CSS Parser Extensions meta-polyfill.
 *
 * Preserves comments, quoted strings, escapes, and balanced ()[]{} blocks so
 * stylesheets can be inspected and transformed without bundling an external parser.
 */

export interface ParsedDeclaration {
  property: string;
  value: string;
  important: boolean;
  index: number;
}

export interface ParsedStyleRule {
  type: 'style';
  ruleId: number;
  selector: string;
  declarations: ParsedDeclaration[];
}

export interface ParsedAtRule {
  type: 'at-rule';
  ruleId: number;
  name: string;
  prelude: string;
  body: ParsedRule[] | null;
  rawBlock: string | null;
}

export type ParsedRule = ParsedStyleRule | ParsedAtRule;

export interface ParsedFunctionCall {
  name: string;
  rawArgs: string;
  args: string[];
  start: number;
  end: number;
}

/**
 * Strip CSS comments outside quoted strings while keeping string contents intact.
 */
export function stripComments(css: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;

  while (i < css.length) {
    const ch = css[i];

    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Find the matching closing brace/paren/bracket starting at openIndex.
 */
export function findMatchingClose(text: string, openIndex: number, openChar: string, closeChar: string): number {
  let depth = 0;
  let quote: string | null = null;

  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Parse a CSS stylesheet or nested rule list into StyleRules and AtRules.
 */
export function parseRules(css: string, ruleIdCounter: { next: number }): ParsedRule[] {
  const clean = stripComments(css);
  const rules: ParsedRule[] = [];
  let i = 0;

  while (i < clean.length) {
    while (i < clean.length && /\s/.test(clean[i])) i++;
    if (i >= clean.length) break;

    if (clean[i] === '@') {
      const nameStart = i + 1;
      let cursor = nameStart;
      while (cursor < clean.length && /[a-zA-Z0-9_-]/.test(clean[cursor])) cursor++;
      const name = clean.slice(nameStart, cursor).toLowerCase();

      let quote: string | null = null;
      let parenDepth = 0;
      let endIdx = cursor;
      while (endIdx < clean.length) {
        const ch = clean[endIdx];
        if (quote) {
          if (ch === '\\') {
            endIdx += 2;
            continue;
          }
          if (ch === quote) quote = null;
          endIdx++;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          endIdx++;
          continue;
        }
        if (ch === '(') parenDepth++;
        else if (ch === ')' && parenDepth > 0) parenDepth--;
        else if (parenDepth === 0 && (ch === '{' || ch === ';')) break;
        endIdx++;
      }

      const prelude = clean.slice(cursor, endIdx).trim();
      const ruleId = ruleIdCounter.next++;

      if (endIdx < clean.length && clean[endIdx] === ';') {
        rules.push({
          type: 'at-rule',
          ruleId,
          name,
          prelude,
          body: null,
          rawBlock: null,
        });
        i = endIdx + 1;
      } else if (endIdx < clean.length && clean[endIdx] === '{') {
        const closeIdx = findMatchingClose(clean, endIdx, '{', '}');
        const inner = closeIdx === -1 ? clean.slice(endIdx + 1) : clean.slice(endIdx + 1, closeIdx);
        const isGroupRule =
          name === 'media' ||
          name === 'supports' ||
          name === 'container' ||
          name === 'layer' ||
          name === 'scope' ||
          name === 'starting-style';

        rules.push({
          type: 'at-rule',
          ruleId,
          name,
          prelude,
          body: isGroupRule ? parseRules(inner, ruleIdCounter) : null,
          rawBlock: inner,
        });
        i = closeIdx === -1 ? clean.length : closeIdx + 1;
      } else {
        i = clean.length;
      }
      continue;
    }

    // Qualified style rule
    let quote: string | null = null;
    let braceIdx = i;
    while (braceIdx < clean.length) {
      const ch = clean[braceIdx];
      if (quote) {
        if (ch === '\\') {
          braceIdx += 2;
          continue;
        }
        if (ch === quote) quote = null;
        braceIdx++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        braceIdx++;
        continue;
      }
      if (ch === '{') break;
      braceIdx++;
    }

    if (braceIdx >= clean.length) break;
    const selector = clean.slice(i, braceIdx).trim();
    const closeIdx = findMatchingClose(clean, braceIdx, '{', '}');
    const blockContent = closeIdx === -1 ? clean.slice(braceIdx + 1) : clean.slice(braceIdx + 1, closeIdx);

    rules.push({
      type: 'style',
      ruleId: ruleIdCounter.next++,
      selector,
      declarations: parseDeclarations(blockContent),
    });

    i = closeIdx === -1 ? clean.length : closeIdx + 1;
  }

  return rules;
}

/**
 * Parse a declaration block into structured declarations.
 */
export function parseDeclarations(block: string): ParsedDeclaration[] {
  const result: ParsedDeclaration[] = [];
  const parts = splitTopLevel(block, ';');
  let index = 0;

  for (const rawPart of parts) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;

    // Find top-level colon
    let colonIdx = -1;
    let quote: string | null = null;
    let parenDepth = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '(') parenDepth++;
      else if (ch === ')' && parenDepth > 0) parenDepth--;
      else if (ch === ':' && parenDepth === 0) {
        colonIdx = i;
        break;
      }
    }

    if (colonIdx === -1) continue;

    const property = trimmed.slice(0, colonIdx).trim();
    let value = trimmed.slice(colonIdx + 1).trim();
    let important = false;

    const impMatch = /\s*!important\s*$/i.exec(value);
    if (impMatch) {
      important = true;
      value = value.slice(0, impMatch.index).trim();
    }

    if (property) {
      result.push({ property, value, important, index: index++ });
    }
  }

  return result;
}

/**
 * Split a string by a top-level delimiter character (ignoring quotes & parens/brackets).
 */
export function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === '{') braceDepth++;
    else if (ch === '}' && braceDepth > 0) braceDepth--;
    else if (ch === delimiter && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(input.slice(start));
  return parts;
}

/**
 * Split a CSS value into top-level whitespace-separated component values
 * (preserving functional notations like calc(...) as single items).
 */
export function splitWhitespaceValues(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < value.length) {
        current += value[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      current += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      current += ch;
      continue;
    }
    if (/\s/.test(ch) && parenDepth === 0) {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }

  if (current) tokens.push(current);
  return tokens;
}

/**
 * Find all occurrences of registered function calls in a CSS value or prelude,
 * returning innermost-first or outermost-first spans.
 */
export function findFunctionCalls(text: string, allowedNames: ReadonlySet<string>): ParsedFunctionCall[] {
  const calls: ParsedFunctionCall[] = [];
  let quote: string | null = null;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }

    if (/[a-zA-Z_-]/.test(ch)) {
      const prev = i > 0 ? text[i - 1] : '';
      const isIdentBoundary = prev === '' || !/[a-zA-Z0-9_-]/.test(prev);
      if (isIdentBoundary) {
        let j = i;
        while (j < text.length && /[a-zA-Z0-9_-]/.test(text[j])) j++;
        const ident = text.slice(i, j);
        if (text[j] === '(' && allowedNames.has(ident)) {
          const closeIdx = findMatchingClose(text, j, '(', ')');
          if (closeIdx !== -1) {
            const rawArgs = text.slice(j + 1, closeIdx).trim();
            const args = rawArgs === '' ? [] : splitTopLevel(rawArgs, ',').map((a) => a.trim());
            calls.push({
              name: ident,
              rawArgs,
              args,
              start: i,
              end: closeIdx + 1,
            });
            i = closeIdx + 1;
            continue;
          }
        }
        i = j;
        continue;
      }
    }
    i++;
  }

  return calls;
}

/**
 * Replace standalone registered keyword tokens outside quotes, identifiers,
 * and function names.
 */
export function replaceStandaloneKeywords(
  value: string,
  allowedKeywords: ReadonlySet<string>,
  replacer: (keyword: string, occurrenceIndex: number) => string
): { value: string; matched: boolean } {
  if (allowedKeywords.size === 0) return { value, matched: false };

  let out = '';
  let quote: string | null = null;
  let i = 0;
  let occurrenceIndex = 0;
  let matched = false;

  while (i < value.length) {
    const ch = value[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < value.length) {
        out += value[++i];
      } else if (ch === quote) {
        quote = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if (/[a-zA-Z_-]/.test(ch)) {
      const prev = i > 0 ? value[i - 1] : '';
      const isStartBoundary = prev === '' || !/[a-zA-Z0-9_.-]/.test(prev);
      let j = i;
      while (j < value.length && /[a-zA-Z0-9_-]/.test(value[j])) j++;
      const ident = value.slice(i, j);
      const next = j < value.length ? value[j] : '';
      const isEndBoundary = next !== '(' && (next === '' || !/[a-zA-Z0-9_-]/.test(next));

      if (isStartBoundary && isEndBoundary && allowedKeywords.has(ident)) {
        matched = true;
        out += replacer(ident, occurrenceIndex++);
      } else {
        out += ident;
      }
      i = j;
      continue;
    }

    out += ch;
    i++;
  }

  return { value: out, matched };
}

/**
 * Replace a pseudo-class (e.g. `:blank` or `:heading`) in a selector list
 * without matching longer names like `:blank-state` or strings.
 */
export function replacePseudoClassInSelector(
  selector: string,
  pseudoClass: string,
  replacement: string
): string {
  let out = '';
  let quote: string | null = null;
  let i = 0;

  while (i < selector.length) {
    const ch = selector[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < selector.length) {
        out += selector[++i];
      } else if (ch === quote) {
        quote = null;
      }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if (selector.startsWith(pseudoClass, i)) {
      const prev = i > 0 ? selector[i - 1] : '';
      const afterIdx = i + pseudoClass.length;
      const next = afterIdx < selector.length ? selector[afterIdx] : '';
      // Ensure it is not `::pseudo` (double colon) and not followed by ident chars or `(`
      if (prev !== ':' && !/[a-zA-Z0-9_-]/.test(next) && next !== '(') {
        out += replacement;
        i = afterIdx;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}
