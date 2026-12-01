export interface ClipboardCopyEnv {
  navigatorClipboardWriteText?: (text: string) => Promise<void>;
  execCommandCopy?: (text: string) => boolean;
}

function defaultExecCommandCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  const activeBefore = document.activeElement as HTMLElement | null;
  document.body.appendChild(textarea);
  let ok = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    if (typeof document.execCommand === 'function') {
      ok = Boolean(document.execCommand('copy'));
    }
  } catch {
    ok = false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (activeBefore && typeof activeBefore.focus === 'function') {
      try {
        activeBefore.focus({ preventScroll: true });
      } catch {
        // Ignore focus restoration issues
      }
    }
  }
  return ok;
}

/**
 * Safely copies plain text to the clipboard using Clipboard API first,
 * falling back to an off-screen textarea + document.execCommand('copy')
 * in restricted iframes, HTTP origins, or headless browsers.
 */
export async function copyTextSafely(
  text: string,
  env?: ClipboardCopyEnv
): Promise<boolean> {
  if (!text) return false;

  const clipboardWriter =
    env?.navigatorClipboardWriteText ??
    (typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? (value: string) => navigator.clipboard.writeText(value)
      : undefined);

  if (clipboardWriter) {
    try {
      await clipboardWriter(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  const fallbackRunner = env?.execCommandCopy ?? defaultExecCommandCopy;
  try {
    return Boolean(fallbackRunner(text));
  } catch {
    return false;
  }
}
