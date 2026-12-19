import { collection, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import React, { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";
import { db } from "./firebase";
import { parseExpenseDate } from "./utils/dateParser";

export type ExpenseMeta = {
    rawSmsBody?: string;
    sender?: string;
    smsTimestamp?: string;
    messageBodySnippet?: string;
    fromSmsListener?: boolean;
    fromBackgroundNotification?: boolean;
    fromMessageId?: string;
    [key: string]: any;
};

export type Expense = {
    id: string;
    date: Date;
    description: string;
    amount: number;
    type: "debit" | "credit";
    category: string;
    paymentMethod?: string | null;
    tags: string[];
    photoUri?: string | null;
    createdAt?: any;
    meta?: ExpenseMeta | null;
};

type ExpensesContextType = {
    expenses: Expense[];
    loading: boolean;
};

const ExpensesContext = createContext<ExpensesContextType>({
    expenses: [],
    loading: false,
});

export const ExpensesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user } = useAuth();
    const [expenses, setExpenses] = useState<Expense[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!user?.email) {
            setExpenses([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        const userKey = encodeURIComponent(user.email);
        const colRef = collection(doc(db, "users", userKey), "expenses");
        const q = query(colRef, orderBy("createdAt", "desc"));

        const unsub = onSnapshot(
            q,
            (snap) => {
                const list: Expense[] = snap.docs.map((d) => {
                    const data = d.data() as any;
                    const dateField = parseExpenseDate(data.date, data.createdAt);
                    return {
                        id: d.id,
                        date: dateField,
                        description: data.description || "Untitled",
                        amount: typeof data.amount === "number" ? data.amount : parseFloat(data.amount || "0") || 0,
                        type: data.type === "credit" ? "credit" : "debit",
                        category: data.category || "Other",
                        paymentMethod: data.paymentMethod || null,
                        tags: Array.isArray(data.tags) ? data.tags : [],
                        photoUri: data.photoUri || null,
                        createdAt: data.createdAt,
                        meta: data.meta || null,
                    };
                });
                setExpenses(list);
                setLoading(false);
            },
            (err) => {
                console.warn("expenses snapshot error", err);
                setLoading(false);
            }
        );

        return unsub;
    }, [user?.email]);

    return (
        <ExpensesContext.Provider value={{ expenses, loading }}>
            {children}
        </ExpensesContext.Provider>
    );
};

export function useExpenses() {
    return useContext(ExpensesContext);
}
