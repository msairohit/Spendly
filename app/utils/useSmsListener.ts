/**
 * useSmsListener
 *
 * Subscribes to the native SmsListenerModule event that fires whenever
 * a new financial SMS arrives on Android.
 * - Handles permissions (RECEIVE_SMS and POST_NOTIFICATIONS)
 * - Emits parsed transaction objects when app is in the foreground
 * - Syncs background quick-adds (saved while the app was closed) to Firestore
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { addDoc, collection, doc, serverTimestamp } from "firebase/firestore";
import { useEffect, useRef } from "react";
import { NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from "react-native";
import { db } from "../firebase";
import { identifyTransactionType } from "./transactionType";

export type IncomingTransaction = {
    /** Unique id: sender + receivedAt ms */
    id: string;
    sender: string;
    body: string;
    amount: number;
    type: "debit" | "credit";
    receivedAt: Date;
};

type RawEvent = {
    body: string;
    sender: string;
    receivedAt: number;
};

type PendingAdd = {
    amount: number;
    type: "debit" | "credit";
    sender: string;
    body: string;
    date: string;
    msgId: string;
};

function parseAmount(txt: string): number {
    const m =
        txt.match(/(?:₹|Rs\.?|INR\s?)\s?([\d,]+(?:\.\d+)?)/i) ||
        txt.match(/([0-9]{1,3}(?:,[0-9]{3})*(?:\.\d+)?)(?!\S)/);
    if (!m) return 0;
    return parseFloat((m[1] || m[0]).replace(/,/g, "")) || 0;
}

export function useSmsListener(
    onTransaction: (txn: IncomingTransaction) => void,
    userEmail?: string | null
) {
    const onTransactionRef = useRef(onTransaction);
    onTransactionRef.current = onTransaction;
    const userEmailRef = useRef(userEmail);
    userEmailRef.current = userEmail;

    useEffect(() => {
        if (Platform.OS !== "android") return;

        const { SmsListener } = NativeModules;
        if (!SmsListener) {
            console.warn("SmsListener native module not found – rebuild required.");
            return;
        }

        let isMounted = true;
        let smsSub: { remove: () => void } | null = null;
        let syncSub: { remove: () => void } | null = null;

        // Sync pending transactions saved by background notification action
        async function syncPendingAdds() {
            const email = userEmailRef.current;
            if (!email) return;

            try {
                if (typeof SmsListener.getPendingAdds !== "function") return;
                const rawJson = await SmsListener.getPendingAdds();
                const pendingList: PendingAdd[] = JSON.parse(rawJson || "[]");
                if (!Array.isArray(pendingList) || pendingList.length === 0) return;

                const userKey = encodeURIComponent(email);
                const expensesRef = collection(doc(db, "users", userKey), "expenses");

                // Read existing ignored map
                const rawIgnored = await AsyncStorage.getItem("messages_ignored_v1");
                const ignoredMap: Record<string, boolean> = rawIgnored ? JSON.parse(rawIgnored) : {};

                for (const item of pendingList) {
                    await addDoc(expensesRef, {
                        date: item.date || new Date().toISOString(),
                        amount: item.amount,
                        type: item.type,
                        description: `${item.sender}: ${item.body.slice(0, 160)}`,
                        category: "Uncategorized",
                        paymentMethod: null,
                        tags: [],
                        createdAt: serverTimestamp(),
                        meta: { fromBackgroundNotification: true, sender: item.sender },
                    });

                    // Mark as ignored so it doesn't show in Messages screen
                    if (item.msgId) {
                        ignoredMap[item.msgId] = true;
                    }
                }

                await AsyncStorage.setItem("messages_ignored_v1", JSON.stringify(ignoredMap));
                await SmsListener.clearPendingAdds();
                console.log(`[Spendly] Successfully synced ${pendingList.length} background transaction(s).`);
            } catch (err) {
                console.warn("[Spendly] Failed to sync background adds:", err);
            }
        }

        async function init() {
            try {
                // 1. Request SMS permission
                const hasSms = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS);
                if (!hasSms) {
                    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECEIVE_SMS, {
                        title: "Receive SMS Permission",
                        message: "Spendly needs SMS permission to detect incoming expense and credit messages.",
                        buttonPositive: "Allow",
                        buttonNegative: "Deny",
                    });
                }

                // 2. Request Notification permission on Android 13+ (API 33+)
                if (Number(Platform.Version) >= 33) {
                    const hasNotif = await PermissionsAndroid.check("android.permission.POST_NOTIFICATIONS" as any);
                    if (!hasNotif) {
                        await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS" as any, {
                            title: "Notification Permission",
                            message: "Spendly needs notification permission to alert you when a transaction occurs in the background.",
                            buttonPositive: "Allow",
                            buttonNegative: "Deny",
                        });
                    }
                }

                if (!isMounted) return;

                // 3. Sync any pending transactions saved while app was closed
                syncPendingAdds();

                // 4. Setup event emitter for live foreground notifications
                const emitter = new NativeEventEmitter(SmsListener);

                smsSub = emitter.addListener("onSmsReceived", (event: RawEvent) => {
                    try {
                        if (!event || !event.body) return;
                        const amount = parseAmount(event.body);
                        if (!amount) return;

                        const txn: IncomingTransaction = {
                            id: `${event.sender}_${event.receivedAt}`,
                            sender: event.sender,
                            body: event.body,
                            amount,
                            type: identifyTransactionType(event.body),
                            receivedAt: new Date(event.receivedAt || Date.now()),
                        };
                        onTransactionRef.current(txn);
                    } catch (err) {
                        console.warn("SmsListener event handling error", err);
                    }
                });

                syncSub = emitter.addListener("onPendingSyncNeeded", () => {
                    syncPendingAdds();
                });
            } catch (err) {
                console.warn("SMS listener initialization error", err);
            }
        }

        init();

        return () => {
            isMounted = false;
            smsSub?.remove();
            syncSub?.remove();
        };
    }, [userEmail]);
}
