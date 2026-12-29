// The website's search and its small details. The page also works without this file.
const KINDS = { guide: "Guide", fact: "Fact", lesson: "Church lesson", recipe: "Recipe", lava: "Lava", model: "Data model", issue: "Issue", idea: "Idea", release: "Release note", page: "Official page" };
const form = document.getElementById("search");
const input = document.getElementById("q");
const results = document.getElementById("results");

/** Makes an element. Text is always set as text, never as HTML. */
function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

/** Shows `code` as code. */
const withCode = (text) => text.split("`").map((part, i) => (i % 2 ? make("code", { textContent: part }) : part));

const ORIGINS = { source: "official source", official: "official source", church: "from a church", report: "from a user" };

function facts({ facts, trust }) {
  const parts = [];
  if (facts.fixed?.length) parts.push(`fixed in ${facts.fixed.join(", ")}`);
  else if (facts.state) parts.push(facts.state);
  if (facts.reported?.length) parts.push(`reported on ${facts.reported.join(", ")}`);
  if (facts.date) parts.push(facts.date);
  return [...parts, ORIGINS[trust]].filter(Boolean).join(" · ");
}

async function search(question) {
  results.replaceChildren(make("p", { textContent: "Searching..." }));
  try {
    const response = await fetch(`/api/search?limit=8&q=${encodeURIComponent(question)}`);
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error);
    const list = answer.results.map((result) =>
      make("li", {}, make("span", { className: "kind", textContent: KINDS[result.kind] ?? result.kind }), make("br"), make("a", { href: `/r/${result.id}`, textContent: result.title }), make("p", {}, ...withCode(result.passage)), make("p", { className: "facts", textContent: facts(result) })),
    );
    results.replaceChildren(make("p", { textContent: answer.sure ? `${list.length} results` : "No clear answer here. The closest records:" }), make("ol", {}, ...list));
  } catch (error) {
    results.replaceChildren(make("p", { textContent: error.message || "The search did not work. Try again in a moment." }));
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = input.value.trim();
  if (!question) return;
  history.replaceState(null, "", `/?q=${encodeURIComponent(question)}`);
  search(question);
});

const asked = new URLSearchParams(location.search).get("q");
if (asked) {
  input.value = asked;
  search(asked);
}

for (const block of document.querySelectorAll("#connect pre")) {
  const button = make("button", { type: "button", className: "copy", textContent: "Copy" });
  button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(block.textContent);
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = "Copy"), 1500);
  });
  block.after(button);
}

fetch("/status").then((response) => response.json()).then(({ records, built, rock }) => {
  for (const cell of document.querySelectorAll("[data-count]")) cell.textContent = cell.dataset.count.split(" ").reduce((sum, kind) => sum + (records[kind] ?? 0), 0).toLocaleString("en-US");
  document.getElementById("fresh").textContent = `Last updated ${built.slice(0, 10)}. Newest Rock release in it: ${rock.newestRelease}.`;
}).catch(() => {});
