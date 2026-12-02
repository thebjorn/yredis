/**
 * Small utility helpers for timestamps, unique lock tokens, identifiers,
 * and byte conversion.
 */

import { randomBytes, randomUUID } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { threadId } from 'node:worker_threads'

let last_ts = 0n

/**
 * Derive a stable 48-bit node identifier from the first non-internal MAC
 * address, falling back to random bytes (matching Python's `uuid.getnode()`).
 */
function get_node_id(): string {
    const interfaces = networkInterfaces()
    for (const entries of Object.values(interfaces)) {
        if (!entries) continue
        for (const entry of entries) {
            if (!entry.internal && entry.mac && entry.mac !== '00:00:00:00:00:00') {
                return BigInt('0x' + entry.mac.replace(/:/g, '')).toString()
            }
        }
    }
    return BigInt('0x' + randomBytes(6).toString('hex')).toString()
}

const NODE_ID = get_node_id()

/**
 * Return Unix timestamp (in seconds) `n` seconds from now.
 */
export function later(n = 0): number {
    return Date.now() / 1000 + n
}

/**
 * Return the current Unix timestamp in seconds.
 */
export function now(): number {
    return later(0)
}

/**
 * Return a unique identifier suitable for distributed lock tokens.
 *
 * When `fast` is `true` (default), combines node id, process/thread id,
 * and a monotonic nanosecond counter. When `false`, returns a 32-char
 * hex UUIDv4.
 */
export function unique_id(fast = true): string {
    if (!fast) {
        return randomUUID().replace(/-/g, '')
    }
    const ts = process.hrtime.bigint() + last_ts
    last_ts += 1n
    return `${NODE_ID}:${process.pid}:${threadId}:${ts}`
}

/**
 * Return `true` if `s` is a valid lower-case identifier (matching Python's
 * `s.isidentifier() and s.islower()`).
 */
export function is_valid_identifier(s: string): boolean {
    return /^[a-z_][a-z0-9_]*$/.test(s) && /[a-z]/.test(s)
}

/**
 * Convert an input value to a UTF-8 `Buffer`.
 *
 * - `Buffer` values are returned as-is.
 * - `Uint8Array` values are wrapped as a `Buffer`.
 * - Strings are UTF-8 encoded.
 * - All other values are converted via `String(val)` and UTF-8 encoded.
 */
export function convert_to_bytes(val: unknown): Buffer {
    if (Buffer.isBuffer(val)) {
        return val
    }
    if (val instanceof Uint8Array) {
        return Buffer.from(val.buffer, val.byteOffset, val.byteLength)
    }
    if (typeof val === 'string') {
        return Buffer.from(val, 'utf-8')
    }
    return Buffer.from(String(val), 'utf-8')
}

/**
 * Pause execution asynchronously for `seconds` seconds.
 */
export function sleep(seconds: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, seconds * 1000)
    })
}
