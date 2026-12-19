import DateTimePicker from "@react-native-community/datetimepicker";
import { router } from "expo-router";
import {
    addDoc,
    collection,
    deleteDoc,
    doc,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    updateDoc,
} from "firebase/firestore";
import React, { useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./AuthProvider";
import AppHeader from "./components/AppHeader";
import { IconCalendar, IconClose, IconPlus } from "./components/Icons";
import { db } from "./firebase";
import { useTheme } from "./theme";
import { parseExpenseDate } from "./utils/dateParser";
import { formatIndianCurrency } from "./utils/format";

type Subscription = {
    id: string;
    name: string;
    amount: number;
    cycle: "monthly" | "yearly";
    category: string;
    nextDueDate: Date;
    active: boolean;
};

const SUB_CATEGORIES = [
    { name: "Bills", emoji: "🧾" },
    { name: "Entertainment", emoji: "🎬" },
    { name: "Rent", emoji: "🏠" },
    { name: "Health", emoji: "💊" },
    { name: "Other", emoji: "📦" },
];

const CATEGORY_ICONS: Record<string, string> = {
    Bills: "🧾",
    Entertainment: "🎬",
    Rent: "🏠",
    Health: "💊",
    Other: "📦",
};

function addCycle(date: Date, cycle: "monthly" | "yearly"): Date {
    const next = new Date(date);
    if (cycle === "yearly") {
        next.setFullYear(next.getFullYear() + 1);
    } else {
        next.setMonth(next.getMonth() + 1);
    }
    return next;
}

function daysUntil(target: Date): number {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
    return Math.round((targetStart - todayStart) / (24 * 3600 * 1000));
}

export default function SubscriptionsScreen() {
    const { user, loading: authLoading } = useAuth();
    const { theme } = useTheme();
    const [loading, setLoading] = useState(true);
    const [subs, setSubs] = useState<Subscription[]>([]);
    const [modalOpen, setModalOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [payingId, setPayingId] = useState<string | null>(null);

    // Form state
    const [name, setName] = useState("");
    const [amount, setAmount] = useState("");
    const [cycle, setCycle] = useState<"monthly" | "yearly">("monthly");
    const [category, setCategory] = useState("Bills");
    const [nextDueDate, setNextDueDate] = useState(new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);

    useEffect(() => {
        if (!user?.email) {
            setSubs([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        const userKey = encodeURIComponent(user.email);
        const colRef = collection(doc(db, "users", userKey), "subscriptions");
        const q = query(colRef, orderBy("nextDueDate", "asc"));
        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: Subscription[] = snap.docs.map((d) => {
                    const data = d.data() as any;
                    return {
                        id: d.id,
                        name: data.name || "Untitled",
                        amount: typeof data.amount === "number" ? data.amount : parseFloat(data.amount || "0") || 0,
                        cycle: data.cycle === "yearly" ? "yearly" : "monthly",
                        category: data.category || "Bills",
                        nextDueDate: parseExpenseDate(data.nextDueDate, data.createdAt),
                        active: data.active !== false,
                    };
                });
                setSubs(list);
                setLoading(false);
            },
            (err) => {
                console.warn("subscriptions snapshot error", err);
                setLoading(false);
            }
        );
        return unsub;
    }, [user?.email]);

    const { monthlyFixedCost, dueSoonCount } = useMemo(() => {
        let monthly = 0;
        let dueSoon = 0;
        subs.forEach((s) => {
            if (!s.active) return;
            monthly += s.cycle === "yearly" ? s.amount / 12 : s.amount;
            const d = daysUntil(s.nextDueDate);
            if (d <= 7) dueSoon++;
        });
        return { monthlyFixedCost: monthly, dueSoonCount: dueSoon };
    }, [subs]);

    async function handleAddSubscription() {
        const parsedAmount = parseFloat(amount);
        if (!name.trim()) {
            Alert.alert("Missing Name", "Please enter a bill or subscription name.");
            return;
        }
        if (isNaN(parsedAmount) || parsedAmount <= 0) {
            Alert.alert("Invalid Amount", "Please enter a valid amount.");
            return;
        }
        if (!user?.email) return;

        setSaving(true);
        try {
            const userKey = encodeURIComponent(user.email);
            const colRef = collection(doc(db, "users", userKey), "subscriptions");
            await addDoc(colRef, {
                name: name.trim(),
                amount: parsedAmount,
                cycle,
                category,
                nextDueDate: nextDueDate.toISOString(),
                active: true,
                createdAt: serverTimestamp(),
            });
            setName("");
            setAmount("");
            setCycle("monthly");
            setCategory("Bills");
            setNextDueDate(new Date());
            setModalOpen(false);
        } catch (err: any) {
            Alert.alert("Error", err?.message || "Failed to save subscription.");
        } finally {
            setSaving(false);
        }
    }

    async function handleMarkPaid(sub: Subscription) {
        if (!user?.email) return;
        setPayingId(sub.id);
        try {
            const userKey = encodeURIComponent(user.email);
            const expensesRef = collection(doc(db, "users", userKey), "expenses");
            await addDoc(expensesRef, {
                date: new Date().toISOString(),
                amount: sub.amount,
                type: "debit",
                description: `${sub.name} (${sub.cycle === "yearly" ? "Annual" : "Monthly"} Bill)`,
                category: sub.category || "Bills",
                paymentMethod: "UPI",
                tags: ["recurring"],
                createdAt: serverTimestamp(),
                meta: { fromSubscriptionId: sub.id },
            });

            const nextDate = addCycle(sub.nextDueDate, sub.cycle);
            const subRef = doc(db, "users", userKey, "subscriptions", sub.id);
            await updateDoc(subRef, { nextDueDate: nextDate.toISOString() });
            Alert.alert("Logged!", `₹${formatIndianCurrency(sub.amount, 2)} added to expenses. Next due: ${nextDate.toLocaleDateString()}.`);
        } catch (err: any) {
            Alert.alert("Error", err?.message || "Failed to log payment.");
        } finally {
            setPayingId(null);
        }
    }

    function confirmDelete(sub: Subscription) {
        if (!user?.email) return;
        Alert.alert("Remove Bill", `Delete "${sub.name}" from recurring bills?`, [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: async () => {
                    try {
                        const userKey = encodeURIComponent(user.email!);
                        await deleteDoc(doc(db, "users", userKey, "subscriptions", sub.id));
                    } catch {
                        Alert.alert("Error", "Could not delete subscription.");
                    }
                },
            },
        ]);
    }

    if (authLoading || loading) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <AppHeader
                title="Recurring Bills"
                subtitle="Subscriptions & fixed costs"
                onBack={() => router.back()}
                right={
                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => setModalOpen(true)}
                        style={[styles.addIconBtn, { backgroundColor: theme.colors.primary }]}
                    >
                        <IconPlus size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                }
            />

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                {/* Summary Hero */}
                <View style={[styles.heroCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                    <View style={styles.heroRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.heroLabel, { color: theme.colors.muted }]}>MONTHLY FIXED COST</Text>
                            <Text style={[styles.heroAmount, { color: theme.colors.text }]}>
                                ₹{formatIndianCurrency(monthlyFixedCost, 0)}
                            </Text>
                        </View>
                        <View style={[styles.dueBadge, { backgroundColor: dueSoonCount > 0 ? theme.colors.warning + "20" : theme.colors.emerald + "20" }]}>
                            <Text style={[styles.dueBadgeText, { color: dueSoonCount > 0 ? theme.colors.warning : theme.colors.emerald }]}>
                                {dueSoonCount > 0 ? `${dueSoonCount} due soon` : "All caught up"}
                            </Text>
                        </View>
                    </View>
                    <Text style={[styles.heroSub, { color: theme.colors.textSecondary }]}>
                        {subs.length} {subs.length === 1 ? "recurring bill" : "recurring bills"} tracked • Yearly bills averaged per month
                    </Text>
                </View>

                {subs.length === 0 ? (
                    <View style={[styles.emptyCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                        <Text style={{ fontSize: 40, marginBottom: 10 }}>🗓️</Text>
                        <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No recurring bills yet</Text>
                        <Text style={[styles.emptySub, { color: theme.colors.muted }]}>
                            Add Netflix, Rent, Wi-Fi, or EMIs to track fixed monthly costs and log them in one tap.
                        </Text>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => setModalOpen(true)}
                            style={[styles.primaryBtn, { backgroundColor: theme.colors.primary, marginTop: 16, paddingHorizontal: 20 }]}
                        >
                            <Text style={styles.primaryBtnText}>+ Add First Bill</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    subs.map((sub) => {
                        const days = daysUntil(sub.nextDueDate);
                        const isOverdue = days < 0;
                        const isDueSoon = days >= 0 && days <= 7;
                        const statusColor = isOverdue ? theme.colors.rose : isDueSoon ? theme.colors.warning : theme.colors.emerald;
                        const statusText = isOverdue
                            ? `Overdue by ${Math.abs(days)}d`
                            : days === 0
                                ? "Due today"
                                : `Due in ${days}d`;
                        const isPaying = payingId === sub.id;

                        return (
                            <View
                                key={sub.id}
                                style={[styles.subCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={styles.subTopRow}>
                                    <View style={[styles.emojiBox, { backgroundColor: theme.colors.surfaceElevated }]}>
                                        <Text style={{ fontSize: 22 }}>{CATEGORY_ICONS[sub.category] || "📦"}</Text>
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.subName, { color: theme.colors.text }]} numberOfLines={1}>
                                            {sub.name}
                                        </Text>
                                        <Text style={[styles.subMeta, { color: theme.colors.muted }]}>
                                            {sub.cycle === "yearly" ? "Yearly" : "Monthly"} • Next: {sub.nextDueDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                        </Text>
                                    </View>
                                    <View style={{ alignItems: "flex-end" }}>
                                        <Text style={[styles.subAmount, { color: theme.colors.text }]}>
                                            ₹{formatIndianCurrency(sub.amount, 0)}
                                        </Text>
                                        <View style={[styles.statusPill, { backgroundColor: statusColor + "18" }]}>
                                            <Text style={[styles.statusPillText, { color: statusColor }]}>{statusText}</Text>
                                        </View>
                                    </View>
                                </View>

                                <View style={[styles.subActions, { borderTopColor: theme.colors.cardBorder }]}>
                                    <TouchableOpacity
                                        activeOpacity={0.8}
                                        disabled={isPaying}
                                        onPress={() => handleMarkPaid(sub)}
                                        style={[styles.payBtn, { backgroundColor: theme.colors.primary }, isPaying && { opacity: 0.6 }]}
                                    >
                                        <Text style={styles.payBtnText}>{isPaying ? "Logging..." : "✓ Mark Paid & Log"}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        activeOpacity={0.75}
                                        onPress={() => confirmDelete(sub)}
                                        style={[styles.delBtn, { backgroundColor: theme.colors.surfaceElevated }]}
                                    >
                                        <Text style={[styles.delBtnText, { color: theme.colors.rose }]}>Remove</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        );
                    })
                )}
            </ScrollView>

            {/* Add Subscription Modal */}
            <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
                <TouchableWithoutFeedback onPress={() => setModalOpen(false)}>
                    <View style={styles.modalBackdrop}>
                        <TouchableWithoutFeedback>
                            <View style={[styles.sheetCard, { backgroundColor: theme.colors.card }]}>
                                <View style={styles.sheetHandle} />
                                <View style={styles.sheetHeader}>
                                    <Text style={[styles.sheetTitle, { color: theme.colors.text }]}>New Recurring Bill</Text>
                                    <TouchableOpacity onPress={() => setModalOpen(false)}>
                                        <IconClose size={20} color={theme.colors.muted} />
                                    </TouchableOpacity>
                                </View>

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>NAME</Text>
                                <TextInput
                                    placeholder="e.g. Netflix, House Rent, Wi-Fi..."
                                    placeholderTextColor={theme.colors.muted}
                                    style={[styles.inputField, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                    value={name}
                                    onChangeText={setName}
                                />

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>AMOUNT (₹)</Text>
                                <TextInput
                                    placeholder="0"
                                    placeholderTextColor={theme.colors.muted}
                                    keyboardType="numeric"
                                    style={[styles.inputField, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                    value={amount}
                                    onChangeText={(t) => {
                                        const cleaned = t.replace(/[^0-9.]/g, "");
                                        const parts = cleaned.split(".");
                                        setAmount(parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned);
                                    }}
                                />

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>BILLING CYCLE</Text>
                                <View style={[styles.cycleRow, { backgroundColor: theme.colors.surfaceElevated }]}>
                                    {(["monthly", "yearly"] as const).map((c) => (
                                        <TouchableOpacity
                                            key={c}
                                            onPress={() => setCycle(c)}
                                            style={[styles.cycleTab, cycle === c && { backgroundColor: theme.colors.surface }]}
                                        >
                                            <Text style={[styles.cycleTabText, { color: cycle === c ? theme.colors.primary : theme.colors.muted }]}>
                                                {c === "monthly" ? "Monthly" : "Yearly"}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>CATEGORY</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 6 }}>
                                    {SUB_CATEGORIES.map((c) => {
                                        const selected = category === c.name;
                                        return (
                                            <TouchableOpacity
                                                key={c.name}
                                                onPress={() => setCategory(c.name)}
                                                style={[
                                                    styles.catChip,
                                                    { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder },
                                                    selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryGlow },
                                                ]}
                                            >
                                                <Text>{c.emoji}</Text>
                                                <Text style={{ fontSize: 12, fontWeight: "700", color: selected ? theme.colors.primary : theme.colors.textSecondary }}>
                                                    {c.name}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>NEXT DUE DATE</Text>
                                <TouchableOpacity
                                    onPress={() => setShowDatePicker(true)}
                                    style={[styles.dateBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                                >
                                    <IconCalendar size={16} color={theme.colors.primary} />
                                    <Text style={{ color: theme.colors.text, fontWeight: "700", fontSize: 14 }}>
                                        {nextDueDate.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                                    </Text>
                                </TouchableOpacity>

                                {showDatePicker && (
                                    <DateTimePicker
                                        value={nextDueDate}
                                        mode="date"
                                        display={Platform.OS === "ios" ? "spinner" : "default"}
                                        onChange={(_, sel) => {
                                            setShowDatePicker(false);
                                            if (sel) setNextDueDate(sel);
                                        }}
                                    />
                                )}

                                <TouchableOpacity
                                    activeOpacity={0.85}
                                    disabled={saving}
                                    onPress={handleAddSubscription}
                                    style={[styles.primaryBtn, { backgroundColor: theme.colors.primary, marginTop: 18 }, saving && { opacity: 0.6 }]}
                                >
                                    <Text style={styles.primaryBtnText}>{saving ? "Saving..." : "Save Recurring Bill"}</Text>
                                </TouchableOpacity>
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: { flex: 1 },
    center: { justifyContent: "center", alignItems: "center" },
    addIconBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 60,
    },
    heroCard: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 20,
        marginBottom: 16,
    },
    heroRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
    },
    heroLabel: {
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 0.6,
    },
    heroAmount: {
        fontSize: 32,
        fontWeight: "900",
        marginTop: 4,
    },
    heroSub: {
        fontSize: 12,
        marginTop: 8,
    },
    dueBadge: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
    },
    dueBadgeText: {
        fontSize: 11,
        fontWeight: "800",
    },
    emptyCard: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 28,
        alignItems: "center",
    },
    emptyTitle: { fontSize: 16, fontWeight: "800", marginBottom: 6 },
    emptySub: { fontSize: 13, textAlign: "center", lineHeight: 19 },
    subCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
        marginBottom: 12,
    },
    subTopRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    emojiBox: {
        width: 46,
        height: 46,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
    },
    subName: { fontSize: 15, fontWeight: "800" },
    subMeta: { fontSize: 12, marginTop: 2 },
    subAmount: { fontSize: 17, fontWeight: "900" },
    statusPill: {
        marginTop: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
    },
    statusPillText: { fontSize: 10, fontWeight: "800" },
    subActions: {
        flexDirection: "row",
        gap: 10,
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    payBtn: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 10,
        alignItems: "center",
    },
    payBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
    delBtn: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 10,
        alignItems: "center",
    },
    delBtnText: { fontSize: 13, fontWeight: "700" },
    modalBackdrop: {
        flex: 1,
        justifyContent: "flex-end",
        backgroundColor: "rgba(0,0,0,0.5)",
    },
    sheetCard: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 34,
    },
    sheetHandle: {
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: "rgba(148,163,184,0.4)",
        alignSelf: "center",
        marginBottom: 16,
    },
    sheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 10,
    },
    sheetTitle: { fontSize: 18, fontWeight: "800" },
    inputLabel: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.5,
        marginTop: 12,
        marginBottom: 6,
    },
    inputField: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 14,
    },
    cycleRow: {
        flexDirection: "row",
        borderRadius: 12,
        padding: 3,
    },
    cycleTab: {
        flex: 1,
        paddingVertical: 9,
        borderRadius: 9,
        alignItems: "center",
    },
    cycleTabText: { fontSize: 13, fontWeight: "700" },
    catChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
    },
    dateBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 12,
    },
    primaryBtn: {
        paddingVertical: 14,
        borderRadius: 14,
        alignItems: "center",
    },
    primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
