package com.meon.kyc

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status

/**
 * Android SMS User Consent — one-tap OTP read without READ_SMS permission.
 * Shows system dialog: "Allow app to read this one message?"
 */
class SmsOtpModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQ_SMS_CONSENT = 9912
        private const val EVENT_OTP = "SmsOtpReceived"
    }

    private var listening = false
    private var expectedLength = 6
    private var consentPromise: Promise? = null

    private val smsReceiver =
        object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action != SmsRetriever.SMS_RETRIEVED_ACTION) return
                val extras = intent.extras ?: return
                val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status ?: return
                when (status.statusCode) {
                    CommonStatusCodes.SUCCESS -> {
                        val consentIntent =
                            if (Build.VERSION.SDK_INT >= 33) {
                                extras.getParcelable(
                                    SmsRetriever.EXTRA_CONSENT_INTENT,
                                    Intent::class.java,
                                )
                            } else {
                                @Suppress("DEPRECATION")
                                extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT)
                            }
                        val activity = reactContext.currentActivity
                        if (consentIntent == null || activity == null) return
                        try {
                            activity.startActivityForResult(consentIntent, REQ_SMS_CONSENT)
                        } catch (_: Exception) {
                        }
                    }
                    CommonStatusCodes.TIMEOUT -> {
                        // User / SMS wait timed out — quiet.
                    }
                }
            }
        }

    private val activityListener: ActivityEventListener =
        object : BaseActivityEventListener() {
            override fun onActivityResult(
                activity: Activity,
                requestCode: Int,
                resultCode: Int,
                data: Intent?,
            ) {
                if (requestCode != REQ_SMS_CONSENT) return
                if (resultCode != Activity.RESULT_OK || data == null) {
                    consentPromise?.resolve(null)
                    consentPromise = null
                    return
                }
                val message = data.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE)
                val otp = extractOtp(message, expectedLength)
                emitOtp(otp)
                consentPromise?.resolve(otp)
                consentPromise = null
            }
        }

    init {
        reactContext.addActivityEventListener(activityListener)
    }

    override fun getName(): String = "SmsOtpModule"

    @ReactMethod
    fun startListening(otpLength: Int, promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.resolve(false)
            return
        }
        expectedLength = if (otpLength in 4..8) otpLength else 6
        try {
            if (!listening) {
                val filter = IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    activity.registerReceiver(smsReceiver, filter, Context.RECEIVER_EXPORTED)
                } else {
                    @Suppress("UnspecifiedRegisterReceiverFlag")
                    activity.registerReceiver(smsReceiver, filter)
                }
                listening = true
            }
            // null sender = accept OTP SMS from any sender
            SmsRetriever.getClient(activity)
                .startSmsUserConsent(null)
                .addOnSuccessListener { promise.resolve(true) }
                .addOnFailureListener { promise.resolve(false) }
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun stopListening(promise: Promise) {
        try {
            unregisterReceiverQuiet()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // RN NativeEventEmitter requires these
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // RN NativeEventEmitter requires these
    }

    private fun unregisterReceiverQuiet() {
        if (!listening) return
        try {
            reactContext.currentActivity?.unregisterReceiver(smsReceiver)
        } catch (_: Exception) {
            try {
                reactContext.unregisterReceiver(smsReceiver)
            } catch (_: Exception) {
            }
        }
        listening = false
    }

    private fun emitOtp(otp: String?) {
        if (otp.isNullOrBlank()) return
        if (!reactContext.hasActiveReactInstance()) return
        val map = Arguments.createMap()
        map.putString("otp", otp)
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(EVENT_OTP, map)
    }

    private fun extractOtp(message: String?, length: Int): String? {
        if (message.isNullOrBlank()) return null
        val preferred = Regex("(?<!\\d)\\d{$length}(?!\\d)")
        preferred.find(message)?.value?.let { return it }
        // Fallback: longest digit run in 4..8
        val any = Regex("(?<!\\d)\\d{4,8}(?!\\d)").findAll(message).map { it.value }.toList()
        return any.firstOrNull { it.length == length } ?: any.maxByOrNull { it.length }
    }

    override fun invalidate() {
        unregisterReceiverQuiet()
        super.invalidate()
    }
}
