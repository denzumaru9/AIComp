import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * Resolve a provider working directory and reject paths outside the configured
 * workspace, including symlink escapes. Both paths must already exist.
 */
export function resolveWorkspaceCwd(workspaceRoot: string, requestedCwd?: string): string {
  const root = realpathSync(path.resolve(workspaceRoot));
  const target = realpathSync(path.resolve(requestedCwd ?? root));
  const relative = path.relative(root, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('Provider working directory must remain inside the configured workspace');
  }
  return target;
}

export const MAX_PROVIDER_OUTPUT_LINE_BYTES = 1024 * 1024;
