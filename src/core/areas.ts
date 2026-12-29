/**
 * The topic areas. Every record belongs to at least one, so people and agents
 * can narrow a search or an upgrade report to the part of Rock they work on.
 */

export type Area = {
  id: string;
  title: string;
  about: string;
  /** Words that place a title in this area. */
  words: RegExp;
  /** Paths on community.rockrms.com that belong to this area. */
  paths?: RegExp;
  /** The matching "Topic:" label on GitHub. */
  topics?: readonly string[];
};

const words = (pattern: string) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, "i");

export const AREAS: readonly Area[] = [
  { id: "ai-agents-automation", title: "AI Agents And Automation", about: "Rock AI agents, skills, tools, MCP, and safe automation.", words: words("ai|agents?|mcp|chatbot|llm|openai|prompts?|ai skills?"), paths: /\/ai-agents|\/ai\//, topics: ["ai"] },
  { id: "api-integrations", title: "API And Integrations", about: "REST API v1 and v2, OData, webhooks, and outside systems.", words: words("rest|apis?|odata|webhooks?|endpoints?|integrations?|oauth|oidc|rest keys?"), paths: /\/api|\/rest/, topics: ["api"] },
  { id: "apple-tv", title: "Apple TV Apps", about: "TVML apps, pages, sign-in, media commands, and styling.", words: words("apple ?tv|tvml|tvos"), paths: /apple-tv/ },
  { id: "check-in", title: "Check-In", about: "Kiosks, labels, rooms, eligibility, mobile check-in, and attendance entry.", words: words("check-?in|check-?out|kiosks?|labels?|zpl|rosters?|attendance|nametags?|pager|evacuation"), paths: /\/check-in/, topics: ["check-in"] },
  { id: "cms-websites", title: "CMS And Websites", about: "Sites, pages, blocks, routes, themes, HTML content, and media.", words: words("cms|web ?sites?|sites?|pages?|routes?|themes?|layouts?|html (?:content|editor|block)|content component|short ?links?|media (?:player|element|library)|structured content|image editor|seo|font"), paths: /\/websites|\/media/, topics: ["cms"] },
  { id: "communications", title: "Communications", about: "Email, SMS, push, templates, lists, transports, and deliverability.", words: words("communications?|e-?mails?|sms|text messag\\w*|push notifications?|twilio|mailgun|sendgrid|unsubscribe|bounced?|transports?|sms pipeline|conversations?|email (?:wizard|builder|editor|template)"), paths: /\/communications/, topics: ["communications"] },
  { id: "connections", title: "Connections", about: "Connection types, opportunities, requests, statuses, and follow-up.", words: words("connections? ?(?:requests?|types?|opportunit\\w+|status\\w*|board|list|campaigns?|workflow|hub)?|connectors?"), paths: /\/connections/, topics: ["connection"] },
  { id: "content-personalization", title: "Content And Personalization", about: "Content channels, content collections, segments, adaptive messages, and assets.", words: words("content (?:channels?|items?|collections?|library)|personalization|personalized|segments?|request filters?|adaptive messages?|asset (?:manager|storage)|persisted datasets?"), paths: /\/content-management|\/personalization/ },
  { id: "data-views-reports", title: "Data Views And Reports", about: "Data views, reports, SQL, metrics, dashboards, and analytics.", words: words("data ?views?|reports?|reporting|metrics?|analytics|dashboards?|sql|dynamic (?:data|reports?)|power ?bi|charts?|entity search"), paths: /\/reporting/, topics: ["reporting", "metrics"] },
  { id: "developer-resources", title: "Rock Developer Resources", about: "Plugins, packaging, coding standards, and developer tools.", words: words("plugins?|developers?|packag(?:e|es|ing)|migrations?|codegen\\w*|entity framework|nuget|slingshot|unit tests?"), paths: /\/developer\/(?!mobile-docs|obsidian|helix|apple-tv|roku|ai-agents)/, topics: ["documentation"] },
  { id: "documents-signatures", title: "Documents And Signatures", about: "Documents, merge templates, PDFs, and electronic signatures.", words: words("documents?|signatures?|e-?sign\\w*|pdfs?|merge (?:templates?|documents?)|binary files?"), paths: /\/documents/ },
  { id: "engagement-tracking", title: "Engagement Tracking", about: "Steps, streaks, achievements, assessments, badges, and interactions.", words: words("steps?|step (?:programs?|types?|flow)|streaks?|achievements?|assessments?|badges?|interactions?|engagement|sign-?up projects?|followings?"), paths: /\/steps|\/streaks|\/assessments|\/additional-engagement/ },
  { id: "event-registration", title: "Event Registration", about: "Registration templates, instances, fees, discounts, payments, calendars, and events.", words: words("registrations?|registrants?|registrars?|wait ?lists?|discount codes?|events?|event (?:items?|calendars?|occurrences?)|calendars?|rsvp|group placement|placements?"), paths: /\/event/, topics: ["event registration"] },
  { id: "giving-finance", title: "Giving And Finance", about: "Transactions, scheduled giving, batches, pledges, statements, and gateways.", words: words("giving|financ\\w*|transactions?|batch(?:es)?|pledges?|contributions?|statements?|payments?|gateways?|donations?|benevolence|fundraising|text to give|bank accounts?|credit cards?|nmi|ach|refunds?|scheduled (?:transactions?|payments?)"), paths: /\/finance/, topics: ["finance"] },
  { id: "groups", title: "Groups", about: "Group types, members, roles, requirements, finder, sync, and toolbox.", words: words("groups?|group (?:types?|members?|sync|finder|toolbox|requirements?|scheduler|attendance|viewer)|small groups?"), paths: /\/groups/, topics: ["group"] },
  { id: "helix", title: "Helix", about: "Lava applications, endpoints, HTMX, and form controls.", words: words("helix|htmx|lava (?:applications?|endpoints?|apps?)|magnus"), paths: /\/helix/ },
  { id: "hosting-infrastructure", title: "Hosting And Infrastructure", about: "Servers, Azure, SQL Server, web farms, storage, performance, and installs.", words: words("hosting|azure|iis|web ?farms?|servers?|sql server|ssl|tls|smtp|cpu|memory|performance|redis|message bus|blob storage|install\\w*|timeouts?|deadlocks?|app(?:lication)? pool|startup"), paths: /\/hosting|\/supporting-rock\/(?!data|caching)/ },
  { id: "lava", title: "Lava", about: "Merge fields, filters, tags, commands, shortcodes, and Fluid.", words: words("lava|merge fields?|shortcodes?|fluid|dotliquid|liquid|filters?|sql command|entity command|workflowactivate"), paths: /\/lava/, topics: ["lava"] },
  { id: "learning-lms-engagement", title: "Learning Management", about: "Programs, courses, classes, activities, grading, and completion.", words: words("lms|learning|courses?|semesters?|grading|class(?:es)? (?:workspace|content|activit\\w+)|learning (?:program|course|class|activity)"), paths: /\/learning-management/, topics: ["learning", "lms"] },
  { id: "mobile", title: "Rock Mobile", about: "Mobile shell, XAML, mobile blocks, commands, controls, and publishing.", words: words("mobile|xaml|maui|shell|ios|android|iphone|ipad|app store|deep links?"), paths: /\/mobile-docs/, topics: ["mobile", "external app"] },
  { id: "obsidian-development", title: "Obsidian Development", about: "Obsidian blocks, field types, grids, controls, and conversion from Web Forms.", words: words("obsidian|block actions?|field types?|vue|typescript|web ?forms|grids?"), paths: /\/obsidian/ },
  { id: "people-families", title: "People And Families", about: "Person records, families, duplicates, relationships, addresses, and data hygiene.", words: words("persons?|people|famil(?:y|ies)|duplicates?|merge (?:people|person|records?|requests?)|alias(?:es)?|relationships?|record status|connection status|phone numbers?|address(?:es)?|birthdays?|directory|profile|household|ncoa|bulk (?:update|import)"), paths: /\/people/, topics: ["crm"] },
  { id: "platform-configuration", title: "Platform Configuration", about: "Attributes, defined types, categories, campuses, tags, notes, and system settings.", words: words("attributes?|attribute (?:values?|matrix)|defined (?:types?|values?)|categor(?:y|ies)|entity types?|campus(?:es)?|global attributes?|system settings?|tags?|notes?|pickers?|date (?:range|picker)|lists? block"), paths: /\/platform|\/core-concepts\/rock-fundamentals/, topics: ["ui"] },
  { id: "prayer-care", title: "Prayer And Care", about: "Prayer requests, prayer teams, moderation, and care follow-up.", words: words("prayers?|prayer (?:requests?|teams?|sessions?)|pastoral|care"), paths: /\/prayer/, topics: ["prayer"] },
  { id: "roku", title: "Roku Apps", about: "SceneGraph apps, pages, controls, focus, and media playback.", words: words("roku|scenegraph|brightscript"), paths: /\/roku/ },
  { id: "scheduling-locations", title: "Scheduling And Locations", about: "Locations, rooms, schedules, reservations, and geofences.", words: words("schedules?|scheduling|locations?|named locations?|rooms?|reservations?|resources?|geo-?fenc\\w*|recurrence|ical|occurrences?|maps?|geocod\\w*"), paths: /\/schedul|\/locations/ },
  { id: "security-permissions", title: "Security And Permissions", about: "Roles, authorization, login, two-factor, API keys, and safe access.", words: words("security|permissions?|authoriz\\w*|authenticat\\w*|auth|roles?|log-?ins?|passwords?|passwordless|two-?factor|captcha|sso|user accounts?|account protection|impersonation|tokens?"), paths: /\/security/, topics: ["security"] },
  { id: "serving-volunteer-ops", title: "Serving And Volunteers", about: "Serving teams, volunteer schedules, confirmations, and requirements.", words: words("serving|volunteers?|group schedul\\w*|schedule (?:toolbox|confirmation|preferences?)|declin\\w+|background checks?|sign-?ups?"), paths: /\/serving|\/group-schedul/ },
  { id: "system-admin-ops", title: "System Administration", about: "Jobs, exceptions, caching, search indexing, cleanup, and updates.", words: words("jobs?|service jobs?|exceptions?|caches?|caching|cleanup|index(?:ing|es)?|universal search|elasticsearch|lucene|rock (?:cleanup|update)|observability|audit|persisted"), paths: /\/supporting-rock\/(?:data|caching)|\/core-concepts\/search/, topics: ["rock internals"] },
  { id: "tv-apps", title: "TV Apps", about: "What Apple TV and Roku apps built with Rock share.", words: words("tv apps?|television|tv shell"), paths: /\/tv/ },
  { id: "workflows", title: "Workflows", about: "Workflow types, actions, forms, triggers, and processing.", words: words("workflows?|workflow (?:types?|actions?|triggers?|entry)|form builder|entry forms?|user entry"), paths: /\/workflows/, topics: ["workflows"] },
];

const BY_ID = new Map(AREAS.map((area) => [area.id, area]));
const BY_TOPIC = new Map(AREAS.flatMap((area) => (area.topics ?? []).map((topic) => [topic, area.id] as const)));

export function findArea(text: string | null | undefined): Area | null {
  const wanted = (text ?? "").trim().toLowerCase();
  if (!wanted) return null;
  const slug = wanted.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (
    BY_ID.get(slug) ??
    AREAS.find((area) => area.title.toLowerCase() === wanted) ??
    AREAS.find((area) => area.topics?.includes(wanted)) ??
    AREAS.find((area) => area.id.split("-").includes(slug)) ??
    AREAS.find((area) => area.words.test(wanted)) ??
    null
  );
}

/** Areas whose words appear in a title, strongest first (earliest mention wins). */
export function areasInText(text: string, limit = 3): string[] {
  return AREAS.map((area) => ({ id: area.id, at: text.search(area.words) }))
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
    .map((hit) => hit.id);
}

/** Areas for a page on the community site, taken from its address and then its title. */
export function areasForPage(url: string, title: string): string[] {
  const path = URL.canParse(url) ? new URL(url).pathname.toLowerCase() : "";
  const byPath = AREAS.filter((area) => area.paths?.test(path)).map((area) => area.id);
  return unique([...byPath, ...(byPath.length > 0 ? [] : areasInText(title))]).slice(0, 3);
}

/** GitHub's topic label first, then the title, then the text, then a default. */
export function areasForIssue(title: string, labels: readonly string[], body: string, product: "core" | "mobile"): string[] {
  const topics = labels
    .map((label) => /^topic:\s*(.+)$/i.exec(label)?.[1]?.toLowerCase())
    // "UI" and "Rock Internals" say little about the subject, so the title decides.
    .filter((topic): topic is string => Boolean(topic) && topic !== "ui" && topic !== "rock internals")
    .map((topic) => BY_TOPIC.get(topic))
    .filter((id): id is string => Boolean(id));
  const found = unique([...(product === "mobile" ? ["mobile"] : []), ...topics, ...areasInText(title)]);
  if (found.length > (product === "mobile" ? 1 : 0)) return found.slice(0, 4);
  return unique([...found, ...areasInText(body.slice(0, 1500), 2), ...(found.length > 0 ? [] : ["platform-configuration"])]).slice(0, 2);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
