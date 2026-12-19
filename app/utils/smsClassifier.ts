/**
 * smsClassifier.ts
 *
 * Central module that decides whether an SMS is a genuine financial transaction.
 *
 * Design priorities (in order):
 *  1. NEVER miss a real transaction (no false negatives)
 *  2. Reject the most obvious non-transactions (OTPs, loan offers, reminders, call alerts)
 *  3. If in doubt, let it through — the user can always tap "Ignore"
 *
 * Core rules:
 *  - REQUIRE a currency-prefixed amount (₹, Rs, INR). No bare numbers.
 *  - If a STRONG action verb is present (debited/credited/paid/spent/etc.),
 *    ALWAYS accept — only OTP messages override this.
 *  - For messages with currency amounts but no strong verb, apply light filtering.
 */

// ─── 1. CURRENCY AMOUNT EXTRACTION ────────────────────────────────────────────
// Only matches amounts preceded by an explicit Indian currency symbol/abbreviation.
// No fallback to bare numbers — this alone kills the "18:54" → ₹54 bug.

const CURRENCY_AMOUNT_RE =
    /(?:₹|\b(?:Rs\.?|INR))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

export function extractTransactionAmount(text: string): number {
    if (!text) return 0;

    const amounts: number[] = [];
    let match: RegExpExecArray | null;
    const re = new RegExp(CURRENCY_AMOUNT_RE.source, CURRENCY_AMOUNT_RE.flags);
    while ((match = re.exec(text)) !== null) {
        const raw = (match[1] || "").replace(/,/g, "");
        const val = parseFloat(raw);
        if (val > 0 && isFinite(val)) {
            amounts.push(val);
        }
    }

    if (amounts.length === 0) return 0;

    // First currency amount is usually the transaction amount;
    // subsequent ones tend to be "Avl Bal" / "Available Balance".
    return amounts[0];
}

// ─── 2. STRONG TRANSACTION ACTION VERBS ────────────────────────────────────────
// If the message has a currency amount AND one of these, it's almost certainly
// a real transaction. We accept immediately (only OTP overrides this).

const STRONG_ACTION_VERB_RE =
    /\b(?:debited|credited|paid|spent|received|transferred|withdrawn|deducted|purchased|charged|sent|deposited|refund(?:ed)?|reversed|reversal|cashback|cash\s*back|payment\s+(?:of|for|to|made)|salary\s+(?:of|credited))\b/i;

// ─── 3. ALWAYS-REJECT PATTERNS (OTPs & FUTURE-TENSE REMINDERS) ────────────────
// OTPs and future-tense reminders ("will be debited/deducted") often contain
// currency amounts AND action verbs like "debited"/"transaction", so they must
// be checked BEFORE the strong-action-verb shortcut.

const ALWAYS_REJECT_PATTERNS: RegExp[] = [
    // OTPs
    /\b(?:otp|one\s*time\s*password|verification\s*code|security\s*code|auth(?:entication)?\s*code)\b/i,
    /\b\d{4,8}\s+is\s+(?:your|the)\s+(?:otp|code|pin)\b/i,
    /\buse\s+\d{4,8}\s+(?:as|to\s+verify|for)\b/i,
    /\bdo\s+not\s+share\s+(?:this|your)\s+(?:otp|code|pin)\b/i,
    /\bvalid\s+for\s+\d+\s*(?:min|sec|minute|second)\b/i,

    // Future-tense deductions & due reminders (not actual transactions yet)
    /\b(?:will\s+be\s+(?:auto[\s-]?)?debited|will\s+be\s+(?:auto[\s-]?)?deducted|will\s+be\s+charged)\b/i,
    /\b(?:auto[\s-]?debit|e[\s-]?mandate|nach)\s+(?:of|for).*?\b(?:scheduled|on\s+\d)\b/i,
];

// ─── 4. LIGHT NON-TRANSACTION PATTERNS ─────────────────────────────────────────
// Only applied when there is NO strong action verb.
// These catch messages that happen to mention a currency amount but are
// clearly not actual money-movement events.

const LIGHT_NON_TXN_PATTERNS: RegExp[] = [
    // Loan / credit facility offers (not actual disbursals)
    /\b(?:personal\s+loan|home\s+loan|car\s+loan|gold\s+loan)\s+(?:facility|offer|available|approved|enabled|eligible)\b/i,
    /\b(?:loan\s+(?:facility|offer))\s+(?:has\s+been\s+)?(?:enabled|activated|approved)\b/i,
    /\b(?:pre[\s-]?approved|pre[\s-]?qualified|pre[\s-]?selected)\b.*?\b(?:loan|offer|credit|limit)\b/i,
    /\b(?:upgrade|increase|enhance|boost)\s+(?:your\s+)?(?:credit\s+)?limit\b/i,

    // Due reminders without action verbs
    /\b(?:emi|instalment|installment|premium|bill)\b.*?\b(?:due\s+(?:on|by)|pay\s+(?:by|before|on))\b/i,

    // Call / network alerts (Airtel, Jio, Vi, BSNL)
    /\b(?:person\s+you\s+were\s+calling|missed\s+call|call\s+alert|call\s*back|calert)\b/i,
    /\b(?:available\s+for\s+calls|now\s+available\s+for\s+calls)\b/i,
    /\b(?:data\s+(?:usage|balance|pack|plan|limit|exhausted|remaining))\b/i,
    /\b(?:recharge\s+(?:your|now|with))\b/i,

    // Contests / sweepstakes
    /\b(?:win\s+(?:a|up\s+to)|lucky\s+draw|contest|sweepstake)\b/i,
    /\bcongratulations\b/i,
];

// ─── 5. ACCOUNT / CARD REFERENCE ──────────────────────────────────────────────
// Secondary confidence signal: if a message has a currency amount and mentions
// an account/card/UPI ref, it's very likely a real transaction even without
// an explicit action verb (e.g. "₹500 at Swiggy A/c XX1234").

const ACCOUNT_REF_RE =
    /\b(?:a\/c|acct|account|card|xx+\d{2,6}|\*{2,}\d{2,6}|upi\s*(?:ref|id)?|txn\s*(?:id|no|ref)?|ref\s*(?:no|id)?|imps|neft|rtgs|utr|rrn)\b/i;

// ─── 6. MAIN CLASSIFIER ───────────────────────────────────────────────────────

export type ClassificationResult = {
    isTransaction: boolean;
    amount: number;
    rejectionReason?: string;
};

/**
 * Determines whether an SMS is a genuine financial transaction.
 *
 * Priority: minimize false negatives. If in doubt, accept.
 */
export function classifySmS(text: string): ClassificationResult {
    if (!text || typeof text !== "string") {
        return { isTransaction: false, amount: 0, rejectionReason: "empty" };
    }

    // Step 1: Must have a currency-prefixed amount (₹/Rs/INR)
    const amount = extractTransactionAmount(text);
    if (amount <= 0) {
        return { isTransaction: false, amount: 0, rejectionReason: "no_currency_amount" };
    }

    // Step 2: Always reject OTPs & future-tense reminders (even if they contain action verbs)
    for (const pattern of ALWAYS_REJECT_PATTERNS) {
        if (pattern.test(text)) {
            return {
                isTransaction: false,
                amount: 0,
                rejectionReason: `always_reject: ${pattern.source.slice(0, 50)}`,
            };
        }
    }

    // Step 3: If a STRONG action verb is present, ACCEPT immediately.
    // Real bank transaction SMS always have verbs like debited/credited/paid/spent.
    // We trust these — no further filtering.
    const hasStrongVerb = STRONG_ACTION_VERB_RE.test(text);
    if (hasStrongVerb) {
        return { isTransaction: true, amount };
    }

    // Step 4: No strong verb found. Apply light filtering for obvious non-txns.
    for (const pattern of LIGHT_NON_TXN_PATTERNS) {
        if (pattern.test(text)) {
            return {
                isTransaction: false,
                amount: 0,
                rejectionReason: `non_transaction: ${pattern.source.slice(0, 50)}`,
            };
        }
    }

    // Step 5: Has currency amount, no strong verb, didn't match non-txn patterns.
    // Check for account/card reference as a weaker signal.
    if (ACCOUNT_REF_RE.test(text)) {
        return { isTransaction: true, amount };
    }

    // Step 6: Currency amount present but no verb, no account ref, no non-txn pattern.
    // This is ambiguous. Let it through — better to show a false positive
    // that the user can "Ignore" than miss a real transaction.
    return { isTransaction: true, amount };
}

// ─── 7. AUTO-CATEGORIZATION & PAYMENT METHOD DETECTION ────────────────────────

export type TransactionMeta = {
    category: string;
    paymentMethod: string | null;
    tags: string[];
};

const CATEGORY_RULES: { category: string; pattern: RegExp }[] = [
    {
        category: "Food",
        pattern: /\b(?:swiggy|zomato|ubereats|dominos|pizza|mcdonald|kfc|burger|starbucks|cafe|coffee|bakery|restaurant|dining|biryani|blinkit|zepto|instamart|bigbasket|grocer(?:y|ies)|supermarket|dmart|milk)\b/i,
    },
    {
        category: "Transport",
        pattern: /\b(?:uber|ola|rapido|auto|taxi|cab|metro|irctc|rail(?:way)?|flight|indigo|air\s*india|vistara|spicejet|petrol|diesel|fuel|hpcl|bpcl|iocl|shell|fastag|toll|parking|bus|redbus)\b/i,
    },
    {
        category: "Bills",
        pattern: /\b(?:electricity|bescom|tata\s*power|adani\s*elec|water\s*bill|gas\s*bill|broadband|wifi|internet|jio|airtel|vodafone|vi\b|bsnl|recharge|dth|tatasky|dish\s*tv|postpaid|prepaid|utility|bill\s*pay|municipal)\b/i,
    },
    {
        category: "Shopping",
        pattern: /\b(?:amazon|flipkart|myntra|ajio|nykaa|meesho|tatacliq|croma|reliance\s*digital|apple\s*store|decathlon|ikea|mall|mart|store|retail|apparel|clothing)\b/i,
    },
    {
        category: "Entertainment",
        pattern: /\b(?:netflix|spotify|prime\s*video|hotstar|disney|youtube|bookmyshow|pvr|inox|cinema|movie|concert|gaming|steam|playstation|xbox)\b/i,
    },
    {
        category: "Health",
        pattern: /\b(?:pharmacy|apollo|medplus|pharmeasy|1mg|netmeds|hospital|clinic|doctor|medical|medicine|diagnostic|lab|health|dental|gym|cult\.?fit)\b/i,
    },
    {
        category: "Rent",
        pattern: /\b(?:rent|landlord|nobroker|maintenance|society|house\s*rent|pg\s*rent)\b/i,
    },
];

/**
 * Infers category, payment method, and tags from SMS text.
 * Matches the categories and payment methods defined in AddExpenseScreen.
 */
export function guessTransactionMeta(text: string): TransactionMeta {
    const raw = text || "";

    // Category
    let category = "Other";
    for (const rule of CATEGORY_RULES) {
        if (rule.pattern.test(raw)) {
            category = rule.category;
            break;
        }
    }

    // Payment method
    let paymentMethod: string | null = null;
    if (/\b(?:upi|vpa|gpay|phonepe|paytm|bhim|@\w+)\b/i.test(raw)) {
        paymentMethod = "UPI";
    } else if (/\b(?:credit\s*card|debit\s*card|card\s*(?:xx|\*\*|\d{4})|atm|pos)\b/i.test(raw)) {
        paymentMethod = "Card";
    } else if (/\b(?:neft|imps|rtgs|net\s*banking|bank\s*transfer)\b/i.test(raw)) {
        paymentMethod = "Bank Transfer";
    } else if (/\b(?:wallet|amazon\s*pay|paytm\s*wallet|mobikwik)\b/i.test(raw)) {
        paymentMethod = "Wallet";
    } else if (/\b(?:cash)\b/i.test(raw)) {
        paymentMethod = "Cash";
    }

    // Tags
    const tags: string[] = [];
    const lc = raw.toLowerCase();
    if (/\b(?:grocer(?:y|ies)|supermarket|blinkit|zepto|instamart|bigbasket|dmart)\b/.test(lc)) tags.push("grocery");
    if (/\brent\b/.test(lc)) tags.push("rent");

    return {
        category,
        paymentMethod,
        tags: tags.slice(0, 4),
    };
}

// ─── 8. MERCHANT / PAYEE EXTRACTION ───────────────────────────────────────────

const KNOWN_MERCHANTS: { name: string; pattern: RegExp }[] = [
    { name: "Swiggy", pattern: /\bswiggy\b/i },
    { name: "Zomato", pattern: /\bzomato\b/i },
    { name: "Blinkit", pattern: /\bblinkit\b/i },
    { name: "Zepto", pattern: /\bzepto\b/i },
    { name: "BigBasket", pattern: /\bbigbasket\b/i },
    { name: "Uber", pattern: /\buber\b/i },
    { name: "Ola", pattern: /\bola\b/i },
    { name: "Rapido", pattern: /\brapido\b/i },
    { name: "IRCTC", pattern: /\birctc\b/i },
    { name: "Amazon", pattern: /\bamazon\b/i },
    { name: "Flipkart", pattern: /\bflipkart\b/i },
    { name: "Myntra", pattern: /\bmyntra\b/i },
    { name: "Netflix", pattern: /\bnetflix\b/i },
    { name: "Spotify", pattern: /\bspotify\b/i },
    { name: "Apple", pattern: /\bapple\s*store\b/i },
    { name: "Airtel", pattern: /\bairtel\b/i },
    { name: "Jio", pattern: /\bjio\b/i },
    { name: "BookMyShow", pattern: /\bbookmyshow\b/i },
    { name: "Starbucks", pattern: /\bstarbucks\b/i },
    { name: "DMart", pattern: /\bdmart\b/i },
];

function cleanMerchant(raw: string): string {
    return raw
        .replace(/\b(?:on|at|via|for|from|ref|upi|imps|neft|rtgs|avl|bal|balance|info|txn)\b.*$/i, "")
        .replace(/\([^)]*\)/g, "")
        .replace(/[^\w\s&'.@-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 40);
}

/**
 * Extracts a clean, human-readable merchant/payee name from an SMS.
 * Falls back to a cleaned sender name if no merchant is found.
 */
export function extractMerchantName(text: string, sender?: string): string {
    const raw = (text || "").replace(/\s+/g, " ").trim();

    // 1. Check known merchants first for crisp naming
    for (const m of KNOWN_MERCHANTS) {
        if (m.pattern.test(raw)) {
            return m.name;
        }
    }

    // 2. Pattern-based extraction from common bank SMS templates
    const patterns: RegExp[] = [
        /\b(?:paid\s+to|transferred\s+to|sent\s+to|credited\s+to)\s+(?:vpa\s+)?([A-Za-z0-9][A-Za-z0-9\s&'.@-]{1,35}?)(?=\s+(?:on|via|from|for|ref|upi|imps|neft|avl|bal|\d{2}[-/])|[.,;]|$)/i,
        /\b(?:at|@)\s+([A-Za-z][A-Za-z0-9\s&'.-]{1,35}?)(?=\s+(?:on|via|from|for|ref|upi|avl|bal|\d{2}[-/])|[.,;]|$)/i,
        /\b(?:received\s+.*?\s+from|by\s+upi\s+from|salary\s+.*?\s+by)\s+([A-Za-z][A-Za-z0-9\s&'.@-]{1,35}?)(?=\s+(?:on|via|in|into|ref|upi|avl|bal|\d{2}[-/])|[.,;]|$)/i,
        /\b(?:towards)\s+([A-Za-z][A-Za-z0-9\s&'.-]{1,35}?)(?=\s+(?:on|via|ref|avl|bal)|[.,;]|$)/i,
    ];

    for (const pat of patterns) {
        const match = raw.match(pat);
        if (match && match[1]) {
            const cleaned = cleanMerchant(match[1]);
            if (cleaned.length >= 2 && !/^(?:your|the|a\/c|account|card|rs|inr)$/i.test(cleaned)) {
                return cleaned;
            }
        }
    }

    // 3. Fallback to cleaned sender ID (e.g., "BP-HDFCBN-S" -> "HDFCBN")
    if (sender) {
        const cleanSender = sender.replace(/^[A-Z]{2}-/i, "").replace(/-[A-Z]$/i, "").trim();
        if (cleanSender) return `${cleanSender} Transaction`;
    }

    return "Bank Transaction";
}
