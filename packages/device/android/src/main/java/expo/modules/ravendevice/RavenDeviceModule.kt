package expo.modules.ravendevice

import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RavenDeviceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("RavenDevice")

    AsyncFunction("getDeviceProfileAsync") {
      readDeviceProfile(context)
    }

    AsyncFunction("refreshMemoryAndThermalsAsync") {
      readMemoryAndThermals(context)
    }
  }

  private fun readMemoryAndThermals(ctx: Context): Map<String, Any> {
    val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    val memInfo = ActivityManager.MemoryInfo()
    am?.getMemoryInfo(memInfo)

    val statFs = StatFs(ctx.filesDir.absolutePath)
    val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val thermalStatus = resolveThermalStatus(pm)
    val isBatterySaverOn = pm?.isPowerSaveMode ?: false

    return mapOf(
      "totalRamBytes" to memInfo.totalMem.toDouble(),
      "availRamBytes" to memInfo.availMem.toDouble(),
      "freeStorageBytes" to statFs.availableBytes.toDouble(),
      "totalStorageBytes" to statFs.totalBytes.toDouble(),
      "thermalStatus" to thermalStatus,
      "isBatterySaverOn" to isBatterySaverOn
    )
  }

  private fun readDeviceProfile(ctx: Context): Map<String, Any?> {
    val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
    val memInfo = ActivityManager.MemoryInfo()
    am?.getMemoryInfo(memInfo)

    val statFs = StatFs(ctx.filesDir.absolutePath)
    val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val hasVulkan = ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_VULKAN_HARDWARE_LEVEL)

    val socModel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      Build.SOC_MODEL.takeIf { it.isNotBlank() && it != Build.UNKNOWN } ?: Build.HARDWARE
    } else {
      Build.HARDWARE
    }

    return mapOf(
      "totalRamBytes" to memInfo.totalMem.toDouble(),
      "availRamBytes" to memInfo.availMem.toDouble(),
      "freeStorageBytes" to statFs.availableBytes.toDouble(),
      "totalStorageBytes" to statFs.totalBytes.toDouble(),
      "abi" to Build.SUPPORTED_ABIS.toList(),
      "socModel" to socModel,
      "androidApi" to Build.VERSION.SDK_INT,
      "cpuCores" to Runtime.getRuntime().availableProcessors(),
      "hasVulkan" to hasVulkan,
      "isLowRamDevice" to (am?.isLowRamDevice ?: false),
      "thermalStatus" to resolveThermalStatus(pm),
      "isBatterySaverOn" to (pm?.isPowerSaveMode ?: false),
      "modelName" to Build.MODEL
    )
  }

  private fun resolveThermalStatus(pm: PowerManager?): String {
    if (pm == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      return "unknown"
    }
    return when (pm.currentThermalStatus) {
      PowerManager.THERMAL_STATUS_NONE -> "none"
      PowerManager.THERMAL_STATUS_LIGHT -> "light"
      PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
      PowerManager.THERMAL_STATUS_SEVERE -> "severe"
      PowerManager.THERMAL_STATUS_CRITICAL -> "critical"
      PowerManager.THERMAL_STATUS_EMERGENCY -> "emergency"
      PowerManager.THERMAL_STATUS_SHUTDOWN -> "shutdown"
      else -> "unknown"
    }
  }
}
