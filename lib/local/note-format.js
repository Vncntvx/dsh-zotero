/**
 * Research notes travel to Zotero as HTML: the note field is HTML, Zotero
 * performs no format conversion on writes, and markdown text stored verbatim
 * renders as raw markup (the failure mode community integrations hit). The
 * plugin therefore converts the model's markdown itself, under a restricted
 * grammar with one absolute rule: anything the grammar does not recognize is
 * HTML-escaped and shown as literal text. There is no raw-HTML passthrough,
 * no attribute inventing, and no scheme outside `https://`, `http://` and
 * `zotero://` can become a link, so a hostile or merely confused model
 * output degrades to visible text, never to markup.
 *
 * The grammar (documented for users in `docs/tools.md`):
 * - paragraphs: blank-line separated; soft-wrapped lines join with spaces;
 * - headings: ATX `#`–`####`; five or more hashes stay literal text;
 * - emphasis: `**bold**` and `*italic*`; `_underscore_` stays literal so
 *   identifiers like `max_export_refs` survive research notes;
 * - highlights: `==highlight==` mapped to `<mark>`;
 * - math: `$$` blocks mapped to `<math-display>` and `$math$` spans mapped to
 *   `<math-inline>` for native Zotero 7+ KaTeX rendering;
 * - code: `` `spans` `` and ``` fenced blocks; no formatting inside;
 * - links: `[text](url)` with `https://`, `http://` or `zotero://` URLs;
 *   other schemes render as literal text;
 * - lists: `-`/`*` bullets and `1.`/`1)` numbers, one nesting level;
 *   task list items `- [ ]` / `- [x]` map to `<ul class="task-list">` with
 *   `<li class="task-list-item"><input type="checkbox" ... />`;
 * - quotes: `>` lines, one paragraph per block;
 * - tables: pipe tables with a `---` separator row; without one, the lines
 *   stay literal paragraph text;
 * - rules: `---` / `***` on their own line.
 *
 * The output is the block sequence only: Zotero wraps saved notes in its own
 * schema-versioned envelope, so this module never emits one.
 * @module dsh-zotero/note-format
 */
/** Escape a text run so it can only ever render as text, never as markup. */
export function escapeHtml(text) {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}
const INLINE_MATH_PATTERN = /(?<!\\|\$)\$(?!\s)((?:[^$\n\x00]|\\\$)+?)(?<!\\|\s)\$(?!\d|\$)/g;
const HIGHLIGHT_PATTERN = /(?<!=)==(?!=|\s)((?:[^=\n]|=(?!=))+?)(?<!\s)==(?!=)/g;
const CODE_RESTORE_PATTERN = /\x00CODE(\d+)\x00/g;
const MATH_RESTORE_PATTERN = /\x00MATH(\d+)\x00/g;
const LINK_RESTORE_PATTERN = /\x00LINK(\d+)\x00/g;
/**
 * Format inline text: extracts protected spans (inline code and inline math)
 * first so their delimiters and special characters (*, _, ==, <, >) are
 * immune to markdown markup, escapes remaining text, applies rich formatting,
 * and restores protected spans.
 */
function inlineFormatting(raw) {
    const codeTokens = [];
    let text = '';
    let rest = raw;
    // 1. Extract inline code spans
    for (;;) {
        const open = rest.indexOf('`');
        if (open === -1) {
            text += rest;
            break;
        }
        const close = rest.indexOf('`', open + 1);
        if (close === -1) {
            text += rest;
            break;
        }
        text += rest.slice(0, open);
        const tokenIndex = codeTokens.length;
        codeTokens.push(rest.slice(open + 1, close));
        text += `\x00CODE${tokenIndex}\x00`;
        rest = rest.slice(close + 1);
    }
    // 2. Extract inline math spans ($...$)
    const mathTokens = [];
    if (text.includes('$')) {
        text = text.replace(INLINE_MATH_PATTERN, (_, mathContent) => {
            const tokenIndex = mathTokens.length;
            mathTokens.push(mathContent);
            return `\x00MATH${tokenIndex}\x00`;
        });
    }
    // 3. Escape HTML of non-protected runs
    let formatted = escapeHtml(text);
    // 4. Inline rich markup
    const links = [];
    formatted = formatted.replace(LINK_PATTERN, (_match, label, href) => {
        const index = links.length;
        const literalHref = href
            .replace(CODE_RESTORE_PATTERN, (_token, token) => escapeHtml('`' + codeTokens[Number(token)] + '`'))
            .replace(MATH_RESTORE_PATTERN, (_token, token) => escapeHtml('$' + mathTokens[Number(token)] + '$'));
        links.push(`<a href="${literalHref}">${italic(bold(highlight(label)))}</a>`);
        return `\x00LINK${index}\x00`;
    });
    formatted = highlight(formatted);
    formatted = bold(formatted);
    formatted = italic(formatted);
    formatted = formatted.replace(LINK_RESTORE_PATTERN, (_match, index) => links[Number(index)]);
    // 5. Restore protected tokens (guarded against unnecessary global scans)
    if (codeTokens.length > 0) {
        formatted = formatted.replace(CODE_RESTORE_PATTERN, (_, indexStr) => {
            const idx = Number.parseInt(indexStr, 10);
            return `<code>${escapeHtml(codeTokens[idx] ?? '')}</code>`;
        });
    }
    if (mathTokens.length > 0) {
        formatted = formatted.replace(MATH_RESTORE_PATTERN, (_, indexStr) => {
            const idx = Number.parseInt(indexStr, 10);
            return `<math-inline>${escapeHtml(mathTokens[idx] ?? '')}</math-inline>`;
        });
    }
    return formatted;
}
function highlight(escaped) {
    return escaped.replace(HIGHLIGHT_PATTERN, '<mark>$1</mark>');
}
function bold(escaped) {
    return escaped.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}
function italic(escaped) {
    return escaped.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}
/** Only the documented schemes become anchors; everything else stays literal. */
const LINK_PATTERN = /\[([^\]\n]*)\]\((https?:\/\/[^)\s]+|zotero:\/\/[^)\s]+)\)/g;
const HEADING = /^(#{1,4})\s+(.*)$/;
const FENCE_OPEN = /^(`{3,})([^`]*)$/;
const MATH_BLOCK_OPEN = /^\s*\$\$(?!\$)(.*)$/;
const QUOTE = /^>\s?/;
const UNORDERED_ITEM = /^[-*]\s+/;
const ORDERED_ITEM = /^\d+[.)]\s+/;
const NESTED_ITEM = /^\s+([-*]|\d+[.)])\s+(.*)$/;
const TASK_MARKER = /^\[([ xX])\]\s+(.*)$/;
const RULE = /^\s*(-{3,}|\*{3,})\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
function isBlockStart(line) {
    return (HEADING.test(line) ||
        FENCE_OPEN.test(line) ||
        MATH_BLOCK_OPEN.test(line) ||
        QUOTE.test(line) ||
        UNORDERED_ITEM.test(line) ||
        ORDERED_ITEM.test(line) ||
        RULE.test(line));
}
/** Split one table row into trimmed cells; no escaped pipes, as the docs state. */
function tableCells(line) {
    const trimmed = line.trim();
    const bare = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed;
    const body = bare.endsWith('|') ? bare.slice(0, -1) : bare;
    return body.split('|').map((cell) => cell.trim());
}
function formatListItem(rawText, subListHtml = '', trailingHtml = '') {
    const taskMatch = TASK_MARKER.exec(rawText);
    if (taskMatch !== null) {
        const isChecked = taskMatch[1] === 'x' || taskMatch[1] === 'X';
        const body = taskMatch[2];
        const checkedAttr = isChecked ? ' checked=""' : '';
        const checkboxHtml = `<input type="checkbox"${checkedAttr} disabled="" /> `;
        return {
            isTask: true,
            html: `<li class="task-list-item">${checkboxHtml}${inlineFormatting(body)}${subListHtml}${trailingHtml}</li>`,
        };
    }
    return {
        isTask: false,
        html: `<li>${inlineFormatting(rawText)}${subListHtml}${trailingHtml}</li>`,
    };
}
function renderList(ordered, hasTask, innerHtml, start = '1') {
    const tag = ordered ? 'ol' : 'ul';
    const listClass = hasTask ? ' class="task-list"' : '';
    const startAttribute = ordered && start !== '1' ? ` start="${start}"` : '';
    return `<${tag}${startAttribute}${listClass}>${innerHtml}</${tag}>`;
}
/** One `$$`-delimited display-math block, starting at the opening line's match. */
function renderMathBlock(lines, index, mathBlock) {
    const firstLineRest = mathBlock[1].trim();
    if (firstLineRest.endsWith('$$')) {
        const mathContent = firstLineRest.slice(0, -2).trim();
        return { html: `<math-display>${escapeHtml(mathContent)}</math-display>`, nextIndex: index + 1 };
    }
    const math = [];
    if (firstLineRest !== '') {
        math.push(firstLineRest);
    }
    let cursor = index + 1;
    while (cursor < lines.length) {
        const curLine = lines[cursor];
        const trimmed = curLine.trim();
        if (trimmed === '$$') {
            cursor += 1;
            break;
        }
        if (trimmed.endsWith('$$')) {
            math.push(curLine.slice(0, curLine.lastIndexOf('$$')).trimEnd());
            cursor += 1;
            break;
        }
        math.push(curLine);
        cursor += 1;
    }
    return { html: `<math-display>${escapeHtml(math.join('\n'))}</math-display>`, nextIndex: cursor };
}
/** One run of `>`-quoted lines, joined into a single quoted paragraph. */
function renderQuoteBlock(lines, index) {
    const quoted = [];
    let cursor = index;
    while (cursor < lines.length && QUOTE.test(lines[cursor])) {
        quoted.push(lines[cursor].replace(QUOTE, ''));
        cursor += 1;
    }
    return {
        html: `<blockquote><p>${inlineFormatting(quoted.join(' '))}</p></blockquote>`,
        nextIndex: cursor,
    };
}
/** One list block (ordered or unordered), including nested items and trailing text. */
function renderListBlock(lines, index, unordered, ordered) {
    const marker = unordered ? UNORDERED_ITEM : ORDERED_ITEM;
    const items = [];
    let hasTaskItem = false;
    let cursor = index;
    while (cursor < lines.length && marker.test(lines[cursor])) {
        let item = lines[cursor].replace(marker, '');
        cursor += 1;
        const nested = [];
        const trailing = [];
        for (;;) {
            if (cursor >= lines.length || lines[cursor].trim() === '' || !/^\s+\S/.test(lines[cursor])) {
                break;
            }
            const nestedMatch = NESTED_ITEM.exec(lines[cursor]);
            if (nestedMatch !== null && trailing.length === 0) {
                nested.push({
                    ordered: /\d/.test(nestedMatch[1]),
                    text: nestedMatch[2],
                    start: nestedMatch[1].replace(/[.)]$/, ''),
                });
            }
            else if (nestedMatch !== null) {
                trailing.push(lines[cursor].trim());
            }
            else if (nested.length === 0) {
                item += ` ${lines[cursor].trim()}`;
            }
            else {
                trailing.push(lines[cursor].trim());
            }
            cursor += 1;
        }
        let subList = '';
        if (nested.length > 0) {
            const nestedItems = nested.map((n) => formatListItem(n.text));
            const nestedHasTask = nestedItems.some((n) => n.isTask);
            subList = renderList(nested[0].ordered, nestedHasTask, nestedItems.map((n) => n.html).join(''), nested[0].start);
        }
        const trailingHtml = trailing.length === 0 ? '' : `<p>${inlineFormatting(trailing.join(' '))}</p>`;
        const itemResult = formatListItem(item, subList, trailingHtml);
        if (itemResult.isTask)
            hasTaskItem = true;
        items.push(itemResult.html);
    }
    return {
        html: renderList(ordered, hasTaskItem, items.join(''), /^\d+/.exec(lines[index])?.[0]),
        nextIndex: cursor,
    };
}
/** One pipe table: the head row plus every following pipe-carrying row. */
function renderTableBlock(lines, index) {
    const head = tableCells(lines[index]);
    let cursor = index + 2;
    const rows = [];
    while (cursor < lines.length && lines[cursor].includes('|') && lines[cursor].trim() !== '') {
        rows.push(tableCells(lines[cursor]));
        cursor += 1;
    }
    const headHtml = head.map((cell) => `<th>${inlineFormatting(cell)}</th>`).join('');
    const bodyHtml = rows
        .map((row) => {
        const cells = head.map((_, column) => row[column] ?? '');
        return `<tr>${cells.map((cell) => `<td>${inlineFormatting(cell)}</td>`).join('')}</tr>`;
    })
        .join('');
    return {
        html: `<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`,
        nextIndex: cursor,
    };
}
/**
 * Convert research-note markdown to the HTML a Zotero note stores. Unknown
 * syntax never becomes markup: it is escaped and shown as written.
 */
export function markdownToNoteHtml(markdown) {
    // NUL never reaches the pipeline: it is the inline-token sentinel, so an
    // input that carried one could impersonate `\x00CODE0\x00` and have its
    // literal text replaced by the first code span's contents. Markdown gives
    // NUL no meaning; dropping it is the math pattern's own exclusion (`\x00`
    // in `INLINE_MATH_PATTERN`) applied once at the door for both sentinels.
    const lines = markdown.replaceAll('\r\n', '\n').replaceAll('\x00', '').split('\n');
    const blocks = [];
    let index = 0;
    while (index < lines.length) {
        const line = lines[index];
        if (line.trim() === '') {
            index += 1;
            continue;
        }
        const fence = FENCE_OPEN.exec(line);
        if (fence !== null) {
            const code = [];
            const closing = new RegExp('^`{' + fence[1].length + ',}\\s*$');
            index += 1;
            while (index < lines.length && !closing.test(lines[index])) {
                code.push(lines[index]);
                index += 1;
            }
            index += 1; // the closing fence, or the end of the input
            blocks.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
            continue;
        }
        const mathBlock = MATH_BLOCK_OPEN.exec(line);
        if (mathBlock !== null) {
            const block = renderMathBlock(lines, index, mathBlock);
            blocks.push(block.html);
            index = block.nextIndex;
            continue;
        }
        const heading = HEADING.exec(line);
        if (heading !== null) {
            const level = heading[1].length;
            blocks.push(`<h${level}>${inlineFormatting(heading[2])}</h${level}>`);
            index += 1;
            continue;
        }
        if (RULE.test(line)) {
            blocks.push('<hr/>');
            index += 1;
            continue;
        }
        if (QUOTE.test(line)) {
            const block = renderQuoteBlock(lines, index);
            blocks.push(block.html);
            index = block.nextIndex;
            continue;
        }
        const unordered = UNORDERED_ITEM.test(line);
        const ordered = ORDERED_ITEM.test(line);
        if (unordered || ordered) {
            const block = renderListBlock(lines, index, unordered, ordered);
            blocks.push(block.html);
            index = block.nextIndex;
            continue;
        }
        // A pipe table needs its separator row; without one the lines are plain
        // paragraph text (escaped), never a malformed table.
        if (line.includes('|') && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1])) {
            const block = renderTableBlock(lines, index);
            blocks.push(block.html);
            index = block.nextIndex;
            continue;
        }
        const paragraph = [];
        while (index < lines.length && lines[index].trim() !== '' && !isBlockStart(lines[index])) {
            paragraph.push(lines[index].trim());
            index += 1;
        }
        blocks.push(`<p>${inlineFormatting(paragraph.join(' '))}</p>`);
    }
    return blocks.join('\n');
}
//# sourceMappingURL=note-format.js.map