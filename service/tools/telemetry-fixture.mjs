import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../src/telemetry-schema.sql", import.meta.url), "utf8");

export async function installTelemetryFixture(db) {
  const statements = schema.split(/;\s*(?:\n|$)/).map((sql) => sql.trim()).filter(Boolean);
  await db.batch(statements.map((sql) => db.prepare(sql)));
}
