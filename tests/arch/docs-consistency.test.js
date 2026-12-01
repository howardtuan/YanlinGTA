import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = path.join(ROOT, 'src');
const DOCS = path.join(ROOT, 'docs');
const SPECS = path.join(DOCS, 'specs');

const SPEC_ALIASES = {
  'easter-eggs': 'easter-eggs-and-secrets.md',
};

function walkAll(dir) {
  const dirs = [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      dirs.push(full);
      const sub = walkAll(full);
      dirs.push(...sub.dirs);
      files.push(...sub.files);
    } else {
      files.push(full);
    }
  }
  return { dirs, files };
}

const srcTree = walkAll(SRC);
const srcRelDirs = srcTree.dirs.map((d) => `${path.relative(SRC, d).split(path.sep).join('/')}/`);
const srcRelFiles = srcTree.files.map((f) => path.relative(SRC, f).split(path.sep).join('/'));

function resolveSpecFile(token) {
  const fileName = SPEC_ALIASES[token] || `${token}.md`;
  return path.join(SPECS, fileName);
}

function subsystemExists(token) {
  if (token.endsWith('/')) {
    return srcRelDirs.some((d) => d === token || d.endsWith(`/${token}`));
  }
  if (token.includes('/')) {
    return fs.existsSync(path.join(ROOT, token));
  }
  const target = `${token}.js`;
  return srcRelFiles.some((f) => f === target || f.endsWith(`/${target}`));
}

function parseRoutingTable(readmeText) {
  const sectionMatch = readmeText.match(/###\s+Agent\s+任務導向路由表([\s\S]*?)(?=\n##\s|$)/);
  if (!sectionMatch) return [];
  const rows = [];
  for (const line of sectionMatch[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 3) continue;
    if (cells[0].startsWith('修改的') || /^:?-+:?$/.test(cells[0])) continue;

    const subsystems = [...cells[0].matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    const specs = [cells[1], cells[2]].flatMap((col) =>
      [...col.matchAll(/[a-z][a-z0-9-]*/g)].map((m) => m[0])
    );
    rows.push({ subsystems, specs });
  }
  return rows;
}

function extractRelativeLinks(mdText) {
  const withoutCodeBlocks = mdText.replace(/```[\s\S]*?```/g, '');
  const links = [];
  for (const m of withoutCodeBlocks.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = m[1].trim().split(/\s+/)[0];
    if (!raw || raw.startsWith('#') || /^(?:https?:|mailto:|data:)/i.test(raw)) continue;
    const clean = raw.split('#')[0].split('?')[0];
    if (clean) links.push({ raw, clean });
  }
  return links;
}

describe('Documentation Consistency Tests', () => {
  it('docs/README.md routing table references existing src/ paths and docs/specs/*.md files', () => {
    const readmePath = path.join(DOCS, 'README.md');
    const readme = fs.readFileSync(readmePath, 'utf8');
    const rows = parseRoutingTable(readme);

    expect(rows.length).toBeGreaterThan(0);

    const missingSpecs = [];
    const missingSubsystems = [];

    for (const row of rows) {
      expect(row.subsystems.length).toBeGreaterThan(0);
      expect(row.specs.length).toBeGreaterThan(0);

      for (const spec of row.specs) {
        const specPath = resolveSpecFile(spec);
        if (!fs.existsSync(specPath)) {
          missingSpecs.push(`${spec} -> ${path.relative(ROOT, specPath)}`);
        }
      }

      for (const sub of row.subsystems) {
        if (!subsystemExists(sub)) {
          missingSubsystems.push(sub);
        }
      }
    }

    expect(missingSpecs).toEqual([]);
    expect(missingSubsystems).toEqual([]);
  });

  it('docs/README.md and docs/specs/*.md have no broken relative Markdown links', () => {
    const specFiles = fs
      .readdirSync(SPECS)
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(SPECS, f));

    expect(specFiles.length).toBeGreaterThan(0);

    const mdFiles = [path.join(DOCS, 'README.md'), ...specFiles];
    const brokenLinks = [];

    for (const mdFile of mdFiles) {
      const content = fs.readFileSync(mdFile, 'utf8');
      for (const { raw, clean } of extractRelativeLinks(content)) {
        const resolved = path.resolve(path.dirname(mdFile), clean);
        if (!fs.existsSync(resolved)) {
          brokenLinks.push(`${path.relative(ROOT, mdFile)} -> ${raw}`);
        }
      }
    }

    expect(brokenLinks).toEqual([]);
  });
});
