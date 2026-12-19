import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { router } from "expo-router";
import { addDoc, collection, doc, serverTimestamp } from "firebase/firestore";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    NativeModules,
    PermissionsAndroid,
    Platform,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import SmsAndroid from "react-native-get-sms-android";
import { useAuth } from "./AuthProvider";
import { db } from "./firebase";
import { SafeAreaView } from "react-native-safe-area-context";
import AppHeader from "./components/AppHeader";
import { IconCheck, IconClose, IconMessage, IconRefresh } from "./components/Icons";
import { useTheme } from "./theme";
import { extractDateTimeFromMessage } from "./utils/dateParser";
import { setPendingPrefill } from "./utils/prefillStore";
import { classifySmS, extractMerchantName, guessTransactionMeta } from "./utils/smsClassifier";
import { identifyTransactionType } from "./utils/transactionType";

type SmsItem = {
    _id: string;
    address: string;
    body: string;
    date: number;
};

type ParsedExpense = {
    amount: number;
    type: "debit" | "credit";
    date?: Date;
    description?: string;
    category?: string;
    paymentMethod?: string | null;
    tags?: string[];
};

const IGNORED_KEY = "messages_ignored_v1";

export default function MessagesInboxScreen() {
    const { user, loading: authLoading } = useAuth();
    const { theme } = useTheme();
    const [loading, setLoading] = useState(true);
    const [smsList, setSmsList] = useState<SmsItem[]>([]);
    const [ignored, setIgnored] = useState<Record<string, boolean>>({});
    const [workingId, setWorkingId] = useState<string | null>(null);
    const [bgListening, setBgListening] = useState(true);
    const nav: any = useNavigation();

    // Load Background SMS Alerts toggle state from native SharedPreferences
    useEffect(() => {
        if (Platform.OS !== "android") return;
        const { SmsListener } = NativeModules;
        if (typeof SmsListener?.getBackgroundListeningEnabled !== "function") return;
        SmsListener.getBackgroundListeningEnabled()
            .then((enabled: boolean) => setBgListening(Boolean(enabled)))
            .catch(() => {});
    }, []);

    async function toggleBgListening(nextValue: boolean) {
        setBgListening(nextValue);
        const { SmsListener } = NativeModules;
        if (typeof SmsListener?.setBackgroundListeningEnabled !== "function") return;
        try {
            await SmsListener.setBackgroundListeningEnabled(nextValue);
        } catch (err) {
            console.warn("Failed to update background SMS listening setting", err);
            setBgListening(!nextValue);
            Alert.alert("Error", "Could not update background SMS setting.");
        }
    }

    // Reload ignored messages from AsyncStorage + native background SharedPreferences
    const reloadIgnored = useCallback(async () => {
        try {
            const stored = await AsyncStorage.getItem(IGNORED_KEY);
            const merged: Record<string, boolean> = stored ? JSON.parse(stored) : {};

            if (Platform.OS === "android" && typeof NativeModules.SmsListener?.getBackgroundIgnoredIds === "function") {
                try {
                    const rawBg = await NativeModules.SmsListener.getBackgroundIgnoredIds();
                    const bgMap: Record<string, boolean> = JSON.parse(rawBg || "{}");
                    let changed = false;
                    for (const key of Object.keys(bgMap)) {
                        if (bgMap[key] && !merged[key]) {
                            merged[key] = true;
                            changed = true;
                        }
                    }
                    if (changed) {
                        await AsyncStorage.setItem(IGNORED_KEY, JSON.stringify(merged));
                    }
                } catch {}
            }

            setIgnored(merged);
        } catch (e) {
            console.warn("Failed to reload ignored messages", e);
        }
    }, []);

    // Re-check ignored items every time screen gains focus
    useFocusEffect(
        useCallback(() => {
            reloadIgnored();
        }, [reloadIgnored])
    );

    useEffect(() => {
        (async () => {
            await reloadIgnored();
            if (Platform.OS !== "android") setLoading(false);
        })();
    }, [reloadIgnored]);

    async function markSmsIgnoredLocally(sms: SmsItem) {
        try {
            const stored = await AsyncStorage.getItem(IGNORED_KEY);
            const current: Record<string, boolean> = stored ? JSON.parse(stored) : { ...ignored };
            if (sms._id) {
                current[sms._id] = true;
                current[String(sms._id)] = true;
            }
            if (sms.date) {
                current[String(sms.date)] = true;
            }
            if (sms.address && sms.date) {
                current[`${sms.address}_${sms.date}`] = true;
            }
            await AsyncStorage.setItem(IGNORED_KEY, JSON.stringify(current));
            setIgnored(current);
            return current;
        } catch (err) {
            console.warn("Failed to mark sms ignored locally", err);
            const fallback = { ...ignored, [sms._id]: true };
            setIgnored(fallback);
            return fallback;
        }
    }

    async function requestAndLoadSms() {
        if (Platform.OS !== "android") {
            Alert.alert("Not supported", "Reading SMS is available only on Android devices.");
            return;
        }

        const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
            title: "Read SMS permission",
            message: "Spendly needs permission to read SMS to auto-detect expense messages.",
            buttonPositive: "Allow",
            buttonNegative: "Deny",
        });

        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            Alert.alert("Permission denied", "Cannot read SMS without permission.");
            setLoading(false);
            return;
        }

        setLoading(true);

        // Always reload ignored map when refreshing
        await reloadIgnored();

        const filter = {
            box: "inbox",
            maxCount: 50,
        };

        SmsAndroid.list(
            JSON.stringify(filter),
            (fail: any) => {
                console.warn("SMS load failed", fail);
                Alert.alert("Error", "Failed to read SMS.");
                setLoading(false);
            },
            (count: number, smsString: string) => {
                try {
                    const arr = JSON.parse(smsString) as SmsItem[];
                    const candidates = arr
                        .map((s) => ({
                            _id: String(s._id || s.date || `${s.address}_${s.date}`),
                            address: s.address,
                            body: s.body || "",
                            date: Number(s.date) || Date.now(),
                        }))
                        .filter((s) => classifySmS(s.body).isTransaction)
                        .slice(0, 150);
                    setSmsList(candidates);
                } catch (e) {
                    console.warn("SMS parse error", e);
                    Alert.alert("Error", "Unable to parse SMS list.");
                } finally {
                    setLoading(false);
                }
            }
        );
    }

    useEffect(() => {
        if (Platform.OS === "android") requestAndLoadSms();
        else setLoading(false);
    }, []);

    const parsed = useMemo(() => {
        return smsList.map((s) => ({ sms: s, parsed: parseMessageToExpense({ text: s.body, sender: s.address, receivedAt: new Date(s.date) }) }));
    }, [smsList]);

    async function addExpenseFromSms(sms: SmsItem, p: ParsedExpense | null) {
        if (!user?.email) return Alert.alert("Sign in required");
        setWorkingId(sms._id);
        try {
            const userKey = encodeURIComponent(user.email);
            const expensesRef = collection(doc(db, "users", userKey), "expenses");
            const finalDate = p?.date ? p.date : extractDateTimeFromMessage(sms.body, sms.date);
            const smsTimestamp = new Date(sms.date || Date.now()).toISOString();
            const payload: any = {
                date: (finalDate instanceof Date ? finalDate : new Date(finalDate)).toISOString(),
                amount: p?.amount ?? 0,
                type: p?.type ?? "debit",
                description: p?.description ?? extractMerchantName(sms.body, sms.address),
                category: p?.category ?? "Other",
                paymentMethod: p?.paymentMethod ?? null,
                tags: p?.tags ?? [],
                createdAt: serverTimestamp(),
                meta: {
                    fromMessageId: sms._id,
                    sender: sms.address,
                    rawSmsBody: sms.body,
                    smsTimestamp,
                },
            };
            await addDoc(expensesRef, payload);
            await markSmsIgnoredLocally(sms);
            setWorkingId(null);
            Alert.alert("Success", "Transaction recorded!");
        } catch (err: any) {
            console.warn(err);
            setWorkingId(null);
            Alert.alert("Error", err?.message || "Failed to add expense");
        }
    }

    async function openAddDetailed(sms: SmsItem, p: ParsedExpense | null) {
        const finalDate = p?.date ? p.date : extractDateTimeFromMessage(sms.body, sms.date);
        const smsTimestamp = new Date(sms.date || Date.now()).toISOString();
        const prefill = {
            amount: p?.amount ?? 0,
            type: p?.type ?? "debit",
            date: (finalDate instanceof Date ? finalDate : new Date(finalDate)).toISOString(),
            description: p?.description ?? extractMerchantName(sms.body, sms.address),
            category: p?.category,
            paymentMethod: p?.paymentMethod,
            source: "sms",
            messageId: sms._id,
            smsDate: sms.date,
            smsAddress: sms.address,
            tags: p?.tags ?? [],
            meta: {
                fromMessageId: sms._id,
                sender: sms.address,
                rawSmsBody: sms.body,
                smsTimestamp,
            },
        };

        try {
            const prefillId = setPendingPrefill(prefill);
            router.push(`/AddExpenseScreen?prefillId=${prefillId}` as any);
            return;
        } catch (e) {
            try {
                if (nav && typeof nav.navigate === "function") {
                    nav.navigate("AddExpenseScreen", { prefill });
                    return;
                }
            } catch (navErr) {}
            Alert.alert("Navigation failed", "Unable to open AddExpense screen.");
        }
    }

    async function ignoreSms(sms: SmsItem) {
        await markSmsIgnoredLocally(sms);
    }

    if (authLoading || loading) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    const unignored = parsed.filter((it) => {
        const s = it.sms;
        const id = s._id ? String(s._id) : "";
        const dateStr = s.date ? String(s.date) : "";
        const addrDate = s.address && s.date ? `${s.address}_${s.date}` : "";
        if (id && ignored[id]) return false;
        if (dateStr && ignored[dateStr]) return false;
        if (addrDate && ignored[addrDate]) return false;
        return true;
    });

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <AppHeader
                title="SMS Inbox"
                subtitle="Auto-detected bank alerts"
                onBack={() => router.back()}
                right={
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={requestAndLoadSms}
                        style={[styles.refreshBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                    >
                        <IconRefresh size={16} color={theme.colors.primary} />
                    </TouchableOpacity>
                }
            />

            {Platform.OS === "android" && (
                <View style={[styles.toggleCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                        <Text style={[styles.toggleTitle, { color: theme.colors.text }]}>Background SMS Alerts</Text>
                        <Text style={[styles.toggleSub, { color: theme.colors.muted }]}>
                            {bgListening
                                ? "Showing transaction notifications when app is closed"
                                : "Paused — in-app detection & inbox scan still work"}
                        </Text>
                    </View>
                    <Switch
                        value={bgListening}
                        onValueChange={toggleBgListening}
                        trackColor={{ false: theme.colors.cardBorder, true: theme.colors.primary + "80" }}
                        thumbColor={bgListening ? theme.colors.primary : theme.colors.muted}
                    />
                </View>
            )}

            {Platform.OS !== "android" && (
                <View style={[styles.noticeCard, { backgroundColor: theme.colors.primaryGlow, borderColor: theme.colors.primary }]}>
                    <Text style={[styles.noticeText, { color: theme.colors.text }]}>
                        Reading device SMS is available exclusively on Android.
                    </Text>
                </View>
            )}

            <FlatList
                contentContainerStyle={styles.listContent}
                data={unignored}
                keyExtractor={(it) => it.sms._id}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                    <View style={[styles.emptyBox, { borderColor: theme.colors.cardBorder }]}>
                        <Text style={{ fontSize: 36, marginBottom: 8 }}>📬</Text>
                        <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No new transaction messages</Text>
                        <Text style={[styles.emptySub, { color: theme.colors.muted }]}>
                            When you receive a bank SMS, it will appear here for one-tap tracking.
                        </Text>
                    </View>
                }
                renderItem={({ item }) => {
                    const s = item.sms;
                    const p = item.parsed;
                    const isWorking = workingId === s._id;
                    const isCredit = p?.type === "credit";
                    const displayDate = p?.date || new Date(s.date);

                    return (
                        <View style={[styles.msgCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                            <View style={styles.cardHeader}>
                                <View style={[styles.senderBadge, { backgroundColor: theme.colors.surfaceElevated }]}>
                                    <IconMessage size={14} color={theme.colors.primary} />
                                    <Text style={[styles.senderText, { color: theme.colors.text }]}>{s.address}</Text>
                                </View>
                                <Text style={[styles.dateText, { color: theme.colors.muted }]}>
                                    {displayDate.toLocaleDateString([], { month: "short", day: "numeric" })} • {displayDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                </Text>
                            </View>

                            <Text style={[styles.bodyText, { color: theme.colors.textSecondary }]} numberOfLines={3}>
                                {s.body}
                            </Text>

                            {/* Detected Amount Badge */}
                            <View style={[styles.detectedPillRow, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.detLabel, { color: theme.colors.muted }]}>DETECTED TRANSACTION</Text>
                                    <Text
                                        style={[
                                            styles.detAmount,
                                            { color: isCredit ? theme.colors.emerald : theme.colors.rose },
                                        ]}
                                    >
                                        {isCredit ? "+" : "-"}₹{p?.amount ? p.amount.toFixed(2) : "--"}
                                    </Text>
                                </View>
                                <View
                                    style={[
                                        styles.typePill,
                                        { backgroundColor: isCredit ? theme.colors.emerald + "20" : theme.colors.rose + "20" },
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.typePillText,
                                            { color: isCredit ? theme.colors.emerald : theme.colors.rose },
                                        ]}
                                    >
                                        {isCredit ? "Credit" : "Debit"}
                                    </Text>
                                </View>
                            </View>

                            {/* Action Buttons */}
                            <View style={styles.actionsRow}>
                                <TouchableOpacity
                                    disabled={isWorking}
                                    activeOpacity={0.8}
                                    style={[styles.addBtn, { backgroundColor: theme.colors.primary }, isWorking && { opacity: 0.6 }]}
                                    onPress={() => addExpenseFromSms(s, p)}
                                >
                                    <Text style={styles.addBtnText}>{isWorking ? "Saving..." : "Quick Add"}</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    disabled={isWorking}
                                    activeOpacity={0.8}
                                    style={[styles.editBtn, { backgroundColor: theme.colors.surfaceElevated }, isWorking && { opacity: 0.6 }]}
                                    onPress={() => openAddDetailed(s, p)}
                                >
                                    <Text style={[styles.editBtnText, { color: theme.colors.text }]}>Edit & Add</Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    disabled={isWorking}
                                    activeOpacity={0.8}
                                    style={styles.ignoreBtn}
                                    onPress={() => ignoreSms(s)}
                                >
                                    <Text style={[styles.ignoreBtnText, { color: theme.colors.muted }]}>Ignore</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    );
                }}
            />
        </SafeAreaView>
    );
}

function parseMessageToExpense(m: { text: string; sender?: string; receivedAt: Date }): ParsedExpense | null {
    const txt = m.text || "";
    const classification = classifySmS(txt);
    if (!classification.isTransaction || classification.amount <= 0) return null;

    const date = extractDateTimeFromMessage(txt, m.receivedAt);
    const type = identifyTransactionType(txt);
    const description = extractMerchantName(txt, m.sender);
    const meta = guessTransactionMeta(txt);

    return {
        amount: classification.amount,
        type,
        date,
        description: description || undefined,
        category: meta.category,
        paymentMethod: meta.paymentMethod,
        tags: meta.tags,
    };
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    center: {
        justifyContent: "center",
        alignItems: "center",
    },
    refreshBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    toggleCard: {
        flexDirection: "row",
        alignItems: "center",
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 4,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 16,
        borderWidth: 1,
    },
    toggleTitle: {
        fontSize: 14,
        fontWeight: "700",
    },
    toggleSub: {
        fontSize: 12,
        marginTop: 2,
    },
    noticeCard: {
        marginHorizontal: 16,
        marginTop: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    noticeText: {
        fontSize: 13,
        fontWeight: "600",
    },
    listContent: {
        padding: 16,
        paddingBottom: 40,
    },
    emptyBox: {
        borderWidth: 1,
        borderRadius: 18,
        padding: 32,
        alignItems: "center",
        marginTop: 40,
    },
    emptyTitle: {
        fontSize: 16,
        fontWeight: "800",
        marginBottom: 4,
    },
    emptySub: {
        fontSize: 13,
        textAlign: "center",
    },
    msgCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
        marginBottom: 12,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    cardHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 8,
    },
    senderBadge: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    senderText: {
        fontSize: 12,
        fontWeight: "800",
    },
    dateText: {
        fontSize: 11,
        fontWeight: "500",
    },
    bodyText: {
        fontSize: 13,
        lineHeight: 18,
        marginBottom: 10,
    },
    detectedPillRow: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 12,
        borderWidth: 1,
        padding: 10,
        marginBottom: 12,
    },
    detLabel: {
        fontSize: 10,
        fontWeight: "700",
        letterSpacing: 0.5,
    },
    detAmount: {
        fontSize: 17,
        fontWeight: "900",
        marginTop: 2,
    },
    typePill: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
    },
    typePillText: {
        fontSize: 11,
        fontWeight: "800",
    },
    actionsRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    addBtn: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 10,
    },
    addBtnText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 13,
    },
    editBtn: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 10,
    },
    editBtnText: {
        fontWeight: "700",
        fontSize: 13,
    },
    ignoreBtn: {
        paddingVertical: 10,
        paddingHorizontal: 12,
    },
    ignoreBtnText: {
        fontWeight: "600",
        fontSize: 13,
    },
});
