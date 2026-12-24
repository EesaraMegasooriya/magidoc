import { describe, expect, it } from 'vitest';
import { avatarSvg, avatarTraits, isAvatarCode, randomAvatarCode } from './avatars';

describe('illustrated avatars', () => {
  it('makes valid random codes like the server', () => {
    for (let i = 0; i < 50; i++) expect(randomAvatarCode()).toMatch(/^v1:[a-z0-9]{10}$/);
    expect(isAvatarCode('v1:abc123')).toBe(true);
    expect(isAvatarCode('v2:abc123')).toBe(false);
    expect(isAvatarCode('v1:<script>')).toBe(false);
    expect(isAvatarCode(null)).toBe(false);
  });

  it('always draws the same person for the same code', () => {
    expect(avatarTraits('v1:teammate1')).toEqual(avatarTraits('v1:teammate1'));
    expect(avatarSvg('v1:teammate1', 'x')).toBe(avatarSvg('v1:teammate1', 'x'));
  });

  it('gives lots of different people', () => {
    const looks = new Set(Array.from({ length: 300 }, (_, i) => JSON.stringify(avatarTraits(`v1:user${i}`))));
    expect(looks.size).toBeGreaterThan(290);
    const hair = new Set(Array.from({ length: 300 }, (_, i) => avatarTraits(`v1:user${i}`).hair));
    expect(hair.size).toBe(11);
  });

  it('never puts the code or unsafe ids into the markup', () => {
    const svg = avatarSvg('v1:zzzzzz', 'id"><script>');
    expect(svg).not.toContain('zzzzzz');
    expect(svg).not.toContain('<script');
    expect(svg).toContain('id="idscript-bg"');
    expect(svg.startsWith('<svg') && svg.endsWith('</svg>')).toBe(true);
  });
});
