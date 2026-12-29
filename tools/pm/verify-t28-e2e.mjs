#!/usr/bin/env node
// F26. A successful merchant fee never counts as a customer payment.
import { createReport, read, pass, skip } from './verify-lib.mjs';
import { checkPilotSettlement, runPilotSuite } from './pilot-settlement.mjs';

const report = createReport('T28 (F26)');
await report.check('Job, change orders, invoice and signed payment callbacks (isolated Worker fixtures)',
  () => runPilotSuite('journey'));
await report.check('Named customer payment on the same consented request, quote, booking and fee',
  () => checkPilotSettlement(process.argv.slice(2), { invoice: true }));

// Approval, source attribution, offline customer consent and net settlement
// are not established by a payments row. F24 owns permitted channels.
await report.check('F23–F25 accepted independently', () => {
  for (const card of ['T25', 'T26', 'T27']) {
    if (!/^- status: done\s*$/m.test(read('apps/greenput/pm/cards/' + card + '.md'))) {
      return skip(card + ' still requires independent review');
    }
  }
  return pass();
});
process.exitCode = report.finish();
