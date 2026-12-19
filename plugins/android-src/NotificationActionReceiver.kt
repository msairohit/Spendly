package com.sai_rohit.Spendly

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

class NotificationActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_QUICK_ADD = "com.sai_rohit.Spendly.ACTION_QUICK_ADD"
        const val ACTION_IGNORE = "com.sai_rohit.Spendly.ACTION_IGNORE"
        const val PREFS_NAME = "spendly_sms_sync"
        const val KEY_PENDING_ADDS = "pending_auto_adds_v1"
        const val KEY_PENDING_DETAILS = "pending_details_v1"
        const val KEY_IGNORED_IDS = "messages_ignored_v1"
        const val KEY_BG_LISTENING_ENABLED = "bg_sms_listening_enabled"
        private const val TAG = "NotificationAction"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val notificationId = intent.getIntExtra("notification_id", 0)
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        if (notificationId != 0 && nm != null) {
            nm.cancel(notificationId)
        }

        when (intent.action) {
            ACTION_QUICK_ADD -> {
                val amount = intent.getDoubleExtra("amount", 0.0)
                val type = intent.getStringExtra("type") ?: "debit"
                val sender = intent.getStringExtra("sender") ?: ""
                val body = intent.getStringExtra("body") ?: ""
                val dateStr = intent.getStringExtra("date") ?: ""
                val msgId = intent.getStringExtra("msg_id") ?: ""

                // 1. Save to pending adds in SharedPreferences for React Native to sync
                try {
                    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    val rawPending = prefs.getString(KEY_PENDING_ADDS, "[]") ?: "[]"
                    val pendingArray = try { JSONArray(rawPending) } catch (_: Exception) { JSONArray() }

                    val item = JSONObject().apply {
                        put("amount", amount)
                        put("type", type)
                        put("sender", sender)
                        put("body", body)
                        put("date", dateStr)
                        put("msgId", msgId)
                    }
                    pendingArray.put(item)
                    prefs.edit().putString(KEY_PENDING_ADDS, pendingArray.toString()).apply()

                    // Also save to ignored IDs so Messages screen ignores it
                    val rawIgnored = prefs.getString(KEY_IGNORED_IDS, "{}") ?: "{}"
                    val ignoredObj = try { JSONObject(rawIgnored) } catch (_: Exception) { JSONObject() }
                    ignoredObj.put(msgId, true)
                    prefs.edit().putString(KEY_IGNORED_IDS, ignoredObj.toString()).apply()

                    Log.d(TAG, "Quick add saved to pending queue: ₹$amount ($type)")
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to save quick add: ${e.message}")
                }

                // 2. Notify active React Native instance if running
                SmsListenerModule.onPendingAdded()

                // 3. Show brief confirmation toast
                val formattedAmount = String.format("%.2f", amount)
                val typeLabel = if (type == "credit") "Income" else "Expense"
                Toast.makeText(context, "✅ ₹$formattedAmount added to $typeLabel", Toast.LENGTH_SHORT).show()
            }
            ACTION_IGNORE -> {
                Log.d(TAG, "Transaction ignored by user")
            }
        }
    }
}
