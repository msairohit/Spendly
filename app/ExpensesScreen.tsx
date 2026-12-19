import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation, useRoute } from "@react-navigation/native";
import { documentDirectory, writeAsStringAsync } from "expo-file-system/legacy";
import { router, useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import {
    deleteDoc,
    doc,
} from "firebase/firestore";
import React, { useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Image,
    Modal,
    Platform,
    ScrollView,
    SectionList,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./AuthProvider";
import {
    IconCalendar,
    IconChevronBack,
    IconChevronRight,
    IconClose,
    IconDownload,
    IconFilter,
    IconPlus,
    IconSearch,
} from "./components/Icons";
import { Expense, useExpenses } from "./ExpensesProvider";
import { db } from "./firebase";
import { useTheme } from "./theme";
import { formatIndianCurrency } from "./utils/format";

const VIEW_MODES = ["timeline", "weekly", "monthly", "calendar"] as const;
type ViewMode = typeof VIEW_MODES[number];

const CATEGORY_ICONS: Record<string, string> = {
    Food: "🍔",
    Transport: "🚗",
    Rent: "🏠",
    Entertainment: "🎬",
    Bills: "🧾",
    Health: "💊",
    Shopping: "🛍️",
    Other: "📦",
};

function startOfWeek(d: Date) {
    const date = new Date(d);
    const day = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - day);
    date.setHours(0, 0, 0, 0);
    return date;
}

function endOfWeek(d: Date) {
    const s = startOfWeek(d);
    const e = new Date(s);
    e.setDate(s.getDate() + 6);
    e.setHours(23, 59, 59, 999);
    return e;
}

function startOfMonth(d: Date) {
    return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function endOfMonth(d: Date) {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

function formatShortDate(d: Date) {
    return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

function monthLabel(d: Date) {
    return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function toLocalISO(d: Date) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

function parseToLocalDate(raw?: string | null, endOfDay = false): Date | null {
    if (!raw) return null;
    const s = String(raw);
    if (s.length <= 10 && !s.includes("T")) {
        const [yStr, mStr, dStr] = s.split("-");
        const y = Number(yStr || 0);
        const m = Math.max(0, Number(mStr || 1) - 1);
        const d = Number(dStr || 1);
        if (isFinite(y) && isFinite(m) && isFinite(d)) {
            if (endOfDay) return new Date(y, m, d, 23, 59, 59, 999);
            return new Date(y, m, d, 0, 0, 0, 0);
        }
    }
    const parsed = new Date(s);
    return isFinite(parsed.getTime()) ? parsed : null;
}

export default function ExpensesScreen() {
    const nav: any = useNavigation();
    const route: any = useRoute?.() ?? {};
    const searchParams = useLocalSearchParams?.() ?? {};
    const { user, loading: authLoading } = useAuth();
    const { expenses, loading } = useExpenses();
    const { theme, mode } = useTheme();

    const [viewMode, setViewMode] = useState<ViewMode>("timeline");
    const [filterOpen, setFilterOpen] = useState(false);
    const [filters, setFilters] = useState({
        category: "",
        paymentMethod: "",
        tag: "",
        from: "",
        to: "",
        search: "",
        type: "",
    });

    const [fromTemp, setFromTemp] = useState<Date | null>(null);
    const [toTemp, setToTemp] = useState<Date | null>(null);
    const [fromPickerMode, setFromPickerMode] = useState<"date" | "time">("date");
    const [toPickerMode, setToPickerMode] = useState<"date" | "time">("date");
    const [showFromPicker, setShowFromPicker] = useState(false);
    const [showToPicker, setShowToPicker] = useState(false);

    // Apply incoming filters
    useEffect(() => {
        try {
            const navFilters = route?.params?.filters;
            if (navFilters && (navFilters.from || navFilters.to || navFilters.tag || navFilters.category)) {
                setFilters((s) => ({
                    ...s,
                    from: navFilters.from ?? s.from,
                    to: navFilters.to ?? s.to,
                    tag: navFilters.tag ?? s.tag,
                    category: navFilters.category ?? s.category,
                }));
                return;
            }
        } catch (e) {}

        try {
            const qFrom = (searchParams as any)?.from;
            const qTo = (searchParams as any)?.to;
            const qTag = (searchParams as any)?.tag;
            const qCategory = (searchParams as any)?.category;
            if (qFrom || qTo || qTag || qCategory) {
                const from = qFrom ? decodeURIComponent(String(qFrom)) : "";
                const to = qTo ? decodeURIComponent(String(qTo)) : "";
                const tag = qTag ? decodeURIComponent(String(qTag)) : "";
                const category = qCategory ? decodeURIComponent(String(qCategory)) : "";
                setFilters((s) => ({
                    ...s,
                    from: from || s.from,
                    to: to || s.to,
                    tag: tag || s.tag,
                    category: category || s.category,
                }));
            }
        } catch (e) {}
    }, [route?.params?.filters, (searchParams as any)?.from, (searchParams as any)?.to, (searchParams as any)?.tag, (searchParams as any)?.category]);

    const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);

    const today = new Date();
    const [calYear, setCalYear] = useState(today.getFullYear());
    const [calMonth, setCalMonth] = useState(today.getMonth());

    // filtered list
    const filtered = useMemo(() => {
        const f = filters;
        return expenses.filter((e) => {
            if (f.category && e.category !== f.category) return false;
            if (f.paymentMethod && e.paymentMethod !== f.paymentMethod) return false;
            if (f.tag && !(e.tags || []).includes(f.tag)) return false;
            if (f.search) {
                const s = f.search.toLowerCase();
                const haystack = `${e.description} ${e.category} ${e.tags?.join(" ")} ${e.meta?.rawSmsBody || ""} ${e.meta?.sender || ""}`.toLowerCase();
                if (!haystack.includes(s)) return false;
            }
            if (f.from) {
                const fromDate = parseToLocalDate(f.from, false);
                if (fromDate && e.date < fromDate) return false;
            }
            if (f.to) {
                const toDate = parseToLocalDate(f.to, true);
                if (toDate && e.date > toDate) return false;
            }
            if (f.type && f.type !== "all" && (e.type || "debit") !== f.type) return false;
            return true;
        });
    }, [expenses, filters]);

    // grouped for timeline
    const sections = useMemo(() => {
        const map = new Map<string, Expense[]>();
        filtered.forEach((e) => {
            const key = e.date.toDateString();
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(e);
        });
        return Array.from(map.entries())
            .map(([title, data]) => ({ title, data: data.sort((a, b) => b.date.getTime() - a.date.getTime()) }))
            .sort((a, b) => new Date(b.title).getTime() - new Date(a.title).getTime());
    }, [filtered]);

    // monthly aggregates
    const monthly = useMemo(() => {
        const agg = new Map<string, { totalDebits: number; totalCredits: number; count: number; monthDate: Date }>();
        filtered.forEach((e) => {
            const key = `${e.date.getFullYear()}-${String(e.date.getMonth()).padStart(2, "0")}`;
            const cur = agg.get(key) || { totalDebits: 0, totalCredits: 0, count: 0, monthDate: new Date(e.date.getFullYear(), e.date.getMonth(), 1) };
            if (e.type === "credit") {
                cur.totalCredits += e.amount;
            } else {
                cur.totalDebits += e.amount;
            }
            cur.count += 1;
            agg.set(key, cur);
        });
        return Array.from(agg.entries())
            .map(([k, v]) => ({ key: k, ...v }))
            .sort((a, b) => (a.monthDate < b.monthDate ? 1 : -1));
    }, [filtered]);

    // weekly aggregates
    const weekly = useMemo(() => {
        const agg = new Map<string, { totalDebits: number; totalCredits: number; count: number; start: Date; end: Date }>();
        filtered.forEach((e) => {
            const s = startOfWeek(e.date);
            const key = s.toISOString().slice(0, 10);
            const cur = agg.get(key) || { totalDebits: 0, totalCredits: 0, count: 0, start: new Date(s), end: endOfWeek(s) };
            if (e.type === "credit") {
                cur.totalCredits += e.amount;
            } else {
                cur.totalDebits += e.amount;
            }
            cur.count += 1;
            agg.set(key, cur);
        });
        return Array.from(agg.entries())
            .map(([k, v]) => ({ key: k, ...v }))
            .sort((a, b) => (a.start < b.start ? 1 : -1));
    }, [filtered]);

    function clearFilters() {
        setFilters({ category: "", paymentMethod: "", tag: "", from: "", to: "", search: "", type: "" });
    }

    const hasActiveFilters = useMemo(() => {
        return Boolean(filters.search || filters.category || filters.paymentMethod || filters.tag || filters.from || filters.to || filters.type);
    }, [filters]);

    // calendar helpers
    function prevMonth() {
        let m = calMonth - 1;
        let y = calYear;
        if (m < 0) {
            m = 11;
            y -= 1;
        }
        setCalMonth(m);
        setCalYear(y);
    }
    function nextMonth() {
        let m = calMonth + 1;
        let y = calYear;
        if (m > 11) {
            m = 0;
            y += 1;
        }
        setCalMonth(m);
        setCalYear(y);
    }
    function onCalendarDatePress(day: number) {
        const dt = new Date(calYear, calMonth, day);
        const localDate = toLocalISO(dt);
        setFilters((s) => ({ ...s, from: localDate, to: localDate }));
        setViewMode("timeline");
    }

    function onEditExpense(exp: Expense) {
        const prefill = {
            id: exp.id,
            amount: exp.amount,
            type: exp.type || "debit",
            date: exp.date.toISOString(),
            description: exp.description,
            category: exp.category,
            paymentMethod: exp.paymentMethod,
            tags: exp.tags || [],
            photoUri: exp.photoUri || null,
        };
        try {
            if (nav && typeof nav.navigate === "function") {
                nav.navigate("AddExpenseScreen", { prefill });
                setSelectedExpense(null);
                return;
            }
        } catch (e) {}

        try {
            const encoded = encodeURIComponent(JSON.stringify(prefill));
            router.push(`/AddExpenseScreen?prefill=${encoded}` as any);
            setSelectedExpense(null);
        } catch (e) {
            console.warn("router.push failed", e);
        }
    }

    async function onDeleteExpense(exp: Expense) {
        if (!user?.email) return;
        Alert.alert("Delete Transaction", "Are you sure you want to delete this record? This action cannot be undone.", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Delete",
                style: "destructive",
                onPress: async () => {
                    try {
                        const userKey = encodeURIComponent(user.email!);
                        const expRef = doc(db, "users", userKey, "expenses", exp.id);
                        await deleteDoc(expRef);
                        setSelectedExpense(null);
                    } catch (err) {
                        console.warn("delete expense failed", err);
                        Alert.alert("Error", "Failed to delete transaction");
                    }
                },
            },
        ]);
    }

    const handleExport = async (data: Expense[], label: string) => {
        if (data.length === 0) {
            Alert.alert("No Data", "There are no expenses to export.");
            return;
        }

        try {
            const headers = ["Date", "Description", "Amount", "Type", "Category", "Payment Method", "Tags"];
            const rows = data.map((e) => {
                const dateStr = e.date instanceof Date ? e.date.toISOString() : new Date(e.date).toISOString();
                const descStr = `"${(e.description || "").replace(/"/g, '""')}"`;
                const catStr = `"${(e.category || "").replace(/"/g, '""')}"`;
                const payStr = `"${(e.paymentMethod || "").replace(/"/g, '""')}"`;
                const tagsStr = `"${(e.tags || []).join(", ").replace(/"/g, '""')}"`;
                return [dateStr, descStr, e.amount, e.type || "debit", catStr, payStr, tagsStr];
            });

            const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
            const filename = `spendly_export_${label.toLowerCase().replace(/\s+/g, "_")}_${Date.now()}.csv`;
            const fileUri = `${documentDirectory}${filename}`;

            await writeAsStringAsync(fileUri, csvContent, { encoding: "utf8" });

            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(fileUri, { mimeType: "text/csv", dialogTitle: `Export ${label}` });
            } else {
                Alert.alert("Sharing Not Available", "Sharing is not available on this platform/device.");
            }
        } catch (error) {
            console.error("Export error:", error);
            Alert.alert("Export Failed", "An error occurred while generating the CSV file.");
        }
    };

    const triggerExportOptions = () => {
        Alert.alert(
            "Export Transactions",
            "Choose which transactions to export as CSV (compatible with Excel & Sheets):",
            [
                {
                    text: `Current View (${filtered.length})`,
                    onPress: () => handleExport(filtered, "Filtered View"),
                },
                {
                    text: `All Transactions (${expenses.length})`,
                    onPress: () => handleExport(expenses, "All Expenses"),
                },
                { text: "Cancel", style: "cancel" },
            ]
        );
    };

    if (authLoading || loading) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    if (!user) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>Sign in Required</Text>
                <TouchableOpacity
                    style={[styles.primaryBtn, { marginTop: 12, backgroundColor: theme.colors.primary }]}
                    onPress={() => router.push("/SignInScreen")}
                >
                    <Text style={styles.primaryBtnText}>Sign In</Text>
                </TouchableOpacity>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            {/* Header */}
            <View style={[styles.headerBar, { borderBottomColor: theme.colors.cardBorder }]}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    activeOpacity={0.7}
                    style={[styles.navBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                >
                    <IconChevronBack size={18} color={theme.colors.text} />
                </TouchableOpacity>

                <View style={styles.headerTitleWrap}>
                    <Text style={[styles.headerTitle, { color: theme.colors.text }]}>Transactions</Text>
                    <Text style={[styles.headerSubtitle, { color: theme.colors.muted }]}>
                        {filtered.length} {filtered.length === 1 ? "entry" : "entries"}
                    </Text>
                </View>

                <View style={styles.headerRightActions}>
                    <TouchableOpacity
                        onPress={() => setFilterOpen(true)}
                        activeOpacity={0.7}
                        style={[
                            styles.navBtn,
                            { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder },
                            hasActiveFilters && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryGlow },
                        ]}
                    >
                        <IconFilter size={18} color={hasActiveFilters ? theme.colors.primary : theme.colors.textSecondary} />
                        {hasActiveFilters && <View style={[styles.filterBadgeDot, { backgroundColor: theme.colors.primary }]} />}
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={triggerExportOptions}
                        activeOpacity={0.7}
                        style={[styles.navBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                    >
                        <IconDownload size={18} color={theme.colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            </View>

            {/* Segmented View Mode Control */}
            <View style={[styles.segmentedContainer, { backgroundColor: theme.colors.surfaceElevated }]}>
                {VIEW_MODES.map((m) => {
                    const active = viewMode === m;
                    return (
                        <TouchableOpacity
                            key={m}
                            onPress={() => setViewMode(m)}
                            activeOpacity={0.8}
                            style={[
                                styles.segmentItem,
                                active && [styles.segmentItemActive, { backgroundColor: theme.colors.surface, shadowColor: "#000" }],
                            ]}
                        >
                            <Text
                                style={[
                                    styles.segmentText,
                                    { color: active ? theme.colors.text : theme.colors.muted },
                                    active && { fontWeight: "800" },
                                ]}
                            >
                                {m.charAt(0).toUpperCase() + m.slice(1)}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {/* Inline Search & Quick Filter Pills */}
            <View style={styles.inlineSearchWrap}>
                <View style={[styles.inlineSearchBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                    <IconSearch size={16} color={theme.colors.muted} />
                    <TextInput
                        placeholder="Search merchant, category, or SMS..."
                        placeholderTextColor={theme.colors.muted}
                        style={[styles.inlineSearchInput, { color: theme.colors.text }]}
                        value={filters.search}
                        onChangeText={(t) => setFilters((s) => ({ ...s, search: t }))}
                    />
                    {filters.search ? (
                        <TouchableOpacity onPress={() => setFilters((s) => ({ ...s, search: "" }))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <IconClose size={14} color={theme.colors.muted} />
                        </TouchableOpacity>
                    ) : null}
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChipRow}>
                    {[
                        {
                            label: "All",
                            active: !filters.type && !filters.from && !filters.to,
                            onPress: () => setFilters((s) => ({ ...s, type: "", from: "", to: "" })),
                        },
                        {
                            label: "This Month",
                            active:
                                filters.from === toLocalISO(startOfMonth(new Date())) &&
                                filters.to === toLocalISO(endOfMonth(new Date())),
                            onPress: () =>
                                setFilters((s) => ({
                                    ...s,
                                    from: toLocalISO(startOfMonth(new Date())),
                                    to: toLocalISO(endOfMonth(new Date())),
                                })),
                        },
                        {
                            label: "🔴 Debits",
                            active: filters.type === "debit",
                            onPress: () => setFilters((s) => ({ ...s, type: s.type === "debit" ? "" : "debit" })),
                        },
                        {
                            label: "🟢 Credits",
                            active: filters.type === "credit",
                            onPress: () => setFilters((s) => ({ ...s, type: s.type === "credit" ? "" : "credit" })),
                        },
                    ].map((chip) => (
                        <TouchableOpacity
                            key={chip.label}
                            activeOpacity={0.8}
                            onPress={chip.onPress}
                            style={[
                                styles.quickChip,
                                { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder },
                                chip.active && { backgroundColor: theme.colors.primaryGlow, borderColor: theme.colors.primary },
                            ]}
                        >
                            <Text style={[styles.quickChipText, { color: chip.active ? theme.colors.primary : theme.colors.textSecondary }]}>
                                {chip.label}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </ScrollView>
            </View>

            {/* Active Filters Pill Bar */}
            {hasActiveFilters && (
                <View style={styles.filterPillRow}>
                    <View style={[styles.activeFilterPill, { backgroundColor: theme.colors.surface, borderColor: theme.colors.primary }]}>
                        <Text style={[styles.activeFilterPillText, { color: theme.colors.primary }]} numberOfLines={1}>
                            Filtered view active
                        </Text>
                        <TouchableOpacity onPress={clearFilters} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <IconClose size={14} color={theme.colors.primary} />
                        </TouchableOpacity>
                    </View>
                </View>
            )}

            {/* View Content */}
            <View style={styles.contentWrap}>
                {viewMode === "timeline" && (
                    <SectionList
                        sections={sections}
                        keyExtractor={(item) => item.id}
                        showsVerticalScrollIndicator={false}
                        ListEmptyComponent={
                            <View style={[styles.emptyBox, { borderColor: theme.colors.cardBorder }]}>
                                <Text style={styles.emptyIcon}>📂</Text>
                                <Text style={[styles.emptyMsg, { color: theme.colors.text }]}>No transactions found</Text>
                                <Text style={[styles.emptyHint, { color: theme.colors.muted }]}>
                                    Try adjusting your filters or add a new transaction.
                                </Text>
                            </View>
                        }
                        renderSectionHeader={({ section: { title } }) => (
                            <View style={styles.sectionHeader}>
                                <Text style={[styles.sectionHeaderText, { color: theme.colors.muted }]}>
                                    {title}
                                </Text>
                            </View>
                        )}
                        renderItem={({ item }) => {
                            const isCredit = item.type === "credit";
                            const emoji = CATEGORY_ICONS[item.category || "Other"] || "💸";

                            return (
                                <TouchableOpacity
                                    activeOpacity={0.75}
                                    onPress={() => setSelectedExpense(item)}
                                    style={[styles.itemCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                                >
                                    <View style={[styles.catCircle, { backgroundColor: theme.colors.surfaceElevated }]}>
                                        <Text style={{ fontSize: 20 }}>{emoji}</Text>
                                    </View>

                                    <View style={styles.itemMain}>
                                        <Text style={[styles.itemTitle, { color: theme.colors.text }]} numberOfLines={1}>
                                            {item.description}
                                        </Text>
                                        <Text style={[styles.itemSub, { color: theme.colors.muted }]}>
                                            {item.category || "Other"} • {item.date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                        </Text>
                                    </View>

                                    <View style={styles.itemRight}>
                                        <Text
                                            style={[
                                                styles.itemAmount,
                                                { color: isCredit ? theme.colors.emerald : theme.colors.rose },
                                            ]}
                                        >
                                            {isCredit ? "+" : "-"}₹{formatIndianCurrency(item.amount, 2)}
                                        </Text>
                                        {item.paymentMethod ? (
                                            <Text style={[styles.itemPayBadge, { color: theme.colors.muted }]}>
                                                {item.paymentMethod}
                                            </Text>
                                        ) : null}
                                    </View>
                                </TouchableOpacity>
                            );
                        }}
                        contentContainerStyle={{ paddingBottom: 100, paddingHorizontal: 16 }}
                    />
                )}

                {viewMode === "monthly" && (
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
                        {monthly.map((m) => {
                            const start = startOfMonth(m.monthDate);
                            const end = endOfMonth(m.monthDate);
                            const startISO = toLocalISO(start);
                            const endISO = toLocalISO(end);
                            const net = m.totalCredits - m.totalDebits;

                            return (
                                <TouchableOpacity
                                    key={m.key}
                                    activeOpacity={0.85}
                                    onPress={() => {
                                        setFilters((s) => ({ ...s, from: startISO, to: endISO }));
                                        setViewMode("timeline");
                                    }}
                                    style={[styles.aggregateCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                                >
                                    <View style={styles.aggHeader}>
                                        <View>
                                            <Text style={[styles.aggTitle, { color: theme.colors.text }]}>
                                                {monthLabel(m.monthDate)}
                                            </Text>
                                            <Text style={[styles.aggSub, { color: theme.colors.muted }]}>
                                                {formatShortDate(start)} – {formatShortDate(end)}
                                            </Text>
                                        </View>
                                        <IconChevronRight size={18} color={theme.colors.muted} />
                                    </View>

                                    <View style={[styles.aggBreakdown, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                        <View style={styles.aggStat}>
                                            <Text style={[styles.aggStatLabel, { color: theme.colors.rose }]}>Debited</Text>
                                            <Text style={[styles.aggStatVal, { color: theme.colors.rose }]}>
                                                -₹{formatIndianCurrency(m.totalDebits, 0)}
                                            </Text>
                                        </View>
                                        <View style={[styles.aggStatDivider, { backgroundColor: theme.colors.cardBorder }]} />
                                        <View style={styles.aggStat}>
                                            <Text style={[styles.aggStatLabel, { color: theme.colors.emerald }]}>Credited</Text>
                                            <Text style={[styles.aggStatVal, { color: theme.colors.emerald }]}>
                                                +₹{formatIndianCurrency(m.totalCredits, 0)}
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={styles.aggFooter}>
                                        <Text style={[styles.aggCount, { color: theme.colors.muted }]}>
                                            {m.count} {m.count === 1 ? "transaction" : "transactions"}
                                        </Text>
                                        <Text
                                            style={[
                                                styles.aggNet,
                                                { color: net >= 0 ? theme.colors.emerald : theme.colors.rose },
                                            ]}
                                        >
                                            Net: {net >= 0 ? "+" : "-"}₹{formatIndianCurrency(Math.abs(net), 0)}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                        {monthly.length === 0 && (
                            <Text style={[styles.emptyMsg, { color: theme.colors.muted, textAlign: "center", marginTop: 40 }]}>
                                No monthly aggregate data available.
                            </Text>
                        )}
                    </ScrollView>
                )}

                {viewMode === "weekly" && (
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
                        {weekly.map((w) => {
                            const net = w.totalCredits - w.totalDebits;
                            return (
                                <TouchableOpacity
                                    key={w.key}
                                    activeOpacity={0.85}
                                    onPress={() => {
                                        const startISO = toLocalISO(w.start);
                                        const endISO = toLocalISO(w.end);
                                        setFilters((s) => ({ ...s, from: startISO, to: endISO }));
                                        setViewMode("timeline");
                                    }}
                                    style={[styles.aggregateCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                                >
                                    <View style={styles.aggHeader}>
                                        <View>
                                            <Text style={[styles.aggTitle, { color: theme.colors.text }]}>
                                                {formatShortDate(w.start)} – {formatShortDate(w.end)}
                                            </Text>
                                            <Text style={[styles.aggSub, { color: theme.colors.muted }]}>
                                                {w.count} transactions
                                            </Text>
                                        </View>
                                        <IconChevronRight size={18} color={theme.colors.muted} />
                                    </View>

                                    <View style={[styles.aggBreakdown, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                        <View style={styles.aggStat}>
                                            <Text style={[styles.aggStatLabel, { color: theme.colors.rose }]}>Debited</Text>
                                            <Text style={[styles.aggStatVal, { color: theme.colors.rose }]}>
                                                -₹{formatIndianCurrency(w.totalDebits, 0)}
                                            </Text>
                                        </View>
                                        <View style={[styles.aggStatDivider, { backgroundColor: theme.colors.cardBorder }]} />
                                        <View style={styles.aggStat}>
                                            <Text style={[styles.aggStatLabel, { color: theme.colors.emerald }]}>Credited</Text>
                                            <Text style={[styles.aggStatVal, { color: theme.colors.emerald }]}>
                                                +₹{formatIndianCurrency(w.totalCredits, 0)}
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={styles.aggFooter}>
                                        <Text style={[styles.aggCount, { color: theme.colors.muted }]}>Tap to view timeline</Text>
                                        <Text
                                            style={[
                                                styles.aggNet,
                                                { color: net >= 0 ? theme.colors.emerald : theme.colors.rose },
                                            ]}
                                        >
                                            Net: {net >= 0 ? "+" : "-"}₹{formatIndianCurrency(Math.abs(net), 0)}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                        {weekly.length === 0 && (
                            <Text style={[styles.emptyMsg, { color: theme.colors.muted, textAlign: "center", marginTop: 40 }]}>
                                No weekly data available.
                            </Text>
                        )}
                    </ScrollView>
                )}

                {viewMode === "calendar" && (
                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 100 }}>
                        <View style={[styles.calendarPanel, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                            <View style={styles.calMonthNav}>
                                <TouchableOpacity onPress={prevMonth} style={[styles.calNavBtn, { backgroundColor: theme.colors.surface }]}>
                                    <IconChevronBack size={16} color={theme.colors.text} />
                                </TouchableOpacity>
                                <Text style={[styles.calMonthLabel, { color: theme.colors.text }]}>
                                    {monthLabel(new Date(calYear, calMonth, 1))}
                                </Text>
                                <TouchableOpacity onPress={nextMonth} style={[styles.calNavBtn, { backgroundColor: theme.colors.surface }]}>
                                    <IconChevronRight size={16} color={theme.colors.text} />
                                </TouchableOpacity>
                            </View>

                            <Text style={[styles.calHint, { color: theme.colors.muted }]}>
                                Tap any active date to view entries for that day
                            </Text>

                            {renderCalendarGrid(calYear, calMonth, filtered)}
                        </View>
                    </ScrollView>
                )}
            </View>

            {/* Filter Bottom Sheet Modal */}
            <Modal visible={filterOpen} animationType="slide" transparent onRequestClose={() => setFilterOpen(false)}>
                <TouchableWithoutFeedback onPress={() => setFilterOpen(false)}>
                    <View style={styles.modalBackdrop}>
                        <TouchableWithoutFeedback>
                            <View style={[styles.sheetCard, { backgroundColor: theme.colors.card }]}>
                                <View style={styles.sheetHandle} />
                                <View style={styles.sheetHeader}>
                                    <Text style={[styles.sheetTitle, { color: theme.colors.text }]}>Filter Transactions</Text>
                                    <TouchableOpacity onPress={clearFilters}>
                                        <Text style={[styles.clearBtnText, { color: theme.colors.primary }]}>Reset</Text>
                                    </TouchableOpacity>
                                </View>

                                {/* Entry Type Selector */}
                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>TYPE</Text>
                                <View style={[styles.typeSegment, { backgroundColor: theme.colors.surfaceElevated }]}>
                                    {[
                                        { key: "all", label: "All" },
                                        { key: "debit", label: "Debit" },
                                        { key: "credit", label: "Credit" },
                                    ].map((t) => {
                                        const active = (filters.type || "all") === t.key;
                                        return (
                                            <TouchableOpacity
                                                key={t.key}
                                                onPress={() => setFilters((s) => ({ ...s, type: t.key === "all" ? "" : t.key }))}
                                                style={[
                                                    styles.typeSegmentItem,
                                                    active && { backgroundColor: theme.colors.primary },
                                                ]}
                                            >
                                                <Text style={[styles.typeSegmentText, { color: active ? "#FFFFFF" : theme.colors.muted }]}>
                                                    {t.label}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>

                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>SEARCH KEYWORDS</Text>
                                <TextInput
                                    placeholder="Search description, tag or note"
                                    placeholderTextColor={theme.colors.muted}
                                    style={[styles.inputField, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                    value={filters.search}
                                    onChangeText={(t) => setFilters((s) => ({ ...s, search: t }))}
                                />

                                <View style={{ flexDirection: "row", gap: 10 }}>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>CATEGORY</Text>
                                        <TextInput
                                            placeholder="Food, Rent..."
                                            placeholderTextColor={theme.colors.muted}
                                            style={[styles.inputField, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                            value={filters.category}
                                            onChangeText={(t) => setFilters((s) => ({ ...s, category: t }))}
                                        />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>TAG</Text>
                                        <TextInput
                                            placeholder="work, personal..."
                                            placeholderTextColor={theme.colors.muted}
                                            style={[styles.inputField, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                            value={filters.tag}
                                            onChangeText={(t) => setFilters((s) => ({ ...s, tag: t }))}
                                        />
                                    </View>
                                </View>

                                {/* Date range pickers */}
                                <Text style={[styles.inputLabel, { color: theme.colors.muted }]}>DATE RANGE</Text>
                                <View style={{ flexDirection: "row", gap: 10 }}>
                                    <TouchableOpacity
                                        style={[styles.inputField, { flex: 1, backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder, justifyContent: "center" }]}
                                        onPress={() => {
                                            setFromPickerMode("date");
                                            setShowFromPicker(true);
                                        }}
                                    >
                                        <Text style={{ color: filters.from ? theme.colors.text : theme.colors.muted, fontSize: 13 }}>
                                            {filters.from ? (parseToLocalDate(filters.from)?.toLocaleDateString() ?? "From") : "From Date"}
                                        </Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[styles.inputField, { flex: 1, backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder, justifyContent: "center" }]}
                                        onPress={() => {
                                            setToPickerMode("date");
                                            setShowToPicker(true);
                                        }}
                                    >
                                        <Text style={{ color: filters.to ? theme.colors.text : theme.colors.muted, fontSize: 13 }}>
                                            {filters.to ? (parseToLocalDate(filters.to, true)?.toLocaleDateString() ?? "To") : "To Date"}
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {showFromPicker && (
                                    <DateTimePicker
                                        value={fromTemp ?? parseToLocalDate(filters.from) ?? new Date()}
                                        mode={fromPickerMode}
                                        display={Platform.OS === "ios" ? "spinner" : "default"}
                                        onChange={(e, selected) => {
                                            if (e.type === "dismissed") {
                                                setShowFromPicker(false);
                                                setFromTemp(null);
                                                return;
                                            }
                                            const sel = selected || new Date();
                                            if (fromPickerMode === "date") {
                                                setFromTemp(sel);
                                                setFromPickerMode("time");
                                                setTimeout(() => setShowFromPicker(true), 50);
                                            } else {
                                                const base = fromTemp ?? new Date();
                                                base.setHours(sel.getHours(), sel.getMinutes(), 0, 0);
                                                setFilters((s) => ({ ...s, from: base.toISOString() }));
                                                setShowFromPicker(false);
                                                setFromTemp(null);
                                                setFromPickerMode("date");
                                            }
                                        }}
                                    />
                                )}

                                {showToPicker && (
                                    <DateTimePicker
                                        value={toTemp ?? parseToLocalDate(filters.to, true) ?? new Date()}
                                        mode={toPickerMode}
                                        display={Platform.OS === "ios" ? "spinner" : "default"}
                                        onChange={(e, selected) => {
                                            if (e.type === "dismissed") {
                                                setShowToPicker(false);
                                                setToTemp(null);
                                                return;
                                            }
                                            const sel = selected || new Date();
                                            if (toPickerMode === "date") {
                                                setToTemp(sel);
                                                setToPickerMode("time");
                                                setTimeout(() => setShowToPicker(true), 50);
                                            } else {
                                                const base = toTemp ?? new Date();
                                                base.setHours(sel.getHours(), sel.getMinutes(), 59, 999);
                                                setFilters((s) => ({ ...s, to: base.toISOString() }));
                                                setShowToPicker(false);
                                                setToTemp(null);
                                                setToPickerMode("date");
                                            }
                                        }}
                                    />
                                )}

                                <TouchableOpacity
                                    activeOpacity={0.85}
                                    style={[styles.primaryBtn, { backgroundColor: theme.colors.primary, marginTop: 16 }]}
                                    onPress={() => setFilterOpen(false)}
                                >
                                    <Text style={styles.primaryBtnText}>Apply Filters</Text>
                                </TouchableOpacity>
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>

            {/* Transaction Detail Bottom Sheet Modal */}
            <Modal visible={!!selectedExpense} transparent animationType="slide" onRequestClose={() => setSelectedExpense(null)}>
                <TouchableWithoutFeedback onPress={() => setSelectedExpense(null)}>
                    <View style={styles.modalBackdrop}>
                        <TouchableWithoutFeedback>
                            <View style={[styles.sheetCard, { backgroundColor: theme.colors.card }]}>
                                <View style={styles.sheetHandle} />
                                {selectedExpense && (
                                    <>
                                        <View style={styles.detailHeaderRow}>
                                            <View style={[styles.catCircleLarge, { backgroundColor: theme.colors.surfaceElevated }]}>
                                                <Text style={{ fontSize: 26 }}>
                                                    {CATEGORY_ICONS[selectedExpense.category || "Other"] || "💸"}
                                                </Text>
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text
                                                    style={[
                                                        styles.detailAmountBig,
                                                        { color: selectedExpense.type === "credit" ? theme.colors.emerald : theme.colors.rose },
                                                    ]}
                                                >
                                                    {selectedExpense.type === "credit" ? "+" : "-"}₹{formatIndianCurrency(selectedExpense.amount, 2)}
                                                </Text>
                                                <Text style={[styles.detailTypeLabel, { color: theme.colors.muted }]}>
                                                    {selectedExpense.type === "credit" ? "🟢 Credit (Income)" : "🔴 Debit (Expense)"}
                                                </Text>
                                            </View>
                                        </View>

                                        <View style={[styles.detailInfoBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                            <View style={styles.detailRow}>
                                                <Text style={[styles.detailKey, { color: theme.colors.muted }]}>Description</Text>
                                                <Text style={[styles.detailVal, { color: theme.colors.text }]}>
                                                    {selectedExpense.description}
                                                </Text>
                                            </View>
                                            <View style={[styles.detailDivider, { backgroundColor: theme.colors.cardBorder }]} />

                                            <View style={styles.detailRow}>
                                                <Text style={[styles.detailKey, { color: theme.colors.muted }]}>Date & Time</Text>
                                                <Text style={[styles.detailVal, { color: theme.colors.text }]}>
                                                    {selectedExpense.date.toLocaleString()}
                                                </Text>
                                            </View>
                                            <View style={[styles.detailDivider, { backgroundColor: theme.colors.cardBorder }]} />

                                            <View style={styles.detailRow}>
                                                <Text style={[styles.detailKey, { color: theme.colors.muted }]}>Category</Text>
                                                <Text style={[styles.detailVal, { color: theme.colors.text }]}>
                                                    {selectedExpense.category || "Uncategorized"}
                                                </Text>
                                            </View>
                                            {selectedExpense.paymentMethod ? (
                                                <>
                                                    <View style={[styles.detailDivider, { backgroundColor: theme.colors.cardBorder }]} />
                                                    <View style={styles.detailRow}>
                                                        <Text style={[styles.detailKey, { color: theme.colors.muted }]}>Payment Method</Text>
                                                        <Text style={[styles.detailVal, { color: theme.colors.text }]}>
                                                            {selectedExpense.paymentMethod}
                                                        </Text>
                                                    </View>
                                                </>
                                            ) : null}
                                        </View>

                                        {/* Original SMS Record (if captured from SMS) */}
                                        {(selectedExpense.meta?.rawSmsBody || selectedExpense.meta?.messageBodySnippet) && (
                                            <View style={[styles.smsRecordBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                                <View style={styles.smsRecordHeader}>
                                                    <Text style={[styles.smsRecordLabel, { color: theme.colors.primary }]}>
                                                        📩 ORIGINAL SMS {selectedExpense.meta?.sender ? `• ${selectedExpense.meta.sender}` : ""}
                                                    </Text>
                                                    {selectedExpense.meta?.smsTimestamp ? (
                                                        <Text style={[styles.smsRecordTime, { color: theme.colors.muted }]}>
                                                            {new Date(selectedExpense.meta.smsTimestamp).toLocaleString([], {
                                                                month: "short",
                                                                day: "numeric",
                                                                hour: "2-digit",
                                                                minute: "2-digit",
                                                            })}
                                                        </Text>
                                                    ) : null}
                                                </View>
                                                <Text style={[styles.smsRecordBody, { color: theme.colors.textSecondary }]} selectable>
                                                    {selectedExpense.meta?.rawSmsBody || selectedExpense.meta?.messageBodySnippet}
                                                </Text>
                                            </View>
                                        )}

                                        {/* Tags */}
                                        {(selectedExpense.tags || []).length > 0 && (
                                            <View style={styles.tagWrap}>
                                                {(selectedExpense.tags || []).map((t) => (
                                                    <View key={t} style={[styles.tagPill, { backgroundColor: theme.colors.surfaceElevated }]}>
                                                        <Text style={[styles.tagPillText, { color: theme.colors.textSecondary }]}>#{t}</Text>
                                                    </View>
                                                ))}
                                            </View>
                                        )}

                                        {selectedExpense.photoUri ? (
                                            <Image source={{ uri: selectedExpense.photoUri }} style={styles.receiptPhoto} />
                                        ) : null}

                                        {/* Action buttons */}
                                        <View style={styles.detailActionsRow}>
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                style={[styles.actionBtnPrimary, { backgroundColor: theme.colors.primary }]}
                                                onPress={() => onEditExpense(selectedExpense)}
                                            >
                                                <Text style={styles.actionBtnPrimaryText}>Edit</Text>
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                style={[styles.actionBtnDelete, { borderColor: theme.colors.danger + "40" }]}
                                                onPress={() => onDeleteExpense(selectedExpense)}
                                            >
                                                <Text style={[styles.actionBtnDeleteText, { color: theme.colors.danger }]}>Delete</Text>
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                style={[styles.actionBtnClose, { backgroundColor: theme.colors.surfaceElevated }]}
                                                onPress={() => setSelectedExpense(null)}
                                            >
                                                <Text style={[styles.actionBtnCloseText, { color: theme.colors.text }]}>Close</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </>
                                )}
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>
        </SafeAreaView>
    );

    function renderCalendarGrid(year: number, month: number, list: Expense[]) {
        const first = new Date(year, month, 1);
        const startDay = (first.getDay() + 6) % 7;
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        const totals: Record<number, { debits: number; credits: number }> = {};
        list.forEach((e) => {
            if (e.date.getFullYear() === year && e.date.getMonth() === month) {
                const d = e.date.getDate();
                if (!totals[d]) totals[d] = { debits: 0, credits: 0 };
                if (e.type === "credit") {
                    totals[d].credits += e.amount;
                } else {
                    totals[d].debits += e.amount;
                }
            }
        });

        const cells: React.ReactNode[] = [];

        for (let i = 0; i < startDay; i++) {
            cells.push(<View key={`b${i}`} style={styles.calCellEmpty} />);
        }

        for (let d = 1; d <= daysInMonth; d++) {
            const dayData = totals[d] || { debits: 0, credits: 0 };
            const net = dayData.credits - dayData.debits;
            const hasActivity = dayData.credits > 0 || dayData.debits > 0;

            cells.push(
                <TouchableOpacity
                    key={d}
                    style={styles.calCellTouchable}
                    onPress={() => onCalendarDatePress(d)}
                    activeOpacity={0.75}
                >
                    <View
                        style={[
                            styles.calCell,
                            { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder },
                            hasActivity && { borderColor: theme.colors.primary },
                        ]}
                    >
                        <Text style={[styles.calDateNum, { color: theme.colors.text }]}>{d}</Text>
                        {hasActivity && (
                            <Text
                                style={[
                                    styles.calCellAmount,
                                    { color: net >= 0 ? theme.colors.emerald : theme.colors.rose },
                                ]}
                                numberOfLines={1}
                            >
                                {net >= 0 ? "+" : "-"}₹{formatIndianCurrency(Math.abs(net), 0)}
                            </Text>
                        )}
                    </View>
                </TouchableOpacity>
            );
        }

        while (cells.length % 7 !== 0) {
            cells.push(<View key={`t${cells.length}`} style={styles.calCellEmpty} />);
        }

        const rows: React.ReactNode[] = [];
        for (let i = 0; i < cells.length; i += 7) {
            rows.push(
                <View key={`r${i}`} style={styles.calRow}>
                    {cells.slice(i, i + 7)}
                </View>
            );
        }

        return <View style={{ paddingVertical: 8 }}>{rows}</View>;
    }
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    center: {
        justifyContent: "center",
        alignItems: "center",
    },
    headerBar: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    navBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    filterBadgeDot: {
        position: "absolute",
        top: 6,
        right: 6,
        width: 7,
        height: 7,
        borderRadius: 4,
    },
    headerTitleWrap: {
        flex: 1,
        alignItems: "center",
    },
    headerTitle: {
        fontSize: 17,
        fontWeight: "800",
        letterSpacing: -0.3,
    },
    headerSubtitle: {
        fontSize: 11,
        marginTop: 1,
        fontWeight: "500",
    },
    headerRightActions: {
        flexDirection: "row",
        gap: 8,
    },
    segmentedContainer: {
        flexDirection: "row",
        marginHorizontal: 16,
        marginVertical: 12,
        borderRadius: 14,
        padding: 3,
    },
    segmentItem: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 11,
        alignItems: "center",
    },
    segmentItemActive: {
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
        elevation: 2,
    },
    segmentText: {
        fontSize: 12,
        fontWeight: "600",
    },
    filterPillRow: {
        paddingHorizontal: 16,
        marginBottom: 8,
    },
    activeFilterPill: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 20,
        borderWidth: 1,
    },
    activeFilterPillText: {
        fontSize: 12,
        fontWeight: "700",
    },
    contentWrap: {
        flex: 1,
    },
    sectionHeader: {
        paddingVertical: 8,
        paddingHorizontal: 4,
    },
    sectionHeaderText: {
        fontSize: 12,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.5,
    },
    itemCard: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
        marginBottom: 8,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
    },
    catCircle: {
        width: 42,
        height: 42,
        borderRadius: 13,
        alignItems: "center",
        justifyContent: "center",
        marginRight: 12,
    },
    catCircleLarge: {
        width: 52,
        height: 52,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
        marginRight: 14,
    },
    itemMain: {
        flex: 1,
    },
    itemTitle: {
        fontSize: 15,
        fontWeight: "700",
        marginBottom: 2,
    },
    itemSub: {
        fontSize: 12,
        fontWeight: "500",
    },
    itemRight: {
        alignItems: "flex-end",
    },
    itemAmount: {
        fontSize: 16,
        fontWeight: "800",
    },
    itemPayBadge: {
        fontSize: 11,
        fontWeight: "500",
        marginTop: 2,
    },
    emptyBox: {
        borderWidth: 1,
        borderRadius: 18,
        padding: 32,
        alignItems: "center",
        marginTop: 40,
    },
    emptyIcon: {
        fontSize: 40,
        marginBottom: 8,
    },
    emptyMsg: {
        fontSize: 16,
        fontWeight: "800",
        marginBottom: 4,
    },
    emptyHint: {
        fontSize: 13,
        textAlign: "center",
    },
    emptyTitle: {
        fontSize: 18,
        fontWeight: "800",
        marginBottom: 8,
    },
    aggregateCard: {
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
    aggHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 12,
    },
    aggTitle: {
        fontSize: 15,
        fontWeight: "800",
    },
    aggSub: {
        fontSize: 12,
        marginTop: 2,
    },
    aggBreakdown: {
        flexDirection: "row",
        borderRadius: 12,
        borderWidth: 1,
        padding: 10,
        marginBottom: 12,
    },
    aggStat: {
        flex: 1,
        alignItems: "center",
    },
    aggStatLabel: {
        fontSize: 11,
        fontWeight: "600",
        marginBottom: 2,
    },
    aggStatVal: {
        fontSize: 14,
        fontWeight: "800",
    },
    aggStatDivider: {
        width: 1,
    },
    aggFooter: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    aggCount: {
        fontSize: 12,
    },
    aggNet: {
        fontSize: 15,
        fontWeight: "800",
    },
    calendarPanel: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 16,
    },
    calMonthNav: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 8,
    },
    calNavBtn: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    calMonthLabel: {
        fontSize: 16,
        fontWeight: "800",
    },
    calHint: {
        fontSize: 12,
        textAlign: "center",
        marginBottom: 14,
    },
    calRow: {
        flexDirection: "row",
        marginBottom: 6,
    },
    calCellTouchable: {
        flex: 1,
        marginHorizontal: 3,
    },
    calCell: {
        borderRadius: 12,
        borderWidth: 1,
        paddingVertical: 8,
        paddingHorizontal: 4,
        alignItems: "center",
        justifyContent: "center",
        minHeight: 64,
    },
    calCellEmpty: {
        flex: 1,
        marginHorizontal: 3,
        minHeight: 64,
    },
    calDateNum: {
        fontSize: 13,
        fontWeight: "800",
    },
    calCellAmount: {
        fontSize: 10,
        fontWeight: "800",
        marginTop: 4,
    },
    modalBackdrop: {
        flex: 1,
        justifyContent: "flex-end",
        backgroundColor: "rgba(0, 0, 0, 0.5)",
    },
    sheetCard: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 36,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
        elevation: 20,
    },
    sheetHandle: {
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: "rgba(148, 163, 184, 0.4)",
        alignSelf: "center",
        marginBottom: 16,
    },
    sheetHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },
    sheetTitle: {
        fontSize: 18,
        fontWeight: "800",
    },
    clearBtnText: {
        fontSize: 14,
        fontWeight: "700",
    },
    inputLabel: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.5,
        marginBottom: 6,
        marginTop: 10,
    },
    typeSegment: {
        flexDirection: "row",
        borderRadius: 12,
        padding: 3,
        marginBottom: 6,
    },
    typeSegmentItem: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 9,
        alignItems: "center",
    },
    typeSegmentText: {
        fontSize: 13,
        fontWeight: "700",
    },
    inputField: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 14,
    },
    primaryBtn: {
        paddingVertical: 14,
        borderRadius: 14,
        alignItems: "center",
    },
    primaryBtnText: {
        color: "#FFFFFF",
        fontSize: 15,
        fontWeight: "800",
    },
    detailHeaderRow: {
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 18,
    },
    detailAmountBig: {
        fontSize: 26,
        fontWeight: "900",
    },
    detailTypeLabel: {
        fontSize: 12,
        fontWeight: "600",
        marginTop: 2,
    },
    detailInfoBox: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 14,
        marginBottom: 14,
    },
    detailRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        paddingVertical: 4,
    },
    detailDivider: {
        height: StyleSheet.hairlineWidth,
        marginVertical: 6,
    },
    detailKey: {
        fontSize: 13,
        fontWeight: "500",
    },
    detailVal: {
        fontSize: 13,
        fontWeight: "700",
        flexShrink: 1,
        textAlign: "right",
        marginLeft: 12,
    },
    inlineSearchWrap: {
        paddingHorizontal: 16,
        marginBottom: 8,
        gap: 8,
    },
    inlineSearchBox: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 8,
    },
    inlineSearchInput: {
        flex: 1,
        fontSize: 14,
        padding: 0,
    },
    quickChipRow: {
        gap: 8,
    },
    quickChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
    },
    quickChipText: {
        fontSize: 12,
        fontWeight: "700",
    },
    smsRecordBox: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 12,
        marginBottom: 14,
    },
    smsRecordHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 6,
        gap: 8,
    },
    smsRecordLabel: {
        fontSize: 10,
        fontWeight: "800",
        letterSpacing: 0.5,
        flexShrink: 1,
    },
    smsRecordTime: {
        fontSize: 11,
        fontWeight: "500",
    },
    smsRecordBody: {
        fontSize: 12,
        lineHeight: 18,
    },
    tagWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
        marginBottom: 14,
    },
    tagPill: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
    },
    tagPillText: {
        fontSize: 12,
        fontWeight: "600",
    },
    receiptPhoto: {
        width: "100%",
        height: 180,
        borderRadius: 12,
        marginBottom: 14,
    },
    detailActionsRow: {
        flexDirection: "row",
        gap: 10,
        marginTop: 4,
    },
    actionBtnPrimary: {
        flex: 1,
        paddingVertical: 13,
        borderRadius: 12,
        alignItems: "center",
    },
    actionBtnPrimaryText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 14,
    },
    actionBtnDelete: {
        flex: 1,
        paddingVertical: 13,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
    },
    actionBtnDeleteText: {
        fontWeight: "800",
        fontSize: 14,
    },
    actionBtnClose: {
        paddingHorizontal: 16,
        paddingVertical: 13,
        borderRadius: 12,
        alignItems: "center",
    },
    actionBtnCloseText: {
        fontWeight: "700",
        fontSize: 14,
    },
});
