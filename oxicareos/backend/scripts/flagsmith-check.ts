import 'dotenv/config';
import prisma from '../src/lib/prisma';
import { closeFlagProvider, getFlagProvider } from '../src/lib/flagsmith/client';
import { FEATURE_NAMES } from '../src/lib/flagsmith/features';
import { subjectIdFor } from '../src/lib/flagsmith/subject';
import { buildTraits } from '../src/lib/flagsmith/traits';

/**
 * Live Flagsmith check. Run after setting FLAGSMITH_SERVER_KEY:
 *
 *   npm run flagsmith:check
 *
 * 1. Environment flags: all 5 features must say source=FLAGSMITH (FALLBACK means the
 *    feature is missing in Flagsmith, or the key is wrong).
 * 2. Identity flags for each SYNTHETIC demo patient: prints the Flagsmith identity to use for
 *    overrides and the variant Flagsmith returns right now. Run it again after changing an
 *    override; the value changes with no redeploy.
 *
 * Sends only pseudonymous identities and allowlisted traits, the same as the app.
 */
async function main(): Promise<void> {
  const provider = getFlagProvider();
  if (!provider.configured) {
    console.log('FLAGSMITH_SERVER_KEY is not set in backend/.env. Nothing to check.'); // toolkit:allow — CLI output
    return;
  }

  console.log('\nEnvironment flags'); // toolkit:allow
  const env = await provider.getEnvironmentFlags();
  let missing = 0;
  for (const name of FEATURE_NAMES) {
    const f = env[name];
    if (f.source !== 'FLAGSMITH') missing++;
    console.log(`  ${f.source === 'FLAGSMITH' ? 'OK  ' : 'MISS'} ${name.padEnd(34)} enabled=${f.enabled} value=${JSON.stringify(f.value)}`); // toolkit:allow
  }

  console.log('\nSynthetic demo patients (use the identity for Flagsmith overrides)'); // toolkit:allow
  const users = await prisma.user.findMany({ where: { isSynthetic: true, role: 'PATIENT' }, select: { id: true, email: true }, orderBy: { email: 'asc' } });
  const traits = buildTraits({ role: 'PATIENT', platform: 'web', isSynthetic: true });
  for (const u of users) {
    const subjectId = subjectIdFor(u.id);
    const flags = await provider.getIdentityFlags(subjectId, traits);
    const exp = flags.patient_report_access_experiment;
    console.log(`  ${u.email.padEnd(30)} ${subjectId}  experiment=${exp.enabled ? JSON.stringify(exp.value) : 'off'} ai_assistant=${flags.patient_ai_assistant.enabled}`); // toolkit:allow
  }

  console.log(missing ? `\n${missing} feature(s) not found in Flagsmith. Check the feature IDs in docs/flagsmith-setup.md.` : `\nAll ${FEATURE_NAMES.length} features resolve live from Flagsmith.`); // toolkit:allow
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeFlagProvider();
    await prisma.$disconnect();
  });
