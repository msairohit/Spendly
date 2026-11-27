import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useContext, useEffect, useState } from "react";

const THEME_KEY = "spendly_theme_v1";

const lightColors = {
    backgroundDark: "#0B0F19",
    background: "#F8FAFC",
    surface: "#FFFFFF",
    surfaceElevated: "#F1F5F9",
    card: "#FFFFFF",
    cardSecondary: "#F8FAFC",
    cardBorder: "#E2E8F0",
    border: "#E2E8F0",
    primary: "#0EA5E9",
    primaryGlow: "rgba(14, 165, 233, 0.15)",
    accent: "#06B6D4",
    indigo: "#6366F1",
    emerald: "#10B981",
    rose: "#F43F5E",
    amber: "#F59E0B",
    text: "#0F172A",
    textSecondary: "#475569",
    muted: "#94A3B8",
    headerBg: "#FFFFFF",
    headerText: "#0F172A",
    danger: "#F43F5E",
    success: "#10B981",
    warning: "#F59E0B",
    chipBg: "#F1F5F9",
    chipText: "#475569",
    palette: ["#0EA5E9", "#10B981", "#F59E0B", "#F43F5E", "#8B5CF6", "#06B6D4", "#EC4899"],
};

const darkColors = {
    backgroundDark: "#0B0F19",
    background: "#0B0F19",
    surface: "#131B2E",
    surfaceElevated: "#1E293B",
    card: "#131B2E",
    cardSecondary: "#1A243B",
    cardBorder: "rgba(255, 255, 255, 0.08)",
    border: "rgba(255, 255, 255, 0.12)",
    primary: "#38BDF8",
    primaryGlow: "rgba(56, 189, 248, 0.15)",
    accent: "#06B6D4",
    indigo: "#818CF8",
    emerald: "#34D399",
    rose: "#FB7185",
    amber: "#FBBF24",
    text: "#F8FAFC",
    textSecondary: "#94A3B8",
    muted: "#64748B",
    headerBg: "#0B0F19",
    headerText: "#F8FAFC",
    danger: "#FB7185",
    success: "#34D399",
    warning: "#FBBF24",
    chipBg: "#1E293B",
    chipText: "#94A3B8",
    palette: ["#38BDF8", "#34D399", "#FBBF24", "#FB7185", "#A78BFA", "#22D3EE", "#F472B6"],
};

export type ThemeColors = typeof lightColors;
type ThemeType = { colors: ThemeColors };

type ThemeState = {
    mode: "light" | "dark";
    theme: ThemeType;
    toggleTheme: () => Promise<void>;
    loading: boolean;
};

const ThemeContext = createContext<ThemeState>({
    mode: "dark",
    theme: { colors: darkColors },
    toggleTheme: async () => { },
    loading: false,
});

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
    const [mode, setMode] = useState<"light" | "dark">("dark");
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        (async () => {
            try {
                const s = await AsyncStorage.getItem(THEME_KEY);
                if (s === "light" || s === "dark") setMode(s);
            } catch (e) {
                // ignore
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    async function toggleTheme() {
        const next = mode === "dark" ? "light" : "dark";
        setMode(next);
        try {
            await AsyncStorage.setItem(THEME_KEY, next);
        } catch (e) {
            // ignore
        }
    }

    const theme = { colors: mode === "dark" ? darkColors : lightColors };

    return (
        <ThemeContext.Provider value={{ mode, theme, toggleTheme, loading }}>
            {children}
        </ThemeContext.Provider>
    );
};

export const useTheme = () => useContext(ThemeContext);
