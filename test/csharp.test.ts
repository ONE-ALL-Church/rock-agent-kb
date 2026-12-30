import assert from "node:assert/strict";
import { test } from "node:test";
import { attributesAbove, classesIn, closing, literal, maskCode, methodsIn, splitArguments, summaryAbove } from "../src/collect/lava/csharp.ts";

const SOURCE = `
namespace Rock.Blocks
{
    /// <summary>
    /// Finds groups for a <see cref="T:Rock.Model.Person"/>.
    /// </summary>
    [DisplayName( "Group Finder" )]
    [Category( "Groups" )]

    #region Block Attributes
    [CodeEditorField( "Lava Output",
        Description = "Uses , and ( and \\"quotes\\".",
        Key = AttributeKey.LavaOutput, EditorMode = CodeEditorMode.Lava )]
    #endregion
    public partial class GroupFinder : RockBlock
    {
        // not a brace: {
        public const string Text = @"{ ""a"" ";
        protected async Task<List<string>> Show( int id, Dictionary<string, object> values )
        {
            if ( id > 0 ) { Do( "}" ); }
        }
        private string Short( int a ) => a.ToString();
    }
}`;
const mask = maskCode(SOURCE);

test("comments and strings cannot unbalance brackets", () => {
  assert.equal(mask.length, SOURCE.length);
  assert.equal(closing(mask, mask.indexOf("{")), SOURCE.length - 1);
});

test("methods are found with their bodies", () => {
  const methods = methodsIn(mask);
  assert.deepEqual(methods.map((method) => method.name), ["Show", "Short"]);
  assert.match(SOURCE.slice(methods[0]!.start, methods[0]!.end), /Do\( "\}" \)/);
});

test("attributes above a class survive regions and long arguments", () => {
  const found = classesIn(mask).find((item) => item.name === "GroupFinder")!;
  const attributes = attributesAbove(SOURCE, mask, found.at);
  assert.deepEqual(attributes.map((item) => [item.type, item.name, item.key]), [["DisplayName", "Group Finder", null], ["Category", "Groups", null], ["CodeEditorField", "Lava Output", "LavaOutput"]]);
});

test("arguments split outside brackets, generics, and strings", () => {
  const text = `"Key", new Dictionary<string, object> { { "a", 1 } }, x > 2, Call( a, b )`;
  assert.deepEqual(splitArguments(text, maskCode(text), 0, text.length), [`"Key"`, `new Dictionary<string, object> { { "a", 1 } }`, "x > 2", "Call( a, b )"]);
  assert.equal(literal(`"Say \\"hi\\""`), `Say "hi"`);
  assert.equal(literal("name"), null);
});

test("documentation comments become plain sentences", () => {
  assert.equal(summaryAbove(SOURCE, mask, classesIn(mask)[0]!.at), "Finds groups for a Person.");
});
