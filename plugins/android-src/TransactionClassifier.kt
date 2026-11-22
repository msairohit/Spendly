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
}
