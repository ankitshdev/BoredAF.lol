// Browser smoke test for the Weekly Pass UI.
//
// Usage:
//   1. supabase start
//   2. npm run dev
//   3. node scripts/ui-smoke.mjs
//
// Uses playwright-core with an installed Chrome/Chromium (no browser
// download). Set CHROME_PATH if Chrome is not in a standard location.
// The local seed must have allow_dev_pass_activation = true.

import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

function loadEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();

const BASE = process.env.SMOKE_URL || "http://localhost:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const EMAIL = `smoke.${Date.now()}@example.com`;
const PASSWORD = "smoke1234";

const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

let passed = 0;
let failed = 0;
function check(name, condition, extra) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(
      `  FAIL  ${name}${extra === undefined ? "" : ` -> ${JSON.stringify(extra)}`}`
    );
  }
}

async function waitForPressed(page, name) {
  await page.waitForFunction(
    (buttonName) =>
      [...document.querySelectorAll("button")].some(
        (button) =>
          button.textContent?.trim() === buttonName &&
          button.getAttribute("aria-pressed") === "true"
      ),
    name,
    { timeout: 10_000 }
  );
}

async function main() {
  if (!SUPABASE_URL || !ANON) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing");
  }
  const executablePath = chromeCandidates.find(
    (candidate) => candidate && existsSync(candidate)
  );
  if (!executablePath) {
    throw new Error("Chrome/Edge not found. Set CHROME_PATH to a Chromium binary.");
  }

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox"],
  });
  const pageErrors = [];
  const context = await browser.newContext({
    viewport: { width: 420, height: 900 },
    geolocation: { latitude: 52.52, longitude: 13.405 },
    permissions: ["geolocation"],
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.setDefaultTimeout(20_000);

  try {
    console.log(`URL: ${BASE}`);

    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Find someone/i }).click();
    await page.waitForURL("**/setup");

    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Start meeting people/i }).click();
    await page.waitForURL("**/home");
    await page.getByText(/Free anonymous session/).waitFor();
    check("free anonymous setup reaches home", true);

    await page.getByRole("button", { name: /Sign in or create an account/i }).click();
    await page.getByRole("heading", { name: "Create your account" }).waitFor();
    await page.locator("#auth-email").fill(EMAIL);
    await page.locator("#auth-password").fill(PASSWORD);
    await page.locator("form").getByRole("button", { name: "Create account" }).click();
    await page.getByText(/Account signed in/).waitFor();
    check("anonymous user upgraded to an email account", true);

    await page.getByRole("button", { name: /^Account/ }).click();
    await page.getByRole("heading", { name: "Your account" }).waitFor();
    const devPass = page.getByRole("button", { name: /Try Weekly Pass/i });
    await devPass.waitFor();
    await devPass.click();
    await page.getByText("Active on this account").waitFor();
    check("dev pass activates from the account panel", true);

    for (const option of ["Crown", "Lilac", "Party"]) {
      await page.getByRole("button", { name: option, exact: true }).click();
      await waitForPressed(page, option);
    }
    check("pass holder can save frame, pin colour and sticker pack", true);

    await page.getByRole("button", { name: "Close" }).click();
    await page.getByText(/Weekly Pass active · Adults/).waitFor();
    await page.getByText("Pass", { exact: true }).waitFor();
    check("home shows the pass badge and active status", true);

    await page.getByRole("button", { name: /People Nearby/i }).click();
    await page.waitForURL("**/nearby");
    await page.getByRole("button", { name: "100 km", exact: true }).waitFor();
    check("pass holder sees the 100 km radius option", true);
    await page.getByRole("button", { name: "100 km", exact: true }).click();
    await waitForPressed(page, "100 km");

    await page.getByRole("button", { name: "Region hop with Weekly Pass" }).click();
    await page.getByRole("heading", { name: "Region hop" }).waitFor();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Berlin/ })
      .click();
    await page.getByRole("button", { name: /Viewing Berlin/ }).waitFor();
    check("Region hop switches the Nearby view to Berlin", true);

    // The same account, but no geolocation permission: the hop must
    // still be available from the location prompt.
    const storageState = await context.storageState();
    const noGeoContext = await browser.newContext({
      viewport: { width: 420, height: 900 },
      storageState,
    });
    const noGeoPage = await noGeoContext.newPage();
    noGeoPage.setDefaultTimeout(20_000);
    await noGeoPage.goto(`${BASE}/nearby`, { waitUntil: "domcontentloaded" });
    const noGeoHop = noGeoPage.getByRole("button", {
      name: "Region hop with Weekly Pass",
    });
    await noGeoHop.waitFor();
    check("hop is available without GPS", true);
    await noGeoHop.click();
    await noGeoPage.getByRole("heading", { name: "Region hop" }).waitFor();
    await noGeoPage
      .getByRole("dialog")
      .getByRole("button", { name: /^Tokyo/ })
      .click();
    await noGeoPage.getByRole("button", { name: /Viewing Tokyo/ }).waitFor();
    check("hop renders a city without GPS", true);

    // With nobody nearby, the radius must stay where the user put it
    // instead of auto-widening on a timer.
    await noGeoPage.getByRole("button", { name: "10 km", exact: true }).click();
    await waitForPressed(noGeoPage, "10 km");
    await noGeoPage.waitForTimeout(5_000);
    check(
      "empty nearby result does not widen the radius automatically",
      (await noGeoPage
        .getByRole("button", { name: "10 km", exact: true })
        .getAttribute("aria-pressed")) === "true" &&
        (await noGeoPage
          .getByRole("button", { name: "20 km", exact: true })
          .getAttribute("aria-pressed")) === "false"
    );
    await noGeoContext.close();

    // Expire the pass through the local-only helper and verify the UI
    // falls back to the free defaults on reload.
    const token = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(
        (name) => name.startsWith("sb-") && name.endsWith("-auth-token")
      );
      if (!key) return null;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.access_token ?? parsed?.[0]?.access_token ?? null;
    });
    check("browser session token is available for expiry test", !!token);
    if (token) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/expire_dev_pass`, {
        method: "POST",
        headers: {
          apikey: ANON,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      check("dev expiry helper succeeds", res.ok, await res.text());
    }

    await page.goto(`${BASE}/home`, { waitUntil: "domcontentloaded" });
    await page.getByText(/Account signed in/).waitFor();
    check(
      "expired pass removes the home badge",
      (await page.getByText("Pass", { exact: true }).count()) === 0
    );
    await page.getByRole("button", { name: /^Account/ }).click();
    await page.getByText("One-time 7-day pass").waitFor();
    await page.getByRole("button", { name: /Try Weekly Pass/i }).waitFor();
    check("expired pass returns the account panel to free state", true);
    await page.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: /People Nearby/i }).click();
    await page.waitForURL("**/nearby");
    await page.getByRole("button", { name: "50 km", exact: true }).waitFor();
    check(
      "expired pass removes the 100 km option",
      (await page.getByRole("button", { name: "100 km", exact: true }).count()) === 0
    );
    check(
      "expired pass removes Region hop",
      (await page
        .getByRole("button", { name: "Region hop with Weekly Pass" })
        .count()) === 0
    );

    check(
      "no uncaught page errors",
      pageErrors.length === 0,
      pageErrors.slice(0, 5)
    );

    console.log(`\nResult: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
