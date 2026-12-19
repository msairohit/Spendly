/**
 * Test cases for smsClassifier — verifies against real-world SMS patterns.
 * Run: npx ts-node app/utils/smsClassifier.test.ts
 *
 * Key principle: NO false negatives. A few false positives are acceptable.
 */

import { classifySmS } from "./smsClassifier";
import { identifyTransactionType } from "./transactionType";

let pass = 0;
let fail = 0;

function test(name: string, body: string, expected: { isTransaction: boolean; type?: "debit" | "credit"; amount?: number }) {
    const result = classifySmS(body);
    const type = result.isTransaction ? identifyTransactionType(body) : undefined;
    const txnMatch = result.isTransaction === expected.isTransaction;
    const typeMatch = !expected.type || type === expected.type;
    const amtMatch = expected.amount === undefined || Math.abs(result.amount - expected.amount) < 0.001;

    if (txnMatch && typeMatch && amtMatch) {
        pass++;
        console.log(`  ✅ ${name}`);
    } else {
        fail++;
        console.log(`  ❌ ${name}`);
        console.log(`     Body: ${body.slice(0, 120)}`);
        console.log(`     Expected: txn=${expected.isTransaction}${expected.type ? ` type=${expected.type}` : ""}${expected.amount !== undefined ? ` amt=${expected.amount}` : ""}`);
        console.log(`     Got:      txn=${result.isTransaction} amt=${result.amount}${type ? ` type=${type}` : ""} reason=${result.rejectionReason || "accepted"}`);
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
console.log("\n📛 NON-TRANSACTION (should REJECT):\n");
// ═══════════════════════════════════════════════════════════════════════════════

// From your screenshots
test("Airtel call alert (screenshot 1)",
    "The person you were calling at 18:54 is now available for calls. You can call again now. Get details of all these calls ONLY on Airtel App : https://i.airtel.in/2_CallAlert",
    { isTransaction: false });

test("HDFC loan offer (screenshot 2)",
    "Update: A Personal Loan facility has been enabled for you basis your HDFC Bank relationship. Check details: https://l.hdfc.bank.in/HDFCBK/s/npOYOXZ9 T&C",
    { isTransaction: false });

// OTPs
test("OTP with Rs amount",
    "Your OTP is 548923 for transaction of Rs.500. Valid for 5 minutes. Do not share this OTP with anyone.",
    { isTransaction: false });

test("OTP verification",
    "Use 123456 as your OTP to verify your Rs 1000 transaction. OTP valid for 10 min.",
    { isTransaction: false });

// Future-tense reminders
test("EMI reminder - will be debited",
    "Reminder: Your EMI of Rs.5,432 for Loan XX1234 will be auto-debited on 05-Dec-2026. Ensure sufficient balance.",
    { isTransaction: false });

test("Bill will be charged",
    "Dear Customer, Rs.499 will be deducted from your account on 10-Dec-2026 towards your subscription renewal.",
    { isTransaction: false });

// Loan offers with Rs amount
test("Pre-approved loan",
    "You are pre-approved for a Personal Loan of Rs.5,00,000 at 10.49% p.a. Apply now!",
    { isTransaction: false });

// No currency symbol at all
test("News with bare numbers",
    "Breaking: Stock market drops 500 points. Sensex at 65,432.",
    { isTransaction: false });

test("Random promo no currency",
    "MEGA SALE! Up to 70% off on electronics. Shop now at BigBazaar.",
    { isTransaction: false });

// ═══════════════════════════════════════════════════════════════════════════════
console.log("\n✅ GENUINE TRANSACTIONS (must ACCEPT — zero false negatives):\n");
// ═══════════════════════════════════════════════════════════════════════════════

test("UPI debit",
    "Dear Customer, Rs.500.00 has been debited from your A/C XX1234 on 24-Nov-26 by UPI Ref 432156789012. Avl Bal Rs.15,432.50",
    { isTransaction: true, type: "debit" });

test("NEFT debit",
    "INR 25,000.00 debited from A/C XX5678 on 24-Nov-2026 via NEFT to JOHN DOE. Ref 1234567890. Bal: INR 50,000.",
    { isTransaction: true, type: "debit" });

test("Credit card spend",
    "Rs.1,299.00 spent on your HDFC Credit Card XX9876 at AMAZON on 24-Nov-2026 at 14:30. Avl limit: Rs.1,50,000.",
    { isTransaction: true, type: "debit" });

test("ATM withdrawal",
    "Rs.10,000 withdrawn from ATM at SBI BRANCH on A/C XX4321. Avl Bal: Rs.25,000.",
    { isTransaction: true, type: "debit" });

test("UPI credit",
    "Rs.1,500.00 credited to your A/C XX1234 on 24-Nov-2026 by UPI from ALICE. Avl Bal: Rs.20,000.",
    { isTransaction: true, type: "credit" });

test("Salary credit",
    "Salary of Rs.75,000 credited to your A/C XX9876 on 25-Nov-2026 by COMPANY PVT LTD.",
    { isTransaction: true, type: "credit" });

test("Refund",
    "Refund of Rs.499 has been credited to your A/C XX5678 for order #ORD12345.",
    { isTransaction: true, type: "credit" });

test("Cashback credited",
    "Cashback of Rs.50 credited to your Paytm wallet for txn ID 987654321.",
    { isTransaction: true, type: "credit" });

test("Payment to merchant",
    "Rs.299 paid to NETFLIX via UPI from A/C XX1234. UPI Ref: 456789012345.",
    { isTransaction: true, type: "debit" });

test("Money transferred",
    "Rs.5,000.00 transferred to BOB (9876543210@ybl) from A/C XX1234. IMPS Ref 123456789.",
    { isTransaction: true, type: "debit" });

test("Card purchase",
    "Rs.2,500 debited from A/C XX4321 for purchase at FLIPKART on 25-Nov-2026. Card XX8765.",
    { isTransaction: true, type: "debit" });

test("Sent via UPI",
    "You have sent Rs.200 to merchant@upi from your ICICI A/C XX6789. UPI Ref 111222333444.",
    { isTransaction: true, type: "debit" });

test("Interest credited",
    "Interest of Rs.1,234.56 credited to your SB A/C XX9999 for Q3 2026.",
    { isTransaction: true, type: "credit" });

test("Amount deducted",
    "Rs.99 deducted from your A/C XX1234 towards annual maintenance charges.",
    { isTransaction: true, type: "debit" });

test("₹ symbol debit",
    "₹1,500 debited from A/c XX1234 at 25Nov2026 10:30AM. Avl bal ₹8,500.",
    { isTransaction: true, type: "debit" });

test("Payment received by user",
    "You have received Rs.3,000 from RAHUL (rahul@upi) in your A/C XX5678.",
    { isTransaction: true, type: "credit" });

test("Card charged",
    "Rs.4,999 charged on your HDFC Credit Card XX3456 at APPLE STORE on 25-Nov.",
    { isTransaction: true, type: "debit" });

test("Debit with check details link",
    "Rs.500 debited from A/C XX1234 at 14:30. Check details: https://bank.com/txn",
    { isTransaction: true, type: "debit" });

test("Txn with T&C text",
    "Rs.199 paid to SPOTIFY from card XX9876. T&C apply. Avl limit Rs.49,801.",
    { isTransaction: true, type: "debit" });

test("Subscription charge (actual debit)",
    "Rs.499 debited for your Netflix subscription from A/C XX1234. Ref 12345.",
    { isTransaction: true, type: "debit", amount: 499 });

test("ICICI unformatted 4-digit decimal (screenshot)",
    "ICICI Bank Acct XX204 debited for Rs 1108.15 on 29-Nov-26; IRCTC Rail APP credited. UPI:576132306799. Call 18002662 for dispute. SMS BLOCK 204 to 9215676766.",
    { isTransaction: true, type: "debit", amount: 1108.15 });

test("Unformatted 5-digit integer & decimal",
    "₹12345.67 debited from A/C XX1234 via UPI.",
    { isTransaction: true, type: "debit", amount: 12345.67 });

test("Indian comma formatted 6-digit",
    "INR 1,50,000.50 credited to your A/C XX9876.",
    { isTransaction: true, type: "credit", amount: 150000.5 });

// ═══════════════════════════════════════════════════════════════════════════════
console.log(`\n${"═".repeat(60)}`);
console.log(`Total: ${pass + fail} | ✅ Passed: ${pass} | ❌ Failed: ${fail}`);
console.log(`${"═".repeat(60)}\n`);
if (fail > 0) process.exit(1);
