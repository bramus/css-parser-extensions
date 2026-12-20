#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_TARGETS = new Set([
  'build',
  path.join('demo', 'js', 'css-parser-extensions'),
]);

const relativePath = process.argv[2] ?? '';
const normalized = path.normalize(relativePath);

if (!ALLOWED_TARGETS.has(normalized)) {
  console.error('Refusing to clean path outside allow-list.');
  process.exit(1);
}

const rootDir = path.resolve(process.cwd());
const targetDir = path.resolve(rootDir, normalized);

if (!targetDir.startsWith(rootDir + path.sep)) {
  console.error('Resolved path escapes project root.');
  process.exit(1);
}

if (!fs.existsSync(targetDir)) {
  process.exit(0);
}

function cleanDirectory(dir, keepFolder) {
  for (const entry of fs.readdirSync(dir)) {
    if (entry === '.gitkeep') continue;
    const entryPath = path.join(dir, entry);
    if (!entryPath.startsWith(targetDir + path.sep)) {
      throw new Error('Path traversal detected');
    }
    const stat = fs.lstatSync(entryPath);
    if (stat.isDirectory()) {
      cleanDirectory(entryPath, false);
    } else {
      fs.unlinkSync(entryPath);
    }
  }
  if (!keepFolder) {
    fs.rmdirSync(dir);
  }
}

cleanDirectory(targetDir, true);
