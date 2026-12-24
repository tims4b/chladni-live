// Makes the preview image (og-image.png, 1200 x 630) from a real frame of the app, rendered by headless Chrome:
// no panels, drawn mode, idle frequency held fixed (?f=168, which needs ?debug=1).
//
//   npm run build && npx tsx scripts/make-share-images.ts
import { writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { Cdp, sleep } from './tone-check-chrome';

const PORT = 4997;
const preview = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await sleep(3000);
try {
  const c = await Cdp.launch(9950);
  try {
    await c.viewport(1200, 630);
    await c.goto(`http://localhost:${PORT}/?ui=0&view=draw&debug=1&f=168`, 3500);
    // debug=1 opens the overlay, key d closes it again before the frame is taken
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', text: 'd' });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd' });
    await sleep(300);
    writeFileSync('public/og-image.png', await c.png());
    console.log('wrote public/og-image.png (1200 x 630)');
  } finally {
    c.close();
  }
} finally {
  preview.kill();
}
process.exit(0);
