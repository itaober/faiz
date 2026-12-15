import { mdxTodoListsToMarkdown, unescapeMarkdown } from '../mdx-editing.ts';
import { mdxImagesToMarkdown } from '../post-images.ts';

/**
 * Markdown/MDX → plain text for indexing. Reuses the editor converters so
 * checkbox/TodoList labels, image alts and inline <Link> text are surfaced
 * (rather than dropped) before stripping the remaining markup.
 */
export const toSearchText = (markdown?: string) => {
  const md = mdxImagesToMarkdown(mdxTodoListsToMarkdown(markdown ?? ''));
  const literals: string[] = [];
  // Protect labels through the surrounding link/tag cleanup. A literal delimiter gets its own slot.
  const text = md
    .replace(
      /```[\s\S]*?```|`[^`]*`|!\[((?:\\.|[^\\\]\n])*)\]\([^)]*\)|\uE000/g,
      (token, alt?: string) => {
        if (token.startsWith('`')) return ' ';
        const index = literals.push(alt === undefined ? token : unescapeMarkdown(alt)) - 1;
        return `\uE000${index}\uE000`;
      },
    )
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // link → text
    .replace(/<[^>]+>/g, ' ') // residual tags
    .replace(/(?:^|\n)[ \t]*[-*+][ \t]+(?:\[[ xX]\][ \t]*)?/g, ' ') // list / task markers
    .replace(/(?<!\\)[>#*_~`|]+/g, ' '); // markdown punctuation, unless escaped
  return unescapeMarkdown(text)
    .replace(/\uE000(\d+)\uE000/g, (_, index) => literals[Number(index)])
    .replace(/\s+/g, ' ')
    .trim();
};
