import { createWorkflow } from "./workflow.js";
import { SupabaseStore } from "./store-supabase.js";
import { MemoryStore } from "./store-memory.js";
import { sendWithSmtp } from "../transactionalEmail.js";
import { getAppUrl } from "../transactionalEmail.js";

let cached;
const globalMemory = globalThis.__milinkSignMemory || (globalThis.__milinkSignMemory = {});

/** One workflow per server instance. Local development can run on the in-memory store; production never can. */
export function getSignWorkflow() {
  if (cached) return cached;
  const useMemory = process.env.SIGN_STORE === "memory" && process.env.NODE_ENV !== "production";
  const store = useMemory ? (globalMemory.store ||= new MemoryStore()) : SupabaseStore.fromEnv();
  // In local memory mode nothing is emailed: messages go to an outbox the dev tools can read.
  const outbox = (globalMemory.outbox ||= []);
  const mailer = useMemory ? { send: async (message) => { outbox.push({ ...message, attachments: (message.attachments || []).map((a) => a.filename) }); } } : { send: (message) => sendWithSmtp(message) };
  cached = createWorkflow({ store, mailer, appUrl: getAppUrl() });
  cached.store = store;
  cached.isMemory = useMemory;
  cached.outbox = useMemory ? globalMemory.outbox : null;
  return cached;
}
