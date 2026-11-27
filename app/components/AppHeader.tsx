import React from "react";
import { StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "../theme";
import { IconChevronBack, IconMoon, IconSun } from "./Icons";

export default function AppHeader({
    title,
    subtitle,
    right,
    onBack,
}: {
    title: string;
    subtitle?: string;
    right?: React.ReactNode;
    onBack?: () => void;
}) {
    const { theme, toggleTheme, mode } = useTheme();

    return (
        <SafeAreaView edges={["top"]} style={[styles.safe, { backgroundColor: theme.colors.headerBg, borderBottomColor: theme.colors.cardBorder }]}>
            <StatusBar
                barStyle={mode === "dark" ? "light-content" : "dark-content"}
                backgroundColor={theme.colors.headerBg}
            />
            <View style={styles.row}>
                {onBack ? (
                    <TouchableOpacity
                        onPress={onBack}
                        activeOpacity={0.7}
                        style={[styles.actionBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                    >
                        <IconChevronBack size={18} color={theme.colors.text} />
                    </TouchableOpacity>
                ) : (
                    <View style={styles.actionSpacer} />
                )}

                <View style={styles.titleWrap}>
                    <Text style={[styles.title, { color: theme.colors.headerText }]} numberOfLines={1}>
                        {title}
                    </Text>
                    {subtitle ? (
                        <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    ) : null}
                </View>

                <View style={styles.right}>
                    {right}
                    <TouchableOpacity
                        onPress={() => toggleTheme()}
                        activeOpacity={0.7}
                        style={[styles.actionBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.cardBorder }]}
                    >
                        {mode === "dark" ? (
                            <IconSun size={18} color={theme.colors.warning} />
                        ) : (
                            <IconMoon size={18} color={theme.colors.indigo} />
                        )}
                    </TouchableOpacity>
                </View>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: {
        width: "100%",
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    row: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        minHeight: 56,
    },
    actionBtn: {
        width: 38,
        height: 38,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: "center",
        justifyContent: "center",
    },
    actionSpacer: {
        width: 38,
    },
    titleWrap: {
        flex: 1,
        paddingHorizontal: 12,
        alignItems: "center",
    },
    title: {
        fontSize: 17,
        fontWeight: "800",
        letterSpacing: -0.3,
    },
    subtitle: {
        fontSize: 12,
        marginTop: 2,
        fontWeight: "500",
    },
    right: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 8,
    },
});
