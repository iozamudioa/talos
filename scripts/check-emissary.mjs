import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/sh.exe' : '/bin/sh';
let previous;
for (const file of ['compose.yaml', 'compose.deploy.yaml']) {
  const compose = readFileSync(file, 'utf8');
  const section = compose.split('  talos-emissary:')[1].split('  talos-timelapse:')[0];
  assert.match(section, /stop_grace_period: 45s/);
  let script = section.split(/      - \|\r?\n/)[1].split('    healthcheck:')[0]
    .replace(/^        /gm, '').replaceAll('$$', '$');
  if (previous) assert.equal(script, previous, 'Build and deployment scripts must agree');
  previous = script;
  script = script.replace(/^instance_id=.*$/m, 'instance_id="talos-shutdown-test"');
  // Isolate the script from the filesystem and network. The background sleep
  // sends TERM to its parent, exercising the actual signal trap and wait path.
  const stubs = `
curl() { printf 'REQUEST %s\\n' "$*"; }
touch() { :; }
rm() { :; }
sleep() { kill -TERM "$$"; }
`;
  const result = spawnSync(shell, ['-ec', stubs + script], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, BASTION_URL: 'http://bastion-test', BASTION_USERNAME: 'test', BASTION_PASSWORD: 'test' },
  });
  assert.equal(result.status, 0, `${file}: ${result.error || result.stderr}`);
  const requests = result.stdout.split('\n').filter(line => line.startsWith('REQUEST '));
  assert.equal(requests.length, 2, result.stdout);
  assert.match(requests[0], /--data .*talos-shutdown-test/);
  assert.match(requests[1], /--request DELETE http:\/\/bastion-test\/internal\/kingdom\/taverns\/talos-shutdown-test/);
  assert.match(requests[1], /--basic --user test:test/);
  console.log(`PASS: ${file} sends one authenticated instance DELETE on TERM and exits`);
}
