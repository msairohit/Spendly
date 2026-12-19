/**
 * Lightweight in-memory handoff store for passing AddExpenseScreen prefill
 * objects (including raw SMS bodies with %, &, #, +, etc.) without putting
 * JSON in Expo Router URL query parameters.
 */

const store = new Map<string, any>();
let counter = 0;

export function setPendingPrefill(prefill: any): string {
    const id = `pf_${Date.now()}_${++counter}`;
    // Keep the map bounded in case users abandon many drafts
    if (store.size >= 25) {
        const oldestKey = store.keys().next().value;
        if (oldestKey) store.delete(oldestKey);
    }
    store.set(id, prefill);
    return id;
}

export function getPendingPrefill(id: string): any | null {
    return store.get(id) ?? null;
}

export function removePendingPrefill(id: string): void {
    store.delete(id);
}
