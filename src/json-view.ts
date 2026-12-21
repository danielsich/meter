/**
 * Render a real fragment of the loaded file as highlighted, linkable JSON.
 * Every key gets `data-k` so hovering it can light up the matching chart mark.
 * Pure string output; every value goes through escapeHtml.
 */
import { escapeHtml } from './validate.ts';
import { identifyingKeys, revealingKeys } from './exposure.ts';

export interface JsonViewOptions {
  /** Items shown per array before "… N more". */
  maxItems?: number;
  /** Nesting depth rendered before collapsing to {…} or […]. */
  maxDepth?: number;
  /** Keys rendered as collapsed even within depth. */
  collapse?: Set<string>;
}

const keyClass = (key: string) =>
  identifyingKeys.has(key) ? ' s-id' : revealingKeys.has(key) ? ' s-rv' : '';

function scalar(value: unknown, key: string | null): string {
  const cls =
    value === null ? 'n' : typeof value === 'string' ? 's' : typeof value === 'boolean' ? 'b' : 'num';
  const sens = key ? keyClass(key).replace('s-', 'v-') : '';
  return `<span class="j-${cls}${sens}">${escapeHtml(JSON.stringify(value))}</span>`;
}

export function renderJson(value: unknown, options: JsonViewOptions = {}): string {
  const maxItems = options.maxItems ?? 3;
  const maxDepth = options.maxDepth ?? 4;
  const collapse = options.collapse ?? new Set<string>();

  const walk = (v: unknown, depth: number, key: string | null, indent: string): string => {
    const inner = indent + '  ';
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      if (depth >= maxDepth || (key && collapse.has(key)))
        return `<span class="j-fold">[… ${v.length.toLocaleString('en-US')}]</span>`;
      const flat = v.every((x) => typeof x !== 'object' || x === null);
      const shown = v.slice(0, maxItems).map((x) => walk(x, depth + 1, key, inner));
      const rest = v.length - shown.length;
      const more = rest > 0 ? `<span class="j-more">… ${rest.toLocaleString('en-US')} more</span>` : '';
      if (flat) return `[${[...shown, more].filter(Boolean).join(', ')}]`;
      return `[\n${[...shown, more].filter(Boolean).map((s) => inner + s).join(',\n')}\n${indent}]`;
    }
    if (typeof v === 'object' && v !== null) {
      const entries = Object.entries(v).filter(([, x]) => x !== undefined);
      if (!entries.length) return '{}';
      if (depth >= maxDepth || (key && collapse.has(key))) return '<span class="j-fold">{…}</span>';
      const lines = entries.map(([k, x]) => {
        const attr = escapeHtml(k);
        return `${inner}<span class="j-k${keyClass(k)}" data-k="${attr}">"${attr}"</span>: ${walk(x, depth + 1, k, inner)}`;
      });
      return `{\n${lines.join(',\n')}\n${indent}}`;
    }
    return scalar(v, key);
  };
  return walk(value, 0, null, '');
}
