/** Referral code from /?ref=<code>, kept until a new user finishes setup. */
const KEY = "boredaf_ref";
const CODE_RE = /^[a-z0-9]{8}$/;

export function captureReferral(): void {
  try {
    const code = new URLSearchParams(window.location.search)
      .get("ref")
      ?.trim()
      .toLowerCase();
    if (code && CODE_RE.test(code)) window.localStorage.setItem(KEY, code);
  } catch {
    // Storage blocked: referral just isn't recorded.
  }
}

/** Returns the stored code once, then forgets it. */
export function takeReferral(): string | null {
  try {
    const code = window.localStorage.getItem(KEY);
    if (code) window.localStorage.removeItem(KEY);
    return code && CODE_RE.test(code) ? code : null;
  } catch {
    return null;
  }
}
