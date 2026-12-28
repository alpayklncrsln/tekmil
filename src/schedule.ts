const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEK = 7;

export type Clock = { hour: number; minute: number };

export function parseTimes(text: string): Clock[] {
  return text.split(",").map((part) => {
    const [, hour, minute] = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(part) ?? [];
    if (hour === undefined) throw new Error(`"${part.trim()}" is not a time; write --at 09:00 or --at 09:00,18:30`);
    return { hour: Number(hour), minute: Number(minute) };
  });
}

export function parseDays(text: string): number[] {
  return text.split(",").map((part) => {
    const day = DAYS.indexOf(part.trim().toLowerCase());
    if (day < 0) throw new Error(`"${part.trim()}" is not a day; write --on ${DAYS.slice(1).join(",")},${DAYS[0]} or some of them`);
    return day;
  });
}

export function findNextTime(times: Clock[], days: number[], after: Date): Date {
  const upcoming = Array.from({ length: WEEK + 1 }, (_, offset) => offset).flatMap((offset) => times.map(({ hour, minute }) =>
    new Date(after.getFullYear(), after.getMonth(), after.getDate() + offset, hour, minute)));
  return upcoming.filter((time) => time > after && (!days.length || days.includes(time.getDay()))).reduce((first, time) => (time < first ? time : first));
}
