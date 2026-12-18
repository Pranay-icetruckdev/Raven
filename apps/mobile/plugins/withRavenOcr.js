const fs = require('fs');
const path = require('path');
const {
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');

const GRADLE_MARKER = '// @raven-ocr-mlkit';
const PROGUARD_MARKER = '# Raven on-device ML Kit OCR native bridge';
const MLKIT_DEP = '    implementation("com.google.mlkit:text-recognition:16.0.1")';
const PROGUARD_RULES = `
${PROGUARD_MARKER}
-keep class com.pranay.raven.ocr.** { *; }
-keepclassmembers class * {
  @com.facebook.react.bridge.ReactMethod <methods>;
}
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_text_common.** { *; }
-dontwarn com.google.mlkit.**
`;

const RAVEN_OCR_MODULE_KT = `package com.pranay.raven.ocr

import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

class RavenOcrModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "RavenOcrModule"

  @ReactMethod
  fun recognizeText(imageUri: String, promise: Promise) {
    try {
      val normalized = if (imageUri.startsWith("/")) "file://$imageUri" else imageUri
      val parsedUri = Uri.parse(normalized)
      val inputImage = InputImage.fromFilePath(reactApplicationContext, parsedUri)
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(inputImage)
        .addOnSuccessListener { visionText ->
          promise.resolve(visionText.text ?: "")
          recognizer.close()
        }
        .addOnFailureListener { error ->
          promise.reject("OCR_FAILED", error.message ?: "ML Kit text recognition failed", error)
          recognizer.close()
        }
    } catch (error: Exception) {
      promise.reject("OCR_INPUT_ERROR", error.message ?: "Invalid image URI", error)
    }
  }
}
`;

const RAVEN_OCR_PACKAGE_KT = `package com.pranay.raven.ocr

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class RavenOcrPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(RavenOcrModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

module.exports = function withRavenOcr(config) {
  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(GRADLE_MARKER)) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /(dependencies\s*\{)/,
        `$1\n${GRADLE_MARKER}\n${MLKIT_DEP}`
      );
    }
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const ocrDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'pranay',
        'raven',
        'ocr'
      );
      fs.mkdirSync(ocrDir, { recursive: true });
      fs.writeFileSync(path.join(ocrDir, 'RavenOcrModule.kt'), RAVEN_OCR_MODULE_KT, 'utf8');
      fs.writeFileSync(path.join(ocrDir, 'RavenOcrPackage.kt'), RAVEN_OCR_PACKAGE_KT, 'utf8');

      const proguardPath = path.join(mod.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(PROGUARD_MARKER)) {
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${PROGUARD_RULES}`, 'utf8');
        }
      }
      return mod;
    },
  ]);

  config = withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes('import com.pranay.raven.ocr.RavenOcrPackage')) {
      contents = contents.replace(
        /(package\s+com\.pranay\.raven\s*\n)/,
        '$1import com.pranay.raven.ocr.RavenOcrPackage\n'
      );
    }
    if (!contents.includes('RavenOcrPackage()')) {
      contents = contents.replace(
        /(packages\.apply\s*\{)/,
        '$1\n              add(RavenOcrPackage())'
      );
    }
    mod.modResults.contents = contents;
    return mod;
  });

  return config;
};
