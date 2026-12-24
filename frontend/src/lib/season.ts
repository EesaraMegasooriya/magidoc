/** The holiday look (snow, logo hat, greeting) runs from 20 December to 1 January, by the user's local date. */
export function isHolidaySeason(now: Date = new Date()): boolean {
  const month = now.getMonth(); // 0 = January
  const day = now.getDate();
  return (month === 11 && day >= 20) || (month === 0 && day <= 1);
}
