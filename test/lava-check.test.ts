import assert from "node:assert/strict";
import { test } from "node:test";
import type { LavaFacts } from "../src/build/extras.ts";
import { LONGEST_TEMPLATE } from "../src/worker/tools.ts";
import { checkLava } from "../src/worker/lava-check.ts";

const facts: LavaFacts = {
  releases: ["18.10", "19.11", "21.0"],
  filters: { date: ["Date", 0, 1], escape: ["Escape", 0, 0], sort: ["Sort", 0, 1], size: ["Size", 0, 0], asinteger: ["AsInteger", 0, 0], sanitizesql: ["SanitizeSql", 0, 0], attribute: ["Attribute", 1, 2], pageparameter: ["PageParameter", 1, 1], runlava: ["RunLava", 0, 0], plus: ["Plus", 1, 1], personavatarurl: ["PersonAvatarUrl", 0, 0, ["21.0"]], replace: ["Replace", 1, 2], default: ["Default", 1, 2], debug: ["Debug", 0, 2] },
  tags: { sql: { kind: "block", permission: "Sql" }, webrequest: { kind: "block", permission: "WebRequest" }, cache: { kind: "block", permission: "Cache" }, "return": { kind: "tag" }, bootstrapalert: { kind: "shortcode" }, javascript: { kind: "block" } },
  places: { "lava/group-list": { title: "Group List", kind: "web block", commands: "Enabled Lava Commands", templates: [{ name: "Template", base: "page", fields: { Groups: "Group[]", Item: "Group or Person", Old: "" }, in: { Old: ["18.10"] } }] } },
  shared: { page: ["CurrentPerson", "PageParameter"] },
  models: {
    Group: { lava: { Name: "", Members: "GroupMember[]", Campus: "Campus", PhotoUrl: "" }, hidden: ["Secret"], in: { PhotoUrl: ["21.0"] } },
    GroupMember: { lava: { Person: "Person", GroupRole: "" }, hidden: [] },
    Person: { lava: { NickName: "", LastName: "", PhoneNumbers: "PhoneNumber[]" }, hidden: ["Password"] },
    Campus: { lava: { Name: "" }, hidden: [] },
    PhoneNumber: { lava: { Number: "" }, hidden: [] },
  },
};
const place = facts.places["lava/group-list"];
const run = (template: string, where: typeof place | null = place) => checkLava(template, facts, where ?? undefined).map((finding) => `${finding.line} ${finding.level} ${finding.message}`);
const problems = (template: string, where: typeof place | null = place) => run(template, where).filter((line) => !line.includes(" note "));

test("a correct template has no problems", () => {
  assert.deepEqual(problems(`{% assign sorted = Groups | Sort:'Name' %}
{% for group in sorted %}
  {% if group.Name contains 'Youth' and forloop.index <= 5 %}
    {{ group.Name | Escape }}
  {% elseif group.Name == empty %}
    -
  {% else %}
    {{ 'Now' | Date:'yyyy-MM-dd' }}
  {% endif %}
{% endfor %}
{% for i in (1..3) %}{{ i }}{% endfor %}
{{ CurrentPerson.NickName }} {{ CurrentPerson | Attribute:'BaptismDate' }} {{ 'Lava' | Debug }}`), []);
});

test("wrong names are found, with the right line and a suggestion", () => {
  assert.match(run("\n{{ CurrentPerson.Nickname }}")[0] ?? "", /^2 error `Person` has no `Nickname`.*`NickName`\? Names are case-sensitive\.$/);
  assert.match(run("{{ currentperson.NickName }}")[0] ?? "", /^1 error `currentperson` is not a merge field here.*`CurrentPerson`/);
  assert.match(run("{{ CurrentPerson.BaptismDate }}")[0] ?? "", /^1 warning .*use `\| Attribute:'BaptismDate'`/);
  assert.match(run("{{ CurrentPerson.Password }}")[0] ?? "", /Lava cannot read `Person\.Password`, so it is always empty/);
  assert.match(run("{% for m in Groups %}{% for x in m.Members %}{{ x.Person.LastNme }}{% endfor %}{% endfor %}")[0] ?? "", /`LastName`/);
});

test("filters: unknown names, wrong case, and inputs", () => {
  assert.match(run("{{ 'Now' | date:'d' }}")[0] ?? "", /^1 error Write `Date`, not `date`.*case-sensitive/);
  assert.match(run("{{ 'x' | Escpae }}")[0] ?? "", /There is no `Escpae` filter, so Rock skips it.*`Escape`/);
  assert.match(run("{{ 'x' | Attribute }}")[0] ?? "", /needs 1 input, but has 0/);
  assert.match(run("{{ 'x' | Size:'1' }}")[0] ?? "", /takes no input, but has 1/);
  assert.deepEqual(problems("{{ 'a|b' | Replace:'|','' }}"), []);
});

test("filters and brackets do not work in if and for", () => {
  assert.match(run("{% if Groups | Size > 1 %}{% endif %}")[0] ?? "", /`if` cannot use a filter/);
  assert.match(run("{% for g in Groups | Sort:'Name' %}{% endfor %}")[0] ?? "", /`for` cannot use a filter/);
  assert.match(run("{% if (Groups == empty) %}{% endif %}")[0] ?? "", /cannot use brackets/);
  assert.match(run("{% if Groups = empty %}{% endif %}")[0] ?? "", /Compare with `==`/);
  assert.match(run("{% if Groups != empty && Item != empty %}{% endif %}")[0] ?? "", /Write `and` or `or`/);
  assert.match(run("{% if Groups != empty %}{% else if Item %}{% endif %}")[0] ?? "", /Write `elsif`/);
});

test("a missing value is not equal to empty", () => {
  assert.match(run("{% if CurrentPerson.NickName != empty %}{% endif %}")[0] ?? "", /^1 warning A missing value is not equal to `empty`, so this is true when `CurrentPerson\.NickName` has no value\. Write `CurrentPerson\.NickName != blank`/);
  assert.match(run("{% if CurrentPerson.NickName == '' %}{% endif %}")[0] ?? "", /so this is false when/);
  assert.deepEqual(problems("{% if CurrentPerson.NickName != blank %}{% endif %}{% if CurrentPerson.NickName and CurrentPerson.NickName != '' %}{% endif %}{% if CurrentPerson.PhoneNumbers == empty %}{% endif %}{% if Groups != empty %}{% endif %}"), []);
});

test("tags must exist, be lower case, and close in order", () => {
  assert.match(run("{% if Groups != empty %}\n{% for g in Groups %}\n{% endif %}")[0] ?? "", /^3 error `endif` comes before the end of `for` from line 2/);
  assert.match(run("{% for g in Groups %}")[0] ?? "", /`for` is never closed/);
  assert.match(run("{% endfor %}")[0] ?? "", /no `for` to close/);
  assert.match(run("{% Assign a = 1 %}")[0] ?? "", /Write `assign`, not `Assign`/);
  assert.match(run("{% tablerow g in Groups %}{% endtablerow %}")[0] ?? "", /has no `tablerow` tag/);
  assert.match(run("{% cahce %}{% endcahce %}")[0] ?? "", /Did you mean `cache`/);
  assert.match(run("{% assign a = 1 ")[0] ?? "", /never closed/);
  assert.match(run("{{ ‘Now’ | Date }}")[0] ?? "", /Curly quotes/);
});

test("commands create their own variables and name the permission they need", () => {
  const template = `{% person where:'LastName == "Decker"' iterator:'people' %}{% for p in people %}{{ p.NickName }}{{ p.NikName }}{% endfor %}{% endperson %}`;
  const found = run(template);
  assert.match(found[0] ?? "", /`Person` has no `NikName`/);
  assert.match(found.at(-1) ?? "", /Needs this Lava command to be allowed: RockEntity\. Allow it under "Enabled Lava Commands" here\./);
  assert.deepEqual(problems("{% sql return:'rows' %}SELECT 1{% endsql %}{% for r in rows %}{{ r.Anything }}{% endfor %}"), []);
  assert.deepEqual(problems("{% group id:'1' %}{{ group.Name }}{% endgroup %}"), []);
});

test("values from a visitor in SQL, Lava, and HTML", () => {
  assert.match(run("{% sql %}SELECT * FROM [Group] WHERE [Id] = {{ PageParameter.Id }}{% endsql %}")[0] ?? "", /^1 error A value from a visitor goes into SQL unchecked/);
  assert.deepEqual(problems("{% sql %}SELECT * FROM [Group] WHERE [Id] = {{ PageParameter.Id | AsInteger }}{% endsql %}"), []);
  assert.match(run("{{ 'Global' | PageParameter:'q' }}")[0] ?? "", /^1 warning This shows text from the web address/);
  assert.deepEqual(problems("{{ 'Global' | PageParameter:'q' | Escape }}"), []);
  assert.match(run("{{ PageParameter.t | RunLava }}")[0] ?? "", /runs text from a visitor as Lava/);
  assert.match(run("{% sql %}UPDATE [Group] SET [Name] = 'x'{% endsql %}")[0] ?? "", /This SQL changes data/);
});

test("a variable with two possible types is not judged", () => {
  assert.deepEqual(problems("{% assign x = CurrentPerson %}{% if Groups == empty %}{% assign x = Item %}{% endif %}{{ x.Anything }}"), []);
  assert.deepEqual(problems("{{ Item.NickName }}{{ Item.Members }}"), []);
  assert.match(problems("{{ Item.Nothing }}")[0] ?? "", /`Group or Person` has no `Nothing`/);
  // The same loop variable for two lists.
  assert.deepEqual(problems("{% for i in Groups %}{{ i.Name }}{% endfor %}{% for i in CurrentPerson.PhoneNumbers %}{{ i.Number }}{% endfor %}"), []);
});

test("comments, raw text, and scripts are left alone", () => {
  assert.deepEqual(problems("{% comment %}{{ Nope | nope }}{% endcomment %}{% raw %}{{ x }}{% endraw %}/- {{ Nope }} -/\n//- {{ Nope }}\nhttps://example.org"), []);
  assert.deepEqual(problems("<script>var a = {[1]: 2}; if (a) { b(); }</script>"), []);
});

test("lines inside a lava tag are checked like tags", () => {
  assert.deepEqual(problems("{% lava\n  assign names = Groups | Sort:'Name'\n  for group in names\n    echo group.Name\n  endfor\n%}"), []);
  assert.match(run("{% lava\n  for group in Groups\n    echo group.Nmae\n  endfor\n%}")[0] ?? "", /^3 error `Group` has no `Nmae`/);
  assert.deepEqual(problems("{% lava\n  sql\n    SELECT * FROM [Group]\n  endsql\n%}"), []);
});

test("mistakes that stop the whole template are errors", () => {
  for (const [template, expected] of [
    ["{{ x + 1 }}", /Lava has no `\+`/],
    ["{{ 'Now' | Date 'yyyy' }}", /has an input but no colon/],
    ["{{ 'Now' | Date:'yyyy }}", /quote is opened but not closed/],
    ["{% if not CurrentPerson %}{% endif %}", /Lava has no `not`/],
    ["{% for i in 1..5 %}{% endfor %}", /range needs brackets/],
    ["{% if Groups == 'a' or 'b' %}{% endif %}", /always true/],
  ] as const) assert.match(run(template)[0] ?? "", expected, template);
  assert.deepEqual(problems("{{ 'a' | Plus:-1 }}{{ CurrentPerson.NickName }} - {{ 'x - y' }}{% for i in (1..5) %}{{ i }}{% endfor %}{% if Groups == 'a' or Groups == 'b' %}{% endif %}"), []);
});

test("quotes, raw text, and personalize blocks are read like Rock reads them", () => {
  for (const template of ["Don't {% raw %}{{ a | currency }} isn't {% endraw %}", "Don't {% comment %}{{ a | currency }} isn't {% endcomment %}", `{{ '{"a":{"b":1}}' | Upcase }}`, "{{ 'It\\'s' | Upcase }}", "{% personalize segment:'x' %}a{% otherwise %}b{% endpersonalize %}", "{{ 'https://x.org/?a=1' }}"]) assert.deepEqual(run(template).filter((line) => line.startsWith("error")), [], template);
  for (const [template, expected] of [["{{ Groups ? 'a' : 'b' }}", /no `\? :`/], ["{% if !Groups %}{% endif %}", /no `!`/], ["{% if Groups === 1 %}{% endif %}", /three signs/], ["{{ 'x' | Append:'a' + 'b' }}", /no `\+`/], ["{% otherwise %}", /no `otherwise`/], ["{{ 'Now' | Date:'yyyy }} and {{ 'x' | Append:'a' }}", /never closed|not closed/], ["<p>{{ 'x' | Append:'! }}</p>\n<p>We're glad. {{ 'x' }}</p>", /not closed/], ["{% if Groups == 'x %}Don't {{ 'b' }}{% endif %}", /not closed/]] as const) assert.match(run(template).join(" "), expected, template);
});

test("names are judged against one release", () => {
  const at = (template: string, release: string) => checkLava(template, facts, place, [], release).map((finding) => finding.message).join(" ");
  assert.match(at("{{ CurrentPerson | PersonAvatarUrl }}", "19.11"), /no `PersonAvatarUrl` filter.*It is in Rock 21\.0, but not in 19\.11/);
  assert.equal(at("{{ CurrentPerson | PersonAvatarUrl }}", "21.0"), "");
  assert.match(at("{% for g in Groups %}{{ g.PhotoUrl }}{% endfor %}", "19.11"), /`Group` has no `PhotoUrl`.*Rock 21\.0/);
  assert.match(at("{{ Old }}", "19.11"), /`Old` is not a merge field here.*Rock 18\.10/);
  assert.equal(at("{{ Old }}", "18.10"), "");
});

test("a comment right after a tag is a comment", () => {
  assert.deepEqual(problems("{% assign a = 1 %}//- not run {{ Nope }}\n{{ a }}"), []);
  assert.deepEqual(problems("{{ CurrentPerson.NickName }}/- {{ Nope }} -/"), []);
});

test("names of built-in functions are ordinary names", () => {
  for (const name of ["constructor", "toString", "valueOf", "__proto__", "hasOwnProperty"]) {
    assert.match(run(`{{ 'x' | ${name} }}`)[0] ?? "", /There is no/, name);
    assert.match(run(`{{ ${name} }}`)[0] ?? "", /not a merge field/, name);
    assert.match(run(`{{ CurrentPerson.${name} }}`)[0] ?? "", /has no/, name);
    assert.match(run(`{% ${name} %}`).join(" "), /no `.*` tag|lower case|plugin/, name);
  }
});

test("a hostile template takes no longer than a big honest one", () => {
  const size = LONGEST_TEMPLATE;
  const hostile = ["{%sql%}", "{%sql%}\n\n", "{{", "{%", "/-", "//-", "'", "{%if a.aa.aa.aa ", "{%raw%}", "{% x %}", "|a", "a[", "{{a|b:", "{%-  ", "{{\\'}}", "{{\\\"}}'", "{{ '\\' }}"].map((part) => part.repeat(Math.ceil(size / part.length)).slice(0, size));
  hostile.push(`{%if ${"a.aa".repeat(size / 4)}%}`, `{{ ${Array.from({ length: size / 8 }, (_, i) => `Persn${i} `).join("")} }}`, Array.from({ length: size / 14 }, (_, i) => `{{ Persn${i} }}`).join(""), `{{ x ${"| Date ".repeat(size / 7)} }}`, `{% sql %}${"\n".repeat(size)}`);
  for (const template of hostile) {
    const started = performance.now();
    checkLava(template, facts, place);
    const took = performance.now() - started;
    assert.ok(took < 500, `${Math.round(took)} ms for ${JSON.stringify(template.slice(0, 20))}`);
  }
});

test("without a place, names are not judged", () => {
  assert.deepEqual(run("{{ Whatever.This }}", null), []);
  assert.match(run("{{ Whatever.This | nope }}", null)[0] ?? "", /no `nope` filter/);
  assert.deepEqual(checkLava("{{ Total }}", facts, place, ["Total"]), []);
});
