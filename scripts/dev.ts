// Starts the MODUS API server and the Vite frontend together for local development.
const server = Bun.spawn(['bun', 'run', 'server/index.ts'], {
  stdout: 'inherit',
  stderr: 'inherit',
  stdin: 'inherit',
  env: { ...process.env },
});
const vite = Bun.spawn(['bun', 'x', 'vite', '--host', '127.0.0.1', '--port', '5173'], {
  stdout: 'inherit',
  stderr: 'inherit',
  stdin: 'inherit',
  env: { ...process.env },
});

const shutdown = () => {
  try { server.kill(); } catch {}
  try { vite.kill(); } catch {}
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const code = await Promise.race([server.exited, vite.exited]);
console.log(`[MODUS] A dev process exited with code ${code}. Stopping the other process.`);
shutdown();
export {};
