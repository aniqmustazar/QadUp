import { describe, expect, it } from 'vitest';
import { validateIlmuAnswer } from '@/lib/server/validator';

const allowed = { sources: new Set(['src-a', 'src-b']), videos: new Set(['vid-a']) };
const reply = (over: Record<string, unknown> = {}) => JSON.stringify({
  status: 'answered', answer: 'Claim one [1]. Claim two [2].', reason: '', videoIds: [],
  claimSourceIds: [{ marker: 1, sourceIds: ['src-a'] }, { marker: 2, sourceIds: ['src-b'] }], ...over,
});

describe('validateIlmuAnswer', () => {
  it('accepts a reply whose markers and IDs all match', () => {
    expect(validateIlmuAnswer(reply(), allowed).ok).toBe(true);
  });
  it('rejects an unknown source ID', () => {
    const r = validateIlmuAnswer(reply({ claimSourceIds: [{ marker: 1, sourceIds: ['src-a'] }, { marker: 2, sourceIds: ['src-invented'] }] }), allowed);
    expect(r).toMatchObject({ ok: false, problem: expect.stringContaining('src-invented') });
  });
  it('rejects a marker in the text that has no citation', () => {
    expect(validateIlmuAnswer(reply({ answer: 'One [1]. Two [2]. Three [3].' }), allowed).ok).toBe(false);
  });
  it('rejects a citation whose marker is missing from the text', () => {
    expect(validateIlmuAnswer(reply({ answer: 'Only one [1].' }), allowed).ok).toBe(false);
  });
  it('rejects a URL in the answer text', () => {
    expect(validateIlmuAnswer(reply({ answer: 'See https://evil.example [1] and [2].' }), allowed).ok).toBe(false);
  });
  it('rejects a video ID outside the allowed set', () => {
    expect(validateIlmuAnswer(reply({ videoIds: ['vid-other'] }), allowed).ok).toBe(false);
  });
  it('rejects non-JSON output', () => {
    expect(validateIlmuAnswer('not json', allowed).ok).toBe(false);
  });
});
