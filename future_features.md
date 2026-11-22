# Spendly - Future Feature Roadmap & Functional Enhancements

This document outlines potential features and technical improvements to enhance the functionality, user experience, and robustness of the **Spendly** app.

---

## 1. Automated Background SMS Parsing
* **Description:** Automatically process incoming SMS messages in the background (Android-only) and show a push/local notification to the user to quickly "Approve" or "Reject/Ignore" the detected expense without opening the app.
* **Functional Value:** Eliminates the need to open the app and manually trigger "Refresh" to see new transactions.
* **Implementation Ideas:**
  * Use `expo-task-manager` and `expo-background-fetch` combined with a native module or background service that listens to the `android.provider.Telephony.SMS_RECEIVED` broadcast.
  * Trigger a local notification using `expo-notifications` with interactive actions (buttons for "Quick Add" and "Ignore").

---

## 2. Smart Budgeting & Expense Alerts
* **Description:** Allow users to set monthly, weekly, or custom date-range budget limits overall or per category (e.g., Grocery budget of ₹10,000/month).
* **Functional Value:** Helps users keep their spending in check by warning them before they overspend.
* **Implementation Ideas:**
  * Add a `budgets` sub-collection in Firestore under `users/{email}/budgets`.
  * Display progress bars (using dynamic colors: green under 70%, orange at 70-90%, red above 90%) on the dashboard.
  * Send local notifications when spending hits 80%, 90%, and 100% of the budget.

---

## 3. Receipt Scanning & OCR (Optical Character Recognition)
* **Description:** Enable users to snap a photo of a physical receipt or invoice and automatically parse the merchant name, date, and total amount.
* **Functional Value:** Extremely useful for cash purchases or stores that do not send transaction SMS/emails.
* **Implementation Ideas:**
  * Use `expo-camera` or `expo-image-picker` to capture/select receipt images.
  * Process the image using client-side OCR (like `tesseract.js` via a WebView/native wrapper) or send it to a serverless backend function integrated with Google Cloud Vision API / OpenAI GPT-4o-mini for receipt parsing.

---

## 4. Shared Wallets & Group Bill Splitting (Splitwise-like)
* **Description:** Allow multiple users (e.g., couples, roommates, friends on a trip) to log transactions to a shared group space and calculate balances/debts automatically.
* **Functional Value:** Solves the problem of joint expense tracking and debt settlement.
* **Implementation Ideas:**
  * Create a top-level `groups` collection in Firestore.
  * Implement split strategies (Equally, By Exact Amounts, By Percentages).
  * Build a "Settle Up" dashboard showing who owes whom and integrating UPI deep links (using schemes like `upi://pay?pa=...`) for instant settlement.

---

## 5. Recurring Transactions & Subscriptions Tracker
* **Description:** Support automatic creation or reminder setups for recurring transactions (such as Netflix subscriptions, house rent, utilities, and insurance premiums).
* **Functional Value:** Prevents users from forgetting monthly recurring bills and pre-calculates fixed costs.
* **Implementation Ideas:**
  * Create a `recurring_templates` collection storing interval rules (e.g., `every 1 month on day 5`).
  * Run a daily worker or prompt the user upon opening the app: *"You have 2 pending subscription bills today. Add them?"*
  * Dedicate a screen to "Manage Subscriptions" (highlighting cost leaks, upcoming renewals, and annual sums).

---

## 6. Advanced Interactive Charts & Drill Downs
* **Description:** Upgrade the existing charts to support tooltips, interactive selections, zooming, and multiple chart types.
* **Functional Value:** Provides deeper insights into historical trends and category distributions.
* **Implementation Ideas:**
  * Replace or extend `react-native-chart-kit` with modern charting libraries like **Victory Native**, **Recharts (via WebView)**, or **react-native-gifted-charts**.
  * Allow clicking on any bar or slice to directly show the list of transactions making up that figure.

---

## 7. Offline-First Architecture & Local Database Sync
* **Description:** Store data locally first so the app works instantly without network latency or internet connection, and sync with Firestore in the background when online.
* **Functional Value:** Smooth, lag-free user experience, and offline usability.
* **Implementation Ideas:**
  * Enable Firestore's built-in offline persistence: `initializeFirestore(app, { localCache: persistentLocalCache() })`.
  * Alternatively, use **SQLite** (`expo-sqlite`) or **WatermelonDB** as the primary local database, syncing records with a backend schema.

---

## 8. Biometric Authentication & App Security
* **Description:** Add a PIN lock or biometric (Face ID / Fingerprint) unlock screen when launching Spendly.
* **Functional Value:** Secures sensitive financial data from anyone else holding the unlocked device.
* **Implementation Ideas:**
  * Use `expo-local-authentication` to check availability of biometrics.
  * Store the user's PIN securely in the device Keychain using `expo-secure-store`.

---

## 9. Multi-Currency Support with Live Exchange Rates
* **Description:** Allow users to record transactions in different currencies and view consolidated balances in their base currency (e.g., INR).
* **Functional Value:** Essential for international travel or users managing accounts across borders.
* **Implementation Ideas:**
  * Store a `currency` field (e.g., `USD`, `EUR`, `INR`) and local amount along with the base currency converted amount.
  * Integrate a free currency exchange API (like ExchangeRate-API) to fetch daily rates and cache them locally.

---

## 10. Direct Sync with Bank APIs / Account Aggregators
* **Description:** Connect directly to bank accounts or credit card portals via official Open Banking APIs / Account Aggregators (like India's Sahamati AA ecosystem).
* **Functional Value:** Automated, 100% accurate tracking without relying solely on SMS parsing.
* **Implementation Ideas:**
  * Integrate with third-party aggregators like Plaid (global) or reputable Account Aggregators in India (Setu, OneMoney).
