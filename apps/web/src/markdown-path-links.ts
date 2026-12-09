import {
  PROSE_PATH_PATTERN,
  prosePathFromMatch,
  prosePathLinkCandidate,
} from "@t3tools/shared/markdownLinks";
import {
  findAndReplaceText,
  type MarkdownNode,
  type TextMatch,
} from "~/vendor/hast-find-and-replace";

/**
 * absolute and `~/` paths written in prose become the same file link an inline code path gets.
 * The renderer resolves the link from the `dataPathLink` text, exactly as it does a code span.
 */

const PATH_AUTOLINK_IGNORED_TAGS = new Set(["a", "code", "pre"]);

/**
 * upstream links absolute prose paths itself (`linkText` in `wordsHast`, which runs before this
 * pass). Those links have no source position, no property but `href`, and their text is their
 * href; marking them like ours keeps one renderer and the plain-path copy for every prose path.
 */
function markUpstreamProsePathLinks(node: MarkdownNode): void {
  if (node.type === "element" && node.tagName === "a") {
    const [only, ...rest] = node.children ?? [];
    const properties = node.properties ?? {};
    const href = properties.href;
    if (
      node.position === undefined &&
      Object.keys(properties).length === 1 &&
      typeof href === "string" &&
      rest.length === 0 &&
      only?.type === "text" &&
      only.value === href &&
      prosePathLinkCandidate(href) !== null
    ) {
      node.properties = { ...properties, dataPathLink: href };
    }
    return;
  }
  node.children?.forEach(markUpstreamProsePathLinks);
}

/** absolute and `~/` prose paths as file links, on the chat's hast before sanitizing. */
export function rehypePathAutolinks() {
  return (tree: MarkdownNode) => {
    markUpstreamProsePathLinks(tree);
    findAndReplaceText(
      tree,
      PROSE_PATH_PATTERN,
      (matched: string, match: TextMatch) => {
        const target = prosePathFromMatch(matched, match.input[match.index - 1]);
        if (target === null) return false;
        const link: MarkdownNode = {
          type: "element",
          tagName: "a",
          properties: { href: target, dataPathLink: target },
          children: [{ type: "text", value: target }],
        };
        const rest = matched.slice(target.length);
        return rest ? [link, { type: "text", value: rest }] : link;
      },
      PATH_AUTOLINK_IGNORED_TAGS,
    );
  };
}
