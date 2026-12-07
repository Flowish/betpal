import { Buffer } from "buffer";

// Solana libs expect Node's Buffer; must load before any Solana import.
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;
