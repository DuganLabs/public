#!/usr/bin/env node
// F25 v14. See pilot-settlement.mjs for the scoped GreenPut test receipt.
import { createReport } from './verify-lib.mjs';
import { checkPilotSettlement, runPilotSuite } from './pilot-settlement.mjs';

const report = createReport('T27 (F25)');
await report.check('Staff booking, receiver rates, retries, pauses and reversals (isolated Stripe fixtures)',
  () => runPilotSuite('fees'));
await report.check('Automatic saved-card collection on a staged self-booking (isolated Worker fixtures)',
  () => runPilotSuite('journey'));
await report.check('Named GreenPut booking has one collected receiver fee and no deposit',
  () => checkPilotSettlement(process.argv.slice(2)));
process.exitCode = report.finish();
