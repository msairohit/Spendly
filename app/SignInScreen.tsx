import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "./AuthProvider";
import { IconChevronBack, IconWallet } from "./components/Icons";
import { useTheme } from "./theme";

export default function SignInScreen() {
    const router = useRouter();
    const { signIn } = useAuth();
    const { theme, mode } = useTheme();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);

    async function onSignIn() {
        if (!email.trim() || !password.trim()) {
            Alert.alert("Missing Details", "Please enter both your email and password.");
            return;
        }
        setBusy(true);
        try {
            await signIn(email.trim(), password);
            router.replace("/");
        } catch (e: any) {
            Alert.alert("Sign In Failed", e?.message || "Invalid credentials. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]}>
            <StatusBar
                barStyle={mode === "dark" ? "light-content" : "dark-content"}
                backgroundColor={theme.colors.background}
            />

            {/* Back button */}
            <View style={styles.topBar}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => router.back()}
                    style={[styles.backBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                >
                    <IconChevronBack size={18} color={theme.colors.text} />
                </TouchableOpacity>
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : undefined}
                style={styles.container}
            >
                {/* Branding Hero */}
                <View style={styles.header}>
                    <View style={[styles.logoCircle, { backgroundColor: theme.colors.primaryGlow }]}>
                        <IconWallet size={32} color={theme.colors.primary} />
                    </View>
                    <Text style={[styles.title, { color: theme.colors.text }]}>Welcome back</Text>
                    <Text style={[styles.sub, { color: theme.colors.muted }]}>
                        Sign in to track spending and stay intentional
                    </Text>
                </View>

                {/* Form Card */}
                <View style={[styles.card, { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder }]}>
                    <Text style={[styles.fieldLabel, { color: theme.colors.muted }]}>EMAIL ADDRESS</Text>
                    <TextInput
                        placeholder="you@example.com"
                        placeholderTextColor={theme.colors.muted}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        style={[styles.input, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                        value={email}
                        onChangeText={setEmail}
                    />

                    <Text style={[styles.fieldLabel, { color: theme.colors.muted, marginTop: 14 }]}>PASSWORD</Text>
                    <TextInput
                        placeholder="Enter your password"
                        placeholderTextColor={theme.colors.muted}
                        secureTextEntry
                        style={[styles.input, { backgroundColor: theme.colors.surface, color: theme.colors.text, borderColor: theme.colors.cardBorder }]}
                        value={password}
                        onChangeText={setPassword}
                    />

                    <TouchableOpacity
                        activeOpacity={0.85}
                        style={[styles.button, { backgroundColor: theme.colors.primary }, busy && { opacity: 0.7 }]}
                        onPress={onSignIn}
                        disabled={busy}
                    >
                        {busy ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                            <Text style={styles.buttonText}>Sign In</Text>
                        )}
                    </TouchableOpacity>

                    <View style={styles.row}>
                        <Text style={[styles.small, { color: theme.colors.muted }]}>Don&apos;t have an account?</Text>
                        <TouchableOpacity onPress={() => router.push("/SignUpScreen")}>
                            <Text style={[styles.link, { color: theme.colors.primary }]}> Create one</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: {
        flex: 1,
    },
    topBar: {
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    backBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    container: {
        flex: 1,
        paddingHorizontal: 22,
        justifyContent: "center",
        paddingBottom: 40,
    },
    header: {
        alignItems: "center",
        marginBottom: 28,
    },
    logoCircle: {
        width: 68,
        height: 68,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 16,
    },
    title: {
        fontSize: 26,
        fontWeight: "900",
        letterSpacing: -0.5,
    },
    sub: {
        fontSize: 14,
        marginTop: 6,
        textAlign: "center",
    },
    card: {
        borderRadius: 22,
        borderWidth: 1,
        padding: 22,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
        elevation: 3,
    },
    fieldLabel: {
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.6,
        marginBottom: 6,
    },
    input: {
        borderWidth: 1,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 12,
        fontSize: 15,
    },
    button: {
        paddingVertical: 15,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 20,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 8,
        elevation: 3,
    },
    buttonText: {
        color: "#FFFFFF",
        fontWeight: "800",
        fontSize: 15,
    },
    row: {
        flexDirection: "row",
        justifyContent: "center",
        marginTop: 18,
    },
    small: {
        fontSize: 13,
        fontWeight: "500",
    },
    link: {
        fontSize: 13,
        fontWeight: "800",
    },
});
