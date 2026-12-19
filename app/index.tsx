import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./AuthProvider";
import {
    IconChart,
    IconChevronRight,
    IconLogOut,
    IconMessage,
    IconMoon,
    IconPlus,
    IconReceipt,
    IconSun,
    IconTag,
    IconWallet
} from "./components/Icons";
import SmsTransactionPopup from "./components/SmsTransactionPopup";
import { useExpenses } from "./ExpensesProvider";
import { useTheme } from "./theme";
import { formatIndianCurrency } from "./utils/format";
import { IncomingTransaction, useSmsListener } from "./utils/useSmsListener";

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

export default function Index() {
    const { user, loading: authLoading, signOut } = useAuth();
    const { expenses, loading: loadingExpenses } = useExpenses();
    const { theme, mode, toggleTheme } = useTheme();
    const [busy, setBusy] = useState(false);
    const [monthlyLimit, setMonthlyLimit] = useState<number>(20000);

    // SMS live listener queue (so rapid back-to-back SMS are not dropped)
    const [pendingQueue, setPendingQueue] = useState<IncomingTransaction[]>([]);
    const pendingTxn = pendingQueue[0] ?? null;

    useSmsListener((txn) => {
        if (!user) return;
        setPendingQueue((prev) =>
            prev.some((item) => item.id === txn.id) ? prev : [...prev, txn]
        );
    }, user?.email);

    // Load monthly limit from AsyncStorage
    useEffect(() => {
        (async () => {
            try {
                const raw = await AsyncStorage.getItem("spendly_monthly_limit_v1");
                const v = raw ? Number(raw) : 20000;
                if (isFinite(v) && v > 0) setMonthlyLimit(v);
            } catch { }
        })();
    }, []);

    // Financial calculations for current month + Month-over-Month Insights
    const { monthDebits, monthCredits, netMonth, recentExpenses, budgetPercent, insights } = useMemo(() => {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();
        const prevMonthDate = new Date(currentYear, currentMonth - 1, 1);
        const prevYear = prevMonthDate.getFullYear();
        const prevMonth = prevMonthDate.getMonth();

        let debits = 0;
        let credits = 0;
        let prevDebits = 0;
        const categoryTotals = new Map<string, number>();
        const merchantTotals = new Map<string, { amount: number; count: number }>();

        expenses.forEach((e) => {
            const expDate = e.date instanceof Date ? e.date : new Date(e.date);
            const y = expDate.getFullYear();
            const m = expDate.getMonth();

            if (y === currentYear && m === currentMonth) {
                if (e.type === "credit") {
                    credits += e.amount;
                } else {
                    debits += e.amount;
                    const cat = e.category || "Other";
                    categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + e.amount);

                    const merch = (e.description || "").trim();
                    if (merch) {
                        const cur = merchantTotals.get(merch) || { amount: 0, count: 0 };
                        cur.amount += e.amount;
                        cur.count += 1;
                        merchantTotals.set(merch, cur);
                    }
                }
            } else if (y === prevYear && m === prevMonth && e.type !== "credit") {
                prevDebits += e.amount;
            }
        });

        const net = credits - debits;
        const pct = monthlyLimit > 0 ? Math.min(100, Math.round((debits / monthlyLimit) * 100)) : 0;
        const recent = expenses.slice(0, 5);

        // Compute Month-over-Month insights
        let momLine = "Add expenses to unlock month-over-month comparisons.";
        let momDirection: "up" | "down" | "flat" = "flat";
        if (prevDebits > 0 && debits > 0) {
            const diffPct = Math.round(((debits - prevDebits) / prevDebits) * 100);
            if (diffPct < 0) {
                momDirection = "down";
                momLine = `You spent ${Math.abs(diffPct)}% less than last month (₹${formatIndianCurrency(prevDebits, 0)}).`;
            } else if (diffPct > 0) {
                momDirection = "up";
                momLine = `Spending is up ${diffPct}% compared to last month (₹${formatIndianCurrency(prevDebits, 0)}).`;
            } else {
                momLine = `Spending matches last month's total (₹${formatIndianCurrency(prevDebits, 0)}).`;
            }
        } else if (debits > 0 && prevDebits === 0) {
            momLine = `₹${formatIndianCurrency(debits, 0)} spent so far this month.`;
        }

        const topCategory = Array.from(categoryTotals.entries()).sort((a, b) => b[1] - a[1])[0];
        const topMerchant = Array.from(merchantTotals.entries()).sort((a, b) => b[1].amount - a[1].amount)[0];

        return {
            monthDebits: debits,
            monthCredits: credits,
            netMonth: net,
            recentExpenses: recent,
            budgetPercent: pct,
            insights: {
                momLine,
                momDirection,
                topCategory: topCategory ? { name: topCategory[0], amount: topCategory[1] } : null,
                topMerchant: topMerchant ? { name: topMerchant[0], amount: topMerchant[1].amount, count: topMerchant[1].count } : null,
            },
        };
    }, [expenses, monthlyLimit]);

    function confirmLogout() {
        Alert.alert("Sign Out", "Are you sure you want to sign out of Spendly?", [
            { text: "Cancel", style: "cancel" },
            {
                text: "Sign Out",
                style: "destructive",
                onPress: async () => {
                    try {
                        setBusy(true);
                        await signOut();
                    } catch (e: any) {
                        alert(e?.message || "Logout failed");
                    } finally {
                        setBusy(false);
                    }
                },
            },
        ]);
    }

    const monthName = new Date().toLocaleString(undefined, { month: "long" });

    return (
        <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <StatusBar
                barStyle={mode === "dark" ? "light-content" : "dark-content"}
                backgroundColor={theme.colors.background}
            />

            {/* Live SMS popup */}
            <SmsTransactionPopup
                transaction={pendingTxn}
                onDismiss={() => setPendingQueue((prev) => prev.slice(1))}
            />

            {/* Top Navigation Bar */}
            <View style={[styles.topBar, { borderBottomColor: theme.colors.cardBorder }]}>
                <View style={styles.brandRow}>
                    <View style={[styles.brandIconWrap, { backgroundColor: theme.colors.primaryGlow }]}>
                        <IconWallet size={20} color={theme.colors.primary} />
                    </View>
                    <View>
                        <Text style={[styles.brandName, { color: theme.colors.text }]}>Spendly</Text>
                        <Text style={[styles.brandSub, { color: theme.colors.muted }]}>
                            {user?.email ? user.email.split("@")[0] : "Smart Expense Tracker"}
                        </Text>
                    </View>
                </View>

                <View style={styles.topActions}>
                    <TouchableOpacity
                        onPress={toggleTheme}
                        activeOpacity={0.7}
                        style={[styles.iconBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                    >
                        {mode === "dark" ? (
                            <IconSun size={18} color={theme.colors.warning} />
                        ) : (
                            <IconMoon size={18} color={theme.colors.indigo} />
                        )}
                    </TouchableOpacity>

                    {user && (
                        <TouchableOpacity
                            onPress={confirmLogout}
                            activeOpacity={0.7}
                            disabled={busy}
                            style={[styles.iconBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                        >
                            <IconLogOut size={18} color={theme.colors.danger} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
            >
                {authLoading ? (
                    <View style={styles.centerBox}>
                        <ActivityIndicator size="large" color={theme.colors.primary} />
                    </View>
                ) : user ? (
                    <>
                        {/* Hero Financial Overview Card */}
                        <View style={[styles.heroCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                            <View style={styles.heroHeader}>
                                <View>
                                    <Text style={[styles.heroPeriod, { color: theme.colors.muted }]}>
                                        {monthName} Net Balance
                                    </Text>
                                    <Text
                                        style={[
                                            styles.heroBalance,
                                            { color: netMonth >= 0 ? theme.colors.emerald : theme.colors.rose },
                                        ]}
                                    >
                                        {netMonth >= 0 ? "+" : "-"}₹{formatIndianCurrency(Math.abs(netMonth), 0)}
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.statusBadge,
                                        {
                                            backgroundColor:
                                                budgetPercent > 90
                                                    ? theme.colors.danger + "20"
                                                    : theme.colors.emerald + "20",
                                        },
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.statusBadgeText,
                                            {
                                                color:
                                                    budgetPercent > 90
                                                        ? theme.colors.danger
                                                        : theme.colors.emerald,
                                            },
                                        ]}
                                    >
                                        {budgetPercent > 90 ? "⚠️ High Spend" : "✓ On Track"}
                                    </Text>
                                </View>
                            </View>

                            {/* Dual Spend & Income Stats */}
                            <View style={[styles.dualStats, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}>
                                <View style={styles.statBox}>
                                    <View style={styles.statTitleRow}>
                                        <View style={[styles.statDot, { backgroundColor: theme.colors.rose }]} />
                                        <Text style={[styles.statLabel, { color: theme.colors.muted }]}>Spent</Text>
                                    </View>
                                    <Text style={[styles.statValue, { color: theme.colors.rose }]}>
                                        ₹{formatIndianCurrency(monthDebits, 0)}
                                    </Text>
                                </View>

                                <View style={[styles.statDivider, { backgroundColor: theme.colors.cardBorder }]} />

                                <View style={styles.statBox}>
                                    <View style={styles.statTitleRow}>
                                        <View style={[styles.statDot, { backgroundColor: theme.colors.emerald }]} />
                                        <Text style={[styles.statLabel, { color: theme.colors.muted }]}>Earned</Text>
                                    </View>
                                    <Text style={[styles.statValue, { color: theme.colors.emerald }]}>
                                        ₹{formatIndianCurrency(monthCredits, 0)}
                                    </Text>
                                </View>
                            </View>

                            {/* Monthly Budget Progress Bar */}
                            <View style={styles.budgetRow}>
                                <View style={styles.budgetLabels}>
                                    <Text style={[styles.budgetSmall, { color: theme.colors.muted }]}>
                                        Monthly Budget ({budgetPercent}%)
                                    </Text>
                                    <Text style={[styles.budgetSmall, { color: theme.colors.textSecondary }]}>
                                        ₹{formatIndianCurrency(monthDebits, 0)} / ₹{formatIndianCurrency(monthlyLimit, 0)}
                                    </Text>
                                </View>
                                <View style={[styles.progressBarTrack, { backgroundColor: theme.colors.surfaceElevated }]}>
                                    <View
                                        style={[
                                            styles.progressBarFill,
                                            {
                                                width: `${budgetPercent}%`,
                                                backgroundColor:
                                                    budgetPercent > 100
                                                        ? theme.colors.danger
                                                        : budgetPercent > 75
                                                            ? theme.colors.warning
                                                            : theme.colors.primary,
                                            },
                                        ]}
                                    />
                                </View>
                            </View>
                        </View>

                        {/* Quick Primary Action: Add Expense Button */}
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => router.push("/AddExpenseScreen")}
                            style={[styles.primaryAddBtn, { backgroundColor: theme.colors.primary }]}
                        >
                            <View style={styles.addBtnContent}>
                                <View style={styles.addBtnIcon}>
                                    <IconPlus size={20} color="#FFFFFF" />
                                </View>
                                <Text style={styles.primaryAddText}>Add New Transaction</Text>
                            </View>
                            <Text style={styles.quickAddHint}>Debit / Credit</Text>
                        </TouchableOpacity>

                        {/* Quick Actions Grid */}
                        <View style={styles.sectionHeaderRow}>
                            <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Quick Hub</Text>
                        </View>

                        <View style={styles.gridContainer}>
                            {/* SMS Inbox */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/MessagesInboxScreen")}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(14, 165, 233, 0.12)" }]}>
                                    <IconMessage size={22} color="#0EA5E9" />
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>SMS Detects</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Auto scan inbox</Text>
                            </TouchableOpacity>

                            {/* Show Expenses */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/ExpensesScreen")}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(99, 102, 241, 0.12)" }]}>
                                    <IconReceipt size={22} color="#6366F1" />
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>Transactions</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Timeline & calendar</Text>
                            </TouchableOpacity>

                            {/* Trends & Insights */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/TrendsScreen")}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(245, 158, 11, 0.12)" }]}>
                                    <IconChart size={22} color="#F59E0B" />
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>Trends & Limit</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Weekly & monthly</Text>
                            </TouchableOpacity>

                            {/* Category Tag Trends */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/CategoryTagTrends")}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(16, 185, 129, 0.12)" }]}>
                                    <IconTag size={22} color="#10B981" />
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>Categories</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Tags & insights</Text>
                            </TouchableOpacity>

                            {/* Recurring Bills & Subscriptions */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/SubscriptionsScreen" as any)}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(244, 63, 94, 0.12)" }]}>
                                    <Text style={{ fontSize: 20 }}>🗓️</Text>
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>Recurring Bills</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Subscriptions & EMIs</Text>
                            </TouchableOpacity>

                            {/* Analytics Dashboard */}
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => router.push("/AnalyticsScreen")}
                                style={[styles.gridCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                            >
                                <View style={[styles.gridIconWrap, { backgroundColor: "rgba(139, 92, 246, 0.12)" }]}>
                                    <Text style={{ fontSize: 20 }}>📊</Text>
                                </View>
                                <Text style={[styles.gridCardTitle, { color: theme.colors.text }]}>Analytics</Text>
                                <Text style={[styles.gridCardSub, { color: theme.colors.muted }]}>Charts & CSV export</Text>
                            </TouchableOpacity>
                        </View>

                        {/* Recent Transactions List */}
                        <View style={[styles.sectionHeaderRow, { marginTop: 24 }]}>
                            <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>Recent Activity</Text>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => router.push("/ExpensesScreen")}
                                style={styles.seeAllBtn}
                            >
                                <Text style={[styles.seeAllText, { color: theme.colors.primary }]}>View All</Text>
                                <IconChevronRight size={14} color={theme.colors.primary} />
                            </TouchableOpacity>
                        </View>

                        {loadingExpenses ? (
                            <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 20 }} />
                        ) : recentExpenses.length === 0 ? (
                            <View style={[styles.emptyCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                                <Text style={styles.emptyEmoji}>💳</Text>
                                <Text style={[styles.emptyTitle, { color: theme.colors.text }]}>No transactions yet</Text>
                                <Text style={[styles.emptySub, { color: theme.colors.muted }]}>
                                    Tap the button above to add your first expense or income!
                                </Text>
                            </View>
                        ) : (
                            <View style={[styles.recentListCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                                {recentExpenses.map((exp, index) => {
                                    const isCredit = exp.type === "credit";
                                    const categoryEmoji = CATEGORY_ICONS[exp.category || "Other"] || "💸";
                                    const isLast = index === recentExpenses.length - 1;
                                    const dateStr =
                                        exp.date instanceof Date
                                            ? exp.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
                                            : "Recent";

                                    return (
                                        <TouchableOpacity
                                            key={exp.id}
                                            activeOpacity={0.75}
                                            onPress={() => router.push("/ExpensesScreen")}
                                            style={[
                                                styles.recentItemRow,
                                                !isLast && { borderBottomColor: theme.colors.cardBorder, borderBottomWidth: StyleSheet.hairlineWidth },
                                            ]}
                                        >
                                            <View style={[styles.catEmojiWrap, { backgroundColor: theme.colors.surfaceElevated }]}>
                                                <Text style={styles.catEmoji}>{categoryEmoji}</Text>
                                            </View>

                                            <View style={styles.recentItemInfo}>
                                                <Text style={[styles.recentItemTitle, { color: theme.colors.text }]} numberOfLines={1}>
                                                    {exp.description}
                                                </Text>
                                                <Text style={[styles.recentItemMeta, { color: theme.colors.muted }]}>
                                                    {dateStr} • {exp.category || "Uncategorized"}
                                                </Text>
                                            </View>

                                            <Text
                                                style={[
                                                    styles.recentItemAmount,
                                                    { color: isCredit ? theme.colors.emerald : theme.colors.rose },
                                                ]}
                                            >
                                                {isCredit ? "+" : "-"}₹{formatIndianCurrency(exp.amount, 2)}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}

                        {/* Month-over-Month Smart Insights Card */}
                        <View style={[styles.tipCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                            <View style={[styles.insightIconWrap, { backgroundColor: theme.colors.primaryGlow }]}>
                                <Text style={{ fontSize: 20 }}>
                                    {insights.momDirection === "down" ? "📉" : insights.momDirection === "up" ? "📈" : "💡"}
                                </Text>
                            </View>
                            <View style={{ flex: 1, gap: 4 }}>
                                <Text style={[styles.tipTitle, { color: theme.colors.text }]}>Smart Monthly Insights</Text>
                                <Text style={[styles.tipText, { color: theme.colors.textSecondary }]}>
                                    {insights.momLine}
                                </Text>
                                {insights.topCategory ? (
                                    <Text style={[styles.tipText, { color: theme.colors.muted }]}>
                                        • Top category: {insights.topCategory.name} (₹{formatIndianCurrency(insights.topCategory.amount, 0)})
                                    </Text>
                                ) : null}
                                {insights.topMerchant ? (
                                    <Text style={[styles.tipText, { color: theme.colors.muted }]} numberOfLines={1}>
                                        • Top payee: {insights.topMerchant.name} (₹{formatIndianCurrency(insights.topMerchant.amount, 0)} • {insights.topMerchant.count}x)
                                    </Text>
                                ) : null}
                            </View>
                        </View>
                    </>
                ) : (
                    /* Signed Out State */
                    <View style={styles.welcomeCard}>
                        <View style={[styles.welcomeHeroCircle, { backgroundColor: theme.colors.primaryGlow }]}>
                            <Text style={{ fontSize: 48 }}>✨</Text>
                        </View>
                        <Text style={[styles.welcomeTitle, { color: theme.colors.text }]}>Welcome to Spendly</Text>
                        <Text style={[styles.welcomeSub, { color: theme.colors.muted }]}>
                            Effortlessly track expenses, auto-detect bank SMS, and master your monthly budget.
                        </Text>

                        <View style={styles.welcomeActions}>
                            <TouchableOpacity
                                activeOpacity={0.85}
                                style={[styles.welcomeBtnPrimary, { backgroundColor: theme.colors.primary }]}
                                onPress={() => router.push("/SignInScreen")}
                            >
                                <Text style={styles.welcomeBtnPrimaryText}>Sign In</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.85}
                                style={[styles.welcomeBtnSecondary, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                                onPress={() => router.push("/SignUpScreen")}
                            >
                                <Text style={[styles.welcomeBtnSecondaryText, { color: theme.colors.text }]}>Create Free Account</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                style={styles.skipBtn}
                                onPress={() => router.push("/AddExpenseScreen")}
                            >
                                <Text style={[styles.skipBtnText, { color: theme.colors.muted }]}>Continue as Guest →</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    topBar: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 20,
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    brandRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    brandIconWrap: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    brandName: {
        fontSize: 18,
        fontWeight: "900",
        letterSpacing: -0.4,
    },
    brandSub: {
        fontSize: 11,
        fontWeight: "500",
        marginTop: 1,
    },
    topActions: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    iconBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    scrollContent: {
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 40,
    },
    centerBox: {
        paddingVertical: 60,
        alignItems: "center",
        justifyContent: "center",
    },
    heroCard: {
        borderRadius: 20,
        borderWidth: 1,
        padding: 20,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
        elevation: 4,
    },
    heroHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "flex-start",
    },
    heroPeriod: {
        fontSize: 13,
        fontWeight: "600",
        textTransform: "uppercase",
        letterSpacing: 0.5,
    },
    heroBalance: {
        fontSize: 32,
        fontWeight: "900",
        marginTop: 4,
        letterSpacing: -0.5,
    },
    statusBadge: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
    },
    statusBadgeText: {
        fontSize: 11,
        fontWeight: "700",
    },
    dualStats: {
        flexDirection: "row",
        marginTop: 18,
        borderRadius: 14,
        borderWidth: 1,
        paddingVertical: 12,
        paddingHorizontal: 16,
    },
    statBox: {
        flex: 1,
    },
    statTitleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    statDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    statLabel: {
        fontSize: 12,
        fontWeight: "600",
    },
    statValue: {
        fontSize: 17,
        fontWeight: "800",
        marginTop: 4,
    },
    statDivider: {
        width: 1,
        marginHorizontal: 12,
    },
    budgetRow: {
        marginTop: 18,
    },
    budgetLabels: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginBottom: 8,
    },
    budgetSmall: {
        fontSize: 11,
        fontWeight: "600",
    },
    progressBarTrack: {
        height: 8,
        borderRadius: 4,
        overflow: "hidden",
    },
    progressBarFill: {
        height: "100%",
        borderRadius: 4,
    },
    primaryAddBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        borderRadius: 16,
        paddingVertical: 14,
        paddingHorizontal: 18,
        marginTop: 16,
        shadowColor: "#0EA5E9",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
        elevation: 6,
    },
    addBtnContent: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },
    addBtnIcon: {
        width: 32,
        height: 32,
        borderRadius: 10,
        backgroundColor: "rgba(255, 255, 255, 0.22)",
        alignItems: "center",
        justifyContent: "center",
    },
    primaryAddText: {
        color: "#FFFFFF",
        fontSize: 15,
        fontWeight: "800",
    },
    quickAddHint: {
        color: "rgba(255, 255, 255, 0.8)",
        fontSize: 12,
        fontWeight: "600",
    },
    sectionHeaderRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginTop: 22,
        marginBottom: 12,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: "800",
        letterSpacing: -0.3,
    },
    seeAllBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
    },
    seeAllText: {
        fontSize: 13,
        fontWeight: "700",
    },
    gridContainer: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 12,
    },
    gridCard: {
        width: "48%",
        borderRadius: 16,
        borderWidth: 1,
        padding: 14,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    gridIconWrap: {
        width: 42,
        height: 42,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 10,
    },
    gridCardTitle: {
        fontSize: 14,
        fontWeight: "800",
        marginBottom: 2,
    },
    gridCardSub: {
        fontSize: 11,
        fontWeight: "500",
    },
    emptyCard: {
        borderRadius: 16,
        borderWidth: 1,
        padding: 24,
        alignItems: "center",
    },
    emptyEmoji: {
        fontSize: 36,
        marginBottom: 8,
    },
    emptyTitle: {
        fontSize: 15,
        fontWeight: "800",
        marginBottom: 4,
    },
    emptySub: {
        fontSize: 12,
        textAlign: "center",
        lineHeight: 18,
    },
    recentListCard: {
        borderRadius: 18,
        borderWidth: 1,
        overflow: "hidden",
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    recentItemRow: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 14,
        paddingHorizontal: 16,
        gap: 12,
    },
    catEmojiWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    catEmoji: {
        fontSize: 20,
    },
    recentItemInfo: {
        flex: 1,
    },
    recentItemTitle: {
        fontSize: 14,
        fontWeight: "700",
        marginBottom: 2,
    },
    recentItemMeta: {
        fontSize: 11,
        fontWeight: "500",
    },
    recentItemAmount: {
        fontSize: 15,
        fontWeight: "800",
    },
    tipCard: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        borderRadius: 16,
        borderWidth: 1,
        padding: 16,
        marginTop: 20,
    },
    tipEmoji: {
        fontSize: 24,
    },
    insightIconWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    tipTitle: {
        fontSize: 13,
        fontWeight: "800",
        marginBottom: 3,
    },
    tipText: {
        fontSize: 12,
        lineHeight: 18,
    },
    welcomeCard: {
        alignItems: "center",
        paddingVertical: 36,
    },
    welcomeHeroCircle: {
        width: 90,
        height: 90,
        borderRadius: 45,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 20,
    },
    welcomeTitle: {
        fontSize: 26,
        fontWeight: "900",
        letterSpacing: -0.5,
        textAlign: "center",
        marginBottom: 8,
    },
    welcomeSub: {
        fontSize: 14,
        textAlign: "center",
        lineHeight: 22,
        paddingHorizontal: 20,
        marginBottom: 32,
    },
    welcomeActions: {
        width: "100%",
        gap: 12,
    },
    welcomeBtnPrimary: {
        paddingVertical: 15,
        borderRadius: 14,
        alignItems: "center",
        shadowColor: "#0EA5E9",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 10,
        elevation: 4,
    },
    welcomeBtnPrimaryText: {
        color: "#FFFFFF",
        fontSize: 15,
        fontWeight: "800",
    },
    welcomeBtnSecondary: {
        paddingVertical: 15,
        borderRadius: 14,
        borderWidth: 1,
        alignItems: "center",
    },
    welcomeBtnSecondaryText: {
        fontSize: 15,
        fontWeight: "800",
    },
    skipBtn: {
        paddingVertical: 10,
        alignItems: "center",
        marginTop: 6,
    },
    skipBtnText: {
        fontSize: 13,
        fontWeight: "600",
    },
});
