export type TransactionType = "debit" | "credit";

/**
 * Identifies whether an SMS / transaction text represents a "debit" (expense) or "credit" (income).
 *
 * Handles edge cases such as:
 * 1. Messages containing BOTH "debited" and "credited":
 *    e.g. "A/C 1234 debited by Rs 500 ... credited to VPA merchant@upi"
 *    -> The user's account was DEBITED; the beneficiary/payee was credited. Classified as "debit".
 * 2. Credit Card transactions:
 *    e.g. "Spent Rs 500 on your Credit Card ending 1234 at Starbucks"
 *    -> Contains "Credit", but refers to the card instrument. Classified as "debit".
 * 3. Payment received by merchant:
 *    e.g. "Payment of Rs 650 received by Zomato for order #12345"
 *    -> The merchant received payment from user. Classified as "debit".
 * 4. Genuine Credits:
 *    e.g. "Your A/C is credited with Rs 5000", "Refund of Rs 499 credited",
 *         "Salary of Rs 75,000 credited", "Cashback of Rs 50 received", "Received Rs 500 from Alice"
 *    -> Classified as "credit".
 */
export function identifyTransactionType(rawText: string): TransactionType {
    const text = (rawText || "").toLowerCase();

    // 1. Strong credit indicators that override almost anything
    // (refunds, reversals, cashbacks, salaries, dividends, interest)
    const isRefundOrCashbackOrSalary = /\b(?:refund|refunded|reversal|reversed|cashback|cash\s*back|salary|dividend)\b/i.test(text);
    const isInterestCredit = /\binterest\s+(?:credited|added|earned|deposit)/i.test(text);

    if (isRefundOrCashbackOrSalary || isInterestCredit) {
        return "credit";
    }

    // 2. Normalize text by removing "credit card" or "debit card" references so they don't false-trigger
    const sanitizedText = text
        .replace(/\bcredit\s*card\b/gi, "card")
        .replace(/\bdebit\s*card\b/gi, "card");

    // 3. Situations where "credited" refers to the OTHER party (beneficiary/payee/merchant/biller/VPA)
    // or when the user's account was explicitly debited:
    // e.g. "debited from ... and credited to payee", "credited to beneficiary", "amount credited to VPA"
    const isCreditedToOtherParty = /\bcredited\s+to\s+(?:the\s+)?(?:beneficiary|payee|merchant|recipient|biller|supplier|vpa|seller|other\s+party)\b/i.test(sanitizedText);
    const isDebitedAndCredited = /\b(?:debited|debit|deducted|withdrawn)\b.*?\bcredited\b/i.test(sanitizedText);
    const isDebitedFromUser = /\b(?:debited\s+(?:from|by|for|with|to\s+your)|is\s+debited|was\s+debited|has\s+been\s+debited|a\/c\s+(?:is\s+)?debited|account\s+(?:is\s+)?debited)\b/i.test(sanitizedText);

    // If debited from user, or debited & credited to payee/merchant/vpa, or credited to other party
    if (isCreditedToOtherParty || isDebitedAndCredited || isDebitedFromUser) {
        return "debit";
    }

    // 4. Other explicit Debit indicators
    // - "payment received by <merchant>" or "received your payment of" -> merchant received payment from user
    const isPaymentReceivedByMerchant = /\b(?:payment\s+(?:of\s+.*?\s+)?received\s+by|received\s+your\s+payment|payment\s+received\s+for\s+order)\b/i.test(sanitizedText);
    const isSpending = /\b(?:paid\s+(?:to|for|towards|via)|payment\s+(?:to|for|towards|made)|sent\s+(?:rs|inr|₹|\d[\d,]*)|transferred\s+(?:to|rs|inr|₹|\d[\d,]*)|transfer\s+of\s+(?:rs|inr|₹|\d[\d,]*)\s+from|spent\s+(?:on|for|at|rs|inr|₹|\d[\d,]*)|deducted|withdrawn|withdrawal|purchase\s+(?:of|at|on|for)|purchased\s+at|charged\s+(?:to|on|for)|used\s+(?:at|on|for))\b/i.test(sanitizedText);
    const isGeneralDebit = /\b(?:debited|debit)\b/i.test(sanitizedText);

    if (isPaymentReceivedByMerchant || isSpending || isGeneralDebit) {
        return "debit";
    }

    // 5. Explicit Credit indicators
    // - "credited to your account/a/c/vpa", "a/c credited with", "credited with", "is credited", "has been credited"
    const isAccountCredited = /\b(?:credited\s+(?:to\s+your|with|in)|is\s+credited|has\s+been\s+credited|was\s+credited|credited\s+to\s+(?:your\s+)?(?:a\/c|account|vpa))\b/i.test(sanitizedText);
    // - "you received", "received from", "received in/into your account"
    const isMoneyReceived = /\b(?:you\s+have\s+received|you'?ve\s+received|received\s+(?:rs\.?|inr|₹|\d[\d,]*\b).*?\bfrom\b|received\s+(?:from|in\s+your|into\s+your)|money\s+received)\b/i.test(sanitizedText);
    // - "deposited", "added to your"
    const isDepositedOrAdded = /\b(?:deposited\s+(?:in|into|to)|cash\s+deposit|deposit\s+of|added\s+to\s+your\s+(?:wallet|account|a\/c)|money\s+added\s+to)\b/i.test(sanitizedText);
    const isGeneralCredited = /\b(?:credited|deposited)\b/i.test(sanitizedText);

    if (isAccountCredited || isMoneyReceived || isDepositedOrAdded || isGeneralCredited) {
        return "credit";
    }

    // Default fallback: In expense tracking apps, if an SMS has a transaction amount without explicit credit words,
    // (e.g. "Txn of Rs 500 at Cafe", "OTP for Rs 500", "Order placed for Rs 500"), it's almost always a debit.
    return "debit";
}
