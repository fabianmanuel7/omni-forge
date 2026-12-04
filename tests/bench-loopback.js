'use strict'

// Run only against an existing authorized loopback server. Peak RSS comes
// from Linux wait4 via Python and is valid even for a failed client session.
const { spawnSync } = require('node:child_process')
const { resolve } = require('node:path')

const [portArgument, secondsArgument = '65', variant = 'forge'] = process.argv.slice(2)
const port = Number(portArgument)
const seconds = Number(secondsArgument)
if (!Number.isInteger(port) || port < 1 || port > 65535 ||
    !Number.isInteger(seconds) || seconds < 2 || seconds > 300 ||
    !['forge', 'vanilla'].includes(variant) || process.platform !== 'linux') {
  console.error('Linux usage: node bench-loopback.js PORT [SECONDS=65] [forge|vanilla]')
  process.exitCode = 2
} else {
  const client = resolve(__dirname, '../client/cli.js')
  const args = [client, '--host', '127.0.0.1', '--port', String(port), '--username', 'LocalBench',
    '--local-test', '--require-keepalive', '--duration', String(seconds)]
  if (variant === 'vanilla') args.push('--vanilla')
  const code = [
    'import json, subprocess, sys, resource',
    'timeout = int(sys.argv[1])',
    'exitcode, error = 1, None',
    'try:',
    '    exitcode = subprocess.run(sys.argv[2:], timeout=timeout, check=False).returncode',
    'except (subprocess.TimeoutExpired, OSError) as exc:',
    '    error = str(exc)',
    'rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss',
    'print(json.dumps(dict(event="loopback_bench", processMaxRssKiB=rss or None, code=exitcode, error=error,',
    '  caveat="Single client process RSS, not whole-service cgroup peak or production fit.")), flush=True)',
    'sys.exit(exitcode if exitcode >= 0 else (128 - exitcode))'
  ].join('\n')
  const outcome = spawnSync('python3', ['-c', code, String(seconds + 45), process.execPath, ...args], { stdio: 'inherit' })
  if (outcome.error) console.error(outcome.error.message)
  process.exitCode = outcome.status ?? 1
}
