import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('license', () => {
  it('the copy served at /LICENSE.txt is identical to LICENSE', () => {
    expect(readFileSync('public/LICENSE.txt', 'utf8')).toBe(readFileSync('LICENSE', 'utf8'));
  });
});
