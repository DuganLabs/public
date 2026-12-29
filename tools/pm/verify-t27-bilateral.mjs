#!/usr/bin/env node
// F25 v14. See pilot-settlement.mjs for the scoped GreenPut test receipt.
import { createReport } from './verify-lib.mjs';
import { checkPilotSettlement, checkStageFeeSchema, runPilotSuite } from './pilot-settlement.mjs';

// An explicitly selected staging catalog can be checked before an operator
// supplies a booking. Schema readiness alone must never print VERIFIED.
if (process.argv.includes('--schema-only')) {
  if (process.argv.length !== 3) {
    console.error('--schema-only does not accept booking details');
    process.exit(1);
  }
  const result = await checkStageFeeSchema({ db: process.env.VERIFY_GREENPUT_D1_ID });
  console.log('F25 catalog only [' + result.status + '] ' + result.detail);
  process.exit(result.status === 'PASS' ? 0 : 1);
}

const report = createReport('T27 (F25)');
await report.check('Staff booking, receiver rates, retries, pauses and reversals (isolated Stripe fixtures)',
  () => runPilotSuite('fees'));
await report.check('Automatic saved-card collection on a staged self-booking (isolated Worker fixtures)',
  () => runPilotSuite('journey'));
await report.check('Named booking matches one reviewed test-mode merchant PaymentIntent and no deposit',
  () => checkPilotSettlement(process.argv.slice(2)));
process.exitCode = report.finish();
