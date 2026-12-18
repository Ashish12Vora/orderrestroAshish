import { config } from "zod";

// Runs before the application initializes. Zod's optional JIT uses new Function
// (including a capability probe), which violates strict script CSP even when
// the exception is caught. Its interpreter keeps the same validation semantics.
config({ jitless: true });
