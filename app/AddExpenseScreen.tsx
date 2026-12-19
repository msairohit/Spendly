import AsyncStorage from "@react-native-async-storage/async-storage";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation, useRoute } from "@react-navigation/native";
import { router, useLocalSearchParams } from "expo-router";
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Animated,
    Image,
    KeyboardAvoidingView,
    NativeModules,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./AuthProvider";
import {
    IconCalendar,
    IconChevronBack,
    IconClock,
    IconPlus,
} from "./components/Icons";
import { db } from "./firebase";
import { useTheme } from "./theme";
import { extractDateTimeFromMessage } from "./utils/dateParser";
import { getPendingPrefill, removePendingPrefill } from "./utils/prefillStore";
import { extractMerchantName, guessTransactionMeta } from "./utils/smsClassifier";

const CATEGORIES = [
    { name: "Food", emoji: "🍔" },
    { name: "Transport", emoji: "🚗" },
    { name: "Rent", emoji: "🏠" },
    { name: "Entertainment", emoji: "🎬" },
    { name: "Bills", emoji: "🧾" },
    { name: "Health", emoji: "💊" },
    { name: "Shopping", emoji: "🛍️" },
    { name: "Other", emoji: "📦" },
];

const PAYMENT_METHODS = [
    { name: "UPI", emoji: "⚡" },
    { name: "Card", emoji: "💳" },
    { name: "Cash", emoji: "💵" },
    { name: "Bank Transfer", emoji: "🏦" },
    { name: "Wallet", emoji: "👛" },
];

const TAGS = [
    "grocery",
    "rent",
    "needed",
    "single time",
    "can reduce",
    "need to eliminate",
    "work",
    "personal",
];

export default function AddExpenseScreen() {
    const { user } = useAuth();
    const { theme, mode } = useTheme();
    const [editingId, setEditingId] = useState<string | null>(null);
    const [date, setDate] = useState(new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);

    const [description, setDescription] = useState("");
    const [amount, setAmount] = useState("");
    const [type, setType] = useState<"debit" | "credit">("debit");
    const [category, setCategory] = useState<string | null>("Food");
    const [paymentMethod, setPaymentMethod] = useState<string | null>("UPI");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [photoUri, setPhotoUri] = useState<string | null>(null);

    const [extrasOpen, setExtrasOpen] = useState(true);
    const [saving, setSaving] = useState(false);

    const route: any = useRoute?.() ?? {};
    const searchParams = useLocalSearchParams?.() ?? {};
    const prefillQuery = (searchParams as any).prefill as string | undefined;
    const prefillId = (searchParams as any).prefillId as string | undefined;
    const pendingDetailsId = (searchParams as any).pendingDetailsId as string | undefined;
    const resolvedPrefillRef = useRef<any>(null);
    const hasIncomingPrefill = Boolean(pendingDetailsId || prefillId || route?.params?.prefill || prefillQuery);
    const [loadingPrefill, setLoadingPrefill] = useState(hasIncomingPrefill);

    useEffect(() => {
        let mounted = true;

        async function resolveStringPrefill(raw: string) {
            let s = String(raw);
            for (let i = 0; i < 3; i++) {
                try {
                    return JSON.parse(s);
                } catch (e) {
                    try {
                        s = decodeURIComponent(s);
                    } catch {
                        break;
                    }
                }
            }
            try {
                return JSON.parse(raw);
            } catch {
                return null;
            }
        }

        async function resolvePendingNotificationDetails(detailsId: string) {
            if (Platform.OS !== "android") return null;
            const { SmsListener } = NativeModules;
            if (!SmsListener || typeof SmsListener.getPendingDetails !== "function") return null;

            const rawDetails = await SmsListener.getPendingDetails(detailsId);
            if (!rawDetails) return null;

            const details = JSON.parse(rawDetails);
            if (details?.notificationId && typeof SmsListener.cancelNotification === "function") {
                SmsListener.cancelNotification(Number(details.notificationId));
            }

            const body = String(details?.body || "");
            const sender = String(details?.sender || "");
            const fallbackTs = details?.timestamp ? new Date(Number(details.timestamp)) : new Date();
            const parsedDate = details?.date ? new Date(details.date) : extractDateTimeFromMessage(body, fallbackTs);
            const targetDate = !isNaN(parsedDate.getTime()) ? parsedDate : fallbackTs;
            const meta = guessTransactionMeta(body);
            const merchant = extractMerchantName(body, sender);

            return {
                amount: details?.amount,
                type: details?.type || "debit",
                date: targetDate.toISOString(),
                description: merchant,
                category: meta.category,
                paymentMethod: meta.paymentMethod,
                tags: meta.tags,
                source: "sms_listener",
                messageId: details?.msgId,
                meta: {
                    fromSmsListener: true,
                    sender,
                    rawSmsBody: body,
                    smsTimestamp: fallbackTs.toISOString(),
                },
            };
        }

        (async () => {
            if (hasIncomingPrefill && mounted) setLoadingPrefill(true);
            try {
                const navPrefill = route?.params?.prefill;
                let rawPrefill: any = null;
                if (pendingDetailsId) rawPrefill = await resolvePendingNotificationDetails(pendingDetailsId);
                if (!rawPrefill && prefillId) rawPrefill = getPendingPrefill(prefillId);
                if (!rawPrefill && navPrefill) rawPrefill = navPrefill;
                else if (!rawPrefill && prefillQuery) rawPrefill = await resolveStringPrefill(prefillQuery);

                if (!rawPrefill) return;

                const prefill = typeof rawPrefill === "object" ? rawPrefill : rawPrefill;
                resolvedPrefillRef.current = prefill;

                if (prefill?.id && user?.email) {
                    try {
                        const userKey = encodeURIComponent(user.email);
                        const expRef = doc(db, "users", userKey, "expenses", String(prefill.id));
                        const snap = await getDoc(expRef);
                        if (snap.exists()) {
                            const data: any = snap.data();
                            const merged = { ...data, ...prefill };

                            if (!mounted) return;
                            setEditingId(String(prefill.id));
                            if (merged.type) setType(merged.type);
                            if (typeof merged.amount !== "undefined") setAmount(String(merged.amount));
                            if (merged.date) {
                                const d = typeof merged.date === "string" ? new Date(merged.date) : merged.date?.toDate ? merged.date.toDate() : new Date(merged.date);
                                if (!isNaN(d.getTime())) setDate(d);
                            }
                            if (merged.description) setDescription(String(merged.description));
                            if (Array.isArray(merged.tags)) setSelectedTags(merged.tags);
                            if (merged.category) setCategory(merged.category);
                            if (merged.paymentMethod) setPaymentMethod(merged.paymentMethod);
                            if (merged.photoUri) setPhotoUri(merged.photoUri);
                            return;
                        }
                    } catch (e) {
                        console.warn("Failed to load expense doc for editing", e);
                    }
                }

                if (prefill?.id && mounted) setEditingId(String(prefill.id));
                if (prefill?.type && mounted) setType(prefill.type);
                if (typeof prefill?.amount !== "undefined" && prefill?.amount !== null && mounted) setAmount(String(prefill.amount));
                if (prefill?.date && mounted) {
                    const d = new Date(prefill.date);
                    if (!isNaN(d.getTime())) setDate(d);
                }
                if (prefill?.description && mounted) setDescription(String(prefill.description));
                if (Array.isArray(prefill?.tags) && mounted) setSelectedTags(prefill.tags);
                if (prefill?.category && mounted) setCategory(prefill.category);
                if (prefill?.paymentMethod && mounted) setPaymentMethod(prefill.paymentMethod);
                if (prefill?.photoUri && mounted) setPhotoUri(prefill.photoUri);
            } catch (err) {
                console.warn("prefill parse error", err);
            } finally {
                if (mounted) setLoadingPrefill(false);
            }
        })();

        return () => {
            mounted = false;
        };
    }, [route?.params?.prefill, prefillQuery, prefillId, pendingDetailsId, user?.email]);

    function onChangeDate(event: any, selected?: Date) {
        setShowDatePicker(false);
        if (selected) {
            setDate((prev) => {
                const next = new Date(selected);
                next.setHours(prev.getHours(), prev.getMinutes());
                return next;
            });
            setShowTimePicker(true);
        }
    }

    function onChangeTime(event: any, selected?: Date) {
        setShowTimePicker(false);
        if (selected) {
            const d = new Date(date);
            d.setHours(selected.getHours(), selected.getMinutes());
            setDate(d);
        }
    }

    function toggleTag(tag: string) {
        setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
    }

    async function pickImage() {
        Alert.alert("Photo Receipt", "Attach receipt feature is ready. Connect expo-image-picker in project settings when ready.");
    }

    async function submitExpense() {
        if (!amount.trim() || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
            Alert.alert("Invalid Amount", "Please enter a valid transaction amount.");
            return;
        }
        if (!description.trim()) {
            Alert.alert("Missing Description", "Please add a short note or description for this entry.");
            return;
        }
        if (!user?.email) {
            Alert.alert("Authentication", "You must be signed in to save expenses.");
            return;
        }

        let incomingMeta: any = resolvedPrefillRef.current?.meta ?? null;
        if (!incomingMeta) {
            try {
                const navPrefill = route?.params?.prefill;
                if (navPrefill?.meta) incomingMeta = navPrefill.meta;
                else if (prefillQuery) {
                    let q = String(prefillQuery);
                    for (let i = 0; i < 3; i++) {
                        try {
                            const parsedQ = JSON.parse(q);
                            if (parsedQ?.meta) incomingMeta = parsedQ.meta;
                            break;
                        } catch {
                            q = decodeURIComponent(q);
                        }
                    }
                }
            } catch {}
        }

        const expense: any = {
            date: date.toISOString(),
            description: description.trim(),
            amount: parseFloat(amount),
            type,
            category: category || "Other",
            paymentMethod: paymentMethod || null,
            tags: selectedTags,
            photoUri,
            createdAt: editingId ? undefined : serverTimestamp(),
            updatedAt: serverTimestamp(),
            ...(incomingMeta ? { meta: incomingMeta } : {}),
        };

        try {
            setSaving(true);
            const userKey = encodeURIComponent(user.email);
            const userDocRef = doc(db, "users", userKey);
            const expensesColRef = collection(userDocRef, "expenses");
            let savedId: string | null = null;

            if (editingId) {
                const expRef = doc(db, "users", userKey, "expenses", editingId);
                const { createdAt: _c, ...updatePayload } = expense as any;
                await updateDoc(expRef, updatePayload);
                savedId = editingId;
            } else {
                const docRef = await addDoc(expensesColRef, expense);
                savedId = docRef.id;
            }

            try {
                let prefillParam: any = resolvedPrefillRef.current ?? route?.params?.prefill;
                if (!prefillParam && prefillQuery) {
                    try {
                        let q = String(prefillQuery);
                        for (let i = 0; i < 3; i++) {
                            try {
                                prefillParam = JSON.parse(q);
                                break;
                            } catch {
                                q = decodeURIComponent(q);
                            }
                        }
                    } catch {}
                }

                const messageId = prefillParam?.messageId;
                if (messageId || prefillParam?.source === "sms" || prefillParam?.source === "sms_listener") {
                    try {
                        const raw = await AsyncStorage.getItem("messages_ignored_v1");
                        const ignoredMap: Record<string, boolean> = raw ? JSON.parse(raw) : {};
                        if (messageId) {
                            ignoredMap[String(messageId)] = true;
                        }
                        if (prefillParam?.smsDate) {
                            ignoredMap[String(prefillParam.smsDate)] = true;
                            if (prefillParam?.smsAddress) {
                                ignoredMap[`${prefillParam.smsAddress}_${prefillParam.smsDate}`] = true;
                            }
                        }
                        if (prefillParam?.date) {
                            const ts = new Date(prefillParam.date).getTime();
                            if (!isNaN(ts)) {
                                ignoredMap[String(ts)] = true;
                            }
                        }
                        await AsyncStorage.setItem("messages_ignored_v1", JSON.stringify(ignoredMap));

                        // Also record in sms_popup_added_v1 if messageId exists
                        if (messageId) {
                            const rawAdded = await AsyncStorage.getItem("sms_popup_added_v1");
                            const addedMap: Record<string, boolean> = rawAdded ? JSON.parse(rawAdded) : {};
                            addedMap[String(messageId)] = true;
                            await AsyncStorage.setItem("sms_popup_added_v1", JSON.stringify(addedMap));
                        }
                    } catch (storeErr) {
                        console.warn("Failed to mark message ignored in AsyncStorage", storeErr);
                    }

                    if (messageId) {
                        try {
                            const msgRef = doc(db, "users", userKey, "messages", String(messageId));
                            await updateDoc(msgRef, { processed: true, status: "added", expenseId: savedId });
                        } catch {}
                    }
                }
            } catch (msgErr) {
                console.warn("mark message processed error", msgErr);
            }

            if (prefillId) {
                removePendingPrefill(prefillId);
            }
            if (pendingDetailsId && Platform.OS === "android") {
                NativeModules.SmsListener?.removePendingDetails?.(pendingDetailsId).catch(() => {});
            }

            if (router.canGoBack()) {
                router.back();
            } else {
                router.replace("/");
            }
        } catch (err: any) {
            console.error("Save expense failed", err);
            Alert.alert("Error", err?.message || "Failed to save entry");
        } finally {
            setSaving(false);
        }
    }

    const formattedDate = date.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
    });

    const formattedTime = date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

    const isEditing = Boolean(editingId || route?.params?.prefill || prefillQuery);

    if (loadingPrefill) {
        return (
            <SafeAreaView
                edges={["top"]}
                style={[
                    styles.safe,
                    {
                        backgroundColor: theme.colors.background,
                        justifyContent: "center",
                        alignItems: "center",
                    },
                ]}
            >
                <ActivityIndicator size="large" color={theme.colors.primary} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <StatusBar
                barStyle={mode === "dark" ? "light-content" : "dark-content"}
                backgroundColor={theme.colors.background}
            />

            {/* Custom Modern Header */}
            <View style={[styles.headerBar, { borderBottomColor: theme.colors.cardBorder }]}>
                <TouchableOpacity
                    onPress={() => router.back()}
                    activeOpacity={0.7}
                    style={[styles.backBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                >
                    <IconChevronBack size={18} color={theme.colors.text} />
                </TouchableOpacity>

                <View style={styles.headerTitleWrap}>
                    <Text style={[styles.headerTitle, { color: theme.colors.text }]}>
                        {isEditing ? "Edit Entry" : "New Transaction"}
                    </Text>
                    <Text style={[styles.headerSubtitle, { color: theme.colors.muted }]}>
                        {type === "credit" ? "Income record" : "Expense record"}
                    </Text>
                </View>

                <View style={styles.headerSpacer} />
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : undefined}
                style={{ flex: 1 }}
            >
                <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.scrollContent}
                >
                    {/* Type Selector Segment */}
                    <View style={[styles.typeSwitcher, { backgroundColor: theme.colors.surfaceElevated }]}>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => setType("debit")}
                            style={[
                                styles.typeTab,
                                type === "debit" && [styles.typeTabActive, { backgroundColor: theme.colors.rose }],
                            ]}
                        >
                            <Text
                                style={[
                                    styles.typeTabText,
                                    { color: type === "debit" ? "#FFFFFF" : theme.colors.muted },
                                ]}
                            >
                                🔴 Expense (Debit)
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={() => setType("credit")}
                            style={[
                                styles.typeTab,
                                type === "credit" && [styles.typeTabActive, { backgroundColor: theme.colors.emerald }],
                            ]}
                        >
                            <Text
                                style={[
                                    styles.typeTabText,
                                    { color: type === "credit" ? "#FFFFFF" : theme.colors.muted },
                                ]}
                            >
                                🟢 Income (Credit)
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {/* Hero Amount Input Card */}
                    <View style={[styles.amountCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                        <Text style={[styles.inputLabelSmall, { color: theme.colors.muted }]}>AMOUNT</Text>
                        <View style={styles.amountInputRow}>
                            <Text
                                style={[
                                    styles.currencySymbol,
                                    { color: type === "credit" ? theme.colors.emerald : theme.colors.rose },
                                ]}
                            >
                                ₹
                            </Text>
                            <TextInput
                                placeholder="0"
                                placeholderTextColor={theme.colors.muted}
                                keyboardType="numeric"
                                style={[
                                    styles.amountTextInput,
                                    { color: type === "credit" ? theme.colors.emerald : theme.colors.rose },
                                ]}
                                value={amount}
                                onChangeText={(t) => {
                                    const cleaned = t.replace(/[^0-9.]/g, "");
                                    const parts = cleaned.split(".");
                                    setAmount(parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned);
                                }}
                                autoFocus={!isEditing}
                            />
                        </View>
                    </View>

                    {/* Description Input Card */}
                    <View style={[styles.formCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                        <Text style={[styles.inputLabelSmall, { color: theme.colors.muted }]}>DESCRIPTION</Text>
                        <TextInput
                            placeholder="e.g. Dinner with friends, Uber ride, Client payment..."
                            placeholderTextColor={theme.colors.muted}
                            style={[styles.descTextInput, { color: theme.colors.text }]}
                            value={description}
                            onChangeText={setDescription}
                            multiline
                        />
                    </View>

                    {/* Date & Time Selector */}
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setShowDatePicker(true)}
                        style={[styles.dateTimeCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}
                    >
                        <View style={[styles.calendarIconCircle, { backgroundColor: theme.colors.surfaceElevated }]}>
                            <IconCalendar size={18} color={theme.colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.inputLabelSmall, { color: theme.colors.muted }]}>DATE & TIME</Text>
                            <Text style={[styles.dateTimeValue, { color: theme.colors.text }]}>
                                {formattedDate} at {formattedTime}
                            </Text>
                        </View>
                        <Text style={[styles.changeText, { color: theme.colors.primary }]}>Change</Text>
                    </TouchableOpacity>

                    {/* Category Selector */}
                    <View style={[styles.sectionBlock, { marginTop: 18 }]}>
                        <Text style={[styles.sectionHeading, { color: theme.colors.text }]}>Category</Text>
                        <View style={styles.categoryGrid}>
                            {CATEGORIES.map((cat) => {
                                const selected = category === cat.name;
                                return (
                                    <TouchableOpacity
                                        key={cat.name}
                                        activeOpacity={0.8}
                                        onPress={() => setCategory(cat.name)}
                                        style={[
                                            styles.catChip,
                                            { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder },
                                            selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryGlow },
                                        ]}
                                    >
                                        <Text style={styles.catEmojiText}>{cat.emoji}</Text>
                                        <Text
                                            style={[
                                                styles.catChipLabel,
                                                { color: selected ? theme.colors.primary : theme.colors.textSecondary },
                                                selected && { fontWeight: "800" },
                                            ]}
                                        >
                                            {cat.name}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>

                    {/* Payment Method Selector */}
                    <View style={[styles.sectionBlock, { marginTop: 18 }]}>
                        <Text style={[styles.sectionHeading, { color: theme.colors.text }]}>Payment Method</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScrollRow}>
                            {PAYMENT_METHODS.map((pm) => {
                                const selected = paymentMethod === pm.name;
                                return (
                                    <TouchableOpacity
                                        key={pm.name}
                                        activeOpacity={0.8}
                                        onPress={() => setPaymentMethod(pm.name)}
                                        style={[
                                            styles.methodChip,
                                            { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder },
                                            selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primaryGlow },
                                        ]}
                                    >
                                        <Text style={{ fontSize: 16 }}>{pm.emoji}</Text>
                                        <Text
                                            style={[
                                                styles.methodChipText,
                                                { color: selected ? theme.colors.primary : theme.colors.textSecondary },
                                                selected && { fontWeight: "800" },
                                            ]}
                                        >
                                            {pm.name}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </View>

                    {/* Tags Cloud */}
                    <View style={[styles.sectionBlock, { marginTop: 18 }]}>
                        <Text style={[styles.sectionHeading, { color: theme.colors.text }]}>Tags</Text>
                        <View style={styles.tagsCloud}>
                            {TAGS.map((t) => {
                                const selected = selectedTags.includes(t);
                                return (
                                    <TouchableOpacity
                                        key={t}
                                        activeOpacity={0.8}
                                        onPress={() => toggleTag(t)}
                                        style={[
                                            styles.tagPill,
                                            { backgroundColor: theme.colors.surfaceElevated },
                                            selected && { backgroundColor: theme.colors.primary },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.tagPillText,
                                                { color: selected ? "#FFFFFF" : theme.colors.textSecondary },
                                            ]}
                                        >
                                            #{t}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>

                    {/* Save Button */}
                    <TouchableOpacity
                        activeOpacity={0.85}
                        style={[
                            styles.submitBtn,
                            { backgroundColor: type === "credit" ? theme.colors.emerald : theme.colors.rose },
                            saving && { opacity: 0.7 },
                        ]}
                        onPress={submitExpense}
                        disabled={saving}
                    >
                        {saving ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                            <Text style={styles.submitBtnText}>
                                {isEditing ? "Update Transaction" : type === "credit" ? "✓ Save Income" : "✓ Save Expense"}
                            </Text>
                        )}
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>

            {showDatePicker && (
                <DateTimePicker
                    value={date}
                    mode="date"
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    onChange={onChangeDate}
                />
            )}
            {showTimePicker && (
                <DateTimePicker
                    value={date}
                    mode="time"
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    onChange={onChangeTime}
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    headerBar: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    backBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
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
        fontWeight: "500",
        marginTop: 1,
    },
    headerSpacer: {
        width: 38,
    },
    scrollContent: {
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 40,
    },
    typeSwitcher: {
        flexDirection: "row",
        borderRadius: 14,
        padding: 3,
        marginBottom: 16,
    },
    typeTab: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
    },
    typeTabActive: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
        elevation: 3,
    },
    typeTabText: {
        fontSize: 13,
        fontWeight: "700",
    },
    amountCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 18,
        marginBottom: 14,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    inputLabelSmall: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.6,
        marginBottom: 6,
    },
    amountInputRow: {
        flexDirection: "row",
        alignItems: "center",
    },
    currencySymbol: {
        fontSize: 34,
        fontWeight: "800",
        marginRight: 6,
    },
    amountTextInput: {
        flex: 1,
        fontSize: 38,
        fontWeight: "900",
        padding: 0,
        letterSpacing: -0.5,
    },
    formCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
        marginBottom: 14,
    },
    descTextInput: {
        fontSize: 15,
        fontWeight: "500",
        minHeight: 44,
        padding: 0,
        lineHeight: 22,
    },
    dateTimeCard: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 18,
        borderWidth: 1,
        padding: 14,
        marginBottom: 14,
        gap: 12,
    },
    calendarIconCircle: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },
    dateTimeValue: {
        fontSize: 14,
        fontWeight: "700",
        marginTop: 2,
    },
    changeText: {
        fontSize: 12,
        fontWeight: "700",
    },
    sectionBlock: {
        marginBottom: 14,
    },
    sectionHeading: {
        fontSize: 14,
        fontWeight: "800",
        marginBottom: 10,
        letterSpacing: -0.2,
    },
    categoryGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    catChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    catEmojiText: {
        fontSize: 16,
    },
    catChipLabel: {
        fontSize: 13,
        fontWeight: "600",
    },
    hScrollRow: {
        gap: 8,
        paddingVertical: 2,
    },
    methodChip: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    methodChipText: {
        fontSize: 13,
        fontWeight: "600",
    },
    tagsCloud: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    tagPill: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 20,
    },
    tagPillText: {
        fontSize: 12,
        fontWeight: "700",
    },
    submitBtn: {
        paddingVertical: 16,
        borderRadius: 16,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 18,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.16,
        shadowRadius: 10,
        elevation: 4,
    },
    submitBtnText: {
        color: "#FFFFFF",
        fontSize: 16,
        fontWeight: "800",
    },
});
