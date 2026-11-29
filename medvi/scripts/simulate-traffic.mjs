// Simulated visitors for the Flagsmith experiment `exp_result_layout`.
//
//   node scripts/simulate-traffic.mjs [--users 800] [--p-control 0.12] [--p-variant 0.17] [--seed 7]
//
// THIS DATA IS SIMULATED. The tap rates are numbers we CHOOSE below, so the
// "lift" Flagsmith then shows is built into the script and is NOT evidence that
// the urgency-first layout works. Real users must be measured before any claim.
// Every simulated event carries metadata { source: "simulated" } and every
// simulated visitor id starts with "sim_".
//
// Each simulated visitor: gets a variant from Flagsmith (the real split, so an
// exposure is recorded), then taps "Summary for my doctor" with a fixed
// probability that depends on the variant they were shown.
import flagsmith from '@flagsmith/flagsmith/isomorphic';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : fallback;
};
const USERS = arg('users', 800);
const P_CONTROL = arg('p-control', 0.12);   // chance of a tap after summary_first
const P_VARIANT = arg('p-variant', 0.17);   // chance of a tap after urgency_first
let seed = arg('seed', 7);
const ENVIRONMENT_KEY = process.env.FLAGSMITH_ENVIRONMENT_KEY || 'ng8ZpcL3ZmMEMcCYKTDu57'; // public client-side key

// Small seeded generator so a run can be repeated.
const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

await flagsmith.init({ environmentID: ENVIRONMENT_KEY, enableEvents: true, cacheFlags: false });

const shown = { summary_first: 0, urgency_first: 0 };
const taps = { summary_first: 0, urgency_first: 0 };
for (let i = 1; i <= USERS; i++) {
  await flagsmith.identify(`sim_${String(i).padStart(5, '0')}`);
  const flag = flagsmith.getExperimentFlag('exp_result_layout'); // records the exposure
  const variant = flag?.value === 'urgency_first' ? 'urgency_first' : 'summary_first';
  shown[variant]++;
  if (random() < (variant === 'urgency_first' ? P_VARIANT : P_CONTROL)) {
    taps[variant]++;
    flagsmith.trackEvent('doctor_summary_clicked', { metadata: { source: 'simulated' } });
  }
  if (i % 100 === 0) console.log(`  ${i}/${USERS} simulated visitors`);
}
await flagsmith.flushEvents();
await flagsmith.close?.(10_000);

const rate = v => (shown[v] ? (100 * taps[v] / shown[v]).toFixed(1) : '0.0');
console.log('\nSimulated run finished (data is simulated, not real users):');
console.log(`  summary_first: ${shown.summary_first} shown, ${taps.summary_first} taps (${rate('summary_first')}%)`);
console.log(`  urgency_first: ${shown.urgency_first} shown, ${taps.urgency_first} taps (${rate('urgency_first')}%)`);
