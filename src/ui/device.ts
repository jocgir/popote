// The device in hand, for the help that only suits one (sharehelp.ts, sendhelp.ts).
export type Device = 'ios' | 'android' | 'computer';

/** An iPad says it is a Mac, but no Mac has a touch screen. */
export function device(n: { userAgent: string; maxTouchPoints: number } = navigator): Device {
  if (/iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(n.userAgent) ? 'android' : 'computer';
}
