// End-to-end backend verification against a running Supabase instance.
//
// Usage (local stack):
//   node scripts/backend-e2e.mjs
//
// Reads NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY from the
// environment or .env.local. Creates throwaway anonymous users.

import { readFileSync, existsSync } from "node:fs";

function loadEnv() {
  if (!existsSync(".env.local")) return;
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!ANON) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${extra !== undefined ? " -> " + JSON.stringify(extra) : ""}`);
  }
}

async function rest(token, method, path, body, prefer) {
  const headers = {
    apikey: ANON,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

async function rpc(token, name, args = {}) {
  return rest(token, "POST", `/rest/v1/rpc/${name}`, args);
}

async function newUser(label) {
  const res = await fetch(`${URL}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: "{}",
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`signup failed: ${JSON.stringify(data)}`);
  const token = data.access_token;
  const id = data.user.id;
  // Generated-style nicknames (custom ones need a Weekly Pass); the label
  // picks the adjective so each test user is recognisable.
  const adjectives = { Alice: "Curious", Bob: "Brave", Cara: "Calm" };
  const nick = `${adjectives[label] ?? "Lucky"}Otter${Math.floor(Math.random() * 90 + 10)}`;
  const s = await rpc(token, "create_session", { p_nickname: nick, p_age_confirmed: true });
  if (!s.ok) throw new Error(`create_session failed: ${JSON.stringify(s.data)}`);
  return { token, id, nick };
}

async function main() {
  console.log("URL:", URL);
  console.log("\n1. Anonymous signup + session setup");
  const a = await newUser("Alice");
  const b = await newUser("Bob");
  const c = await newUser("Cara");
  check("A/B/C have distinct user ids", new Set([a.id, b.id, c.id]).size === 3);

  // Bad nickname rejected.
  const badNick = await rpc(c.token, "update_nickname", { p_nickname: "!!" });
  check("invalid nickname rejected", !badNick.ok, badNick.status);

  // Custom nicknames are a Weekly Pass perk, and sessions can only be
  // changed through RPCs (no direct table writes).
  const customNick = await rpc(c.token, "update_nickname", { p_nickname: "Cara Custom" });
  check("custom nickname needs a pass", !customNick.ok, customNick.status);
  const directWrite = await fetch(`${URL}/rest/v1/sessions?user_id=eq.${c.id}`, {
    method: "PATCH",
    headers: { apikey: ANON, Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ nickname: "Sneaky Edit" }),
  });
  check("direct session update blocked", !directWrite.ok, directWrite.status);

  // Bad age confirmation rejected.
  const d = await rest(
    (await (async () => {
      const r = await fetch(`${URL}/auth/v1/signup`, {
        method: "POST",
        headers: { apikey: ANON, "Content-Type": "application/json" },
        body: "{}",
      });
      return (await r.json()).access_token;
    })()),
    "POST",
    "/rest/v1/rpc/create_session",
    { p_nickname: "Dana1234", p_age_confirmed: false }
  );
  check("age confirmation enforced", !d.ok, d.data);

  // Optional gender: girl/boy/null only.
  const g = await rpc(a.token, "set_my_gender", { p_gender: "girl" });
  check("gender can be set", g.ok, g.data);
  const gBad = await rpc(a.token, "set_my_gender", { p_gender: "alien" });
  check("unknown gender rejected", !gBad.ok, gBad.data);
  const gNone = await rpc(a.token, "set_my_gender", { p_gender: null });
  check("gender can be cleared", gNone.ok, gNone.data);

  console.log("\n2. Presence + location + nearby discovery");
  for (const u of [a, b]) {
    await rpc(u.token, "set_presence", { p_nearby: true, p_random: true });
  }
  // A at (52.5200, 13.4050), B ~1.1 km away, C not nearby.
  await rpc(a.token, "update_location", { p_lat: 52.52, p_lng: 13.405 });
  await rpc(b.token, "update_location", { p_lat: 52.53, p_lng: 13.405 });

  const hb = await rpc(a.token, "heartbeat");
  check("heartbeat works", hb.ok, hb.data);

  // Raw locations are not readable via the Data API.
  const locSel = await rest(a.token, "GET", "/rest/v1/locations?select=*");
  check("locations hidden from Data API (RLS)", locSel.ok && Array.isArray(locSel.data) && locSel.data.length === 0, locSel.data);

  const nearby = await rpc(a.token, "nearby_users", { p_lat: 52.52, p_lng: 13.405, p_radius_m: 5000 });
  check("nearby_users succeeds", nearby.ok, nearby.data);
  const list = nearby.data || [];
  const seenB = list.find((u) => u.user_id === b.id);
  check("A discovers B", !!seenB, list);
  if (seenB) {
    check("B nickname returned", seenB.nickname === b.nick, seenB.nickname);
    check("B coordinates are obfuscated", !(seenB.lat === 52.53 && seenB.lng === 13.405), seenB);
    check("B coordinates rounded to ~3 decimals", Math.abs(seenB.lat - 52.53) < 0.002 && Math.abs(seenB.lng - 13.405) < 0.002, seenB);
    check("distance is integer metres", Number.isInteger(seenB.distance_m) && seenB.distance_m > 0, seenB.distance_m);
  }
  check("C (no location) is not discovered", !list.some((u) => u.user_id === c.id), list);

  // Turning nearby off removes B from discovery (and deletes the stored location).
  const off = await rpc(b.token, "set_presence", { p_nearby: false, p_random: true });
  check("B disables nearby presence", off.ok, off.data);
  const nearby2 = await rpc(a.token, "nearby_users", { p_lat: 52.52, p_lng: 13.405, p_radius_m: 5000 });
  check("B disappears when nearby disabled", !(nearby2.data || []).some((u) => u.user_id === b.id), nearby2.data);
  const locB = await rest(b.token, "GET", `/rest/v1/locations?select=*&user_id=eq.${b.id}`);
  check("locations never readable via Data API", locB.ok && locB.data.length === 0, locB.data);

  // Restore B nearby + location.
  await rpc(b.token, "set_presence", { p_nearby: true, p_random: true });
  await rpc(b.token, "update_location", { p_lat: 52.53, p_lng: 13.405 });

  // C can browse the map without broadcasting a location, but is not discoverable.
  const nearbyC = await rpc(c.token, "nearby_users", { p_lat: 52.52, p_lng: 13.405, p_radius_m: 5000 });
  check("C can browse without broadcasting", nearbyC.ok, nearbyC.data);
  check("C is not discoverable without location", !(nearbyC.data || []).some((u) => u.user_id === c.id), nearbyC.data);

  console.log("\n3. Chat requests (Say Hi)");
  const reqRes = await rpc(a.token, "send_chat_request", { p_recipient_id: b.id });
  check("A sends request to B", reqRes.ok && typeof reqRes.data === "string", reqRes.data);
  const requestId = reqRes.data;

  // Duplicate pending request blocked.
  const dup = await rpc(a.token, "send_chat_request", { p_recipient_id: b.id });
  check("duplicate pending request rejected", !dup.ok, dup.data);

  // B sees the incoming request via RLS.
  const bReqs = await rest(b.token, "GET", `/rest/v1/chat_requests?select=*&id=eq.${requestId}`);
  check("B can read incoming request", bReqs.ok && bReqs.data.length === 1 && bReqs.data[0].status === "pending", bReqs.data);

  // C cannot read it.
  const cReqs = await rest(c.token, "GET", `/rest/v1/chat_requests?select=*&id=eq.${requestId}`);
  check("C cannot read A/B request", cReqs.ok && cReqs.data.length === 0, cReqs.data);

  // C cannot accept it.
  const cAccept = await rpc(c.token, "respond_chat_request", { p_request_id: requestId, p_accept: true });
  check("C cannot respond to A/B request", !cAccept.ok, cAccept.data);

  // B accepts.
  const accept = await rpc(b.token, "respond_chat_request", { p_request_id: requestId, p_accept: true });
  check("B accepts request", accept.ok && typeof accept.data === "string", accept.data);
  const matchId = accept.data;

  const aMatches = await rest(a.token, "GET", `/rest/v1/matches?select=*&id=eq.${matchId}`);
  check("A sees accepted match", aMatches.ok && aMatches.data.length === 1 && aMatches.data[0].status === "active", aMatches.data);

  console.log("\n4. Messaging + membership RLS");
  const m1 = await rest(a.token, "POST", "/rest/v1/messages", {
    conversation_id: matchId,
    sender_id: a.id,
    content: "Hello from Alice",
  });
  check("A sends message", m1.ok, m1.data);
  const m2 = await rest(b.token, "POST", "/rest/v1/messages", {
    conversation_id: matchId,
    sender_id: b.id,
    content: "Hello from Bob",
  });
  check("B sends message", m2.ok, m2.data);

  // Spoofed sender denied.
  const spoof = await rest(c.token, "POST", "/rest/v1/messages", {
    conversation_id: matchId,
    sender_id: a.id,
    content: "spoof",
  });
  check("non-member cannot send message", !spoof.ok, spoof.data);

  // Non-member cannot read messages.
  const cRead = await rest(c.token, "GET", `/rest/v1/messages?select=*&conversation_id=eq.${matchId}`);
  check("non-member cannot read messages", cRead.ok && cRead.data.length === 0, cRead.data);

  // Participants read messages.
  const aRead = await rest(a.token, "GET", `/rest/v1/messages?select=*&conversation_id=eq.${matchId}&order=created_at.asc`);
  check("participants read both messages", aRead.ok && aRead.data.length === 2, aRead.data);

  // Empty message rejected by check constraint.
  const emptyMsg = await rest(a.token, "POST", "/rest/v1/messages", {
    conversation_id: matchId,
    sender_id: a.id,
    content: "   ",
  });
  check("blank message rejected", !emptyMsg.ok, { status: emptyMsg.status, data: emptyMsg.data });

  console.log("\n5. Ending conversation");
  const end = await rpc(a.token, "end_conversation", { p_match_id: matchId });
  check("A ends conversation", end.ok, end.data);
  const ended = await rest(b.token, "GET", `/rest/v1/matches?select=*&id=eq.${matchId}`);
  check("match marked ended", ended.ok && ended.data[0]?.status === "ended" && !!ended.data[0]?.ended_at, ended.data);

  const sendAfterEnd = await rest(b.token, "POST", "/rest/v1/messages", {
    conversation_id: matchId,
    sender_id: b.id,
    content: "after end",
  });
  check("cannot send after conversation ended", !sendAfterEnd.ok, sendAfterEnd.data);

  console.log("\n6. Random matchmaking");
  // Need A/B to be able to send requests again? Just use random with circumventing recent-ended cooldown:
  // A and B just ended < 2 min ago, so pair C with a fresh user.
  const e = await newUser("Evan");
  await rpc(e.token, "set_presence", { p_nearby: false, p_random: true });
  const joinC = await rpc(c.token, "join_random_queue");
  check("C joins random queue (waits)", joinC.ok && joinC.data?.matched === false, joinC.data);
  const joinE = await rpc(e.token, "join_random_queue");
  check("E joins and is matched with C", joinE.ok && joinE.data?.matched === true && !!joinE.data?.match_id, joinE.data);
  const randomMatchId = joinE.data?.match_id;
  const cMatch = await rest(c.token, "GET", `/rest/v1/matches?select=*&id=eq.${randomMatchId}`);
  check("C sees random match", cMatch.ok && cMatch.data.length === 1 && cMatch.data[0].match_type === "random", cMatch.data);

  // C is in an active match so cannot queue again.
  const joinAgain = await rpc(c.token, "join_random_queue");
  check("cannot queue while in active conversation", !joinAgain.ok, joinAgain.data);

  console.log("\n6b. Chat extras (masking, seen, hearts, keep chatting, ratings)");
  const masked = await rest(c.token, "POST", "/rest/v1/messages", {
    conversation_id: randomMatchId, sender_id: c.id, content: "call me +91 98765 43210 or @cool.guy",
  }, "return=representation");
  const maskedRow = masked.data?.[0];
  check("contact details masked in chat", masked.ok && maskedRow?.content === "call me [hidden] or [hidden]", masked.data);
  const ownLike = await rpc(c.token, "toggle_message_like", { p_message_id: maskedRow?.id });
  check("sender cannot heart own message", ownLike.ok && ownLike.data === null, ownLike.data);
  const outsiderLike = await rpc(a.token, "toggle_message_like", { p_message_id: maskedRow?.id });
  check("outsider cannot heart message", outsiderLike.ok && outsiderLike.data === null, outsiderLike.data);
  const eLike = await rpc(e.token, "toggle_message_like", { p_message_id: maskedRow?.id });
  check("recipient hearts message", eLike.ok && eLike.data === true, eLike.data);
  await rpc(a.token, "mark_messages_read", { p_match_id: randomMatchId });
  let seen = await rest(c.token, "GET", `/rest/v1/messages?select=read_at&id=eq.${maskedRow?.id}`);
  check("outsider cannot mark read", seen.ok && seen.data[0]?.read_at === null, seen.data);
  await rpc(e.token, "mark_messages_read", { p_match_id: randomMatchId });
  seen = await rest(c.token, "GET", `/rest/v1/messages?select=read_at,liked&id=eq.${maskedRow?.id}`);
  check("recipient marks read; sender sees it", seen.ok && !!seen.data[0]?.read_at && seen.data[0]?.liked === true, seen.data);
  const direct = await rest(c.token, "PATCH", `/rest/v1/messages?id=eq.${maskedRow?.id}`, { liked: false }, "return=representation");
  check("direct message update blocked", !direct.ok || direct.data.length === 0, direct.data);
  const keepNoPass = await rpc(c.token, "request_keep_chatting", { p_match_id: randomMatchId });
  check("keep chatting needs a Weekly Pass", !keepNoPass.ok && /Weekly Pass perk/.test(JSON.stringify(keepNoPass.data)), keepNoPass.data);
  const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SERVICE) throw new Error("SUPABASE_SERVICE_ROLE_KEY is needed for the keep-chatting checks");
  const grantE = await rpc(SERVICE, "grant_weekly_pass", { p_user_id: e.id, p_days: 1, p_source: "admin" });
  check("service grants E a pass", grantE.ok, grantE.data);
  // C has no pass, but E's pass unlocks Keep chatting for both.
  const keepC = await rpc(c.token, "request_keep_chatting", { p_match_id: randomMatchId });
  check("one-sided keep is not kept", keepC.ok && keepC.data === false, keepC.data);
  const keepA = await rpc(a.token, "request_keep_chatting", { p_match_id: randomMatchId });
  check("outsider cannot keep chat", keepA.ok && keepA.data === null, keepA.data);
  const keepE = await rpc(e.token, "request_keep_chatting", { p_match_id: randomMatchId });
  check("both keep -> kept", keepE.ok && keepE.data === true, keepE.data);
  const outsiderRate = await rpc(a.token, "rate_chat", { p_match_id: randomMatchId, p_up: false });
  check("outsider cannot rate chat", !outsiderRate.ok, outsiderRate.data);
  const rateE = await rpc(e.token, "rate_chat", { p_match_id: randomMatchId, p_up: true });
  check("participant rates chat", rateE.ok, rateE.data);
  const ratings = await rest(e.token, "GET", "/rest/v1/chat_ratings?select=*");
  check("ratings are not readable by users", !ratings.ok || ratings.data.length === 0, ratings.data);

  await rpc(c.token, "end_conversation", { p_match_id: randomMatchId });

  console.log("\n7. Blocking + reporting");
  const block = await rpc(a.token, "block_user", { p_user_id: b.id });
  check("A blocks B", block.ok, block.data);
  const blocks = await rest(a.token, "GET", `/rest/v1/blocks?select=*&blocker_id=eq.${a.id}`);
  check("A sees own block row", blocks.ok && blocks.data.some((x) => x.blocked_id === b.id), blocks.data);
  const cBlocks = await rest(c.token, "GET", `/rest/v1/blocks?select=*&blocker_id=eq.${a.id}`);
  check("C cannot read A's blocks", cBlocks.ok && cBlocks.data.length === 0, cBlocks.data);

  const report = await rpc(a.token, "report_user", {
    p_reported_user_id: b.id,
    p_reason: "spam",
    p_details: "test report from e2e",
    p_match_id: matchId,
  });
  check("A reports B", report.ok, report.data);
  const badReport = await rpc(a.token, "report_user", {
    p_reported_user_id: b.id,
    p_reason: "x",
    p_details: "",
    p_match_id: matchId,
  });
  check("report with too-short reason rejected", !badReport.ok, badReport.data);

  // Blocked pair cannot discover each other or send requests.
  await rpc(a.token, "set_presence", { p_nearby: true });
  await rpc(b.token, "set_presence", { p_nearby: true });
  await rpc(a.token, "update_location", { p_lat: 52.52, p_lng: 13.405 });
  await rpc(b.token, "update_location", { p_lat: 52.53, p_lng: 13.405 });
  const nearbyBlocked = await rpc(a.token, "nearby_users", { p_lat: 52.52, p_lng: 13.405, p_radius_m: 5000 });
  check("blocked user hidden from discovery", !(nearbyBlocked.data || []).some((u) => u.user_id === b.id), nearbyBlocked.data);
  const reqBlocked = await rpc(b.token, "send_chat_request", { p_recipient_id: a.id });
  check("blocked user cannot send chat request", !reqBlocked.ok, reqBlocked.data);

  const unblock = await rpc(a.token, "unblock_user", { p_user_id: b.id });
  check("A unblocks B", unblock.ok, unblock.data);

  console.log("\n8. Weekly Pass");
  const p = await newUser("Priya");
  const q = await newUser("Quinn");
  const t = await newUser("Tara");
  const u1 = await newUser("Uma");
  const u2 = await newUser("Uri");
  const u3 = await newUser("Ula");
  const u4 = await newUser("Ugo");
  const u5 = await newUser("Uta");
  const u6 = await newUser("Uzi");
  const u7 = await newUser("Ursula");
  const u8 = await newUser("Umar");
  const u9 = await newUser("Usha");

  // Upgrade Priya from her anonymous session to an email + password account.
  const pEmail = `priya.${Date.now()}@example.com`;
  const pPassword = "pass1234";
  const upgradeRes = await fetch(`${URL}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${p.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: pEmail, password: pPassword }),
  });
  const upgradeData = await upgradeRes.json();
  check(
    "anonymous session upgraded to an email account in place",
    upgradeRes.ok && upgradeData.id === p.id && upgradeData.email === pEmail,
    upgradeData
  );
  const passwordRes = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: pEmail, password: pPassword }),
  });
  const passwordData = await passwordRes.json();
  check(
    "password sign-in returns the same account",
    passwordRes.ok &&
      passwordData.user?.id === p.id &&
      !!passwordData.access_token,
    passwordData
  );
  if (passwordData.access_token) p.token = passwordData.access_token;

  const everyone = [p, q, t, u1, u2, u3, u4, u5, u6, u7, u8, u9];
  for (const u of everyone) {
    await rpc(u.token, "set_presence", { p_nearby: true, p_random: false });
  }
  await rpc(p.token, "update_location", { p_lat: 52.52, p_lng: 13.405 });
  await rpc(q.token, "update_location", { p_lat: 52.52, p_lng: 13.405 });
  // Tara is ~80 km north of Berlin.
  await rpc(t.token, "update_location", { p_lat: 53.24, p_lng: 13.405 });
  for (const u of everyone) await rpc(u.token, "heartbeat");

  const passBefore = await rpc(p.token, "get_my_pass");
  check(
    "new account has no pass and cosmetics masked to defaults",
    passBefore.ok &&
      passBefore.data?.active === false &&
      passBefore.data?.cosmetics?.avatar_frame === "none" &&
      passBefore.data?.cosmetics?.pin_color === "classic" &&
      passBefore.data?.cosmetics?.sticker_pack === "classic",
    passBefore.data
  );
  check(
    "local dev pass activation flag is visible",
    passBefore.ok && passBefore.data?.dev_activation_available === true,
    passBefore.data
  );
  const anonActivate = await rpc(q.token, "activate_dev_pass");
  check(
    "anonymous user cannot activate a pass",
    !anonActivate.ok && /account first/i.test(JSON.stringify(anonActivate.data)),
    anonActivate.data
  );
  const activate = await rpc(p.token, "activate_dev_pass");
  check(
    "email account activates 7-day dev pass",
    activate.ok && activate.data?.active === true,
    activate.data
  );
  const passAfter = await rpc(p.token, "get_my_pass");
  const passDays = passAfter.data?.expires_at
    ? (new Date(passAfter.data.expires_at).getTime() - Date.now()) / 86400000
    : 0;
  check(
    "active pass returned with weekly plan for ~7 days",
    passAfter.ok &&
      passAfter.data?.active === true &&
      passAfter.data?.plan === "weekly" &&
      passDays > 6.9 &&
      passDays <= 7.01,
    passAfter.data
  );

  const ownPasses = await rest(p.token, "GET", "/rest/v1/passes?select=*");
  check(
    "account reads own pass rows",
    ownPasses.ok && Array.isArray(ownPasses.data) && ownPasses.data.length >= 1,
    ownPasses.data
  );
  const otherPasses = await rest(
    q.token,
    "GET",
    `/rest/v1/passes?select=*&user_id=eq.${p.id}`
  );
  check(
    "other users cannot read passes (RLS)",
    otherPasses.ok &&
      Array.isArray(otherPasses.data) &&
      otherPasses.data.length === 0,
    otherPasses.data
  );
  const directPassInsert = await rest(p.token, "POST", "/rest/v1/passes", {
    user_id: p.id,
    plan: "weekly",
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    source: "admin",
  });
  check(
    "clients cannot insert passes directly",
    !directPassInsert.ok,
    directPassInsert.data
  );
  const settingsRead = await rest(
    p.token,
    "GET",
    "/rest/v1/app_settings?select=*"
  );
  check(
    "app_settings hidden from clients",
    !settingsRead.ok ||
      !Array.isArray(settingsRead.data) ||
      settingsRead.data.length === 0,
    settingsRead.data
  );
  const grantAsClient = await rpc(p.token, "grant_weekly_pass", {
    p_user_id: p.id,
    p_days: 7,
    p_source: "admin",
  });
  check("clients cannot call grant_weekly_pass", !grantAsClient.ok, grantAsClient.data);

  const cosmeticsDenied = await rpc(q.token, "set_my_cosmetics", {
    p_avatar_frame: "crown",
    p_pin_color: "lilac",
    p_sticker_pack: "party",
  });
  check(
    "free user cannot set premium cosmetics",
    !cosmeticsDenied.ok,
    cosmeticsDenied.data
  );
  const cosmeticsSet = await rpc(p.token, "set_my_cosmetics", {
    p_avatar_frame: "crown",
    p_pin_color: "lilac",
    p_sticker_pack: "party",
  });
  check(
    "pass holder saves cosmetics",
    cosmeticsSet.ok &&
      cosmeticsSet.data?.avatar_frame === "crown" &&
      cosmeticsSet.data?.pin_color === "lilac" &&
      cosmeticsSet.data?.sticker_pack === "party",
    cosmeticsSet.data
  );
  const passCosmetics = await rpc(p.token, "get_my_pass");
  check(
    "pass status returns saved cosmetics",
    passCosmetics.ok &&
      passCosmetics.data?.cosmetics?.avatar_frame === "crown" &&
      passCosmetics.data?.cosmetics?.pin_color === "lilac" &&
      passCosmetics.data?.cosmetics?.sticker_pack === "party",
    passCosmetics.data
  );
  const ownCosmetics = await rest(
    p.token,
    "GET",
    `/rest/v1/user_cosmetics?select=*&user_id=eq.${p.id}`
  );
  check(
    "account reads own cosmetics row",
    ownCosmetics.ok && ownCosmetics.data?.[0]?.sticker_pack === "party",
    ownCosmetics.data
  );
  const otherCosmetics = await rest(
    q.token,
    "GET",
    `/rest/v1/user_cosmetics?select=*&user_id=eq.${p.id}`
  );
  check(
    "other users cannot read cosmetics (RLS)",
    otherCosmetics.ok &&
      Array.isArray(otherCosmetics.data) &&
      otherCosmetics.data.length === 0,
    otherCosmetics.data
  );
  const directCosmeticsInsert = await rest(
    p.token,
    "POST",
    "/rest/v1/user_cosmetics",
    {
      user_id: p.id,
      avatar_frame: "none",
      pin_color: "classic",
      sticker_pack: "classic",
    }
  );
  check(
    "clients cannot write cosmetics directly",
    !directCosmeticsInsert.ok,
    directCosmeticsInsert.data
  );

  for (const u of [p, q, t]) await rpc(u.token, "heartbeat");
  const pNearby = await rpc(p.token, "nearby_users", {
    p_lat: 52.52,
    p_lng: 13.405,
    p_radius_m: 100000,
  });
  check(
    "pass holder 100 km radius finds person ~80 km away",
    pNearby.ok && (pNearby.data || []).some((u) => u.user_id === t.id),
    pNearby.data
  );
  const qNearby = await rpc(q.token, "nearby_users", {
    p_lat: 52.52,
    p_lng: 13.405,
    p_radius_m: 100000,
  });
  check(
    "free user is capped at 50 km",
    qNearby.ok && !(qNearby.data || []).some((u) => u.user_id === t.id),
    qNearby.data
  );
  const seenP = (qNearby.data || []).find((u) => u.user_id === p.id);
  check(
    "nearby list exposes pass badge, frame and pin colour",
    !!seenP &&
      seenP.has_pass === true &&
      seenP.avatar_frame === "crown" &&
      seenP.pin_color === "lilac",
    seenP
  );

  // Region hop: only pass holders may search around another point.
  // T is ~80 km from P and Q; search right on top of T with a 5 km ring.
  const pHop = await rpc(p.token, "nearby_users", { p_lat: 53.24, p_lng: 13.405, p_radius_m: 5000 });
  check(
    "pass holder can Region hop to any point",
    pHop.ok && (pHop.data || []).some((u) => u.user_id === t.id),
    pHop.data
  );
  const qHop = await rpc(q.token, "nearby_users", { p_lat: 53.24, p_lng: 13.405, p_radius_m: 5000 });
  check(
    "free user cannot hop: searched around own location",
    qHop.ok &&
      !(qHop.data || []).some((u) => u.user_id === t.id) &&
      (qHop.data || []).some((u) => u.user_id === p.id),
    qHop.data
  );

  for (const u of [p, q, u1, u2, u3, u4, u5, u6]) {
    await rpc(u.token, "heartbeat");
  }
  const pToQ = await rpc(p.token, "send_chat_request", {
    p_recipient_id: q.id,
  });
  check(
    "pass holder sends Say Hi",
    pToQ.ok && typeof pToQ.data === "string",
    pToQ.data
  );
  const qIncoming = await rpc(q.token, "list_pending_chat_requests");
  const incomingFromP = (qIncoming.data || []).find((r) => r.id === pToQ.data);
  const passTtl = incomingFromP
    ? new Date(incomingFromP.expires_at).getTime() -
      new Date(incomingFromP.created_at).getTime()
    : 0;
  check(
    "pass request carries badge, frame, pin colour and 5 min expiry",
    !!incomingFromP &&
      incomingFromP.has_pass === true &&
      incomingFromP.avatar_frame === "crown" &&
      incomingFromP.pin_color === "lilac" &&
      passTtl >= 280000 &&
      passTtl <= 320000,
    { incomingFromP, passTtl }
  );

  const qToP = await rpc(q.token, "send_chat_request", {
    p_recipient_id: p.id,
  });
  check(
    "free user sends Say Hi",
    qToP.ok && typeof qToP.data === "string",
    qToP.data
  );
  const pIncoming = await rpc(p.token, "list_pending_chat_requests");
  const incomingFromQ = (pIncoming.data || []).find((r) => r.id === qToP.data);
  const freeTtl = incomingFromQ
    ? new Date(incomingFromQ.expires_at).getTime() -
      new Date(incomingFromQ.created_at).getTime()
    : 0;
  check(
    "free request expires in 1 min and has default look",
    !!incomingFromQ &&
      incomingFromQ.has_pass === false &&
      incomingFromQ.avatar_frame === "none" &&
      incomingFromQ.pin_color === "classic" &&
      freeTtl >= 45000 &&
      freeTtl <= 75000,
    { incomingFromQ, freeTtl }
  );

  const pToU = [];
  for (const u of [u1, u2, u3, u4, u5]) {
    const res = await rpc(p.token, "send_chat_request", {
      p_recipient_id: u.id,
    });
    pToU.push({ user: u, res });
  }
  check(
    "pass holder can hold 6 pending Say Hi requests",
    pToU.every((x) => x.res.ok),
    pToU.map((x) => x.res.data)
  );
  const pOver = await rpc(p.token, "send_chat_request", {
    p_recipient_id: u6.id,
  });
  check(
    "pass holder pending limit is 6",
    !pOver.ok && /too many pending/i.test(JSON.stringify(pOver.data)),
    pOver.data
  );

  const qToU2 = await rpc(q.token, "send_chat_request", {
    p_recipient_id: u2.id,
  });
  const qToU3 = await rpc(q.token, "send_chat_request", {
    p_recipient_id: u3.id,
  });
  check(
    "free user can hold 3 pending Say Hi requests",
    qToP.ok && qToU2.ok && qToU3.ok,
    [qToU2.data, qToU3.data]
  );
  const qOver = await rpc(q.token, "send_chat_request", {
    p_recipient_id: u4.id,
  });
  check(
    "free pending limit is 3",
    !qOver.ok && /too many pending/i.test(JSON.stringify(qOver.data)),
    qOver.data
  );

  const qMatchRes = await rpc(u2.token, "respond_chat_request", {
    p_request_id: qToU2.data,
    p_accept: true,
  });
  check(
    "free pair match accepted",
    qMatchRes.ok && typeof qMatchRes.data === "string",
    qMatchRes.data
  );
  await rpc(u2.token, "set_my_gender", { p_gender: "boy" });
  const qPartner1 = await rpc(q.token, "get_chat_partner", {
    p_match_id: qMatchRes.data,
  });
  const qPartner2 = await rpc(u2.token, "get_chat_partner", {
    p_match_id: qMatchRes.data,
  });
  check(
    "free conversation has no reply timer (30 min cap)",
    qPartner1.data?.[0]?.idle_timeout_seconds === 1800 &&
      qPartner2.data?.[0]?.idle_timeout_seconds === 1800 &&
      qPartner1.data?.[0]?.has_pass === false,
    [qPartner1.data, qPartner2.data]
  );
  check(
    "chat partner sees disclosed gender",
    qPartner1.data?.[0]?.gender === "boy" &&
      qPartner2.data?.[0]?.gender === null,
    [qPartner1.data?.[0]?.gender, qPartner2.data?.[0]?.gender]
  );

  const pMatchRes = await rpc(u1.token, "respond_chat_request", {
    p_request_id: pToU[0].res.data,
    p_accept: true,
  });
  check(
    "pass holder match accepted",
    pMatchRes.ok && typeof pMatchRes.data === "string",
    pMatchRes.data
  );
  const pPartner = await rpc(p.token, "get_chat_partner", {
    p_match_id: pMatchRes.data,
  });
  const u1Partner = await rpc(u1.token, "get_chat_partner", {
    p_match_id: pMatchRes.data,
  });
  check(
    "pass conversation has the same cap and partner shows pass look",
    pPartner.data?.[0]?.idle_timeout_seconds === 1800 &&
      u1Partner.data?.[0]?.idle_timeout_seconds === 1800 &&
      u1Partner.data?.[0]?.has_pass === true &&
      u1Partner.data?.[0]?.avatar_frame === "crown" &&
      u1Partner.data?.[0]?.pin_color === "lilac",
    [pPartner.data, u1Partner.data]
  );

  // Accepted matches clear the other pending requests, so only the
  // accepted request remains. The earlier requests still count toward
  // the 2-minute rate limit.
  for (const u of [p, t, u6, u7, u8, u9]) await rpc(u.token, "heartbeat");
  const pRateSends = [];
  for (const u of [t, u6, u7, u8]) {
    const res = await rpc(p.token, "send_chat_request", {
      p_recipient_id: u.id,
    });
    pRateSends.push(res);
  }
  check(
    "pass holder can send 10 Say Hi requests in 2 minutes",
    pRateSends.every((res) => res.ok),
    pRateSends.map((res) => res.data)
  );
  const pRateOver = await rpc(p.token, "send_chat_request", {
    p_recipient_id: u9.id,
  });
  check(
    "pass holder 2-minute Say Hi rate limit is 10",
    !pRateOver.ok && /too many requests/i.test(JSON.stringify(pRateOver.data)),
    pRateOver.data
  );

  for (const u of [q, u4, u5, u6]) await rpc(u.token, "heartbeat");
  const qRateSends = [];
  for (const u of [u4, u5]) {
    const res = await rpc(q.token, "send_chat_request", {
      p_recipient_id: u.id,
    });
    qRateSends.push(res);
  }
  check(
    "free user can send 5 Say Hi requests in 2 minutes",
    qRateSends.every((res) => res.ok),
    qRateSends.map((res) => res.data)
  );
  const qRateOver = await rpc(q.token, "send_chat_request", {
    p_recipient_id: u6.id,
  });
  check(
    "free user 2-minute Say Hi rate limit is 5",
    !qRateOver.ok && /too many requests/i.test(JSON.stringify(qRateOver.data)),
    qRateOver.data
  );

  const expire = await rpc(p.token, "expire_dev_pass");
  check(
    "dev expiry helper expires active pass",
    expire.ok && (expire.data?.expired ?? 0) >= 1,
    expire.data
  );
  const passExpired = await rpc(p.token, "get_my_pass");
  check(
    "expired pass is inactive and cosmetics fall back to defaults",
    passExpired.ok &&
      passExpired.data?.active === false &&
      passExpired.data?.cosmetics?.avatar_frame === "none" &&
      passExpired.data?.cosmetics?.pin_color === "classic" &&
      passExpired.data?.cosmetics?.sticker_pack === "classic",
    passExpired.data
  );
  for (const u of [p, q]) await rpc(u.token, "heartbeat");
  const qNearbyAfter = await rpc(q.token, "nearby_users", {
    p_lat: 52.52,
    p_lng: 13.405,
    p_radius_m: 5000,
  });
  const seenPAfter = (qNearbyAfter.data || []).find((u) => u.user_id === p.id);
  check(
    "expired pass removes badge/frame/colours from discovery",
    !!seenPAfter &&
      seenPAfter.has_pass === false &&
      seenPAfter.avatar_frame === "none" &&
      seenPAfter.pin_color === "classic",
    seenPAfter
  );
  const u1PartnerAfter = await rpc(u1.token, "get_chat_partner", {
    p_match_id: pMatchRes.data,
  });
  check(
    "expired pass drops the pass look in an active chat",
    u1PartnerAfter.data?.[0]?.idle_timeout_seconds === 1800 &&
      u1PartnerAfter.data?.[0]?.has_pass === false &&
      u1PartnerAfter.data?.[0]?.avatar_frame === "none",
    u1PartnerAfter.data
  );

  console.log("\n8b. Closing chats");
  // Nobody left over from earlier sections may take these matches.
  await rest(SERVICE, "DELETE", "/rest/v1/match_queue?user_id=not.is.null");
  const c1 = await newUser("Close1");
  const c2 = await newUser("Close2");
  const c3 = await newUser("Close3");
  await rest(SERVICE, "POST", "/rest/v1/match_queue", { user_id: c2.id });
  const closeJoin = await rpc(c3.token, "join_random_queue");
  const closeMatch = (await rest(c3.token, "GET", `/rest/v1/matches?id=eq.${closeJoin.data?.match_id}`)).data?.[0];
  const setMatchAge = (mins) =>
    rest(SERVICE, "PATCH", `/rest/v1/matches?id=eq.${closeMatch?.id}`, { created_at: new Date(Date.now() - mins * 60_000).toISOString() });
  const matchStatus = async () =>
    (await rest(c3.token, "GET", `/rest/v1/matches?select=status&id=eq.${closeMatch?.id}`)).data?.[0]?.status;
  await setMatchAge(5);
  await rpc(c2.token, "heartbeat");
  await rpc(c3.token, "heartbeat");
  check("5 quiet minutes keep the chat open", (await matchStatus()) === "active");
  await rest(SERVICE, "PATCH", `/rest/v1/sessions?user_id=eq.${c2.id}`, { last_seen_at: new Date(Date.now() - 100_000).toISOString() });
  await rpc(c3.token, "heartbeat");
  check("partner offline for 90 s closes the chat", (await matchStatus()) === "ended");
  await rpc(c2.token, "heartbeat");
  const again = await rpc(c1.token, "join_random_queue");
  check("lone waiter stays queued", again.data?.matched === false, again.data);
  const quiet = await rpc(c3.token, "join_random_queue");
  const quietId = quiet.data?.match_id;
  await rest(SERVICE, "PATCH", `/rest/v1/matches?id=eq.${quietId}`, { created_at: new Date(Date.now() - 31 * 60_000).toISOString() });
  await rpc(c3.token, "heartbeat");
  const quietRow = (await rest(c3.token, "GET", `/rest/v1/matches?select=status&id=eq.${quietId}`)).data?.[0];
  check("31 quiet minutes close the chat", quietRow?.status === "ended", quietRow);

  console.log("\n9. Admin dashboard");
  const adm = await newUser("Admin");
  const zed = await newUser("Zed");
  const addAdmin = await rest(SERVICE, "POST", "/rest/v1/admins", { user_id: adm.id });
  check("service can add an admin", addAdmin.ok, addAdmin.data);
  check("is_admin true for admin", (await rpc(adm.token, "is_admin")).data === true);
  check("is_admin false for others", (await rpc(zed.token, "is_admin")).data === false);
  for (const [fn, args] of [
    ["admin_overview", {}],
    ["admin_set_ban", { p_user_id: adm.id, p_banned: true }],
    ["admin_set_busy_mode", { p_on: true }],
  ]) {
    const r = await rpc(zed.token, fn, args);
    check(`non-admin refused: ${fn}`, !r.ok, r.data);
  }
  const admTables = await rest(zed.token, "GET", "/rest/v1/banned_users?select=*");
  check("ban list not readable by users", !admTables.ok || admTables.data.length === 0, admTables.data);
  const overview = await rpc(adm.token, "admin_overview");
  check("admin sees overview", overview.ok && typeof overview.data?.online === "number" && Array.isArray(overview.data?.reports), overview.data);
  const selfBan = await rpc(adm.token, "admin_set_ban", { p_user_id: adm.id, p_banned: true });
  check("admin cannot ban self", !selfBan.ok, selfBan.data);
  const ban = await rpc(adm.token, "admin_set_ban", { p_user_id: zed.id, p_banned: true });
  check("admin bans user", ban.ok, ban.data);
  const zedBack = await rpc(zed.token, "create_session", { p_nickname: zed.nick, p_age_confirmed: true });
  check("banned user cannot start a session", !zedBack.ok && /banned/.test(JSON.stringify(zedBack.data)), zedBack.data);
  const zedHb = await rpc(zed.token, "heartbeat");
  const zedNearby = await rpc(zed.token, "nearby_users", { p_lat: 52.52, p_lng: 13.405, p_radius_m: 5000 });
  check("banned user sees nobody", (zedNearby.data || []).length === 0, { zedHb: zedHb.data, zedNearby: zedNearby.data });
  const busyOn = await rpc(adm.token, "admin_set_busy_mode", { p_on: true });
  const busyRead = await rpc(adm.token, "admin_overview");
  check("admin turns busy mode on", busyOn.ok && busyRead.data?.busy_mode === true, busyRead.data?.busy_mode);
  await rpc(adm.token, "admin_set_busy_mode", { p_on: false });
  check("admin turns busy mode off", (await rpc(adm.token, "admin_overview")).data?.busy_mode === false);
  const unban = await rpc(adm.token, "admin_set_ban", { p_user_id: zed.id, p_banned: false });
  const zedAgain = await rpc(zed.token, "create_session", { p_nickname: zed.nick, p_age_confirmed: true });
  check("unbanned user can start a session again", unban.ok && zedAgain.ok, zedAgain.data);

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


