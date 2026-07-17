import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const commands = [
  ['ffmpeg', ['-version']],
  ['ffprobe', ['-version']],
  ['ollama', ['--version']],
  ['python', ['--version']],
];

for (const [command, args] of commands) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  const ok = result.status === 0;
  console.log(`${ok ? 'OK ' : 'ERR'} ${command} ${args.join(' ')}`);
  if (!ok) {
    console.log(result.stderr || result.stdout || 'No output');
  }
}

const requiredDirs = ['./storage', './storage/output', './storage/tmp', './storage/downloads', './storage/uploads', './storage/assets'];
for (const dir of requiredDirs) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  console.log(`OK  ${dir}`);
}
