import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./route.ts', import.meta.url), 'utf8');

describe('public QR scan contract', () => {
  it('does not serialize a session credential in the public scan response', () => {
    const responseLine = source.split('\n').find((line) => line.includes('return NextResponse.json({ success: true, data:')) ?? '';
    expect(responseLine).not.toContain('session_code');
    expect(responseLine).not.toContain('access_code');
  });
});
