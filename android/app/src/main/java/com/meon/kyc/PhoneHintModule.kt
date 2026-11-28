package com.meon.kyc

import android.app.Activity
import android.content.IntentSender
import android.os.Build
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.google.android.gms.auth.api.identity.GetPhoneNumberHintIntentRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException

/**
 * Android phone suggestions for login:
 *  1) Google Phone Number Hint picker (SIM / Google account numbers) — no dangerous permission
 *  2) Best-effort SIM line number when readable (often null on modern devices)
 */
class PhoneHintModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQ_PHONE_HINT = 9911
    }

    private var hintPromise: Promise? = null

    private val activityListener: ActivityEventListener =
        object : BaseActivityEventListener() {
            override fun onActivityResult(
                activity: Activity,
                requestCode: Int,
                resultCode: Int,
                data: android.content.Intent?,
            ) {
                if (requestCode != REQ_PHONE_HINT) return
                val promise = hintPromise ?: return
                hintPromise = null
                if (resultCode != Activity.RESULT_OK || data == null) {
                    promise.resolve(null)
                    return
                }
                try {
                    val phone =
                        Identity.getSignInClient(activity)
                            .getPhoneNumberFromIntent(data)
                    promise.resolve(normalizeIndianMobile(phone))
                } catch (e: Exception) {
                    promise.resolve(null)
                }
            }
        }

    init {
        reactContext.addActivityEventListener(activityListener)
    }

    override fun getName(): String = "PhoneHintModule"

    /**
     * Opens Google Phone Number Hint bottom sheet.
     * Resolves with 10-digit Indian mobile, or null if cancelled / unavailable.
     */
    @ReactMethod
    fun requestPhoneNumberHint(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.resolve(null)
            return
        }
        if (hintPromise != null) {
            promise.reject("E_BUSY", "Phone hint already in progress")
            return
        }
        hintPromise = promise
        try {
            val request = GetPhoneNumberHintIntentRequest.builder().build()
            Identity.getSignInClient(activity)
                .getPhoneNumberHintIntent(request)
                .addOnSuccessListener { pendingIntent ->
                    try {
                        activity.startIntentSenderForResult(
                            pendingIntent.intentSender,
                            REQ_PHONE_HINT,
                            null,
                            0,
                            0,
                            0,
                        )
                    } catch (e: IntentSender.SendIntentException) {
                        hintPromise = null
                        promise.resolve(null)
                    }
                }
                .addOnFailureListener { e ->
                    hintPromise = null
                    // ApiException status 16 = CANCELED / no numbers — resolve null quietly
                    if (e is ApiException) {
                        promise.resolve(null)
                    } else {
                        promise.resolve(null)
                    }
                }
        } catch (e: Exception) {
            hintPromise = null
            promise.resolve(null)
        }
    }

    /**
     * Best-effort list of SIM line numbers (may be empty — carriers often hide MSISDN).
     * Returns array of 10-digit strings.
     */
    @ReactMethod
    fun getSimPhoneNumbers(promise: Promise) {
        try {
            val out: WritableArray = Arguments.createArray()
            val seen = LinkedHashSet<String>()

            fun addRaw(raw: String?) {
                val n = normalizeIndianMobile(raw) ?: return
                if (seen.add(n)) out.pushString(n)
            }

            val tm =
                reactContext.getSystemService(android.content.Context.TELEPHONY_SERVICE)
                    as? TelephonyManager
            if (tm != null) {
                try {
                    @Suppress("DEPRECATION")
                    addRaw(tm.line1Number)
                } catch (_: SecurityException) {
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                try {
                    val sm =
                        reactContext.getSystemService(android.content.Context.TELEPHONY_SUBSCRIPTION_SERVICE)
                            as? SubscriptionManager
                    val list = sm?.activeSubscriptionInfoList
                    if (list != null) {
                        for (info in list) {
                            try {
                                addRaw(info.number)
                            } catch (_: Exception) {
                            }
                        }
                    }
                } catch (_: SecurityException) {
                } catch (_: Exception) {
                }
            }

            promise.resolve(out)
        } catch (e: Exception) {
            promise.resolve(Arguments.createArray())
        }
    }

    private fun normalizeIndianMobile(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        var digits = raw.filter { it.isDigit() }
        if (digits.startsWith("91") && digits.length >= 12) {
            digits = digits.takeLast(10)
        }
        if (digits.length > 10) digits = digits.takeLast(10)
        if (digits.length != 10) return null
        if (digits[0] !in '6'..'9') return null
        return digits
    }
}
