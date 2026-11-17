import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** Parse the renderer's list grammar without visual mixed-list splitting. */
export function parseListSource(source: string): Root {
  return fromMarkdown(source, {
    extensions: [gfm(), { disable: { null: ["setextUnderline"] } }],
    mdastExtensions: [gfmFromMarkdown()],
  });
}
