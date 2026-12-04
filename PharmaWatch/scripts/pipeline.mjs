import { spawnSync } from 'node:child_process';
const env = {
  ...process.env,
  PW_DATA_DIR: process.env.PW_DATA_DIR || 'pipeline/cache',
};
for (const script of [
  'fetch_openfda',
  'load_sider',
  'fetch_labels',
  'build_brand_map',
  'train_normalizer',
  'simulate_reports',
  'compute_signals',
  'train_models',
  'validate_signals',
  'load_to_db',
]) {
  const args = ['pipeline/' + script + '.py'];
  if (script === 'load_to_db') args.push('--out', env.PW_DATA_DIR);
  const result = spawnSync(process.env.PYTHON || 'python', args, {
    env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
