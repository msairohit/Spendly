declare module "react-native-get-sms-android" {
    type SmsListFilter = {
        box?: "inbox" | "sent" | "draft" | "outbox" | "failed" | "queued";
        minDate?: number;
        maxDate?: number;
        bodyRegex?: string;
        address?: string;
        maxCount?: number;
        indexFrom?: number;
    };

    const SmsAndroid: {
        list(
            filter: string,
            failCallback: (error: string) => void,
            successCallback: (count: number, smsList: string) => void
        ): void;
    };

    export default SmsAndroid;
}
