// Runs the seven emulator suites side by side. Each uses its own project or poll data.
import { spawn } from 'node:child_process';
const run = f => new Promise(r => {
  const p = spawn(process.execPath, ['--test', '--test-reporter=tap', `tests/${f}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { console.log(`\n== ${f} (exit ${code})\n${out}`); r(code); });
});
const codes = await Promise.all(['rules.test.mjs', 'mail.test.mjs', 'browser.test.mjs', 'rank.test.mjs', 'booking.test.mjs', 'tools.test.mjs', 'extras.test.mjs'].map(run));
process.exit(codes.some(Boolean) ? 1 : 0);
