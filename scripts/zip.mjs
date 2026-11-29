// Zips dist/ (manifest at the zip root) into homepage-extension.zip using the system `zip` binary.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve('homepage-extension.zip');
if (!existsSync('dist/manifest.json')) throw new Error('Run `npm run build` first');
rmSync(out, { force: true });
execFileSync('zip', ['-r', '-X', out, '.'], { cwd: 'dist', stdio: 'inherit' });
console.log(`wrote ${out}`);
