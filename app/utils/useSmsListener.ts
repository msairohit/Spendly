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
import { extractDateTimeFromMessage } from "./dateParser";
import { classifySmS, extractMerchantName, guessTransactionMeta } from "./smsClassifier";
import { identifyTransactionType } from "./transactionType";

export type IncomingTransaction = {
    /** Unique id: sender + receivedAt ms */
    id: string;
    sender: string;
    body: string;
    amount: number;
    type: "debit" | "credit";
    receivedAt: Date;
    date: Date;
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

        // Merge background ignored IDs from native SharedPreferences into AsyncStorage
        async function syncBackgroundIgnoredIds() {
            try {
                if (typeof SmsListener.getBackgroundIgnoredIds !== "function") return;
                const rawBg = await SmsListener.getBackgroundIgnoredIds();
                const bgMap: Record<string, boolean> = JSON.parse(rawBg || "{}");
                const bgKeys = Object.keys(bgMap);
                if (bgKeys.length === 0) return;

                const rawIgnored = await AsyncStorage.getItem("messages_ignored_v1");
                const ignoredMap: Record<string, boolean> = rawIgnored ? JSON.parse(rawIgnored) : {};
                let changed = false;
                for (const key of bgKeys) {
                    if (bgMap[key] && !ignoredMap[key]) {
                        ignoredMap[key] = true;
                        changed = true;
                    }
                }
                if (changed) {
                    await AsyncStorage.setItem("messages_ignored_v1", JSON.stringify(ignoredMap));
                }
            } catch (err) {
                console.warn("[Spendly] Failed to sync background ignored IDs:", err);
            }
        }

        // Sync pending transactions saved by background notification action
        async function syncPendingAdds() {
            const email = userEmailRef.current;
            if (!email) return;

            try {
                await syncBackgroundIgnoredIds();

                if (typeof SmsListener.getPendingAdds !== "function") return;
                const rawJson = await SmsListener.getPendingAdds();
                const pendingList: PendingAdd[] = JSON.parse(rawJson || "[]");
                if (!Array.isArray(pendingList) || pendingList.length === 0) return;

                const userKey = encodeURIComponent(email);
                const expensesRef = collection(doc(db, "users", userKey), "expenses");

                // Read existing ignored map
                const rawIgnored = await AsyncStorage.getItem("messages_ignored_v1");
                const ignoredMap: Record<string, boolean> = rawIgnored ? JSON.parse(rawIgnored) : {};

                const failedItems: PendingAdd[] = [];
                let syncedCount = 0;

                for (const item of pendingList) {
                    try {
                        const fallbackDate = extractDateTimeFromMessage(item.body, new Date());
                        const itemDate = item.date ? item.date : fallbackDate.toISOString();
                        const meta = guessTransactionMeta(item.body);
                        const merchant = extractMerchantName(item.body, item.sender);

                        await addDoc(expensesRef, {
                            date: itemDate,
                            amount: item.amount,
                            type: item.type,
                            description: merchant,
                            category: meta.category,
                            paymentMethod: meta.paymentMethod,
                            tags: meta.tags,
                            createdAt: serverTimestamp(),
                            meta: {
                                fromBackgroundNotification: true,
                                sender: item.sender,
                                rawSmsBody: item.body,
                                smsTimestamp: itemDate,
                            },
                        });

                        // Mark as ignored so it doesn't show in Messages screen
                        if (item.msgId) {
                            ignoredMap[item.msgId] = true;
                        }
                        syncedCount++;
                    } catch (itemErr) {
                        console.warn("[Spendly] Failed to sync individual background item:", itemErr);
                        failedItems.push(item);
                    }
                }

                await AsyncStorage.setItem("messages_ignored_v1", JSON.stringify(ignoredMap));

                if (failedItems.length === 0) {
                    await SmsListener.clearPendingAdds();
                } else if (typeof SmsListener.setPendingAdds === "function") {
                    await SmsListener.setPendingAdds(JSON.stringify(failedItems));
                }

                if (syncedCount > 0) {
                    console.log(`[Spendly] Successfully synced ${syncedCount} background transaction(s).`);
                }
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

                        // Use the robust classifier — rejects OTPs, promos, reminders, etc.
                        const classification = classifySmS(event.body);
                        if (!classification.isTransaction || classification.amount <= 0) {
                            console.log(
                                `[Spendly] SMS rejected by classifier: ${classification.rejectionReason}`,
                                event.sender
                            );
                            return;
                        }

                        const receivedDate = new Date(event.receivedAt || Date.now());
                        const parsedDate = extractDateTimeFromMessage(event.body, receivedDate);

                        const txn: IncomingTransaction = {
                            id: `${event.sender}_${event.receivedAt}`,
                            sender: event.sender,
                            body: event.body,
                            amount: classification.amount,
                            type: identifyTransactionType(event.body),
                            receivedAt: receivedDate,
                            date: parsedDate,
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
