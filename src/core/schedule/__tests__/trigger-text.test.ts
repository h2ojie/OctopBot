import {
  formatRunTime,
  lastRunOutcome,
  parseRoutineSchedule,
  routineScheduleText,
  type ScheduleLabels,
} from '../trigger-text';

const labels: ScheduleLabels = {
  daily: time => `daily ${time}`,
  weekdays: time => `weekdays ${time}`,
  weekly: (days, time) => `weekly ${days} ${time}`,
  monthly: (day, time) => `monthly ${day} ${time}`,
  hourly: minute => `hourly :${minute}`,
  intervalEvery: seconds => `every ${seconds}s`,
  once: when => `once ${when}`,
  mail: 'on mail',
  weekdayNames: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  daySeparator: ', ',
};

describe('parseRoutineSchedule', () => {
  it.each([
    ['cron:0 8 * * *', { kind: 'daily', time: '08:00' }],
    ['cron:30 7 * * 0-6', { kind: 'daily', time: '07:30' }],
    ['cron:0 18 * * 1-5', { kind: 'weekdays', time: '18:00' }],
    ['cron:0 18 * * 1,2,3,4,5', { kind: 'weekdays', time: '18:00' }],
    ['cron:0 10 * * 1', { kind: 'weekly', days: [1], time: '10:00' }],
    ['cron:0 10 * * 7,3', { kind: 'weekly', days: [0, 3], time: '10:00' }],
    ['cron:15 9 1 * *', { kind: 'monthly', day: 1, time: '09:15' }],
    ['cron:5 * * * *', { kind: 'hourly', minute: 5 }],
    ['interval:3600', { kind: 'interval', seconds: 3600 }],
    ['date:2030-01-02T08:00:00', { kind: 'once', when: '2030-01-02 08:00' }],
    ['agently:inst_1', { kind: 'mail' }],
  ] as const)('reads %p', (trigger, expected) => {
    expect(parseRoutineSchedule(trigger)).toEqual(expected);
  });

  it.each([
    ['cron:*/15 * * * *', '*/15 * * * *'],
    ['cron:0 9 * 1 *', '0 9 * 1 *'],
    ['cron:0 9-17 * * *', '0 9-17 * * *'],
    ['cron:0 9 1 * 1', '0 9 1 * 1'],
    ['cron:0 9 * * MON', '0 9 * * MON'],
  ])('keeps %p as an expression', (trigger, expr) => {
    expect(parseRoutineSchedule(trigger)).toEqual({ kind: 'cron', expr });
  });

  it('keeps unreadable triggers as written', () => {
    expect(parseRoutineSchedule('interval:0')).toEqual({ kind: 'raw', value: 'interval:0' });
    expect(parseRoutineSchedule('later')).toEqual({ kind: 'raw', value: 'later' });
    expect(parseRoutineSchedule('cron:')).toEqual({ kind: 'raw', value: 'cron:' });
  });
});

describe('routineScheduleText', () => {
  it('names the readable shapes', () => {
    expect(routineScheduleText('cron:0 8 * * *', labels)).toBe('daily 08:00');
    expect(routineScheduleText('cron:0 10 * * 1,3', labels)).toBe('weekly Mon, Wed 10:00');
    expect(routineScheduleText('interval:1800', labels)).toBe('every 1800s');
    expect(routineScheduleText('date:2030-01-02T08:00:00', labels)).toBe('once 2030-01-02 08:00');
    expect(routineScheduleText('agently:x', labels)).toBe('on mail');
  });

  it('shows other expressions without the kind prefix', () => {
    expect(routineScheduleText('cron:*/15 * * * *', labels)).toBe('*/15 * * * *');
  });
});

describe('lastRunOutcome', () => {
  it('maps the server statuses', () => {
    expect(lastRunOutcome('ok')).toBe('ok');
    expect(lastRunOutcome('error')).toBe('error');
    expect(lastRunOutcome('missed')).toBe('missed');
    expect(lastRunOutcome('weird')).toBe('other');
    expect(lastRunOutcome(null)).toBeNull();
    expect(lastRunOutcome('')).toBeNull();
  });
});

describe('formatRunTime', () => {
  const noonUtc = Date.UTC(2030, 0, 2, 12, 0) / 1000;

  it('formats in the server timezone when given', () => {
    expect(formatRunTime(noonUtc, 'en-GB', 'Asia/Shanghai')).toContain('20:00');
    expect(formatRunTime(noonUtc, 'en-GB', 'UTC')).toContain('12:00');
  });

  it('falls back to the device zone for an unknown zone', () => {
    expect(() => formatRunTime(noonUtc, 'en-US', 'Not/AZone')).not.toThrow();
  });
});
