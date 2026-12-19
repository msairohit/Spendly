package com.sai_rohit.Spendly

import android.app.NotificationManager
import android.content.Context
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject

class SmsListenerModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    companion object {
        const val MODULE_NAME = "SmsListener"
        const val SMS_RECEIVED_EVENT = "onSmsReceived"
        const val PENDING_SYNC_EVENT = "onPendingSyncNeeded"
        private const val TAG = "SmsListenerModule"

        @Volatile
        var isAppInForeground: Boolean = false
            private set

        @Volatile
        private var activeModule: SmsListenerModule? = null

        fun emitSmsToJs(body: String, sender: String, receivedAt: Long) {
            val module = activeModule ?: return
            val ctx = module.reactContext
            if (!ctx.hasActiveReactInstance()) return

            try {
                val map: WritableMap = Arguments.createMap().apply {
                    putString("body", body)
                    putString("sender", sender)
                    putDouble("receivedAt", receivedAt.toDouble())
                }
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(SMS_RECEIVED_EVENT, map)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to emit SMS to JS: ${e.message}")
            }
        }

        fun onPendingAdded() {
            val module = activeModule ?: return
            val ctx = module.reactContext
            if (!ctx.hasActiveReactInstance()) return

            try {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(PENDING_SYNC_EVENT, Arguments.createMap())
            } catch (e: Exception) {
                Log.e(TAG, "Failed to emit sync event: ${e.message}")
            }
        }
    }

    init {
        reactContext.addLifecycleEventListener(this)
        activeModule = this
        isAppInForeground = true
    }

    override fun getName(): String = MODULE_NAME

    // ── React Methods ─────────────────────────────────────────────────────────

    @ReactMethod
    fun getPendingAdds(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(NotificationActionReceiver.KEY_PENDING_ADDS, "[]") ?: "[]"
            promise.resolve(raw)
        } catch (e: Exception) {
            promise.reject("ERR_PENDING_ADDS", e.message, e)
        }
    }

    @ReactMethod
    fun clearPendingAdds(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().remove(NotificationActionReceiver.KEY_PENDING_ADDS).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ERR_CLEAR_PENDING", e.message, e)
        }
    }

    @ReactMethod
    fun getBackgroundIgnoredIds(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(NotificationActionReceiver.KEY_IGNORED_IDS, "{}") ?: "{}"
            promise.resolve(raw)
        } catch (e: Exception) {
            promise.reject("ERR_IGNORED_IDS", e.message, e)
        }
    }

    @ReactMethod
    fun getPendingDetails(detailsId: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(NotificationActionReceiver.KEY_PENDING_DETAILS, "{}") ?: "{}"
            val map = JSONObject(raw)
            val item = map.optJSONObject(detailsId)
            promise.resolve(item?.toString())
        } catch (e: Exception) {
            promise.reject("ERR_PENDING_DETAILS", e.message, e)
        }
    }

    @ReactMethod
    fun removePendingDetails(detailsId: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(NotificationActionReceiver.KEY_PENDING_DETAILS, "{}") ?: "{}"
            val map = try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
            map.remove(detailsId)
            prefs.edit().putString(NotificationActionReceiver.KEY_PENDING_DETAILS, map.toString()).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ERR_REMOVE_PENDING_DETAILS", e.message, e)
        }
    }

    @ReactMethod
    fun cancelNotification(notificationId: Int) {
        try {
            if (notificationId != 0) {
                val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.cancel(notificationId)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to cancel notification $notificationId: ${e.message}")
        }
    }

    @ReactMethod
    fun getBackgroundListeningEnabled(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            promise.resolve(prefs.getBoolean(NotificationActionReceiver.KEY_BG_LISTENING_ENABLED, true))
        } catch (e: Exception) {
            promise.reject("ERR_BG_LISTENING_GET", e.message, e)
        }
    }

    @ReactMethod
    fun setBackgroundListeningEnabled(enabled: Boolean, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(NotificationActionReceiver.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(NotificationActionReceiver.KEY_BG_LISTENING_ENABLED, enabled).apply()
            promise.resolve(enabled)
        } catch (e: Exception) {
            promise.reject("ERR_BG_LISTENING_SET", e.message, e)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN built-in Event Emitter Calls
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN built-in Event Emitter Calls
    }

    // ── LifecycleEventListener ────────────────────────────────────────────────

    override fun onHostResume() {
        isAppInForeground = true
        activeModule = this
        Log.d(TAG, "App resumed - isAppInForeground = true")
    }

    override fun onHostPause() {
        isAppInForeground = false
        Log.d(TAG, "App paused - isAppInForeground = false")
    }

    override fun onHostDestroy() {
        isAppInForeground = false
        if (activeModule == this) {
            activeModule = null
        }
        Log.d(TAG, "App destroyed - isAppInForeground = false")
    }

    override fun invalidate() {
        super.invalidate()
        isAppInForeground = false
        if (activeModule == this) {
            activeModule = null
        }
    }
}
