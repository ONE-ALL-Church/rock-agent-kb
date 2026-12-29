import assert from "node:assert/strict";
import { test } from "node:test";
import { findPlaces } from "../src/collect/lava/places.ts";

const MODELS = ["Group", "Registration", "FinancialTransaction", "FinancialScheduledTransaction", "BenevolenceRequest", "ConnectionRequest", "Person"].map((name) => ({ path: `Rock/Model/Core/${name}.cs`, text: `namespace Rock.Model { public partial class ${name} : Model<${name}> { public string Name { get; set; } } }` }));

function fields(body: string, extra = ""): Record<string, string> {
  const text = `namespace RockWeb.Blocks.Groups
{
    [DisplayName( "Group Things" )]
    [Category( "Groups" )]
    [CodeEditorField( "Lava Template", Key = AttributeKey.LavaTemplate )]
    public partial class GroupThings : RockBlock
    {
        ${extra}
        private void Show( RockContext rockContext )
        {
            ${body}
            lOut.Text = GetAttributeValue( AttributeKey.LavaTemplate ).ResolveMergeFields( mergeFields );
        }
    }
}`;
  const place = findPlaces([...MODELS, { path: "RockWeb/Blocks/Groups/GroupThings.ascx.cs", text }]).find((entry) => entry.id === "group-things");
  assert.ok(place, "the block was found");
  assert.equal(place.templates[0]?.name, "Lava Template");
  return Object.fromEntries((place.templates[0]?.fields ?? []).map((field) => [field.key, `${field.type}${field.list ? "[]" : ""}${field.members ? ` {${field.members.join()}}` : ""}${field.when ? " ?" : ""}`]));
}
const START = "var mergeFields = LavaHelper.GetCommonMergeFields( this.RockPage, this.CurrentPerson );";

test("types come from declarations and services", () => {
  assert.deepEqual(fields(`${START}
    var one = new RegistrationService( rockContext ).Queryable( "Instance" ).FirstOrDefault( r => r.Id == id );
    var many = new GroupService( rockContext ).Queryable().Where( g => g.Name != "" ).ToList();
    var benevolenceRequest = Find( id );
    mergeFields.Add( "Registration", one );
    mergeFields.Add( "Things", many );
    mergeFields.Add( "Request", benevolenceRequest );
    mergeFields.Add( "Total", 5 );
    mergeFields.Add( "Url", root + "Confirm" );`), { Registration: "Registration", Things: "Group[]", Request: "BenevolenceRequest", Total: "number", Url: "text" });
});

test("two branches can give one name two types", () => {
  assert.deepEqual(fields(`${START}
    FinancialTransaction a = Get();
    if ( a != null ) { mergeFields.Add( "Transaction", a ); mergeFields.Add( "Only", 1 ); }
    else { FinancialScheduledTransaction b = GetOther(); mergeFields.Add( "Transaction", b ); }`), { Transaction: "FinancialTransaction or FinancialScheduledTransaction", Only: "number ?" });
});

test("unnamed objects show their members", () => {
  assert.deepEqual(fields(`${START}
    var result = new { Count = dates.Count(), Last = dates.Max() };
    mergeFields.Add( "Attendance", result );
    mergeFields.Add( "Rows", people.Select( p => new { p.Name, Roles = p.Members } ).ToList() );`), { Attendance: "object {Count,Last}", Rows: "object[] {Name,Roles}" });
});

test("copied dictionaries keep their fields", () => {
  assert.deepEqual(fields(`var commonMergeFields = LavaHelper.GetCommonMergeFields( this.RockPage );
    commonMergeFields.Add( "Page", 1 );
    var parameters = new Dictionary<string, string> { { "ParentIds", ids.AsDelimited( "," ) } };
    var mergeFields = new Dictionary<string, object>( commonMergeFields );
    foreach ( var pair in parameters ) { mergeFields.Add( pair.Key, pair.Value ); }`), { Page: "number", ParentIds: "text" });
});
