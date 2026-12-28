/**
 * Parse image references with the host's pinned GFM/math grammar.
 *
 * The host's `parseGfmWithMath` is not exported from `/client`, so this module
 * uses a checked-in copy of the host math extension. Math is a node only when
 * KaTeX parses it, exactly as the renderer decides; an invalid formula leaves
 * its image syntax to GFM and the walk below extracts it.
 */
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { math as hostMath, mathFromMarkdown as hostMathFromMarkdown, } from '../sources/vendor/host-math.js';
import { artifactImageName } from '../artifact-images.js';
export function markdownImageReferences(markdown) {
    const root = fromMarkdown(markdown, {
        extensions: [gfm({ singleTilde: false }), hostMath(markdown)],
        mdastExtensions: [gfmFromMarkdown(), hostMathFromMarkdown()],
    });
    const definitions = new Map();
    const visit = (node, action) => {
        action(node);
        if ('children' in node)
            for (const child of node.children)
                visit(child, action);
    };
    visit(root, (node) => {
        if (node.type === 'definition') {
            const identifier = node.identifier.toUpperCase();
            if (!definitions.has(identifier))
                definitions.set(identifier, node.url);
        }
    });
    const names = new Set();
    visit(root, (node) => {
        const destination = node.type === 'image'
            ? node.url
            : node.type === 'imageReference'
                ? definitions.get(node.identifier.toUpperCase())
                : undefined;
        if (destination === undefined)
            return;
        const name = artifactImageName(destination);
        if (name !== undefined)
            names.add(name);
        else if (/^(?:\.\/)?images\//u.test(destination))
            throw new Error('The Markdown contains an invalid local figure reference');
    });
    return [...names].sort();
}
//# sourceMappingURL=markdown-images.js.map