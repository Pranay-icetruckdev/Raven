const { withAppBuildGradle, withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '// @raven-short-cxx-path';

const SUBPROJECTS_SNIPPET = `
${MARKER}
subprojects { subproject ->
  subproject.plugins.withId("com.android.library") {
    def components = subproject.extensions.findByName("androidComponents")
    if (components != null) {
      components.finalizeDsl { ext ->
        if (ext.externalNativeBuild.cmake.path != null) {
          def shortId = Integer.toUnsignedString(subproject.name.hashCode(), 36)
          ext.externalNativeBuild.cmake.buildStagingDirectory =
            file("\${System.getProperty('user.home')}/.rcxx/\${shortId}")
          def sdkDir = System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
          if (sdkDir != null && file("\${sdkDir}/cmake/4.1.2").exists()) {
            ext.externalNativeBuild.cmake.version = "4.1.2"
          }
        }
      }
    }
  }
}
`;

const APP_SNIPPET = `
    ${MARKER}
    externalNativeBuild {
        cmake {
            buildStagingDirectory = file("\${System.getProperty('user.home')}/.rcxx/app")
            def sdkDir = System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
            if (sdkDir != null && file("\${sdkDir}/cmake/4.1.2").exists()) {
                version = "4.1.2"
            }
        }
    }
`;

module.exports = function withShortCxxPath(config) {
  config = withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents = `${mod.modResults.contents.trimEnd()}\n${SUBPROJECTS_SNIPPET}`;
    }
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /(\nandroid\s*\{)/,
        `$1\n${APP_SNIPPET}`
      );
    }
    return mod;
  });

  return config;
};
