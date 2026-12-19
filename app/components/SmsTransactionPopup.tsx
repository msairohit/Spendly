import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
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
import { useAuth } from "../AuthProvider";
import { db } from "../firebase";
import { useTheme } from "../theme";
import { extractDateTimeFromMessage } from "../utils/dateParser";
import { formatIndianCurrency } from "../utils/format";
import { setPendingPrefill } from "../utils/prefillStore";
import { extractMerchantName, guessTransactionMeta } from "../utils/smsClassifier";
import { IncomingTransaction } from "../utils/useSmsListener";

const ADDED_KEY = "sms_popup_added_v1";

type Props = {
    transaction: IncomingTransaction | null;
    onDismiss: () => void;
};

export default function SmsTransactionPopup({ transaction, onDismiss }: Props) {
    const { user } = useAuth();
    const { theme } = useTheme();
    const [saving, setSaving] = useState(false);
    const slideY = useRef(new Animated.Value(300)).current;
    const opacity = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        if (transaction) {
            Animated.parallel([
                Animated.timing(slideY, {
                    toValue: 0,
                    duration: 280,
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 1,
                    duration: 220,
                    useNativeDriver: true,
                }),
            ]).start();
        } else {
            Animated.parallel([
                Animated.timing(slideY, {
                    toValue: 300,
                    duration: 200,
                    useNativeDriver: true,
                }),
                Animated.timing(opacity, {
                    toValue: 0,
                    duration: 160,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [transaction]);

    const dismiss = useCallback(() => {
        Animated.parallel([
            Animated.timing(slideY, { toValue: 300, duration: 200, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
        ]).start(() => onDismiss());
    }, [onDismiss]);

    async function markAdded(txn: IncomingTransaction) {
        try {
            const raw = await AsyncStorage.getItem(ADDED_KEY);
            const existing: Record<string, boolean> = raw ? JSON.parse(raw) : {};
            existing[txn.id] = true;
            await AsyncStorage.setItem(ADDED_KEY, JSON.stringify(existing));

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
            const targetDate = transaction.date || extractDateTimeFromMessage(transaction.body, transaction.receivedAt);
            const meta = guessTransactionMeta(transaction.body);
            const merchant = extractMerchantName(transaction.body, transaction.sender);
            await addDoc(expensesRef, {
                date: targetDate.toISOString(),
                amount: transaction.amount,
                type: transaction.type,
                description: merchant,
                category: meta.category,
                paymentMethod: meta.paymentMethod,
                tags: meta.tags,
                createdAt: serverTimestamp(),
                meta: {
                    fromSmsListener: true,
                    sender: transaction.sender,
                    rawSmsBody: transaction.body,
                    smsTimestamp: transaction.receivedAt.toISOString(),
                },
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
        const targetDate = currentTxn.date || extractDateTimeFromMessage(currentTxn.body, currentTxn.receivedAt);
        const meta = guessTransactionMeta(currentTxn.body);
        const merchant = extractMerchantName(currentTxn.body, currentTxn.sender);
        const prefill = {
            amount: currentTxn.amount,
            type: currentTxn.type,
            date: targetDate.toISOString(),
            description: merchant,
            category: meta.category,
            paymentMethod: meta.paymentMethod,
            tags: meta.tags,
            source: "sms_listener",
            messageId: currentTxn.id,
            meta: {
                fromSmsListener: true,
                sender: currentTxn.sender,
                rawSmsBody: currentTxn.body,
                smsTimestamp: currentTxn.receivedAt.toISOString(),
            },
        };
        const prefillId = setPendingPrefill(prefill);
        await markAdded(currentTxn);
        dismiss();
        setTimeout(() => {
            router.push(`/AddExpenseScreen?prefillId=${prefillId}` as any);
        }, 250);
    }

    async function handleIgnore() {
        if (transaction) {
            await markAdded(transaction);
        }
        dismiss();
    }

    if (!transaction) return null;

    const isCredit = transaction.type === "credit";
    const typeColor = isCredit ? theme.colors.emerald : theme.colors.rose;
    const typeLabel = isCredit ? "🟢 Credit (Income)" : "🔴 Debit (Expense)";

    return (
        <Animated.View style={[styles.overlay, { opacity }]} pointerEvents="box-none">
            <Pressable style={StyleSheet.absoluteFill} onPress={handleIgnore} />

            <Animated.View
                style={[
                    styles.sheet,
                    {
                        backgroundColor: theme.colors.card,
                        borderColor: theme.colors.cardBorder,
                        transform: [{ translateY: slideY }],
                    },
                ]}
            >
                <View style={styles.handle} />

                <View style={styles.headerRow}>
                    <View style={[styles.iconWrap, { backgroundColor: theme.colors.primaryGlow }]}>
                        <Text style={{ fontSize: 20 }}>📩</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.headerTitle, { color: theme.colors.text }]}>Transaction Detected</Text>
                        <Text style={[styles.headerSender, { color: theme.colors.muted }]} numberOfLines={1}>
                            {transaction.sender} • {(transaction.date || transaction.receivedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </Text>
                    </View>
                    <View style={[styles.typeBadge, { backgroundColor: typeColor + "18" }]}>
                        <Text style={[styles.typeBadgeText, { color: typeColor }]}>{typeLabel}</Text>
                    </View>
                </View>

                {/* Amount */}
                <View style={styles.amountRow}>
                    <Text style={[styles.amountValue, { color: typeColor }]}>
                        {isCredit ? "+" : "-"}₹{formatIndianCurrency(transaction.amount, 2)}
                    </Text>
                </View>

                {/* Snippet */}
                <View style={[styles.snippetBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                    <Text style={[styles.bodySnippet, { color: theme.colors.textSecondary }]} numberOfLines={3}>
                        {transaction.body}
                    </Text>
                </View>

                {/* Actions */}
                <View style={styles.actions}>
                    <TouchableOpacity
                        activeOpacity={0.85}
                        style={[styles.btn, { backgroundColor: theme.colors.primary }, saving && { opacity: 0.6 }]}
                        onPress={handleAdd}
                        disabled={saving}
                    >
                        <Text style={styles.btnPrimaryText}>{saving ? "Adding..." : "Quick Add"}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[styles.btn, { backgroundColor: theme.colors.surfaceElevated }]}
                        onPress={handleAddDetails}
                        disabled={saving}
                    >
                        <Text style={[styles.btnSecondaryText, { color: theme.colors.text }]}>Add Details</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={styles.ignoreBtn}
                        onPress={handleIgnore}
                        disabled={saving}
                    >
                        <Text style={[styles.ignoreText, { color: theme.colors.muted }]}>Ignore</Text>
                    </TouchableOpacity>
                </View>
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
        backgroundColor: "rgba(0, 0, 0, 0.45)",
        zIndex: 9999,
        elevation: 20,
    },
    sheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderTopWidth: 1,
        borderLeftWidth: 1,
        borderRightWidth: 1,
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
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: "rgba(148, 163, 184, 0.4)",
        alignSelf: "center",
        marginBottom: 16,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginBottom: 14,
    },
    iconWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    headerTitle: {
        fontSize: 15,
        fontWeight: "800",
    },
    headerSender: {
        fontSize: 12,
        fontWeight: "500",
        marginTop: 1,
    },
    typeBadge: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
    },
    typeBadgeText: {
        fontSize: 11,
        fontWeight: "700",
    },
    amountRow: {
        alignItems: "center",
        marginVertical: 10,
    },
    amountValue: {
        fontSize: 34,
        fontWeight: "900",
        letterSpacing: -0.5,
    },
    snippetBox: {
        borderRadius: 12,
        borderWidth: 1,
        padding: 12,
        marginBottom: 16,
    },
    bodySnippet: {
        fontSize: 12,
        lineHeight: 18,
    },
    actions: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },
    btn: {
        flex: 1,
        paddingVertical: 13,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    btnPrimaryText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 14,
    },
    btnSecondaryText: {
        fontWeight: "700",
        fontSize: 14,
    },
    ignoreBtn: {
        paddingVertical: 13,
        paddingHorizontal: 12,
    },
    ignoreText: {
        fontSize: 13,
        fontWeight: "600",
    },
});
