package com.sai_rohit.Spendly

import java.util.regex.Pattern

object TransactionClassifier {

    /**
     * Determines whether an SMS text represents a "debit" (expense) or "credit" (income).
     * Mirrors the logic from app/utils/transactionType.ts.
     */
    fun identify(rawText: String): String {
        val text = rawText.lowercase()

        // 1. Strong credit indicators (refunds, reversals, cashbacks, salaries, dividends, interest)
        val refundSalaryPattern = Pattern.compile("\\b(refund|refunded|reversal|reversed|cashback|cash\\s*back|salary|dividend)\\b", Pattern.CASE_INSENSITIVE)
        if (refundSalaryPattern.matcher(text).find()) {
            return "credit"
        }

        val interestPattern = Pattern.compile("\\binterest\\s+(credited|added|earned|deposit)", Pattern.CASE_INSENSITIVE)
        if (interestPattern.matcher(text).find()) {
            return "credit"
        }

        // 2. Normalize text by removing "credit card" or "debit card" references
        val sanitizedText = text
            .replace(Regex("\\bcredit\\s*card\\b", RegexOption.IGNORE_CASE), "card")
            .replace(Regex("\\bdebit\\s*card\\b", RegexOption.IGNORE_CASE), "card")

        // 3. Situations where "credited" refers to the OTHER party (beneficiary/payee/merchant/vpa)
        // e.g. "debited from ... and credited to payee", "credited to beneficiary", "amount credited to VPA"
        val creditedToOtherPartyPattern = Pattern.compile("\\bcredited\\s+to\\s+(the\\s+)?(beneficiary|payee|merchant|recipient|biller|supplier|vpa|seller|other\\s+party)\\b", Pattern.CASE_INSENSITIVE)
        val debitedAndCreditedPattern = Pattern.compile("\\b(debited|debit|deducted|withdrawn)\\b.*?\\bcredited\\b", Pattern.CASE_INSENSITIVE)
        val debitedFromUserPattern = Pattern.compile("\\b(debited\\s+(from|by|for|with|to\\s+your)|is\\s+debited|was\\s+debited|has\\s+been\\s+debited|a/c\\s+(is\\s+)?debited|account\\s+(is\\s+)?debited)\\b", Pattern.CASE_INSENSITIVE)

        if (creditedToOtherPartyPattern.matcher(sanitizedText).find() ||
            debitedAndCreditedPattern.matcher(sanitizedText).find() ||
            debitedFromUserPattern.matcher(sanitizedText).find()
        ) {
            return "debit"
        }

        // 4. Other explicit Debit indicators
        val paymentReceivedByMerchant = Pattern.compile("\\b(payment\\s+(of\\s+.*?\\s+)?received\\s+by|received\\s+your\\s+payment|payment\\s+received\\s+for\\s+order)\\b", Pattern.CASE_INSENSITIVE)
        val spendingPattern = Pattern.compile("\\b(paid\\s+(to|for|towards|via)|payment\\s+(to|for|towards|made)|sent\\s+(rs|inr|₹|\\d)|transferred\\s+(to|rs|inr|₹|\\d)|transfer\\s+of\\s+(rs|inr|₹|\\d).*?\\bfrom|spent\\s+(on|for|at|rs|inr|₹|\\d)|deducted|withdrawn|withdrawal|purchase\\s+(of|at|on|for)|purchased\\s+at|charged\\s+(to|on|for)|used\\s+(at|on|for))\\b", Pattern.CASE_INSENSITIVE)
        val generalDebit = Pattern.compile("\\b(debited|debit)\\b", Pattern.CASE_INSENSITIVE)

        if (paymentReceivedByMerchant.matcher(sanitizedText).find() ||
            spendingPattern.matcher(sanitizedText).find() ||
            generalDebit.matcher(sanitizedText).find()
        ) {
            return "debit"
        }

        // 5. Explicit Credit indicators
        val accountCreditedPattern = Pattern.compile("\\b(credited\\s+(to\\s+your|with|in)|is\\s+credited|has\\s+been\\s+credited|was\\s+credited|credited\\s+to\\s+(your\\s+)?(a/c|account|vpa))\\b", Pattern.CASE_INSENSITIVE)
        val moneyReceivedPattern = Pattern.compile("\\b(you\\s+have\\s+received|you'?ve\\s+received|received\\s+(rs\\.?|inr|₹|\\d).*?\\bfrom\\b|received\\s+(from|in\\s+your|into\\s+your)|money\\s+received)\\b", Pattern.CASE_INSENSITIVE)
        val depositedOrAddedPattern = Pattern.compile("\\b(deposited\\s+(in|into|to)|cash\\s+deposit|deposit\\s+of|added\\s+to\\s+your\\s+(wallet|account|a/c)|money\\s+added\\s+to)\\b", Pattern.CASE_INSENSITIVE)
        val generalCreditedPattern = Pattern.compile("\\b(credited|deposited)\\b", Pattern.CASE_INSENSITIVE)

        if (accountCreditedPattern.matcher(sanitizedText).find() ||
            moneyReceivedPattern.matcher(sanitizedText).find() ||
            depositedOrAddedPattern.matcher(sanitizedText).find() ||
            generalCreditedPattern.matcher(sanitizedText).find()
        ) {
            return "credit"
        }

        return "debit"
    }

    /**
     * Extracts numerical amount from transaction text.
     */
    fun extractAmount(text: String): Double {
        val currencyPattern = Pattern.compile("(?:₹|Rs\\.?|INR\\s?)\\s?([\\d,]+(?:\\.\\d+)?)", Pattern.CASE_INSENSITIVE)
        val m = currencyPattern.matcher(text)
        if (m.find()) {
            val raw = m.group(1)?.replace(",", "") ?: ""
            return raw.toDoubleOrNull() ?: 0.0
        }

        val fallbackPattern = Pattern.compile("([0-9]{1,3}(?:,[0-9]{3})*(?:\\.\\d+)?)(?!\\S)")
        val mFallback = fallbackPattern.matcher(text)
        if (mFallback.find()) {
            val raw = mFallback.group(1)?.replace(",", "") ?: ""
            return raw.toDoubleOrNull() ?: 0.0
        }

        return 0.0
    }

    /**
     * Extracts transaction date and time from SMS text.
     * Preserves fallback timestamp's time if only date is found.
     * Falls back to fallbackTimestamp (SMS message timestamp) if no date/time is found.
     * Returns an ISO 8601 UTC string (e.g. 2026-11-22T10:15:00.000Z).
     */
    fun extractDateTime(rawText: String, fallbackTimestamp: Long): String {
        val fallbackMs = if (fallbackTimestamp > 0L) fallbackTimestamp else System.currentTimeMillis()
        val fallbackDate = java.util.Date(fallbackMs)
        val isoFormat = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
            timeZone = java.util.TimeZone.getTimeZone("UTC")
        }

        val text = rawText.trim()
        if (text.isEmpty()) {
            return isoFormat.format(fallbackDate)
        }

        val cal = java.util.Calendar.getInstance().apply {
            time = fallbackDate
        }

        var extractedYear: Int? = null
        var extractedMonth: Int? = null
        var extractedDay: Int? = null

        val monthMap = mapOf(
            "jan" to 0, "feb" to 1, "mar" to 2, "apr" to 3, "may" to 4, "jun" to 5,
            "jul" to 6, "aug" to 7, "sep" to 8, "oct" to 9, "nov" to 10, "dec" to 11
        )

        // 1. DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY or DDMMM(YY) (e.g. 22-Nov-2026, 22 Nov 26, 22Nov26, 22-Nov)
        val mNamePattern = Pattern.compile("\\b([0-3]?\\d)[\\s\\-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\\s\\-]*(\\d{2,4})?\\b", Pattern.CASE_INSENSITIVE)
        val mNameMatcher = mNamePattern.matcher(text)
        if (mNameMatcher.find()) {
            val day = mNameMatcher.group(1)?.toIntOrNull()
            val mStr = mNameMatcher.group(2)?.lowercase()?.take(3)
            val month = monthMap[mStr]
            var year = mNameMatcher.group(3)?.toIntOrNull() ?: cal.get(java.util.Calendar.YEAR)
            if (year < 100) year += 2000

            if (day != null && day in 1..31 && month != null) {
                extractedDay = day
                extractedMonth = month
                extractedYear = year
            }
        }

        // 2. MMM DD, YYYY or MMM DD
        if (extractedDay == null) {
            val mFirstPattern = Pattern.compile("\\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\\s\\-]+([0-3]?\\d)(?:(?:st|nd|rd|th)?,?[\\s\\-]*(\\d{2,4}))?\\b", Pattern.CASE_INSENSITIVE)
            val mFirstMatcher = mFirstPattern.matcher(text)
            if (mFirstMatcher.find()) {
                val mStr = mFirstMatcher.group(1)?.lowercase()?.take(3)
                val month = monthMap[mStr]
                val day = mFirstMatcher.group(2)?.toIntOrNull()
                var year = mFirstMatcher.group(3)?.toIntOrNull() ?: cal.get(java.util.Calendar.YEAR)
                if (year < 100) year += 2000

                if (day != null && day in 1..31 && month != null) {
                    extractedDay = day
                    extractedMonth = month
                    extractedYear = year
                }
            }
        }

        // 3. Numeric: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
        if (extractedDay == null) {
            val numPattern = Pattern.compile("\\b([0-3]?\\d)[/\\-\\.]([0-1]?\\d)[/\\-\\.](\\d{2,4})\\b")
            val numMatcher = numPattern.matcher(text)
            if (numMatcher.find()) {
                val day = numMatcher.group(1)?.toIntOrNull()
                val month = (numMatcher.group(2)?.toIntOrNull() ?: 0) - 1
                var year = numMatcher.group(3)?.toIntOrNull() ?: cal.get(java.util.Calendar.YEAR)
                if (year < 100) year += 2000

                if (day != null && day in 1..31 && month in 0..11) {
                    extractedDay = day
                    extractedMonth = month
                    extractedYear = year
                }
            }
        }

        // Time extraction
        var extractedHour: Int? = null
        var extractedMinute: Int? = null
        var extractedSecond: Int? = null

        // 12-hour: 10:15:30 AM, 10:15 AM, 04:30 PM
        val t12Pattern = Pattern.compile("\\b([0-1]?\\d)[:\\.](\\d{2})(?:[:\\.](\\d{2}))?\\s*(am|pm)\\b", Pattern.CASE_INSENSITIVE)
        val t12Matcher = t12Pattern.matcher(text)
        if (t12Matcher.find()) {
            var h = t12Matcher.group(1)?.toIntOrNull() ?: 0
            val m = t12Matcher.group(2)?.toIntOrNull() ?: 0
            val s = t12Matcher.group(3)?.toIntOrNull() ?: 0
            val meridian = t12Matcher.group(4)?.lowercase() ?: "am"

            if (meridian == "pm" && h < 12) h += 12
            if (meridian == "am" && h == 12) h = 0

            if (h in 0..23 && m in 0..59 && s in 0..59) {
                extractedHour = h
                extractedMinute = m
                extractedSecond = s
            }
        }

        if (extractedHour == null) {
            // 24-hour: e.g. "at 14:35:10", "14:35:10", "14:35", "16:40:12 IST"
            val t24Pattern = Pattern.compile("(?:\\bat\\s+|[\\s,:]|^)([0-2]?\\d):(\\d{2})(?::(\\d{2}))?(?:\\s*hrs|\\s*ist|\\s*(?=[,\\.\\s]|$))", Pattern.CASE_INSENSITIVE)
            val t24Matcher = t24Pattern.matcher(text)
            if (t24Matcher.find()) {
                val h = t24Matcher.group(1)?.toIntOrNull() ?: 0
                val m = t24Matcher.group(2)?.toIntOrNull() ?: 0
                val s = t24Matcher.group(3)?.toIntOrNull() ?: 0

                if (h in 0..23 && m in 0..59 && s in 0..59) {
                    extractedHour = h
                    extractedMinute = m
                    extractedSecond = s
                }
            }
        }

        val resultCal = java.util.Calendar.getInstance().apply {
            time = fallbackDate
            if (extractedYear != null && extractedMonth != null && extractedDay != null) {
                set(java.util.Calendar.YEAR, extractedYear)
                set(java.util.Calendar.MONTH, extractedMonth)
                set(java.util.Calendar.DAY_OF_MONTH, extractedDay)
            }
            if (extractedHour != null && extractedMinute != null) {
                set(java.util.Calendar.HOUR_OF_DAY, extractedHour)
                set(java.util.Calendar.MINUTE, extractedMinute)
                set(java.util.Calendar.SECOND, extractedSecond ?: 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }
        }

        return isoFormat.format(resultCal.time)
    }
}
