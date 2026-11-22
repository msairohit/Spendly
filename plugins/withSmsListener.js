// @ts-check
/**
 * withSmsListener.js
 *
 * Expo Config Plugin — survives every `npx expo prebuild`.
 * Automatically configures:
 *  1. RECEIVE_SMS, READ_SMS, and POST_NOTIFICATIONS permissions in AndroidManifest.xml
 *  2. Static SmsReceiver and NotificationActionReceiver in AndroidManifest.xml
 *  3. Copies all Kotlin background and listener files into the generated android/ tree
 *  4. Patches MainApplication.kt to register SmsListenerPackage
 */

const {
    withAndroidManifest,
    withMainApplication,
    withDangerousMod,
} = require("@expo/config-plugins");
const path = require("path");
const fs = require("fs");

const PACKAGE_NAME = "com.sai_rohit.Spendly";
const PACKAGE_PATH = PACKAGE_NAME.replace(/\./g, "/");

// ── 1. Configure AndroidManifest (Permissions & Static Receivers) ────────────
function withSmsManifestConfig(config) {
    return withAndroidManifest(config, (mod) => {
        const manifest = mod.modResults.manifest;

        // Permissions
        if (!manifest["uses-permission"]) manifest["uses-permission"] = [];
        const permissions = manifest["uses-permission"];
        const requiredPermissions = [
            "android.permission.RECEIVE_SMS",
            "android.permission.READ_SMS",
            "android.permission.POST_NOTIFICATIONS",
        ];

        for (const perm of requiredPermissions) {
            const exists = permissions.some((p) => p.$?.["android:name"] === perm);
            if (!exists) {
                permissions.push({ $: { "android:name": perm } });
            }
        }

        // Receivers
        if (!manifest.application) manifest.application = [{}];
        const app = manifest.application[0];
        if (!app.receiver) app.receiver = [];

        // Static SmsReceiver (listens even when app is closed / background)
        const hasSmsReceiver = app.receiver.some(
            (r) =>
                r.$?.["android:name"] === ".SmsReceiver" ||
                r.$?.["android:name"] === `${PACKAGE_NAME}.SmsReceiver`
        );
        if (!hasSmsReceiver) {
            app.receiver.push({
                $: {
                    "android:name": ".SmsReceiver",
                    "android:exported": "true",
                    "android:permission": "android.permission.BROADCAST_SMS",
                },
                "intent-filter": [
                    {
                        $: { "android:priority": "999" },
                        action: [
                            { $: { "android:name": "android.provider.Telephony.SMS_RECEIVED" } },
                        ],
                    },
                ],
            });
        }

        // Notification Action Receiver (handles notification button taps)
        const hasActionReceiver = app.receiver.some(
            (r) =>
                r.$?.["android:name"] === ".NotificationActionReceiver" ||
                r.$?.["android:name"] === `${PACKAGE_NAME}.NotificationActionReceiver`
        );
        if (!hasActionReceiver) {
            app.receiver.push({
                $: {
                    "android:name": ".NotificationActionReceiver",
                    "android:exported": "false",
                },
            });
        }

        return mod;
    });
}

// ── 2. Copy Kotlin source files ───────────────────────────────────────────────
function withSmsListenerKotlinFiles(config) {
    return withDangerousMod(config, [
        "android",
        (mod) => {
            const projectRoot = mod.modRequest?.projectRoot || process.cwd();
            const srcDir = path.join(__dirname, "android-src");
            const destDir = path.join(
                projectRoot,
                "android",
                "app",
                "src",
                "main",
                "java",
                ...PACKAGE_PATH.split("/")
            );

            if (!fs.existsSync(destDir)) {
                fs.mkdirSync(destDir, { recursive: true });
            }

            const files = [
                "SmsListenerModule.kt",
                "SmsListenerPackage.kt",
                "SmsReceiver.kt",
                "NotificationActionReceiver.kt",
                "TransactionClassifier.kt",
            ];

            for (const file of files) {
                const src = path.join(srcDir, file);
                const dest = path.join(destDir, file);
                if (fs.existsSync(src)) {
                    fs.copyFileSync(src, dest);
                    console.log(`[withSmsListener] Copied ${file} → android/`);
                } else {
                    console.warn(`[withSmsListener] Source file not found: ${src}`);
                }
            }

            return mod;
        },
    ]);
}

// ── 3. Register SmsListenerPackage in MainApplication.kt ─────────────────────
function withSmsListenerMainApplication(config) {
    return withMainApplication(config, (mod) => {
        let contents = mod.modResults.contents;

        if (contents.includes("SmsListenerPackage")) {
            return mod;
        }

        const importInsertPoint = findLastImportLine(contents);
        if (importInsertPoint !== -1) {
            const lines = contents.split("\n");
            lines.splice(
                importInsertPoint + 1,
                0,
                `import ${PACKAGE_NAME}.SmsListenerPackage`
            );
            contents = lines.join("\n");
        }

        contents = contents.replace(
            /(PackageList\(this\)\.packages\.apply\s*\{)([\s\S]*?)(\s*\})/,
            (match, open, body, close) => {
                const newBody = body.includes("add(MyReactNativePackage())")
                    ? body.replace(
                          /\/\/\s*add\(MyReactNativePackage\(\)\)/,
                          "add(SmsListenerPackage())"
                      )
                    : body + "\n              add(SmsListenerPackage())";
                return `${open}${newBody}${close}`;
            }
        );

        mod.modResults.contents = contents;
        return mod;
    });
}

function findLastImportLine(contents) {
    const lines = contents.split("\n");
    let last = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().startsWith("import ")) {
            last = i;
        }
    }
    return last;
}

// ── Compose into one plugin ──────────────────────────────────────────────────
/** @param {import('@expo/config-plugins').ConfigPlugin} config */
module.exports = function withSmsListener(config) {
    config = withSmsManifestConfig(config);
    config = withSmsListenerKotlinFiles(config);
    config = withSmsListenerMainApplication(config);
    return config;
};
