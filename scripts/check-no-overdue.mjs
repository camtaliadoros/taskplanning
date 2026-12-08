#!/usr/bin/env node
// Fails if any app code mentions "overdue" or uses a red Tailwind colour. The brief's rule: planned days are
// soft and nothing ever shows as overdue. Deadlines are the only urgent thing.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOTS = ["app", "components", "lib"];
const EXTENSIONS = /\.(ts|tsx|js|jsx|css|sql)$/;
const PATTERN = /overdue|\b(?:text|bg|border|ring|fill|stroke|outline)-red-\d/i;
// A line may opt out only to state the rule itself.
const ALLOW = /no-overdue-ok/;

const hits = [];

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (EXTENSIONS.test(name)) {
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (PATTERN.test(line) && !ALLOW.test(line)) {
            hits.push(`${relative(process.cwd(), path)}:${i + 1}: ${line.trim()}`);
          }
        });
    }
  }
}

ROOTS.forEach(walk);

if (hits.length) {
  console.error('Found "overdue" or a red colour in app code. Nothing may show as overdue, and red is never used:\n');
  console.error(hits.join("\n"));
  process.exit(1);
}
console.log('No-overdue check passed.');
