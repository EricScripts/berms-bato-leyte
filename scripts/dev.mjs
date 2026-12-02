import { spawn } from 'node:child_process';

const server = spawn('npx', ['tsx', 'watch', 'server/index.ts'], {
  stdio: 'inherit',
  shell: true,
});

const client = spawn('npx', ['vite'], {
  stdio: 'inherit',
  shell: true,
});

function shutdown() {
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
