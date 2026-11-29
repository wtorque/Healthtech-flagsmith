import { execSync } from 'child_process';
import { rmSync } from 'fs';

/** Fresh, isolated PostgreSQL database (oxicare_os_test) for every test run. Never touches oxicare_os. */
export default function setup() {
  rmSync('./tests/.uploads', { recursive: true, force: true });
  execSync('npx prisma db push --force-reset --skip-generate', {
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgresql://harshh@127.0.0.1:5432/oxicare_os_test?schema=public' },
  });
  return () => rmSync('./tests/.uploads', { recursive: true, force: true });
}
