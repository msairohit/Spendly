import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation } from "@react-navigation/native";
import { router } from "expo-router";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import AppHeader from "./components/AppHeader";
import { IconCalendar, IconChevronRight, IconRefresh, IconTag } from "./components/Icons";
import { useExpenses } from "./ExpensesProvider";
import { useTheme } from "./theme";
import { formatIndianCurrency } from "./utils/format";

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

export default function CategoryTagTrends() {
    const { expenses, loading } = useExpenses();
    const nav: any = useNavigation();
    const { theme } = useTheme();

    const now = new Date();
    const defaultFrom = toLocalISO(new Date(now.getFullYear(), now.getMonth(), 1));
    const defaultTo = toLocalISO(new Date(now.getFullYear(), now.getMonth(), now.getDate()));

    const [fromISO, setFromISO] = useState<string>(defaultFrom);
    const [toISO, setToISO] = useState<string>(defaultTo);

    const [showFromPicker, setShowFromPicker] = useState(false);
    const [showToPicker, setShowToPicker] = useState(false);
    const [fromPickerMode, setFromPickerMode] = useState<"date" | "time">("date");
    const [toPickerMode, setToPickerMode] = useState<"date" | "time">("date");
    const [fromTemp, setFromTemp] = useState<Date | null>(null);
    const [toTemp, setToTemp] = useState<Date | null>(null);

    const [activeTab, setActiveTab] = useState<"debit" | "credit">("debit");

    const fromDate = parseToLocalDate(fromISO);
    const toDate = parseToLocalDate(toISO, true);
    const filtered = useMemo(() => {
        if (!fromDate || !toDate) return [];
        return expenses.filter((e) => e.date >= fromDate && e.date <= toDate && (e.type || "debit") === activeTab);
    }, [expenses, fromDate, toDate, activeTab]);

    const categories = useMemo(() => {
        const map = new Map<string, number>();
        filtered.forEach((e) => {
            const key = e.category || "Uncategorized";
            map.set(key, (map.get(key) || 0) + e.amount);
        });
        return Array.from(map.entries())
            .map(([k, v]) => ({ category: k, total: v }))
            .sort((a, b) => b.total - a.total)
            .slice(0, 6);
    }, [filtered]);

    const tags = useMemo(() => {
        const map = new Map<string, number>();
        filtered.forEach((e) => {
            (e.tags || []).forEach((t) => {
                if (!t) return;
                map.set(t, (map.get(t) || 0) + e.amount);
            });
        });
        return Array.from(map.entries())
            .map(([k, v]) => ({ tag: k, total: v }))
            .sort((a, b) => b.total - a.total);
    }, [filtered]);

    const totalAll = filtered.reduce((s, e) => s + e.amount, 0) || 1;

    function goToCategory(start: Date, end: Date, category: string) {
        try {
            if (nav && typeof nav.navigate === "function") {
                nav.navigate("ExpensesScreen", { filters: { from: toLocalISO(start), to: toLocalISO(end), category } });
                return;
            }
        } catch (e) {}
        try {
            router.push(`/ExpensesScreen?from=${encodeURIComponent(toLocalISO(start))}&to=${encodeURIComponent(toLocalISO(end))}&category=${encodeURIComponent(category)}` as any);
        } catch (e) {}
    }

    function goToTag(start: Date, end: Date, tag: string) {
        try {
            if (nav && typeof nav.navigate === "function") {
                nav.navigate("ExpensesScreen", { filters: { from: toLocalISO(start), to: toLocalISO(end), tag } });
                return;
            }
        } catch (e) {}
        try {
            router.push(`/ExpensesScreen?from=${encodeURIComponent(toLocalISO(start))}&to=${encodeURIComponent(toLocalISO(end))}&tag=${encodeURIComponent(tag)}` as any);
        } catch (e) {}
    }

    if (loading) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <AppHeader title="Insights" subtitle="Categories & Tags Breakdown" onBack={() => router.back()} />

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                {/* Date range filter card */}
                <View style={[styles.panelCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                    <Text style={[styles.cardHeading, { color: theme.colors.text }]}>Active Period</Text>
                    <View style={styles.dateRow}>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            style={[styles.dateBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                            onPress={() => {
                                setFromPickerMode("date");
                                setShowFromPicker(true);
                            }}
                        >
                            <Text style={[styles.dateLabel, { color: theme.colors.muted }]}>From</Text>
                            <Text style={[styles.dateVal, { color: theme.colors.text }]}>{fromISO}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.8}
                            style={[styles.dateBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                            onPress={() => {
                                setToPickerMode("date");
                                setShowToPicker(true);
                            }}
                        >
                            <Text style={[styles.dateLabel, { color: theme.colors.muted }]}>To</Text>
                            <Text style={[styles.dateVal, { color: theme.colors.text }]}>{toISO}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.8}
                            style={[styles.resetBtn, { backgroundColor: theme.colors.surfaceElevated }]}
                            onPress={() => {
                                setFromISO(defaultFrom);
                                setToISO(defaultTo);
                            }}
                        >
                            <IconRefresh size={16} color={theme.colors.primary} />
                        </TouchableOpacity>
                    </View>

                    {showFromPicker && (
                        <DateTimePicker
                            value={fromTemp ?? parseToLocalDate(fromISO) ?? new Date()}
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
                                    const base = fromTemp ?? new Date(sel.getFullYear(), sel.getMonth(), sel.getDate());
                                    base.setHours(sel.getHours(), sel.getMinutes(), 0, 0);
                                    setFromISO(toLocalISO(base));
                                    setShowFromPicker(false);
                                    setFromTemp(null);
                                    setFromPickerMode("date");
                                }
                            }}
                        />
                    )}

                    {showToPicker && (
                        <DateTimePicker
                            value={toTemp ?? parseToLocalDate(toISO, true) ?? new Date()}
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
                                    const base = toTemp ?? new Date(sel.getFullYear(), sel.getMonth(), sel.getDate());
                                    base.setHours(sel.getHours(), sel.getMinutes(), 59, 999);
                                    setToISO(toLocalISO(base));
                                    setShowToPicker(false);
                                    setToTemp(null);
                                    setToPickerMode("date");
                                }
                            }}
                        />
                    )}
                </View>

                {/* Tab switcher: Debit / Credit */}
                <View style={[styles.tabSegment, { backgroundColor: theme.colors.surfaceElevated }]}>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                            styles.tabBtn,
                            activeTab === "debit" && [styles.tabBtnActive, { backgroundColor: theme.colors.rose }],
                        ]}
                        onPress={() => setActiveTab("debit")}
                    >
                        <Text style={[styles.tabText, { color: activeTab === "debit" ? "#FFFFFF" : theme.colors.muted }]}>
                            🔴 Debits (Expenses)
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                            styles.tabBtn,
                            activeTab === "credit" && [styles.tabBtnActive, { backgroundColor: theme.colors.emerald }],
                        ]}
                        onPress={() => setActiveTab("credit")}
                    >
                        <Text style={[styles.tabText, { color: activeTab === "credit" ? "#FFFFFF" : theme.colors.muted }]}>
                            🟢 Credits (Income)
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* Top Categories */}
                <View style={[styles.panelCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder, marginTop: 14 }]}>
                    <View style={styles.cardHeaderRow}>
                        <Text style={[styles.cardHeading, { color: theme.colors.text }]}>Top Categories</Text>
                        <Text style={[styles.totalSum, { color: activeTab === "debit" ? theme.colors.rose : theme.colors.emerald }]}>
                            Total: ₹{formatIndianCurrency(totalAll === 1 ? 0 : totalAll, 0)}
                        </Text>
                    </View>

                    {categories.length === 0 ? (
                        <Text style={[styles.emptyNotice, { color: theme.colors.muted }]}>No activity found for this period</Text>
                    ) : (
                        categories.map((c, idx) => {
                            const pct = Math.round((c.total / totalAll) * 100);
                            const emoji = CATEGORY_ICONS[c.category] || "📦";
                            const barColor = theme.colors.palette[idx % theme.colors.palette.length];

                            return (
                                <TouchableOpacity
                                    key={c.category}
                                    activeOpacity={0.8}
                                    style={styles.categoryItem}
                                    onPress={() => {
                                        const start = parseToLocalDate(fromISO) || new Date();
                                        const end = parseToLocalDate(toISO, true) || new Date();
                                        goToCategory(start, end, c.category);
                                    }}
                                >
                                    <View style={styles.categoryItemTop}>
                                        <View style={styles.categoryNameWrap}>
                                            <Text style={{ fontSize: 18, marginRight: 8 }}>{emoji}</Text>
                                            <Text style={[styles.catName, { color: theme.colors.text }]}>{c.category}</Text>
                                        </View>
                                        <Text style={[styles.catTotal, { color: theme.colors.text }]}>
                                            ₹{formatIndianCurrency(c.total, 0)}{" "}
                                            <Text style={[styles.catPct, { color: theme.colors.muted }]}>({pct}%)</Text>
                                        </Text>
                                    </View>
                                    <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
                                        <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                                    </View>
                                </TouchableOpacity>
                            );
                        })
                    )}
                </View>

                {/* Tags Section */}
                <View style={[styles.panelCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder, marginTop: 14 }]}>
                    <Text style={[styles.cardHeading, { color: theme.colors.text }]}>Spending by Tags</Text>
                    {tags.length === 0 ? (
                        <Text style={[styles.emptyNotice, { color: theme.colors.muted }]}>No tags found in this date range</Text>
                    ) : (
                        <View style={styles.tagsGrid}>
                            {tags.map((t, idx) => {
                                const pct = Math.round((t.total / totalAll) * 100);
                                const tagColor = theme.colors.palette[idx % theme.colors.palette.length];
                                return (
                                    <TouchableOpacity
                                        key={t.tag}
                                        activeOpacity={0.85}
                                        onPress={() => {
                                            const start = parseToLocalDate(fromISO) || new Date();
                                            const end = parseToLocalDate(toISO, true) || new Date();
                                            goToTag(start, end, t.tag);
                                        }}
                                        style={[styles.tagBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                                    >
                                        <View style={styles.tagTopRow}>
                                            <Text style={[styles.tagTitle, { color: theme.colors.text }]} numberOfLines={1}>
                                                #{t.tag}
                                            </Text>
                                            <IconChevronRight size={14} color={theme.colors.muted} />
                                        </View>
                                        <Text style={[styles.tagAmount, { color: tagColor }]}>
                                            ₹{formatIndianCurrency(t.total, 0)}
                                        </Text>
                                        <View style={[styles.tagProgressTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
                                            <View style={[styles.tagProgressFill, { width: `${pct}%`, backgroundColor: tagColor }]} />
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    center: {
        justifyContent: "center",
        alignItems: "center",
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 40,
    },
    panelCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    cardHeading: {
        fontSize: 15,
        fontWeight: "800",
        letterSpacing: -0.2,
        marginBottom: 10,
    },
    dateRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    dateBox: {
        flex: 1,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
    },
    dateLabel: {
        fontSize: 10,
        fontWeight: "600",
        textTransform: "uppercase",
    },
    dateVal: {
        fontSize: 13,
        fontWeight: "700",
        marginTop: 2,
    },
    resetBtn: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    tabSegment: {
        flexDirection: "row",
        borderRadius: 14,
        padding: 3,
        marginTop: 14,
    },
    tabBtn: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
    },
    tabBtnActive: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
        elevation: 3,
    },
    tabText: {
        fontSize: 13,
        fontWeight: "700",
    },
    cardHeaderRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 14,
    },
    totalSum: {
        fontSize: 13,
        fontWeight: "800",
    },
    emptyNotice: {
        fontSize: 13,
        textAlign: "center",
        paddingVertical: 20,
    },
    categoryItem: {
        marginBottom: 14,
    },
    categoryItemTop: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 6,
    },
    categoryNameWrap: {
        flexDirection: "row",
        alignItems: "center",
    },
    catName: {
        fontSize: 14,
        fontWeight: "700",
    },
    catTotal: {
        fontSize: 13,
        fontWeight: "800",
    },
    catPct: {
        fontSize: 11,
        fontWeight: "500",
    },
    progressTrack: {
        height: 7,
        borderRadius: 4,
        overflow: "hidden",
    },
    progressFill: {
        height: "100%",
        borderRadius: 4,
    },
    tagsGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 10,
        marginTop: 6,
    },
    tagBox: {
        width: "48%",
        borderRadius: 14,
        borderWidth: 1,
        padding: 12,
    },
    tagTopRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 6,
    },
    tagTitle: {
        fontSize: 13,
        fontWeight: "800",
        flex: 1,
    },
    tagAmount: {
        fontSize: 15,
        fontWeight: "800",
        marginBottom: 8,
    },
    tagProgressTrack: {
        height: 5,
        borderRadius: 3,
        overflow: "hidden",
    },
    tagProgressFill: {
        height: "100%",
        borderRadius: 3,
    },
});
