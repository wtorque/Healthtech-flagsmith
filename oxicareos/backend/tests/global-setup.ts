import { execSync } from 'child_process';
import { rmSync } from 'fs';

/** Fresh, isolated SQLite database for every test run. Never touches dev.db. */
export default function setup() {
  rmSync('./tests/.uploads', { recursive: true, force: true });
  execSync('npx prisma db push --force-reset --skip-generate', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: 'file:./test.db' },
  });
  return () => rmSync('./tests/.uploads', { recursive: true, force: true });
}
