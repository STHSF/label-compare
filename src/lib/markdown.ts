/**
 * These exports store Markdown on a single line. Restore the breaks that
 * headings, lists, and tables need before rendering.
 */
export function prepareMarkdown(source: string): string {
  let text = source.replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  text = text.replace(/([^\n])[ \t]+(#{1,6})[ \t]+/g, "$1\n\n$2 ");
  text = text.replace(/\|\s+\|/g, "|\n|");
  text = text.replace(/^([^\n|]+?)\s+(\|.+\|)\s*$/gm, "$1\n\n$2");
  text = text.replace(/([。！？：:])[ \t]+-[ \t]+/g, "$1\n- ");
  text = text.replace(/(\n#{1,6}[^\n]*?)[ \t]+-[ \t]+/g, "$1\n- ");

  return text;
}
