/**
 * SmsTransactionPopup
 *
 * An in-app bottom-sheet style popup that appears when a new SMS transaction
 * is detected. Shows amount, type, sender, and snippet of the message, with
 * three action buttons:
 *   • Add        – saves the entry directly with basic details
 *   • Add Details – navigates to AddExpenseScreen with prefilled fields
 *   • Ignore     – dismisses the popup without adding (the SMS remains visible
 *                  in the Messages Inbox screen)
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { addDoc, collection, doc, serverTimestamp } from "firebase/firestore";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    Animated,
    Pressable,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { router } from "expo-router";
import { useAuth } from "../AuthProvider";
import { db } from "../firebase";
import { IncomingTransaction } from "../utils/useSmsListener";
import { formatIndianCurrency } from "../utils/format";

const ADDED_KEY = "sms_popup_added_v1";

type Props = {
    transaction: IncomingTransaction | null;
    onDismiss: () => void;
};

export default function SmsTransactionPopup({ transaction, onDismiss }: Props) {
    const { user } = useAuth();
    const [saving, setSaving] = useState(false);
    const slideY = useRef(new Animated.Value(300)).current;
    const opacity = useRef(new Animated.Value(0)).current;

    // Animate in when transaction changes
    useEffect(() => {
        if (transaction) {
            Animated.parallel([
                Animated.timing(slideY, {
                    toValue: 0,
                    duration: 320,
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 1,
                    duration: 240,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.timing(slideY, {
                    toValue: 300,
                    duration: 220,
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 0,
                    duration: 180,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [transaction]);

    const dismiss = useCallback(() => {
        Animated.parallel([
            Animated.timing(slideY, { toValue: 300, duration: 220, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }),
        ]).start(() => onDismiss());
    }, [onDismiss]);

    async function markAdded(txn: IncomingTransaction) {
        try {
            const raw = await AsyncStorage.getItem(ADDED_KEY);
            const existing: Record<string, boolean> = raw ? JSON.parse(raw) : {};
            existing[txn.id] = true;
            await AsyncStorage.setItem(ADDED_KEY, JSON.stringify(existing));

            // Also mark as ignored in MessagesInboxScreen so it won't be suggested again
            const rawIgnored = await AsyncStorage.getItem("messages_ignored_v1");
            const ignoredMap: Record<string, boolean> = rawIgnored ? JSON.parse(rawIgnored) : {};
            ignoredMap[txn.id] = true;
            ignoredMap[String(txn.receivedAt.getTime())] = true;
            ignoredMap[`${txn.sender}_${txn.receivedAt.getTime()}`] = true;
            await AsyncStorage.setItem("messages_ignored_v1", JSON.stringify(ignoredMap));
        } catch {}
    }

    async function handleAdd() {
        if (!transaction || !user?.email) return;
        setSaving(true);
        try {
            const userKey = encodeURIComponent(user.email);
            const expensesRef = collection(doc(db, "users", userKey), "expenses");
            await addDoc(expensesRef, {
                date: transaction.receivedAt.toISOString(),
                amount: transaction.amount,
                type: transaction.type,
                description: `${transaction.sender}: ${transaction.body.slice(0, 160)}`,
                category: "Uncategorized",
                paymentMethod: null,
                tags: [],
                createdAt: serverTimestamp(),
                meta: { fromSmsListener: true, sender: transaction.sender },
            });
            await markAdded(transaction);
            dismiss();
        } catch (err: any) {
            console.warn("SmsTransactionPopup add error", err);
        } finally {
            setSaving(false);
        }
    }

    async function handleAddDetails() {
        if (!transaction) return;
        const currentTxn = transaction;
        const prefill = {
            amount: currentTxn.amount,
            type: currentTxn.type,
            date: currentTxn.receivedAt.toISOString(),
            description: `${currentTxn.sender}: ${currentTxn.body.slice(0, 180)}`,
            source: "sms_listener",
            messageId: currentTxn.id,
        };
        await markAdded(currentTxn);
        dismiss();
        // slight delay so the popup animates out before navigation
        setTimeout(() => {
            router.push(`/AddExpenseScreen?prefill=${encodeURIComponent(JSON.stringify(prefill))}`);
        }, 250);
    }

    function handleIgnore() {
        dismiss();
    }

    if (!transaction) return null;

    const isCredit = transaction.type === "credit";
    const typeColor = isCredit ? "#10b981" : "#ef4444";
    const typeLabel = isCredit ? "🟢 Credit (Income)" : "🔴 Debit (Expense)";

    return (
        <Animated.View style={[styles.overlay, { opacity }]} pointerEvents="box-none">
            {/* Tap outside to ignore */}
            <Pressable style={StyleSheet.absoluteFill} onPress={handleIgnore} />

            <Animated.View style={[styles.sheet, { transform: [{ translateY: slideY }] }]}>
                {/* Handle bar */}
                <View style={styles.handle} />

                {/* Header */}
                <View style={styles.headerRow}>
                    <Text style={styles.headerIcon}>📩</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.headerTitle}>Transaction Detected</Text>
                        <Text style={styles.headerSender} numberOfLines={1}>{transaction.sender}</Text>
                    </View>
                    <View style={[styles.typeBadge, { backgroundColor: typeColor + "22" }]}>
                        <Text style={[styles.typeBadgeText, { color: typeColor }]}>{typeLabel}</Text>
                    </View>
                </View>

                {/* Amount */}
                <View style={styles.amountRow}>
                    <Text style={[styles.amountSymbol, { color: typeColor }]}>
                        {isCredit ? "+" : "-"}₹
                    </Text>
                    <Text style={[styles.amountValue, { color: typeColor }]}>
                        {formatIndianCurrency(transaction.amount, 2)}
                    </Text>
                </View>

                {/* Message snippet */}
                <Text style={styles.bodySnippet} numberOfLines={3}>
                    {transaction.body}
                </Text>

                {/* Action buttons */}
                <View style={styles.actions}>
                    <TouchableOpacity
                        style={[styles.btn, styles.btnAdd, saving && { opacity: 0.6 }]}
                        onPress={handleAdd}
                        disabled={saving}
                    >
                        <Text style={styles.btnAddText}>{saving ? "Adding..." : "✅ Add"}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.btn, styles.btnDetails]}
                        onPress={handleAddDetails}
                        disabled={saving}
                    >
                        <Text style={styles.btnDetailsText}>✏️ Add Details</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.btn, styles.btnIgnore]}
                        onPress={handleIgnore}
                        disabled={saving}
                    >
                        <Text style={styles.btnIgnoreText}>✖ Ignore</Text>
                    </TouchableOpacity>
                </View>

                <Text style={styles.note}>
                    "Ignore" only skips adding — you can still view this in the Messages screen.
                </Text>
            </Animated.View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    overlay: {
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        top: 0,
        justifyContent: "flex-end",
        backgroundColor: "rgba(0,0,0,0.45)",
        zIndex: 9999,
        elevation: 20,
    },
    sheet: {
        backgroundColor: "#fff",
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 36,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.14,
        shadowRadius: 16,
        elevation: 20,
    },
    handle: {
        width: 42,
        height: 4,
        borderRadius: 99,
        backgroundColor: "#d1d5db",
        alignSelf: "center",
        marginBottom: 16,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 14,
        gap: 10,
    },
    headerIcon: { fontSize: 28, marginRight: 6 },
    headerTitle: { fontSize: 15, fontWeight: "900", color: "#111827" },
    headerSender: { fontSize: 12, color: "#6b7280", marginTop: 2 },
    typeBadge: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
    },
    typeBadgeText: { fontSize: 11, fontWeight: "800" },

    amountRow: {
        flexDirection: "row",
        alignItems: "flex-end",
        marginBottom: 12,
    },
    amountSymbol: { fontSize: 24, fontWeight: "900", marginBottom: 2 },
    amountValue: { fontSize: 38, fontWeight: "900", letterSpacing: -1 },

    bodySnippet: {
        fontSize: 12,
        color: "#374151",
        backgroundColor: "#f3f4f6",
        borderRadius: 8,
        padding: 10,
        lineHeight: 18,
        marginBottom: 20,
    },

    actions: {
        flexDirection: "row",
        gap: 10,
        marginBottom: 12,
    },
    btn: {
        flex: 1,
        paddingVertical: 13,
        borderRadius: 12,
        alignItems: "center",
    },
    btnAdd: { backgroundColor: "#10b981" },
    btnAddText: { color: "#fff", fontWeight: "800", fontSize: 13 },
    btnDetails: { backgroundColor: "#2563eb" },
    btnDetailsText: { color: "#fff", fontWeight: "800", fontSize: 13 },
    btnIgnore: { backgroundColor: "#f3f4f6" },
    btnIgnoreText: { color: "#6b7280", fontWeight: "800", fontSize: 13 },

    note: {
        fontSize: 11,
        color: "#9ca3af",
        textAlign: "center",
        lineHeight: 16,
    },
});
