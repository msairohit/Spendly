package com.sai_rohit.Spendly

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.telephony.SmsMessage
import android.util.Log
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.URLEncoder

class SmsReceiver : BroadcastReceiver() {

    companion object {
        const val CHANNEL_ID = "spendly_transactions"
        const val CHANNEL_NAME = "Transaction Alerts"
        private const val TAG = "SmsReceiver"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != "android.provider.Telephony.SMS_RECEIVED") return

        val bundle = intent.extras ?: return
        val pdus = bundle.get("pdus") as? Array<*> ?: return
        val format = bundle.getString("format")

        val sb = StringBuilder()
        var sender = ""
        for (pdu in pdus) {
            val msg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && format != null) {
                SmsMessage.createFromPdu(pdu as ByteArray, format)
            } else {
                @Suppress("DEPRECATION")
                SmsMessage.createFromPdu(pdu as ByteArray)
            }
            sb.append(msg.messageBody ?: "")
            if (sender.isEmpty()) sender = msg.originatingAddress ?: ""
        }

        val body = sb.toString().trim()
        if (body.isEmpty()) return

        // 1. Financial check
        val financialPattern = Regex(
            "₹|Rs\\.?|INR|paid|spent|debited|credited|received|refund|cashback|salary|deposit|withdrawn|txn|transaction|amount",
            RegexOption.IGNORE_CASE
        )
        if (!financialPattern.containsMatchIn(body)) return

        // 2. Extract amount
        val amount = TransactionClassifier.extractAmount(body)
        if (amount <= 0) return

        // 3. Classify transaction type
        val type = TransactionClassifier.identify(body)
        val timestamp = System.currentTimeMillis()
        val msgId = "${sender}_${timestamp}"

        Log.d(TAG, "Financial SMS detected: ₹$amount ($type) from $sender")

        // 4. If app is in foreground, emit to React Native directly
        if (SmsListenerModule.isAppInForeground) {
            SmsListenerModule.emitSmsToJs(body, sender, timestamp)
            return
        }

        // 5. App is in background or closed: Show high-priority Heads-Up System Notification
        showTransactionNotification(context, amount, type, sender, body, msgId, timestamp)
    }

    private fun showTransactionNotification(
        context: Context,
        amount: Double,
        type: String,
        sender: String,
        body: String,
        msgId: String,
        timestamp: Long
    ) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        createNotificationChannel(context, nm)

        val notificationId = (timestamp % 100000).toInt()
        val formattedAmount = String.format("%.2f", amount)
        val isCredit = type == "credit"
        val typeLabel = if (isCredit) "🟢 Credit (Income)" else "🔴 Debit (Expense)"
        val title = "₹$formattedAmount $typeLabel detected"
        val snippet = if (body.length > 120) body.take(120) + "…" else body

        val pendingIntentFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }

        // ── Action 1: Quick Add ───────────────────────────────────────────────
        val addIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = NotificationActionReceiver.ACTION_QUICK_ADD
            putExtra("notification_id", notificationId)
            putExtra("amount", amount)
            putExtra("type", type)
            putExtra("sender", sender)
            putExtra("body", body)
            putExtra("date", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date(timestamp)))
            putExtra("msg_id", msgId)
        }
        val addPendingIntent = PendingIntent.getBroadcast(
            context,
            notificationId * 10 + 1,
            addIntent,
            pendingIntentFlags
        )

        // ── Action 2: Add Details (Deep Link into AddExpenseScreen) ───────────
        val prefillObj = JSONObject().apply {
            put("amount", amount)
            put("type", type)
            put("date", java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date(timestamp)))
            put("description", "$sender: ${body.take(180)}")
            put("source", "sms_listener")
            put("messageId", msgId)
        }
        val encodedPrefill = URLEncoder.encode(prefillObj.toString(), "UTF-8")
        val deepLinkUri = Uri.parse("spendly://AddExpenseScreen?prefill=$encodedPrefill")

        val detailsIntent = Intent(Intent.ACTION_VIEW, deepLinkUri).apply {
            setPackage(context.packageName)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val detailsPendingIntent = PendingIntent.getActivity(
            context,
            notificationId * 10 + 2,
            detailsIntent,
            pendingIntentFlags
        )

        // ── Action 3: Ignore ──────────────────────────────────────────────────
        val ignoreIntent = Intent(context, NotificationActionReceiver::class.java).apply {
            action = NotificationActionReceiver.ACTION_IGNORE
            putExtra("notification_id", notificationId)
            putExtra("msg_id", msgId)
        }
        val ignorePendingIntent = PendingIntent.getBroadcast(
            context,
            notificationId * 10 + 3,
            ignoreIntent,
            pendingIntentFlags
        )

        val iconRes = if (context.applicationInfo.icon != 0) {
            context.applicationInfo.icon
        } else {
            android.R.drawable.stat_notify_chat
        }

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText("From $sender: $snippet")
            .setStyle(NotificationCompat.BigTextStyle().bigText("From $sender:\n$body\n\nDo you want to add this to Spendly?"))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setAutoCancel(true)
            .setContentIntent(detailsPendingIntent) // Tapping notification body opens Add Details
            .addAction(android.R.drawable.ic_input_add, "✅ Add", addPendingIntent)
            .addAction(android.R.drawable.ic_menu_edit, "✏️ Add Details", detailsPendingIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "✖ Ignore", ignorePendingIntent)
            .build()

        nm.notify(notificationId, notification)
    }

    private fun createNotificationChannel(context: Context, nm: NotificationManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val existing = nm.getNotificationChannel(CHANNEL_ID)
            if (existing == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Alerts for detected debit and credit transactions"
                    enableVibration(true)
                    setShowBadge(true)
                }
                nm.createNotificationChannel(channel)
            }
        }
    }
}
