import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT, resolveDir } from '../src/config.ts';

describe('config directories', () => {
  it('resolves relative paths from the project root and keeps absolute ones', () => {
    expect(resolveDir('./data', 'x')).toBe(path.join(ROOT, 'data'));
    expect(resolveDir('', 'data')).toBe(path.join(ROOT, 'data'));
    expect(resolveDir('/srv/ntl', 'data')).toBe('/srv/ntl');
  });
});
