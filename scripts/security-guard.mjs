#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const SELF = 'scripts/security-guard.mjs';
const MARKER = ['hAJAesq', '_JLSEu', 'FACQC'].join('');
const INIT_EXEC = /(^|[\s;&|])node\s+(?:\.\/)?init(?:\.js)?(\s|$|&&|\|\||;)/;
const API_EXEC = /(^|[\s;&|])node\s+(?:\.\/)?api\.js(\s|$|&&|\|\||;)/;
const SERVER_MARKERS = [MARKER];

const problems = [];

function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
      .split('\0')
      .filter(Boolean);
  } catch {
    return [];
  }
}

function isTextFile(file) {
  return !/\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|otf|eot|mp[34]|wav|ogg|node|exe|dll|so|dylib|lockb)$/i.test(file);
}

function read(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

const files = trackedFiles();

for (const blocked of ['init', 'api.js', '.gitgionore', 'config.bat']) {
  if (files.includes(blocked)) {
    problems.push(`repo-root file "${blocked}" is present (known malware/suspicious artifact)`);
  }
}

for (const file of files) {
  if (file === SELF) continue;
  if (!isTextFile(file)) continue;

  const content = read(file);
  if (content === null) continue;

  if (content.includes(MARKER)) {
    problems.push(`${file}: contains the known obfuscated-payload marker`);
  }

  if (file === 'package.json') {
    try {
      const pkg = JSON.parse(content);
      for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
        if (typeof cmd !== 'string') continue;
        if (INIT_EXEC.test(cmd)) {
          problems.push(`${file}: script "${name}" executes "node init"`);
        }
        if (API_EXEC.test(cmd)) {
          problems.push(`${file}: script "${name}" executes "node api.js"`);
        }
      }
    } catch (error) {
      problems.push(`${file}: invalid JSON (${error.message})`);
    }
  }

  if (/(^|\/)server\.ts$/.test(file)) {
    for (const marker of SERVER_MARKERS) {
      if (content.includes(marker)) {
        problems.push(`${file}: contains forbidden marker "${marker}"`);
      }
    }
  }

  if (file === '.gitignore') {
    const lines = content.split(/\r?\n/).map((line) => line.trim());
    const hasEnvIgnore =
      lines.includes('.env*') || lines.includes('.env') || lines.includes('.env*.local');
    const hasEnvLocalIgnore =
      lines.includes('.env*') || lines.includes('.env.local') || lines.includes('.env*.local');
    if (!hasEnvIgnore) {
      problems.push('.gitignore: missing ".env" ignore rule (secrets could be committed)');
    }
    if (!hasEnvLocalIgnore) {
      problems.push('.gitignore: missing ".env.local" ignore rule (secrets could be committed)');
    }
  }

  if (file.startsWith('.vscode/') && /"runOn"\s*:\s*"folderOpen"/.test(content)) {
    problems.push(`${file}: auto-runs a task on folder open`);
  }

  if (/\.(m?js|cjs|ts)$/.test(file)) {
    const longLine = content
      .split(/\r?\n/)
      .find((line) => line.length > 4000 && /Uint8Array|TextDecoder|parseInt\(0x/.test(line));
    if (longLine) {
      problems.push(`${file}: contains a very long obfuscated-JS line`);
    }
  }
}

if (problems.length > 0) {
  console.error('Security guard failed:');
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}

console.log(`Security guard passed (${files.length} tracked files scanned).`);
