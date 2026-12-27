// Prints the coming days of Haggle and checks every item. Free and offline.
//
//   npm run schedule                      the next 30 days from today
//   npm run schedule -- --days 60         more days
//   npm run schedule -- --from 2027-01-04 --launch 2027-01-04
//
// --launch is the day that is #1; without it, HAGGLE_LAUNCH_DATE, then the
// default in src/daily.js. Exits 1 when an item has a problem.
import { etDate, launchDateFrom } from '../src/daily.js';
import { checkItems, scheduleFor } from '../src/schedule.js';
import { SCENARIOS } from '../src/scenarios.js';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const launchDate = launchDateFrom(arg('launch') ?? process.env.HAGGLE_LAUNCH_DATE);
const from = launchDateFrom(arg('from'), { warn() {} }) === arg('from') ? arg('from') : etDate();
const days = Math.min(366, Math.max(1, Math.floor(Number(arg('days'))) || 30));

const rows = scheduleFor({ from, days, launchDate });
console.log(`Day #1 is ${launchDate}. Days change at midnight Eastern.\n`);
for (const r of rows) {
  const repeat = r.round > 1 && (r.number - 1) % SCENARIOS.length === 0 ? `  <- round ${r.round}: the items repeat from here` : '';
  console.log(`${r.day}  #${String(r.number).padEnd(4)} ${r.item.padEnd(42)} ${r.seller.padEnd(10)} ${r.mood}${repeat}`);
}
if (from < launchDate) console.log(`\nNote: days before ${launchDate} all play item 1 as #1.`);

const problems = checkItems();
console.log(`\n${SCENARIOS.length} items checked, ${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
for (const p of problems) console.log(`  ${p.id}: ${p.problem}`);
process.exitCode = problems.length ? 1 : 0;
