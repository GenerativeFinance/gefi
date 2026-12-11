// Scan tracked text without echoing the matched credentials or their lines.
import { spawnSync } from 'node:child_process';
const patterns = ['GOCSPX-[A-Za-z0-9_-]{20,}', '[0-9]{8,}-[a-z0-9]+[.]apps[.]googleusercontent[.]com'];
const result = spawnSync('git', ['grep', '-I', '-l', '-E', patterns.join('|'), '--', '.'], { encoding: 'utf8' });
if (result.status === 0) {
  console.error('Remove hardcoded Google OAuth configuration from these files before pushing:');
  console.error(result.stdout.trim());
  process.exitCode = 1;
} else if (result.status !== 1) {
  throw new Error('Could not inspect tracked files');
}
