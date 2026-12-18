/* Amenities shown on the homepage. Each is something visible in the cafe's own photos or guest reviews. */
const svg = (d) => function Icon() { return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{d}</svg>; };

const Cake = svg(<><path d="M4 20h16v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2z" /><path d="M4 16c2 1.5 3 1.5 4 0 1 1.5 3 1.5 4 0 1 1.5 3 1.5 4 0 1 1 2 1.2 4 0" /><path d="M12 12V8" /><path d="M12 5.5c.9.9.9 1.9 0 2.5-.9-.6-.9-1.6 0-2.5z" /></>);
const Leaf = svg(<><path d="M5 19c0-9 5-14 14-14 0 9-5 14-14 14z" /><path d="M5 19c3-4 6-7 10-9" /></>);
const Lights = svg(<><path d="M3 6c4 4 14 4 18 0" /><path d="M7 9.6V12M12 11v2.5M17 9.6V12" /><circle cx="7" cy="13.3" r="1.3" /><circle cx="12" cy="15.6" r="1.3" /><circle cx="17" cy="13.3" r="1.3" /></>);
const Swing = svg(<><path d="M4 21 12 3l8 18" /><path d="M9 10v7M15 10v7" /><path d="M8 17h8" /></>);
const Cup = svg(<><path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" /><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 3c-1 1 1 2 0 3M12 3c-1 1 1 2 0 3" /></>);
const Sparkle = svg(<><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /><path d="m6 6 2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></>);

/* Edit to match what the cafe really offers. Remove anything that is not true. */
export const amenities = [
  ['Cooked fresh to order', 'Nothing sits on a counter. Each dish is made when you order it.', Cup],
  ['Group and family seating', 'Tables for two and long tables for friends and family.', Leaf],
  ['Celebrations', 'Birthdays and small get-togethers. Message us with the date and group size.', Cake],
  ['Warm lighting', 'Soft, warm light over every table once the sun goes down.', Lights],
];
