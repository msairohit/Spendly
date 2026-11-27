import { Stack } from "expo-router";
import React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider } from "./AuthProvider";
import { ExpensesProvider } from "./ExpensesProvider";
import { ThemeProvider } from "./theme";

export default function RootLayout() {
  return (
    <AuthProvider>
      <ExpensesProvider>
        <ThemeProvider>
          {/* Provide safe area context app-wide so SafeAreaView/useSafeAreaInsets work correctly */}
          <SafeAreaProvider>
            {/* Hide the default Stack header so screens use their own custom headers */}
            <Stack screenOptions={{ headerShown: false }} />
          </SafeAreaProvider>
        </ThemeProvider>
      </ExpensesProvider>
    </AuthProvider>
  );
}
