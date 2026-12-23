// FontLoader { source: ".../Anton-Regular.ttf" }: register a bundled font with fontconfig
// as an application font (FcConfigAppFontAddFile on the current config), before Pango
// first lists fonts. Nothing is installed on the system.
import { dlopen, FFIType, ptr } from 'bun:ffi';

let fc: any = null;
export function loadFont(path: string): boolean {
  try {
    fc ??= dlopen('libfontconfig.so.1', { FcConfigAppFontAddFile: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 } });
    const buf = Buffer.from(path + '\0', 'utf8');
    return fc.symbols.FcConfigAppFontAddFile(null, ptr(buf)) !== 0;
  } catch (e) {
    console.error('[fonts] could not load', path, e);
    return false;
  }
}
