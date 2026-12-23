import { AppRegistry } from 'react-native';
import { File, Paths } from 'expo-file-system';
import CrashReport from './src/CrashReport';

// Crash log: a native crash (plugins/withCrashLog.js) or a fatal JS error is saved here,
// and the next launch shows it instead of the app.
const crashFile = new File(Paths.document, 'last-crash.txt');

let previousCrash = null;
try {
  if (crashFile.exists) previousCrash = crashFile.textSync();
} catch {
  previousCrash = null;
}

const defaultHandler = global.ErrorUtils?.getGlobalHandler?.();
global.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
  if (isFatal) {
    try {
      crashFile.writeSync(`JS crash\n${error?.message ?? String(error)}\n\n${error?.stack ?? ''}`);
    } catch {
      // Nothing more can be done.
    }
  }
  defaultHandler?.(error, isFatal);
});

if (previousCrash) {
  const clear = () => {
    try {
      crashFile.delete();
    } catch {
      // Already gone.
    }
  };
  const LastCrash = () => <CrashReport text={previousCrash} onClear={clear} />;
  AppRegistry.registerComponent('main', () => LastCrash);
} else {
  require('expo-router/entry');
}
