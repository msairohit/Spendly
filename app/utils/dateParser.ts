/**
 * Utility functions for parsing transaction dates and times.
 */

/**
 * Safely parses an expense date value from Firestore document data.
 * Properly handles:
 * - ISO date strings ("2026-11-22T10:15:00.000Z")
 * - Firestore Timestamp instances (having .toDate())
 * - JavaScript Date objects
 * - Epoch timestamps (milliseconds)
 * Falls back to createdAt timestamp or current date if missing/invalid.
 */
export function parseExpenseDate(dateVal: any, createdAtVal?: any): Date {
    if (dateVal) {
        if (typeof dateVal === "string") {
            const d = new Date(dateVal);
            if (!isNaN(d.getTime())) return d;
        } else if (typeof dateVal?.toDate === "function") {
            const d = dateVal.toDate();
            if (d instanceof Date && !isNaN(d.getTime())) return d;
        } else if (dateVal instanceof Date) {
            if (!isNaN(dateVal.getTime())) return dateVal;
        } else if (typeof dateVal === "number") {
            const d = new Date(dateVal);
            if (!isNaN(d.getTime())) return d;
        }
    }
    if (createdAtVal && typeof createdAtVal?.toDate === "function") {
        const d = createdAtVal.toDate();
        if (d instanceof Date && !isNaN(d.getTime())) return d;
    }
    return new Date();
}

const MONTHS: Record<string, number> = {
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11,
};

/**
 * Extracts the transaction date and time from SMS message text.
 * If date is found in text but time is not, the time of `fallbackTimestamp` is preserved.
 * If no date/time is found in text, `fallbackTimestamp` (the SMS received timestamp) is used.
 */
export function extractDateTimeFromMessage(
    text: string,
    fallbackTimestamp?: Date | number | null
): Date {
    const fallback = fallbackTimestamp
        ? fallbackTimestamp instanceof Date
            ? fallbackTimestamp
            : new Date(fallbackTimestamp)
        : new Date();

    const validFallback = !isNaN(fallback.getTime()) ? fallback : new Date();

    if (!text || typeof text !== "string") {
        return validFallback;
    }

    let extractedYear: number | null = null;
    let extractedMonth: number | null = null;
    let extractedDay: number | null = null;

    // 1. Match DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY or DDMMM(YY) (e.g. 22-Nov-2026, 22 Nov 26, 22Nov26, 22-Nov)
    const monthNameRegex = /\b([0-3]?\d)[\s\-]*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-]*(\d{2,4})?\b/i;
    const mNameMatch = text.match(monthNameRegex);
    if (mNameMatch) {
        const day = parseInt(mNameMatch[1], 10);
        const mStr = mNameMatch[2].toLowerCase();
        const month = MONTHS[mStr];
        let year = mNameMatch[3] ? parseInt(mNameMatch[3], 10) : validFallback.getFullYear();
        if (year < 100) year += 2000;

        if (day >= 1 && day <= 31 && month !== undefined) {
            extractedDay = day;
            extractedMonth = month;
            extractedYear = year;
        }
    }

    // 2. Match MMM DD, YYYY or MMM DD YYYY (e.g. Nov 22, 2026 or Nov 22)
    if (extractedDay === null) {
        const monthFirstRegex = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-]+([0-3]?\d)(?:(?:st|nd|rd|th)?,?[\s\-]*(\d{2,4}))?\b/i;
        const mFirstMatch = text.match(monthFirstRegex);
        if (mFirstMatch) {
            const mStr = mFirstMatch[1].toLowerCase();
            const month = MONTHS[mStr];
            const day = parseInt(mFirstMatch[2], 10);
            let year = mFirstMatch[3] ? parseInt(mFirstMatch[3], 10) : validFallback.getFullYear();
            if (year < 100) year += 2000;

            if (day >= 1 && day <= 31 && month !== undefined) {
                extractedDay = day;
                extractedMonth = month;
                extractedYear = year;
            }
        }
    }

    // 3. Match numeric formats: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, DD-MM-YY, DD.MM.YY
    if (extractedDay === null) {
        const numericDateRegex = /\b([0-3]?\d)[\/\-\.]([0-1]?\d)[\/\-\.](\d{2,4})\b/;
        const numMatch = text.match(numericDateRegex);
        if (numMatch) {
            const day = parseInt(numMatch[1], 10);
            const month = parseInt(numMatch[2], 10) - 1;
            let year = parseInt(numMatch[3], 10);
            if (year < 100) year += 2000;

            if (day >= 1 && day <= 31 && month >= 0 && month <= 11) {
                extractedDay = day;
                extractedMonth = month;
                extractedYear = year;
            }
        }
    }

    // 4. Match time from message text
    let extractedHour: number | null = null;
    let extractedMinute: number | null = null;
    let extractedSecond: number | null = null;

    // 12-hour format: 10:15:30 AM, 10:15 AM, 10:15pm, 04:30 PM
    const time12Regex = /\b([0-1]?\d)[:\.](\d{2})(?:[:\.](\d{2}))?\s*(am|pm)\b/i;
    const time12Match = text.match(time12Regex);
    if (time12Match) {
        let h = parseInt(time12Match[1], 10);
        const m = parseInt(time12Match[2], 10);
        const s = time12Match[3] ? parseInt(time12Match[3], 10) : 0;
        const meridian = time12Match[4].toLowerCase();

        if (meridian === "pm" && h < 12) h += 12;
        if (meridian === "am" && h === 12) h = 0;

        if (h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59) {
            extractedHour = h;
            extractedMinute = m;
            extractedSecond = s;
        }
    }

    // 24-hour format: e.g. "at 14:35:10", "14:35:10", "14:35", "16:40:12 IST"
    if (extractedHour === null) {
        const time24Regex = /(?:\bat\s+|[\s,:]|^)([0-2]?\d):(\d{2})(?::(\d{2}))?(?:\s*hrs|\s*ist|\s*(?=[,\.\s]|$))/i;
        const time24Match = text.match(time24Regex);
        if (time24Match) {
            const h = parseInt(time24Match[1], 10);
            const m = parseInt(time24Match[2], 10);
            const s = time24Match[3] ? parseInt(time24Match[3], 10) : 0;

            if (h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59) {
                extractedHour = h;
                extractedMinute = m;
                extractedSecond = s;
            }
        }
    }

    // Combine extracted date/time components with fallback
    const resultYear = extractedYear !== null ? extractedYear : validFallback.getFullYear();
    const resultMonth = extractedMonth !== null ? extractedMonth : validFallback.getMonth();
    const resultDay = extractedDay !== null ? extractedDay : validFallback.getDate();

    const resultHour = extractedHour !== null ? extractedHour : validFallback.getHours();
    const resultMinute = extractedMinute !== null ? extractedMinute : validFallback.getMinutes();
    const resultSecond = extractedSecond !== null ? extractedSecond : (extractedHour !== null ? 0 : validFallback.getSeconds());

    const result = new Date(resultYear, resultMonth, resultDay, resultHour, resultMinute, resultSecond);
    return !isNaN(result.getTime()) ? result : validFallback;
}
