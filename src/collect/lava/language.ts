/** The words of Lava itself: filters, tags, and the commands an administrator must allow. */
import { attributesAbove, classesIn, maskCode, methodsIn, splitArguments, summaryAbove } from "./csharp.ts";
import type { SourceFile } from "./places.ts";

export type LavaWord = {
  id: string;
  name: string;
  /** filter, tag (no end tag), block (needs an end tag), or shortcode. */
  kind: "filter" | "tag" | "block" | "shortcode";
  about: string;
  /** Filter inputs after the piped value: least and most. */
  inputs?: [number, number];
  /** The name to allow under Enabled Lava Commands. */
  permission?: string;
  file: string;
};

/** Inputs of the basic Liquid filters, which come from the Fluid library. Least and most. */
const BASIC_FILTERS: Record<string, [number, number, string]> = {
  Abs: [0, 0, "Makes a number positive."], Append: [1, 1, "Adds text to the end."], AtLeast: [1, 1, "Raises a number to a minimum."], AtMost: [1, 1, "Lowers a number to a maximum."],
  Capitalize: [0, 0, "Makes the first letter a capital."], Ceiling: [0, 0, "Rounds a number up."], Compact: [0, 0, "Removes empty items from a list."], Concat: [1, 1, "Joins two lists."],
  Date: [0, 1, "Formats a date."], Default: [1, 2, "Gives a value to use when there is none."], DividedBy: [1, 1, "Divides a number."], Downcase: [0, 0, "Makes text lower case."],
  Escape: [0, 0, "Makes text safe to show in HTML."], EscapeDataString: [0, 0, "Makes text safe to use in a web address."], EscapeOnce: [0, 0, "Makes text safe for HTML without escaping it twice."],
  First: [0, 0, "Gets the first item of a list."], Floor: [0, 0, "Rounds a number down."], Join: [0, 1, "Joins the items of a list into one text."], Last: [0, 0, "Gets the last item of a list."],
  Map: [1, 1, "Gets one property of every item in a list."], Minus: [1, 1, "Subtracts a number."], Modulo: [1, 1, "Gets the remainder of a division."], NewlineToBr: [0, 0, "Turns line breaks into <br /> tags."],
  Plus: [1, 1, "Adds a number."], Prepend: [1, 1, "Adds text to the start."], Remove: [1, 1, "Removes every match of a text."], RemoveFirst: [1, 1, "Removes the first match of a text."],
  Replace: [1, 2, "Replaces every match of a text."], ReplaceFirst: [1, 2, "Replaces the first match of a text."], Reverse: [0, 0, "Reverses a list."], Round: [0, 1, "Rounds a number."], Size: [0, 0, "Gets the length of a text or list."],
  Slice: [1, 2, "Gets part of a text or list."], Sort: [0, 1, "Sorts a list."], SortNatural: [0, 1, "Sorts a list without looking at capitals."], Split: [1, 1, "Splits text into a list."], StripHtml: [0, 0, "Removes HTML tags."],
  StripNewlines: [0, 0, "Removes line breaks."], Times: [1, 1, "Multiplies a number."], Truncate: [0, 2, "Shortens text to a number of characters."], TruncateWords: [0, 2, "Shortens text to a number of words."],
  UnescapeDataString: [0, 0, "Reads text from a web address."], Uniq: [0, 0, "Removes repeated items."], Upcase: [0, 0, "Makes text upper case."], Where: [1, 3, "Keeps the items of a list that match."],
};

export function findLanguage(files: readonly SourceFile[]): LavaWord[] {
  const words = new Map<string, LavaWord>();
  for (const { path, text } of files) {
    if (/^Rock(?:\.Lava|\.Lava\.Shared)?\/(?:Lava\/)?Filters\//.test(path)) {
      const mask = maskCode(text);
      for (const method of methodsIn(mask)) {
        const header = mask.slice(method.at, method.start);
        if (!/^\s*public\s+static\b/.test(header) || /^_|^Equals$/.test(method.name)) continue;
        const attributes = attributesAbove(text, mask, method.at);
        if (attributes.some((attribute) => attribute.type === "Obsolete" || attribute.type === "LavaHidden")) continue;
        const parameters = splitArguments(method.parameters, method.parameters, 0, method.parameters.length).filter((parameter) => !/ILavaRenderContext|\bContext\b/.test(parameter));
        const rest = parameters.slice(1);
        const least = rest.filter((parameter) => !/=|\bparams\b/.test(parameter)).length;
        const most = rest.some((parameter) => /\bparams\b/.test(parameter)) ? 99 : rest.length;
        const id = `filter/${method.name.toLowerCase()}`;
        const known = words.get(id);
        const about = summaryAbove(text, mask, method.at).slice(0, 240);
        words.set(id, { id, name: known?.name ?? method.name, kind: "filter", about: known?.about || about, inputs: [Math.min(known?.inputs?.[0] ?? least, least), Math.max(known?.inputs?.[1] ?? most, most)], file: known?.file ?? path });
      }
    } else if (/^Rock\/Lava\/(?:Blocks|Shortcodes)\//.test(path)) {
      const mask = maskCode(text);
      for (const item of classesIn(mask)) {
        const base = /\b(Lava(?:Tag|Block|Shortcode)Base)\b/.exec(item.bases)?.[1];
        if (!base) continue;
        const body = text.slice(item.start, item.end);
        const named = /SourceElementName\s*(?:=>\s*"([^"]+)"|\{\s*get\s*(?:=>|\{\s*return)\s*"([^"]+)")/.exec(body);
        const name = (named?.[1] ?? named?.[2] ?? item.name.replace(/(?:Block|Tag|Shortcode)$/, "")).toLowerCase();
        const permission = /RequiredPermissionKey\s*(?:=>\s*"([^"]+)"|\{\s*get\s*(?:=>|\{\s*return)\s*"([^"]+)")/.exec(body);
        const kind = base === "LavaTagBase" ? "tag" : base === "LavaShortcodeBase" ? "shortcode" : "block";
        words.set(`${kind}/${name}`, { id: `${kind}/${name}`, name, kind, about: summaryAbove(text, mask, item.at).slice(0, 240), ...(permission ? { permission: permission[1] ?? permission[2] ?? "" } : {}), file: path });
      }
    }
  }
  // Rock's own filter of the same name wins, so these only fill the gaps.
  const engine = files.find((file) => file.path === "Rock.Lava.Fluid/FluidEngine.cs");
  for (const match of (engine?.text ?? "").matchAll(/Filters\.AddFilter\(\s*"([A-Z]\w*)",\s*global::Fluid\.Filters\./g)) {
    const name = match[1] ?? "";
    const id = `filter/${name.toLowerCase()}`;
    const [least, most, about] = BASIC_FILTERS[name] ?? [0, 99, ""];
    if (engine && !words.has(id)) words.set(id, { id, name, kind: "filter", about, inputs: [least, most], file: engine.path });
  }
  return [...words.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
