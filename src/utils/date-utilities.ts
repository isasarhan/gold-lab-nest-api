/** The workshop's time zone: it decides which day and month a record belongs to. */
export const SHOP_TIME_ZONE = 'Asia/Beirut';

const shopClock = new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** The moment a month starts in the workshop, whatever the server's time zone. Month 0 is January. */
export function startOfShopMonth(year: number, month: number) {
    const utc = Date.UTC(year, month, 1);
    const clock = Object.fromEntries(shopClock.formatToParts(utc).map(({ type, value }) => [type, Number(value)]));
    const offset = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second) - utc;
    return new Date(utc - offset);
}

export const shopYearRange = (year: number) => ({ start: startOfShopMonth(year, 0), end: startOfShopMonth(year + 1, 0) });

export function getStartOfMonth(year: number, month: number) {
    return new Date(year, month, 1);
}

/**
 * Resolves an analytics date window from optional filters, using the same
 * precedence as AttendanceService.filter: explicit range -> year + month ->
 * year (whole year) -> current year.
 */
export function resolveAnalyticsDateRange(args: {
    year?: number;
    month?: number;
    startDate?: Date | string;
    endDate?: Date | string;
}): { start: Date; end: Date } {
    if (args.startDate && args.endDate) {
        return { start: new Date(args.startDate), end: new Date(args.endDate) };
    }
    const year = args.year || new Date().getFullYear();
    if (args.month) {
        return {
            start: startOfShopMonth(year, args.month - 1),
            end: startOfShopMonth(year, args.month),
        };
    }
    return shopYearRange(year);
}

export const getAllYearMonths = (year: number) => {
    let months: Date[] = [];
    for (let i = 0; i < 12; i++) {
        months.push(getStartOfMonth(year, i));
    }
    return months;
}

export const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

export function combineDateAndTime(dateStr: string, timeStr: string): Date {
    return new Date(`${dateStr}T${timeStr}:00`);
}

export function excelDateToJSDate(serial: number): Date {
 const epoch = new Date(Date.UTC(1899, 11, 30)); // Excel's base date is 1899-12-30
    const msPerDay = 86400000; // Number of milliseconds in one day
    const date = new Date(epoch.getTime() + serial * msPerDay);
    return date;
}

export const dateFormatter = (value:string) => {
    const date = new Date(value);
    const formattedDate = date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
    });
    return formattedDate
}
