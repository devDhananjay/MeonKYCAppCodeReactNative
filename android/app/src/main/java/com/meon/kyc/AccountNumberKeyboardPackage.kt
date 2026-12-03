package com.meon.kyc

import android.text.method.PasswordTransformationMethod
import android.text.method.SingleLineTransformationMethod
import android.widget.EditText
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager

class AccountNumberKeyboardPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(AccountNumberKeyboard(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}

private class AccountNumberKeyboard(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "AccountNumberKeyboard"

  @ReactMethod
  fun showDigits(reactTag: Int) {
    UiThreadUtil.runOnUiThread {
      val input = reactApplicationContext.currentActivity?.findViewById<EditText>(reactTag)
        ?: return@runOnUiThread
      if (input.transformationMethod is PasswordTransformationMethod) {
        // Keep Android's numeric password input type for the keypad, but display the digits.
        input.transformationMethod = SingleLineTransformationMethod.getInstance()
      }
    }
  }
}
