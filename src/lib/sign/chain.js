import { canonicalJson, sha256Hex } from "./tokens.js";

/** Hash of one audit event, chained to the previous one. Shared by every store so the chain can be re-checked anywhere. */
export function eventHash(prevHash, { agreement_id, seq, event_type, actor_type, actor_label, detail, created_at }) {
  return sha256Hex(prevHash + canonicalJson({ agreement_id, seq, event_type, actor_type, actor_label, detail, created_at: new Date(created_at).toISOString() }));
}

/** Returns { ok, brokenAt } for a list of events sorted by seq. */
export function verifyEventChain(events) {
  let prev = "";
  for (const e of events) {
    if (e.prev_hash !== prev || e.hash !== eventHash(prev, e)) return { ok: false, brokenAt: e.seq };
    prev = e.hash;
  }
  return { ok: true };
}
