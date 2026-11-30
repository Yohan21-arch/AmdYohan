import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";
export const root = fileURLToPath(new URL("../", import.meta.url));
export const read = (path) => readFileSync(join(root, path), "utf8");
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function id(table, key) {
  const hex = hash("amdyohan/v1/" + table + "/" + key);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "8" + hex.slice(13, 16),
    "a" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}
export async function local(operation) {
  // No user-supplied host, URL, connection string or production key.
  const db = new pg.Client({
    host: "127.0.0.1",
    port: 54322,
    database: "postgres",
    user: "postgres",
    password: process.env.LOCAL_DB_PASSWORD,
    ssl: false,
  });
  await db.connect();
  try {
    return await operation(db);
  } finally {
    await db.end();
  }
}
export async function transaction(db, fn) {
  await db.query("begin isolation level repeatable read");
  try {
    const result = await fn();
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
export const tables = [
  "media_assets",
  "profile",
  "articles",
  "projects",
  "case_studies",
  "project_media",
  "certificates",
  "qualifications",
  "skills",
  "achievements",
  "services",
  "social_links",
  "site_settings",
];
export const migrationFiles = () =>
  readdirSync(join(root, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
