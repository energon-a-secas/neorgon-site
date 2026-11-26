import { internalMutation, mutation } from "./_generated/server";
import { v } from "convex/values";

/**
 * Database half of admin auth.
 *
 * Password hashing needs the Node runtime ("use node"), which mutations
 * cannot declare — so auth.ts is an action and every database touch it needs
 * lives here as an internal function.
 */

const LOCKOUT_TIERS = [
  { threshold: 3, duration: 30_000 },
  { threshold: 5, duration: 120_000 },
  { threshold: 8, duration: 600_000 },
  { threshold: 10, duration: 1_800_000 },
];

function lockoutDuration(attempts: number): number {
  let duration = 0;
  for (const tier of LOCKOUT_TIERS) {
    if (attempts >= tier.threshold) duration = tier.duration;
  }
  return duration;
}

export const lookup = internalMutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    const budget = await ctx.db.query("loginBudget").unique();
    const count = budget?.minute === minute ? budget.count : 0;
    if (count >= 30) return { locked: true as const, remaining: 60 - Math.floor(now / 1000) % 60 };
    if (budget) await ctx.db.patch(budget._id, { minute, count: count + 1 });
    else await ctx.db.insert("loginBudget", { minute, count: 1 });
    const record = await ctx.db
      .query("loginAttempts")
      .withIndex("by_identifier", (q) => q.eq("identifier", username))
      .first();

    if (record && record.lockedUntil > now) {
      return { locked: true as const, remaining: Math.ceil((record.lockedUntil - now) / 1000) };
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", username))
      .first();

    return {
      locked: false as const,
      passwordHash: user?.passwordHash ?? null,
      username: user?.username ?? null,
    };
  },
});

export const recordFailure = internalMutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const now = Date.now();
    const record = await ctx.db
      .query("loginAttempts")
      .withIndex("by_identifier", (q) => q.eq("identifier", username))
      .first();

    const attempts = (record ? record.attempts : 0) + 1;
    const lockedUntil = now + lockoutDuration(attempts);

    if (record) {
      await ctx.db.patch(record._id, { attempts, lastAttempt: now, lockedUntil });
    } else {
      await ctx.db.insert("loginAttempts", { identifier: username, attempts, lastAttempt: now, lockedUntil });
    }
  },
});

export const clearFailures = internalMutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const record = await ctx.db
      .query("loginAttempts")
      .withIndex("by_identifier", (q) => q.eq("identifier", username))
      .first();
    if (record) await ctx.db.patch(record._id, { attempts: 0, lockedUntil: 0 });
  },
});

export const upsertUser = internalMutation({
  args: { username: v.string(), passwordHash: v.string() },
  handler: async (ctx, { username, passwordHash }) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", username))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { passwordHash });
      return { created: false };
    }
    await ctx.db.insert("users", { username, passwordHash });
    return { created: true };
  },
});

/**
 * Session rows for the `interference` gate.
 *
 * A login mints one of these; `interference:set` is the only thing that reads
 * them. They are deliberately short-lived and never leave the terminal's
 * closure, so a token has the same lifetime the old client-only `authedUser`
 * flag had, and none of its authority.
 */

export const createSession = internalMutation({
  args: { username: v.string(), token: v.string(), expiresAt: v.number() },
  handler: async (ctx, { username, token, expiresAt }) => {
    await ctx.db.insert("sessions", { token, username, expiresAt });
  },
});

/** Public on purpose: holding the token is the right to end the session. */
export const revokeSession = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const row = await ctx.db
      .query("sessions")
      .withIndex("by_token", (q) => q.eq("token", token))
      .first();
    if (row) await ctx.db.delete(row._id);
    return { ok: true as const };
  },
});

export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const sessions = await ctx.db.query("sessions").withIndex("by_expiry", q => q.lte("expiresAt", now)).take(200);
    const attempts = await ctx.db.query("loginAttempts").withIndex("by_last_attempt", q => q.lt("lastAttempt", now - 86400000)).take(200);
    for (const row of [...sessions, ...attempts]) await ctx.db.delete(row._id);
  },
});
