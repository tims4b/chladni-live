// Warns (never fails) when the built site still contains [FILL IN] placeholders. Runs at the end of npm run build.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const found = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(html|js|css|json|txt|md)$/.test(name)) {
      readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
        if (line.includes('[FILL IN]')) found.push(`${p}:${i + 1}`);
      });
    }
  }
};
try {
  walk('dist');
} catch {
  console.log('check-placeholders: no dist folder');
  process.exit(0);
}
if (found.length) {
  console.warn(`\nWARNING: ${found.length} placeholder(s) [FILL IN] are still in the built site. fill them in before going public.`);
  for (const f of found) console.warn(`  ${f}`);
  console.warn('');
} else console.log('check-placeholders: no [FILL IN] left');
