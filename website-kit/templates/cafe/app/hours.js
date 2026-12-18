/* One schedule for the whole site: header strip, visit section, contact page, footer and structured data.
   Times are 24h "HH:MM" in the time zone below. Edit here only. */
export const timeZone = 'Asia/Kolkata'; // change to the restaurant's IANA time zone
export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const daily = ['10:00', '22:00'];
export const schedule = Object.fromEntries(days.map((d) => [d, daily]));
/* Holiday overrides, keyed by local date 'YYYY-MM-DD'. null = closed, ['12:00','22:00'] = special hours.
   Add festival or holiday dates here. */
export const holidayOverrides = {};
export const hoursNote = 'Hours can differ on festivals and holidays, so message us first for those days.';

export function clock(t) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const range = ([a, b]) => `${clock(a)}–${clock(b)}`;

/* Groups consecutive days with identical hours: [{ label: 'Every day', hours: '4:00 PM–11:30 PM', days: [...] }] */
export function hoursRows() {
  const rows = [];
  for (const d of days) {
    const r = range(schedule[d]);
    const last = rows[rows.length - 1];
    if (last && last.hours === r) last.days.push(d); else rows.push({ hours: r, days: [d] });
  }
  return rows.map((r) => ({ ...r, label: r.days.length === 7 ? 'Every day' : r.days.length === 1 ? r.days[0] : `${r.days[0]}–${r.days[r.days.length - 1]}` }));
}
export const hoursSummary = hoursRows().map((r) => `${r.label}, ${r.hours}`).join(' · ');
export const hoursShort = hoursRows()[0].hours;

function istParts(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { weekday: p.weekday, date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/* { open: boolean, text: string } for Asia/Kolkata, honouring holiday overrides. */
export function openStatus(now = new Date()) {
  const { weekday, date, minutes } = istParts(now);
  const today = date in holidayOverrides ? holidayOverrides[date] : schedule[weekday];
  if (!today) return { open: false, text: 'Closed today' };
  const [o, c] = today.map(toMin);
  if (minutes >= o && minutes < c) return { open: true, text: `Open now · until ${clock(today[1])}` };
  if (minutes < o) return { open: false, text: `Closed · opens ${clock(today[0])}` };
  return { open: false, text: 'Closed for today' };
}
