import { describe, expect, it } from 'vitest';
import { isHolidaySeason } from './season';

describe('holiday season', () => {
  it('is on from 20 December to 1 January (local time) and off otherwise', () => {
    expect(isHolidaySeason(new Date(2026, 11, 19, 23, 59))).toBe(false);
    expect(isHolidaySeason(new Date(2026, 11, 20, 0, 0))).toBe(true);
    expect(isHolidaySeason(new Date(2026, 11, 25))).toBe(true);
    expect(isHolidaySeason(new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 1, 23, 59))).toBe(true);
    expect(isHolidaySeason(new Date(2027, 0, 2, 0, 0))).toBe(false);
    expect(isHolidaySeason(new Date(2027, 6, 1))).toBe(false);
  });
});
