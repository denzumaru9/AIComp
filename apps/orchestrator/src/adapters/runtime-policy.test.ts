import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveWorkspaceCwd } from './runtime-policy.js';

describe('provider workspace policy', () => {
  let root: string | undefined;

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  it('allows the workspace root and an existing child directory', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    mkdirSync(path.join(root, 'project'));
    expect(resolveWorkspaceCwd(root)).toBe(root);
    expect(resolveWorkspaceCwd(root, path.join(root, 'project'))).toBe(path.join(root, 'project'));
  });

  it('rejects a directory outside the workspace', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    const outside = mkdtempSync(path.join(tmpdir(), 'aicomp-outside-'));
    try {
      expect(() => resolveWorkspaceCwd(root!, outside)).toThrow('inside the configured workspace');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('rejects a symlink that escapes the workspace', () => {
    root = mkdtempSync(path.join(tmpdir(), 'aicomp-workspace-'));
    const outside = mkdtempSync(path.join(tmpdir(), 'aicomp-outside-'));
    try {
      symlinkSync(outside, path.join(root, 'escape'), 'dir');
      expect(() => resolveWorkspaceCwd(root!, path.join(root!, 'escape'))).toThrow('inside the configured workspace');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
