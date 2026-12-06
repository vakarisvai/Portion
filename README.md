# Portion

Portion is a local meal journal for macOS and Windows. Each desktop account hosts a household journal with a shared product library and separate personal profiles. An iPhone or Android phone can use the full journal in a browser on the same private Wi-Fi. The optional phone apps can also log meals away from home and sync them later.

| Device | Getting started |
| --- | --- |
| Mac | Open **Portion.app**, or build it from the clone using the steps below. |
| Windows 10/11 | Install Python 3.10+ with the Windows Python launcher, then double-click **Start Portion.cmd** in the project folder. |
| iPhone or Android on home Wi-Fi | Start **Phone sharing** on either computer, then scan the browser QR code and enter the pairing code. |
| Offline phone logging | Pair the iOS 16+ or Android 8+ companion with either computer. See the installation steps below. |

## Run on your Mac

If you already have the built app, double-click **Portion.app** in Finder. To build a clone, install Apple’s Command Line Tools with `xcode-select --install` if needed. Run this command in the cloned folder, then open the app in Finder.

```sh
./build.command
```

The app uses AppKit and WebKit. It has been built and tested on Apple Silicon. Meal logging and Balance work without an AI installation. To enable the local AI, install [Homebrew](https://brew.sh/), then run:

```sh
brew install llama.cpp ollama
ollama serve
```

If Ollama is already running, skip the server command. In another Terminal run `ollama pull qwen3:8b` once. The model download takes several gigabytes. You can stop the Ollama server after the download. Portion reads the local model directly.

## Run on Windows

Clone or extract the whole project folder. **Start Portion.cmd** creates a Python environment under `%LOCALAPPDATA%\Portion\runtime` and installs the TLS and QR-code dependencies on first launch. First-time setup requires internet access. For a first launch with Python already installed and no internet connection, run `py -3 -B windows\host.py` from the project folder for desktop journaling. Use the launcher to install the phone-sharing dependencies when internet is available. The launcher opens the journal in your default browser. Keep its console window open while using the app. If the browser does not open, use the local link printed in the console.

Meals, products and daily goals are stored in `%LOCALAPPDATA%\Portion\journal.json`. Both desktop apps use the same journal format. To transfer an existing journal, close both apps and back up the destination journal before copying the file. The planner and bundled food data work offline. To use the optional local AI assistant, install Ollama for Windows, run `ollama pull qwen3:8b`, and keep Ollama running.

Choose **Phone sharing → Start sharing** to enable the private HTTPS listener. Allow inbound TCP port 8742 on your private network if Windows Firewall prompts. On a PC with several network adapters or a VPN, you can set `PORTION_LAN_IP` to the PC’s private Wi-Fi IPv4 address before launching. The desktop browser itself uses loopback port 8741. To update a Git clone, close Portion, run `git pull`, then launch it again.

## Receive updates from Git

To keep opening the tracked copy on macOS, quit Portion and remove any old Portion icon from the Dock. In Finder, open the Git clone, then drag its **Portion.app** to the applications side of the Dock.

Clone the shared remote repository, run `./build.command`, and launch **Portion.app** from that clone. Each friend follows the upstream of their checked-out branch. A private repository requires Git credentials that already work from their Mac. For an older clone, pull and rebuild once to get the update button.

Portion checks at launch and hourly while its window is visible. **Check for updates** runs a check immediately. When someone pushes a newer commit to the tracked branch, **Update** builds and verifies the new app, then fast-forwards the clone. **Restart Portion** opens the updated version. Save any unfinished meal before restarting. Your saved library and meals live in Application Support.

Updates pause if the clone has local source changes or diverging commits. A standalone app or a clone tracking a static `.bundle` file needs a clone connected to the shared Git remote for ongoing updates.

## Connect a phone

On either desktop, open **Phone sharing → Start sharing**. Put the phone on the same private Wi-Fi and scan the browser QR code or type the HTTPS address. If the browser asks about the local certificate, verify its SHA-256 fingerprint against **Verify this computer’s certificate** before accepting it. Enter the eight-digit code within five minutes. Keep the computer awake with Portion running.

The paired phone browser opens its assigned profile. Idle screens check for changes about every eight seconds. **Refresh journal** loads changes immediately. If both devices edit the same entry, close the editor, refresh and review it. The computer runs AI requests. To get a fresh pairing code, stop and restart sharing. A paired browser can reconnect at the same address for up to one year, including after sharing or the computer restarts. On iPhone, enter the code from the Home Screen icon you intend to use. Clearing website data or choosing **Forget paired phones** requires a new code. A private IPv4 interface and local TCP port 8742 are required. Guest networks that isolate devices can prevent pairing. macOS uses the Command Line Tools Python and system OpenSSL for its phone listener.

### Two people sharing a laptop

1. On the laptop, click **Profile · My profile → Rename current profile** and enter the name of the person who owns the existing logs. On upgrade, that first profile keeps the previous meals, goals, weight history, templates, workouts and exercise defaults.
2. With that person selected, open **Phone sharing → Start sharing**. Check the name above the pairing code. Enter the code in their phone browser or Home Screen app. The profile button on the phone shows whose logs it uses.
3. On the laptop, click **Profile → Add profile**, enter the second person's name, and choose **Create and switch**. Open **Phone sharing → New code for [name]** and pair their phone. If the phone is already paired, tap its profile button to enter the new code.
4. Use the profile button to switch people on the laptop. Both can add or correct shared products. Meals, daily goals, assistant reports, weigh-ins, workout templates, and exercise history belong to the selected person. Laptop users can switch between all profiles. Each phone browser remembers its own assignment.
5. Existing browser pairings and offline native apps continue with the first profile. Other household members can use the full journal through the paired browser on home Wi-Fi.

### Offline logging on iPhone

**For the full journal at home**, start Phone sharing on the computer, scan the first QR code with the iPhone Camera, open the address in Safari and enter the eight-digit code. Keep the computer awake and the phone on the same private Wi-Fi. In Safari, **Share → Add to Home Screen** gives you a shortcut. This browser connection requires the host to be reachable.

**For logging away from home**, install the native companion once, pair it at home and download your product library:

1. Check the build Mac and iPhone against Apple’s [Xcode compatibility table](https://developer.apple.com/support/xcode/). The project targets iOS 16. Direct installation also needs an Xcode release with device support for your phone and support for the build Mac’s macOS version. For example, Xcode 26.6 on macOS 26.2–26.x supports a physical iOS 16 device. Xcode 27.2 lists physical devices starting at iOS 17. You can install from another compatible Mac and then pair with your usual journal computer.
2. On that Mac, install the full Xcode application and open it once to finish setup. In **Xcode → Settings → Accounts**, add your Apple Account. Open `iPhone/Portion.xcodeproj` from the project folder. Select the blue Portion project, the **Portion** target, then **Signing & Capabilities**. Enable **Automatically manage signing** and choose your team. If Xcode reports that the bundle identifier is unavailable, use a unique identifier for your installation.
3. Connect the unlocked iPhone with a data-capable USB cable and tap **Trust** if prompted. Select the iPhone in Xcode’s run destination menu. If prompted for Developer Mode, on the phone open **Settings → Privacy & Security → Developer Mode**, enable it, restart and confirm. If the setting is missing, pair the phone with Xcode first. [Apple’s Developer Mode guide](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. Click **Run** (⌘R). Once Portion opens on the phone, disconnect the cable. With a free Personal Team, Apple’s provisioning profile expires after seven days. Re-run the project with the same team and bundle identifier to renew it. [Apple’s membership comparison](https://developer.apple.com/support/compare-memberships/)
5. On the journal computer, open **Phone sharing → Start sharing**, then expand **Pair the offline phone app**. Scan the QR inside that section with the iPhone Camera, tap the banner to open Portion, choose **Pair**, and allow local network access. The first sync downloads the product list. If the code has expired or was used for browser pairing, stop and restart sharing for a fresh code.
6. To check the queue, switch the phone off Wi-Fi. Name and date a meal, choose a product, enter its weight in grams, tap **Add ingredient**, then **Save meal**. Check **Waiting to sync**. Reconnect to home Wi-Fi, tap **Sync now**, and check that the count returns to zero. On the computer, open **Meal history** and select the meal’s date.
7. For an arrival reminder on iOS 16, open **Shortcuts → Automation → Create Personal Automation → Wi-Fi** (use **+** if you already have automations). Select your home network, tap **Next → Add Action**, search for **Sync Portion**, select it, then finish the automation. When you join that Wi-Fi, tap the notification to run it. iOS 17 added **Run Immediately** for Wi-Fi triggers. iOS can also schedule background retries, and **Sync now** works whenever the paired computer is reachable. [Apple’s Shortcuts release notes](https://support.apple.com/en-ie/111098)

### Offline logging on Android

1. Open the `android` folder in Android Studio on your computer. Use the Android SDK 35 platform, JDK 17 and Gradle 8.9. Select an Android 8 or later phone and click **Run**. With the SDK and Gradle 8.9 installed, `gradle -p android :app:assembleDebug` also builds an APK at `android/app/build/outputs/apk/debug/app-debug.apk` from the project root.
2. Start sharing on the Mac or Windows PC and expand **Pair the offline phone app**. Scan the offline QR code with the Android camera, or paste its pairing link into the app. Confirm the computer address. Sync once at home to cache the product library.
3. Name a meal, choose the date, add products and weights, then tap **Save meal**. Android stores it on the phone and schedules a background retry when a network is available. Android controls when the job runs. **Sync now** retries immediately and refreshes the product list.

On both phones, the queue survives closing the app and keeps the original meal date and product snapshots. The computer acknowledges each meal by ID so an interrupted upload can retry safely. If the computer is asleep, reopen the phone app or tap **Sync now** after it wakes. One iPhone and one Android can stay paired at the same time. Pairing another device of the same type replaces its credentials. **Stop sharing** pauses connections. **Forget paired phones** revokes all paired browsers and both offline apps. Scan a new code from the same computer after an address or certificate change.

### Verify platform builds

Run `node --test tests/planner.test.cjs` for the meal planner. Install `windows/requirements.txt` and run `python -B tests/test_platforms.py -v` for desktop journal, TLS and phone sync checks. On a GitHub clone with Actions enabled, the manual **Build and verify Portion** workflow runs Windows tests, builds the Mac and iPhone simulator targets, and builds an Android debug APK. For ongoing use, build Android updates with the same signing key so they install over your existing app and queue.

## Using Portion

The main navigation has three sections. Choose **Nutrition** to open Product library, Meal builder, Meal history, Balance, or Nutrition assistant. Choose **Weight** or **Workouts** for your training journal.

- **Product library** stores your package price in euros, net weight in grams, and label values per 100 g. Enter label calories when available. Leaving calories blank uses 4 kcal/g for protein and carbohydrate and 9 kcal/g for fat, plus 2 kcal/g for known fiber. Use the digestible carbohydrate amount on an EU label. The four starter products have example prices.
- **Meal builder** lets you drag sliders or enter exact weights. The initial breakfast is an unsaved example. Give a meal a name and date, then choose **Save meal**.
- **Meal history** groups saved meals by calendar date, newest first. Select a day to see its meals, then expand a meal to see its ingredients or choose **Edit meal**. Add a forgotten ingredient, change quantities, remove ingredients, or correct the name or date. Choose **Save changes** to update that entry. Library corrections to calories, protein, carbs, fat and fiber apply automatically to past meals, daily goals and assistant reports. Logged weights, prices and micronutrient profiles are retained.
- **Nutrition assistant** uses your Mac’s existing Qwen3 8B weights and llama.cpp installation. Choose a history period, review the vitamin and mineral table, and ask questions. The first reply can take a few minutes. Follow-up questions share the current conversation until you change the period or quit.

### Weight and Workouts

Open **Weight → Log weight** to record kilograms for a date. Saving the same date updates that day's measurement. The chart plots measurements by calendar date.

On your paired iPhone Home Screen app or on the computer, open **Workouts → Templates → New template**. Name the routine, add exercises and add one row per set with its target reps. In **Workouts → New workout**, select the routine or **Custom workout**. Enter each set’s kilograms and reps (use 0 kg for bodyweight), then choose **Finish workout**. On the finish screen, select which exercises should supply future defaults, then tap **Save workout**. Template exercises start checked and custom workouts start unchecked. All sets appear in history and charts. Across templates, Portion matches exercise names ignoring case and extra spaces and fills each planned set from the latest selected session by workout date. Additional planned sets use the template’s target reps and start with a blank weight. When entering a blank exercise by hand, choosing the same name loads the saved sets. Template sessions logged before this feature can supply defaults. History keeps the original sets even if you edit the template later. **Exercise progress** plots the heaviest set for the selected exercise on each date.

An unfinished workout is kept on the device as you type. Reopen **Workouts → Resume workout** to continue. The iPhone Home Screen browser needs a connection to your sharing computer to open the journal and save a finished session.

### Dietary fiber

Enter **Fiber (g per 100 g)** from the package or use the selected reference food’s fiber value. Enter 0 for a known zero and leave an unknown amount blank. Portions scale fiber alongside protein, carbs and fat in the builder, history and daily summaries. A partial total includes only known values. Correcting fiber in the library updates past meals that used that product. Reference data come from the [Norwegian Food Composition Table](https://www.matvaretabellen.no/en/); the calculated energy factors follow [Annex XIV of Regulation (EU) 1169/2011](https://www.legislation.gov.uk/eur/2011/1169/annex/XIV/adopted/data.xht).

### Log a product by the piece

In **Product library**, edit a product and enter its **Average weight per piece**. You can also select **Calculate an average from several pieces**. For example, enter 340 g for five peeled bananas, choose **Use average**, then save the product. Adding it to a meal now starts at one piece (68 g). Enter 0.5 for half a banana, or switch the unit to grams for a weighed portion. Saved meals keep the count and weight used when you logged them.

### Incomplete nutrition labels

Open **Product library → New product → Estimate macros from an incomplete label**. Enter the name and any known details in English or Lithuanian. For example, enter *Malta kiauliena* with *Riebalų mažiau nei 10 %, žalia*. You can also enter known macros in their individual fields. Select **Estimate macros with local AI** and review the assumption, estimated macros and calories per 100 g. Enter your pack weight and price and select **Add estimated product to library**. Estimated products stay marked in the library and meal history.

### Balance

Open **Balance**, enter your daily kcal and protein goals, and save them. Press **Fill protein** to recalculate offers from today’s saved meals and your product library. With calories left, offers that cover the remaining protein and come closest to the calorie goal from below appear first. Equal-calorie options favor less excess protein. When covering protein requires going over calories, the smallest surplus comes first. If protein is already covered, the planner can fill the remaining calories. Choose **Log this portion** or **Log this meal** to save it.

Meal names and preparation instructions use the selected library products. If a standalone portion leaves calories available, the planner also tries a smaller portion with a compatible side from your library.

Set **Use in meal suggestions** in a product’s editor to assign it a recipe role or exclude it. The planner also detects common foods by name, including curd and varškė.

## Food references

The app includes 29 offline food profiles. In a product’s editor, **Suggest match with local AI** compares its name with reference foods. Check the preparation and fortification before saving. The selected profile supplies estimated amounts for up to 19 vitamins and minerals. Unmatched foods can still be logged.

**Download full food table** in the library retrieves a public English-language catalog and caches it on your computer. This optional download sends a request for the same file for every user. Product names, meals and questions stay on the device. Source: [Norwegian Food Composition Table](https://www.matvaretabellen.no/en/api/).

Nutrient averages use days with at least one logged meal. Coverage shows how many ingredient portions have a value for each nutrient. A known zero counts toward coverage. Partial days, generic food matches and incomplete nutrient data limit interpretation. Comparisons use adult food-label reference values from [Regulation (EU) 1169/2011, Annex XIII](https://www.legislation.gov.uk/eur/2011/1169/annex/XIII/adopted/data.xht). A food log alone cannot establish a deficiency.

## Local files

On macOS, products and meals are stored in `~/Library/Application Support/Portion/journal.json`. To back up your history, quit Portion and copy that file. Chat is kept in memory while the app is open.

On macOS, the local AI reads the installed `qwen3:8b` model under `~/.ollama/models` and runs Homebrew’s `llama-completion` in offline mode. It requires no API key or running Ollama server.

A source clone includes only the app code, starter foods and reference data. Your journal, settings and AI model live outside the repository.
