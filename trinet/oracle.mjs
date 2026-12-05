import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createCore } from './core.mjs';

export const ORACLE_SHA256 = '8137cdf0949444f5e7cec215befc9391d768701c9dafc5f93adcf3d0e58ba708';

export async function loadCore(path = process.env.CVNSS_CONVERTER, options) {
  if (!path) throw new Error('Set CVNSS_CONVERTER to the local Audit-Safe 5.0 converter.');
  const bytes = await readFile(path);
  if (createHash('sha256').update(bytes).digest('hex') !== ORACLE_SHA256) {
    throw new Error('CVNSS converter SHA-256 mismatch.');
  }
  const scope = {};
  runInNewContext(bytes.toString('utf8'), scope, { filename: 'cvnss-converter.js', timeout: 5000 });
  return createCore(scope.CVNSSConverter, options);
}
