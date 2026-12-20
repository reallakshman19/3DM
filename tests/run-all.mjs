// Runs every *.test.mjs under tests/, or only those whose path contains one of the given words:
//   npm test            npm test -- uxml managed-stage
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const TIMEOUT_MS = 10 * 60_000;
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const words = process.argv.slice(2);
const suites = readdirSync(testsDir, { recursive: true })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.test.mjs') && (!words.length || words.some((word) => file.includes(word))))
  .sort();
if (!suites.length) {
  console.error(`No suite matches ${words.join(', ')}`);
  process.exit(1);
}

// These drive a real browser, so they run one at a time, after the rest.
const needsBrowser = (file) => readFileSync(path.join(testsDir, file), 'utf8').includes('PLAYWRIGHT_MODULE_PATH');
const alone = suites.filter(needsBrowser);
const together = suites.filter((file) => !alone.includes(file));

const failed = [];
await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() - 1)) }, () => drain(together)));
await drain(alone);

console.log(`\n${suites.length - failed.length} of ${suites.length} suites passed`);
for (const file of failed.sort()) console.log(`  failed: tests/${file}`);
process.exitCode = failed.length ? 1 : 0;

async function drain(queue) {
  for (let file = queue.shift(); file; file = queue.shift()) await run(file);
}

function run(file) {
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(process.execPath, [path.join(testsDir, file)], { cwd: path.dirname(testsDir), stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', (error) => { output += error.message; });
    child.on('close', (code, signal) => {
      if (code === 0) {
        console.log(`ok    ${file}${output.includes('NOT RUN') ? '  (browser part not run)' : ''}`);
      } else {
        failed.push(file);
        console.log(`FAIL  ${file}${signal ? ` (stopped: ${signal})` : ''}\n${output.slice(0, 4000)}`);
      }
      resolve();
    });
  });
}
