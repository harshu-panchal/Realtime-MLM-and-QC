// Saves the stack trace of a native (Java/Kotlin) crash to <filesDir>/last-crash.txt, so the
// next launch can show it on screen (see index.js). Only text from the crash is written.
const { withMainApplication } = require('expo/config-plugins');

const MARKER = '// crash-log: save native crash';
const CODE = `
    ${MARKER}
    val crashLogPrevious = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        java.io.File(filesDir, "last-crash.txt").writeText("Native crash\\n" + android.util.Log.getStackTraceString(error))
      } catch (_: Throwable) {}
      crashLogPrevious?.uncaughtException(thread, error)
    }`;

module.exports = function withCrashLog(config) {
  return withMainApplication(config, (cfg) => {
    const src = cfg.modResults.contents;
    if (!src.includes(MARKER)) {
      if (!/super\.onCreate\(\)/.test(src)) throw new Error('withCrashLog: super.onCreate() not found in MainApplication');
      cfg.modResults.contents = src.replace(/super\.onCreate\(\)/, (m) => `${m}${CODE}`);
    }
    return cfg;
  });
};
