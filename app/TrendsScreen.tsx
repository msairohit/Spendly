import AsyncStorage from "@react-native-async-storage/async-storage";
import { useNavigation } from "@react-navigation/native";
import { router } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Animated,
    Easing,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Circle, G, Svg } from "react-native-svg";
import { useAuth } from "./AuthProvider";
import AppHeader from "./components/AppHeader";
import { IconCheck, IconChevronRight } from "./components/Icons";
import { useExpenses } from "./ExpensesProvider";
import { useTheme } from "./theme";
import { formatIndianCurrency } from "./utils/format";

export default function TrendsScreen() {
    const { user } = useAuth();
    const { expenses, loading: expensesLoading } = useExpenses();
    const nav: any = useNavigation();
    const { theme } = useTheme();
    const [limitLoading, setLimitLoading] = useState(true);
    const loading = expensesLoading || limitLoading;

    const LIMIT_KEY = "spendly_monthly_limit_v1";
    const DEFAULT_LIMIT = 20000;
    const [monthlyLimit, setMonthlyLimit] = useState<number>(DEFAULT_LIMIT);
    const [limitInput, setLimitInput] = useState<string>(String(DEFAULT_LIMIT));
    const [savedNotice, setSavedNotice] = useState(false);

    useEffect(() => {
        (async () => {
            try {
                const raw = await AsyncStorage.getItem(LIMIT_KEY);
                const v = raw ? Number(raw) : DEFAULT_LIMIT;
                if (!isFinite(v) || v <= 0) {
                    setMonthlyLimit(DEFAULT_LIMIT);
                    setLimitInput(String(DEFAULT_LIMIT));
                } else {
                    setMonthlyLimit(v);
                    setLimitInput(String(v));
                }
            } catch (e) {
                setMonthlyLimit(DEFAULT_LIMIT);
                setLimitInput(String(DEFAULT_LIMIT));
            } finally {
                setLimitLoading(false);
            }
        })();
    }, []);

    async function saveLimit() {
        const v = Number(limitInput.replace(/[^0-9.]/g, "")) || 0;
        const final = v > 0 ? v : DEFAULT_LIMIT;
        setMonthlyLimit(final);
        try {
            await AsyncStorage.setItem(LIMIT_KEY, String(final));
            setSavedNotice(true);
            setTimeout(() => setSavedNotice(false), 2000);
        } catch (e) {
            console.warn("save limit failed", e);
        }
    }

    // Last 12 months totals
    const monthsLast12 = useMemo(() => {
        const now = new Date();
        const ref = new Date(Math.min(now.getTime(), Date.now()));
        const arr: { key: string; label: string; debits: number; credits: number; net: number; value: number; start: Date; end: Date }[] = [];
        for (let i = 11; i >= 0; i--) {
            const d = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
            const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
            arr.push({ key, label: d.toLocaleString(undefined, { month: "short" }), debits: 0, credits: 0, net: 0, value: 0, start, end });
        }
        expenses.forEach((e) => {
            const key = `${e.date.getFullYear()}-${String(e.date.getMonth() + 1).padStart(2, "0")}`;
            const it = arr.find((a) => a.key === key);
            if (it) {
                if (e.type === "credit") {
                    it.credits += e.amount;
                } else {
                    it.debits += e.amount;
                }
            }
        });
        arr.forEach((it) => {
            it.net = it.credits - it.debits;
            it.value = it.debits;
        });
        return arr;
    }, [expenses]);

    // Last 8 weeks totals
    const weeksLast8 = useMemo(() => {
        const now = new Date();
        function startOfWeek(d: Date) {
            const dd = new Date(d);
            const day = (dd.getDay() + 6) % 7;
            dd.setDate(dd.getDate() - day);
            dd.setHours(0, 0, 0, 0);
            return dd;
        }
        const ref = new Date(Math.min(now.getTime(), Date.now()));
        const refStart = startOfWeek(ref);
        const weeks: { key: string; label: string; debits: number; credits: number; net: number; value: number; start: Date; end: Date }[] = [];
        for (let i = 7; i >= 0; i--) {
            const start = new Date(refStart.getFullYear(), refStart.getMonth(), refStart.getDate() - i * 7, 0, 0, 0, 0);
            const end = new Date(start.getTime() + 7 * 24 * 3600 * 1000 - 1);
            const yyyy = start.getFullYear();
            const mm = String(start.getMonth() + 1).padStart(2, "0");
            const dd = String(start.getDate()).padStart(2, "0");
            const key = `${yyyy}-${mm}-${dd}`;
            const label = start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
            weeks.push({ key, label, debits: 0, credits: 0, net: 0, value: 0, start, end });
        }
        expenses.forEach((e) => {
            const idx = weeks.findIndex((w) => e.date >= w.start && e.date <= w.end);
            if (idx >= 0) {
                if (e.type === "credit") {
                    weeks[idx].credits += e.amount;
                } else {
                    weeks[idx].debits += e.amount;
                }
            }
        });
        weeks.forEach((w) => {
            w.net = w.credits - w.debits;
            w.value = w.debits;
        });
        return weeks;
    }, [expenses]);

    function toLocalISODate(d: Date) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
    }

    function goToExpensesRange(start: Date, end: Date) {
        const from = toLocalISODate(start);
        const to = toLocalISODate(end);
        try {
            if (nav && typeof nav.navigate === "function") {
                nav.navigate("ExpensesScreen", { filters: { from, to } });
                return;
            }
        } catch (e) {}
        try {
            router.push(`/ExpensesScreen?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}` as any);
        } catch (e) {
            console.warn("navigate to expenses failed", e);
        }
    }

    function AnimatedBarChart({
        data,
        onBarPress,
    }: {
        data: { label: string; key: string; value: number; debits: number; credits: number; start: Date; end: Date }[];
        onBarPress: (s: Date, e: Date) => void;
    }) {
        const max = Math.max(...data.map((d) => Math.max(d.debits, d.credits)), 1);

        return (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 12 }}>
                {data.map((d) => {
                    const heightDeb = Math.max(4, Math.round((d.debits / max) * 110));
                    const heightCre = Math.max(4, Math.round((d.credits / max) * 110));

                    return (
                        <TouchableOpacity
                            key={d.key}
                            onPress={() => onBarPress(d.start, d.end)}
                            activeOpacity={0.8}
                            style={styles.chartCol}
                        >
                            <View style={styles.chartColAmounts}>
                                {d.credits > 0 ? (
                                    <Text style={[styles.chartColText, { color: theme.colors.emerald }]}>
                                        +₹{formatIndianCurrency(d.credits, 0)}
                                    </Text>
                                ) : null}
                                {d.debits > 0 ? (
                                    <Text style={[styles.chartColText, { color: theme.colors.rose }]}>
                                        -₹{formatIndianCurrency(d.debits, 0)}
                                    </Text>
                                ) : null}
                            </View>

                            <View style={[styles.chartBarTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
                                <View
                                    style={[
                                        styles.barDeb,
                                        { height: heightDeb, backgroundColor: theme.colors.rose },
                                    ]}
                                />
                                <View
                                    style={[
                                        styles.barCre,
                                        { height: heightCre, backgroundColor: theme.colors.emerald },
                                    ]}
                                />
                            </View>

                            <Text numberOfLines={1} style={[styles.chartColLabel, { color: theme.colors.textSecondary }]}>
                                {d.label}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
        );
    }

    if (loading) {
        return (
            <SafeAreaView style={[styles.safe, styles.center, { backgroundColor: theme.colors.background }]}>
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    const now = new Date();
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const curMonth = monthsLast12.find((m) => m.key === curKey);
    const currentTotalDebits = curMonth ? curMonth.debits : 0;
    const currentTotalCredits = curMonth ? curMonth.credits : 0;
    const remaining = Math.round(monthlyLimit - currentTotalDebits);
    const pct = monthlyLimit > 0 ? Math.min(1, currentTotalDebits / monthlyLimit) : 1;

    const size = 120;
    const thickness = 14;
    const radius = (size - thickness) / 2;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference * (1 - pct);

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <AppHeader title="Trends & Limits" subtitle="Spending Patterns & Budget Pace" onBack={() => router.back()} />

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                {/* Monthly Budget Card */}
                <View style={[styles.card, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                    <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Monthly Spend Limit</Text>

                    <View style={styles.budgetGaugeRow}>
                        <View style={{ width: size, height: size, justifyContent: "center", alignItems: "center" }}>
                            <Svg width={size} height={size}>
                                <G rotation="-90" origin={`${size / 2}, ${size / 2}`}>
                                    <Circle
                                        cx={size / 2}
                                        cy={size / 2}
                                        r={radius}
                                        stroke={theme.colors.surfaceElevated}
                                        strokeWidth={thickness}
                                        fill="transparent"
                                    />
                                    <Circle
                                        cx={size / 2}
                                        cy={size / 2}
                                        r={radius}
                                        stroke={currentTotalDebits > monthlyLimit ? theme.colors.rose : theme.colors.primary}
                                        strokeWidth={thickness}
                                        strokeLinecap="round"
                                        strokeDasharray={`${circumference} ${circumference}`}
                                        strokeDashoffset={strokeDashoffset}
                                        fill="transparent"
                                    />
                                </G>
                            </Svg>
                            <View style={styles.gaugeInner}>
                                <Text style={[styles.gaugeVal, { color: theme.colors.text }]}>
                                    {Math.round(pct * 100)}%
                                </Text>
                                <Text style={[styles.gaugeSub, { color: theme.colors.muted }]}>used</Text>
                            </View>
                        </View>

                        <View style={{ flex: 1 }}>
                            <Text
                                style={[
                                    styles.remainingBig,
                                    { color: remaining < 0 ? theme.colors.rose : theme.colors.emerald },
                                ]}
                            >
                                {remaining < 0
                                    ? `Over by ₹${formatIndianCurrency(Math.abs(remaining), 0)}`
                                    : `₹${formatIndianCurrency(remaining, 0)} left`}
                            </Text>

                            <Text style={[styles.limitSub, { color: theme.colors.muted }]}>
                                Spent: ₹{formatIndianCurrency(currentTotalDebits, 0)} • Earned: ₹{formatIndianCurrency(currentTotalCredits, 0)}
                            </Text>

                            {/* Limit Input Row */}
                            <View style={styles.limitInputWrap}>
                                <TextInput
                                    value={limitInput}
                                    onChangeText={setLimitInput}
                                    keyboardType="numeric"
                                    placeholder="20000"
                                    placeholderTextColor={theme.colors.muted}
                                    style={[styles.limitInput, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                                />
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={saveLimit}
                                    style={[styles.saveBtn, { backgroundColor: theme.colors.primary }]}
                                >
                                    <Text style={styles.saveBtnText}>{savedNotice ? "Saved!" : "Set"}</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </View>

                {/* 12 Months Bar Chart */}
                <View style={[styles.card, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder, marginTop: 14 }]}>
                    <View style={styles.chartHeader}>
                        <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Last 12 Months</Text>
                        <Text style={[styles.chartLegend, { color: theme.colors.muted }]}>
                            🔴 Spent  •  🟢 Earned
                        </Text>
                    </View>
                    <AnimatedBarChart
                        data={monthsLast12.map((m) => ({
                            label: m.label,
                            key: m.key,
                            value: m.value,
                            debits: m.debits,
                            credits: m.credits,
                            start: m.start,
                            end: m.end,
                        }))}
                        onBarPress={(s, e) => goToExpensesRange(s, e)}
                    />
                </View>

                {/* 8 Weeks Bar Chart */}
                <View style={[styles.card, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder, marginTop: 14 }]}>
                    <View style={styles.chartHeader}>
                        <Text style={[styles.cardTitle, { color: theme.colors.text }]}>Last 8 Weeks</Text>
                        <Text style={[styles.chartLegend, { color: theme.colors.muted }]}>
                            Tap bar to inspect entries
                        </Text>
                    </View>
                    <AnimatedBarChart
                        data={weeksLast8.map((w) => ({
                            label: w.label,
                            key: w.key,
                            value: w.value,
                            debits: w.debits,
                            credits: w.credits,
                            start: w.start,
                            end: w.end,
                        }))}
                        onBarPress={(s, e) => goToExpensesRange(s, e)}
                    />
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
    card: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 18,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    cardTitle: {
        fontSize: 16,
        fontWeight: "800",
        letterSpacing: -0.3,
        marginBottom: 12,
    },
    budgetGaugeRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
    },
    gaugeInner: {
        position: "absolute",
        alignItems: "center",
    },
    gaugeVal: {
        fontSize: 18,
        fontWeight: "900",
    },
    gaugeSub: {
        fontSize: 11,
        fontWeight: "600",
    },
    remainingBig: {
        fontSize: 18,
        fontWeight: "900",
        marginBottom: 2,
    },
    limitSub: {
        fontSize: 12,
        lineHeight: 18,
        marginBottom: 10,
    },
    limitInputWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    limitInput: {
        flex: 1,
        height: 38,
        borderWidth: 1,
        borderRadius: 10,
        paddingHorizontal: 12,
        fontSize: 14,
        fontWeight: "700",
    },
    saveBtn: {
        height: 38,
        paddingHorizontal: 16,
        borderRadius: 10,
        alignItems: "center",
        justifyContent: "center",
    },
    saveBtnText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 13,
    },
    chartHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    chartLegend: {
        fontSize: 11,
        fontWeight: "600",
    },
    chartCol: {
        width: 82,
        alignItems: "center",
        marginRight: 12,
    },
    chartColAmounts: {
        height: 28,
        justifyContent: "flex-end",
        alignItems: "center",
        marginBottom: 4,
    },
    chartColText: {
        fontSize: 9,
        fontWeight: "800",
    },
    chartBarTrack: {
        height: 115,
        width: 38,
        borderRadius: 8,
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "center",
        gap: 3,
        paddingBottom: 3,
    },
    barDeb: {
        width: 14,
        borderRadius: 4,
    },
    barCre: {
        width: 14,
        borderRadius: 4,
    },
    chartColLabel: {
        fontSize: 11,
        fontWeight: "600",
        marginTop: 8,
        textAlign: "center",
    },
});
