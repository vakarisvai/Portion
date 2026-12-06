# Portion

Portion is a household nutrition, body-weight and workout journal. A Mac or Windows laptop stores the journal. People using that laptop share a product library, and each person can pair a phone to their own profile.

| Where you open Portion | What you can do |
| --- | --- |
| Mac or Windows laptop | Use all three sections, manage profiles and pair phones. |
| Safari on iPhone or Chrome on Android | Use **Nutrition**, **Weight** and **Workouts** for your assigned profile over home Wi-Fi. You can pin the journal to your Home Screen. |
| Optional native iPhone or Android companion | Queue **meals** away from home and sync them to the **first household profile** later. For multiple people, use the phone browser setup below. |

**First-time setup:** [Run Portion on the laptop](#run-portion-on-the-laptop) → [Set up household profiles](#set-up-household-profiles) → [Pair and pin each phone](#pair-and-pin-each-phone).

**Daily use:** [Nutrition](#nutrition) · [Body weight](#body-weight) · [Workouts and templates](#workouts-and-templates) · [Offline meal logging](#offline-meal-logging) · [Backups and updates](#backups-and-updates).

## Run Portion on the laptop

Use the same macOS or Windows login when opening the shared household. Each operating-system account has its own journal file.

### Mac

1. Install Apple's Command Line Tools if needed. Run `xcode-select --install` in Terminal and finish the installer.
2. For a fresh install, run the commands below. If you already have a clone, open Terminal in that folder and run only the build and open commands.

   ```sh
   git clone https://github.com/vakarisvai/Portion.git
   cd Portion
   ./build.command
   open Portion.app
   ```

3. Keep this copy handy by dragging **Portion.app** from the clone onto the applications side of the Dock. Use this icon when reopening Portion so **Check for updates** uses the correct clone.

The Mac app uses AppKit and WebKit and has been built and tested on Apple Silicon. You can set up local AI later.

### Windows 10 or 11

1. Install Python 3.10 or later with the Windows Python launcher (`py`). Clone the repository with Git, or download and extract the whole project folder.
2. Double-click **Start Portion.cmd**. The first launch creates a Python environment under `%LOCALAPPDATA%\Portion\runtime` and uses the internet to install the phone-sharing dependencies.
3. Portion opens in the default browser. Keep the console window open while using the journal or sharing it with phones. If the browser stays closed, open the local address printed in the console.

For desktop journaling before the dependencies are available, run `py -3 -B windows\host.py` from the project folder. Use the launcher when ready to enable phone sharing.

## Set up household profiles

For example, Alex and Sam use one laptop and each has a phone. Both can add oats to the same product library. Each can record a weight on the same date, set a different protein goal, and log a different workout.

1. **Name the first profile.** On the laptop, click **Profile · My profile → Rename current profile**, enter **Alex**, then **Save name**. On upgrade, the first profile keeps the existing meals, goals, weights, templates, workouts and exercise defaults. Existing paired browsers also open this profile.
2. **Add the second person.** Click **Profile · Alex → Add profile**, enter **Sam**, then **Create and switch**. Sam starts with the household's products and an empty personal history.
3. **Switch on the laptop.** Click the profile button and use **Use on this laptop** to select a person. Check the displayed name before logging or pairing a phone. Anyone using this laptop login can switch profiles.
4. **Pair each person's phone.** Select Alex on the laptop and follow the steps below with Alex's phone. Switch to Sam and repeat with Sam's phone. After pairing, both phones can be used at the same time. Switching on the laptop leaves each phone assigned to its owner.

| Shared by the household | Kept for each profile |
| --- | --- |
| Library products, prices, label values, food matches, average piece weights and meal-suggestion roles | Meals and history, calorie and protein goals, Balance and nutrition reports, body-weight measurements, workout templates, logged sets, and exercise defaults |

## Pair and pin each phone

### Connect through the browser

1. Put the phone and laptop on the same private home network. Keep the laptop awake with Portion running.
2. On the laptop, select the phone owner's profile. Open **Phone sharing → Start sharing**. If sharing is already running, choose **New code for [name]**. Check **Pairing code for [name]** before continuing.
3. Scan the main browser QR with the phone's camera, or type the displayed HTTPS address ending in `/pair` into Safari or Chrome. The QR inside **Pair the offline phone app** is for the separately installed meal companion.
4. If the browser shows a certificate warning, compare the certificate's SHA-256 fingerprint with **Verify this computer’s certificate** on the laptop before accepting it.
5. Enter the **eight-digit code** and tap **Connect**. Each code can be used once and expires after five minutes. The journal opens and shows **Profile · [name]**. Pin **this journal page** after pairing. A shortcut to the `/pair` page would open the code form every time.

### iPhone Home Screen, including iPhone X on iOS 16

1. With the paired journal open in **Safari**, hold the phone upright. On iOS 16, **Share** is the square with an arrow pointing up in the bottom toolbar, beside the bookmarks icon. If the toolbar is hidden, swipe down slightly on the page to reveal it. Some newer Safari layouts put **Share** inside the page menu.
2. Tap **Share**, scroll down the action list and tap **Add to Home Screen**. If the action is missing, scroll to **Edit Actions** and enable it.
3. Name the shortcut **Portion** and tap **Add**. Return to the Home Screen and open **Portion**. If the icon asks for a code on its first launch, generate **New code for [name]** on the laptop and enter it **inside the Home Screen app**.
4. Check the profile name, close the icon and reopen it. It should open the same person's journal. The shortcut needs a connection to the sharing laptop. [Apple’s Safari guide](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios)

### Android Home Screen

1. Open the paired journal in **Chrome**. Tap the **⋮** menu beside the address bar.
2. Choose **Add to Home screen**, or **Install and create shortcut → Create shortcut** if your Chrome version uses that wording.
3. Name it **Portion**, tap **Add**, and confirm placement if prompted. Open the icon and check the profile name. If prompted to pair, generate a fresh code for that person. [Google’s Chrome shortcut guide](https://support.google.com/chrome/answer/15085120?co=GENIE.Platform%3DAndroid&hl=en)

### Pairing and sync troubleshooting

| What you see | What to do |
| --- | --- |
| The code expired or was already used | On the laptop select the intended profile and click **Phone sharing → New code for [name]**. |
| The phone shows the wrong name | Tap the profile button on that phone to reopen pairing. Enter a fresh code generated while the correct person is selected on the laptop. |
| The Home Screen icon always opens the code form | Pair, wait until the journal opens, then create the shortcut from that page. A paired browser can reconnect at the same address for up to a year. Clearing website data or using **Forget paired phones** requires a new pairing. |
| The phone cannot reach the journal | Wake the laptop, open Portion, check that sharing is running and confirm the current address. Guest Wi-Fi can isolate devices. On Windows allow inbound TCP port 8742 on the private network. For multiple network adapters or a VPN, set `PORTION_LAN_IP` to the laptop's private Wi-Fi IPv4 address before launching. The Windows desktop browser itself uses loopback port 8741. |
| A recent change is missing | Idle screens check for changes about every eight seconds. Use **Refresh journal** to load changes immediately. If two devices edited the same entry, close the editor, refresh and review the saved version. |

**Stop sharing** pauses connections. **Forget paired phones** revokes all paired browsers and both offline companions.

## Nutrition

Choose **Nutrition** from the main menu to open any of the five tools below. Select **Nutrition** again to return to the menu.

### Product library

1. Open **Product library → + New product**. Enter the product name, package price in euros, net package weight in grams, and nutrition values **per 100 g**. The four starter products use example prices. Edit them to match your receipts.
2. Enter label calories if available. With calories blank, Portion calculates energy using 4 kcal/g for protein and carbohydrate, 9 kcal/g for fat and 2 kcal/g for known fiber. Use the digestible carbohydrate amount on an EU label. Enter **0** for known zero fiber and leave the field blank for unknown fiber. A partial fiber total includes only the ingredients with known values. [EU energy conversion factors](https://www.legislation.gov.uk/eur/2011/1169/annex/XIV/adopted/data.xht)
3. Under **Use in meal suggestions**, leave name detection enabled, choose a recipe role, or exclude the product from suggestions. Choose **Save product**. Everyone in the household can now use it.

**Portions by the piece.** Edit the product's **Average weight per piece**, or choose **Calculate an average from several pieces**. For five peeled bananas weighing 340 g together, enter 340 g and 5 pieces, then **Use average → Save product**. The meal builder will start a banana at one piece (68 g). Use 0.5 for half a banana or switch to grams.

**Incomplete label.** In **New product**, expand **Estimate macros from an incomplete label**. Enter the name in English or Lithuanian, describe what you know and fill in any known macros. Choose **Estimate macros with local AI**, review its assumptions and estimated values, enter the pack weight and price, then choose **Add estimated product to library**. Estimated products carry a label in the library and meal history.

**Vitamins and minerals.** Select a **Reference food** with similar preparation and fortification, or use **Suggest match with local AI** and check its choice. Open **Review nutrient amounts** before saving. A match can supply estimates for up to 19 micronutrients. You can also log a product with its reference set to **Unknown**. Portion includes 29 offline reference foods. On the laptop, **Download full food table** fetches and caches the larger English catalog. [Norwegian Food Composition Table](https://www.matvaretabellen.no/en/api/)

### Meal builder and meal history

1. In **Meal builder**, tap **+ Add ingredient**, search the shared library, and select a product. Use **+ New product** in the ingredient picker if needed.
2. Enter the weight, adjust the slider, or enter pieces for a product with a known piece weight. The summary updates calories, protein, carbs, fat, fiber and cost as you go.
3. Enter a meal name and date, then **Save meal**. The example breakfast on a new journal is a draft until saved.
4. In **Meal history**, open a date to see its meals and expand a meal to see ingredient quantities and costs. Choose **Edit meal → Save changes** to correct it, or **Remove meal** and confirm. The date list runs newest first.

Saved meals retain the quantities, prices and micronutrient profiles used when logged. Corrections to a library product's calories, protein, carbs, fat and fiber are reflected in earlier meals and their reports across the household. Removing or editing a meal changes the totals for the person who logged it.

### Balance

Open **Balance**, enter your daily energy (kcal) and protein (g) goals, and select **Save goals**. **Today's balance** uses today's saved meals. Choose **Fill protein** to recalculate offers after logging, editing or removing a meal.

- With calories available, Portion looks for library products or combinations that cover the remaining protein and approach the calorie goal from below. A smaller portion of salmon with pasta, for example, may fit better than salmon alone.
- If reaching the protein goal requires exceeding the calorie goal, the smallest calorie surplus ranks first. If protein is already covered, the planner can fill the remaining calories.
- Review each offer's quantities, cost and projected balance. Tap **Log this portion** or **Log this meal** to add it to your profile.

### Nutrition assistant

Choose **Today** or the last **7, 30 or 90 days**, then expand **Vitamin & mineral averages**. Daily means use days with at least one logged meal. Coverage shows how many ingredient portions have a known amount, including measured zeros. Partial days and missing values can lower a reported average. Percentages use adult food-label reference values. [EU reference intakes](https://www.legislation.gov.uk/eur/2011/1169/annex/XIII/adopted/data.xht)

With local AI set up on the laptop, enter a question and tap **Ask local AI**. The answer uses the selected profile and period, including when you ask from a paired phone. The first reply can take a few minutes. Changing the period or profile starts a new conversation. [Set up local AI](#optional-local-ai)

## Body weight

Open **Weight → Log weight**, choose the date, enter kilograms, then tap **Save weight**. Both `86,3` and `86.3` save as 86.3 kg. Each person has one measurement per date. To correct it, use **Edit** beside the measurement or log the revised weight for that date. The line chart plots your measurements by calendar date.

## Workouts and templates

### Create a reusable template

1. Open **Workouts → Templates → New template** and give it a name, such as **Posterior 1**.
2. Enter an exercise name, such as **RDL**. Each row represents one set. Enter target reps for the first set, tap **Add set**, and enter target reps for the next. Two sets of eight should have two rows with **8** in each.
3. Choose **Add exercise** for the next lift. Use **×** beside a set or exercise to remove it. Select **Save template** when finished. To change it later, open **Templates → Edit**. Previously logged sessions keep the sets you actually performed.

### Log a workout

1. From the **Workouts** tab, tap **New workout**. In **Start from**, choose a template or **Custom workout**, then **Start workout**.
2. Check the workout name and date. For a template, review the prefilled sets. For a custom workout, enter your exercises and add sets. Type the kilograms used and the reps **actually completed** on each row. Enter **0 kg** for a bodyweight set.
3. Tap **Finish workout** to review. Under **Update exercise defaults**, check each exercise whose sets you want to use next time. Template workouts start with the boxes checked. Custom workouts start with them unchecked. Choose **Back to sets** to make a correction or **Save workout** to finish. Every exercise goes into history and charts, including the unchecked ones.

If you close the editor partway through, open **Workouts → Resume workout** on the same device and profile. Unfinished sets are kept locally as you type. **Discard workout** lets you clear the draft after confirmation. The Home Screen browser needs a connection to the laptop to open the journal and save the finished workout.

### How next time's defaults are chosen

Defaults belong to the **person and exercise**. When you start a template, Portion looks through that profile's logged workouts, newest workout date first, for the latest time that exercise was selected as a default. For two sessions on the same date, the one started later comes first. Each set remembers its own kg and reps.

| What you log | What the next workout shows |
| --- | --- |
| In **Posterior 1**, check **RDL** after doing **80 kg × 8** and **75 kg × 9**. | **Posterior 2** starts its first two RDL sets at **80 × 8** and **75 × 9**. An intervening Frontier workout without RDLs has no effect. |
| In **Posterior 2**, check **RDL** after doing **85 kg × 7** and **80 kg × 8**. | The next **Posterior 1** starts its RDLs at **85 × 7** and **80 × 8**. |
| In a custom session, do lighter RDLs and leave **RDL** unchecked. | The lighter session appears in history. Future RDLs still start at **85 × 7** and **80 × 8**. You can check a different exercise in that same session to update just its defaults. |

Use the same exercise name across templates. Capitalization and extra spaces are ignored, so `RDL` and `rdl` match. `Romanian deadlift` is a separate name. This also lets you track variations such as **Barbell RDL** and **Dumbbell RDL** independently.

The template determines **how many sets** appear. If the template has three sets and the latest selected RDL had two, the first two get the saved weights and reps. Set three starts with its template target reps and a blank weight. If there are no saved defaults for the exercise, every row starts that way. In a blank exercise added by hand, entering a matching name can fill all its saved sets. For workouts logged before the finish-screen checkboxes existed, past template sessions can supply defaults.

### Review workout history and progress

In **Workouts**, expand a dated session to see each exercise and its sets. Under **Exercise progress**, choose a lift to see a line chart of its **heaviest set on each logged date**. Two sessions on one day contribute one point for that exercise, using the higher weight. The separate **Weight** chart tracks body weight.


## Offline meal logging

The native companions queue meals for the **first household profile**. Pair once at home and sync the product library before leaving. Additional household profiles use the full journal through a phone browser on home Wi-Fi.

### Offline logging on iPhone

1. Check the build Mac and iPhone against Apple’s [Xcode compatibility table](https://developer.apple.com/support/xcode/). The project targets iOS 16. Direct installation also needs an Xcode release with device support for your phone and support for the build Mac’s macOS version. For example, Xcode 26.6 on macOS 26.2–26.x supports a physical iOS 16 device. Xcode 27.2 lists physical devices starting at iOS 17. You can install from another compatible Mac and then pair with your usual journal computer.
2. On that Mac, install the full Xcode application and open it once to finish setup. In **Xcode → Settings → Accounts**, add your Apple Account. Open `iPhone/Portion.xcodeproj` from the project folder. Select the blue Portion project, the **Portion** target, then **Signing & Capabilities**. Enable **Automatically manage signing** and choose your team. If Xcode reports that the bundle identifier is unavailable, use a unique identifier for your installation.
3. Connect the unlocked iPhone with a data-capable USB cable and tap **Trust** if prompted. Select the iPhone in Xcode’s run destination menu. If prompted for Developer Mode, on the phone open **Settings → Privacy & Security → Developer Mode**, enable it, restart and confirm. If the setting is missing, pair the phone with Xcode first. [Apple’s Developer Mode guide](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. Click **Run** (⌘R). Once Portion opens on the phone, disconnect the cable. With a free Personal Team, Apple’s provisioning profile expires after seven days. Re-run the project with the same team and bundle identifier to renew it. [Apple’s membership comparison](https://developer.apple.com/support/compare-memberships/)
5. On the journal computer, select the first profile, open **Phone sharing → Start sharing**, then expand **Pair the offline phone app**. Scan the QR inside that section with the iPhone Camera, tap the banner to open Portion, choose **Pair**, and allow local network access. The first sync downloads the product list. If the code has expired or was used for browser pairing, use **New code for [name]** for a fresh code.
6. To check the queue, switch the phone off Wi-Fi. Name and date a meal, choose a product, enter its weight in grams, tap **Add ingredient**, then **Save meal**. Check **Waiting to sync**. Reconnect to home Wi-Fi, tap **Sync now**, and check that the count returns to zero. On the computer, open **Nutrition → Meal history** and select the meal’s date.
7. For an arrival reminder on iOS 16, open **Shortcuts → Automation → Create Personal Automation → Wi-Fi** (use **+** if you already have automations). Select your home network, tap **Next → Add Action**, search for **Sync Portion**, select it, then finish the automation. When you join that Wi-Fi, tap the notification to run it. iOS 17 added **Run Immediately** for Wi-Fi triggers. iOS can also schedule background retries, and **Sync now** works whenever the paired computer is reachable. [Apple’s Shortcuts release notes](https://support.apple.com/en-ie/111098)

### Offline logging on Android

1. Open the `android` folder in Android Studio on your computer. Use the Android SDK 35 platform, JDK 17 and Gradle 8.9. Select an Android 8 or later phone and click **Run**. With the SDK and Gradle 8.9 installed, `gradle -p android :app:assembleDebug` also builds an APK at `android/app/build/outputs/apk/debug/app-debug.apk` from the project root.
2. Select the first profile, start sharing on the Mac or Windows PC and expand **Pair the offline phone app**. Scan the offline QR code with the Android camera, or paste its pairing link into the app. Confirm the computer address. Sync once at home to cache the product library.
3. Name a meal, choose the date, add products and weights, then tap **Save meal**. Android stores it on the phone and schedules a background retry when a network is available. Android controls when the job runs. **Sync now** retries immediately and refreshes the product list.

On both phones, the queue survives closing the app and keeps the original meal date and product snapshots. The computer acknowledges each meal by ID so an interrupted upload can retry safely. If the computer is asleep, reopen the phone app or tap **Sync now** after it wakes. One iPhone and one Android can stay paired at the same time. Pairing another device of the same type replaces its credentials. **Stop sharing** pauses connections. **Forget paired phones** revokes all paired browsers and both offline apps. Scan a new code from the same computer after an address or certificate change.

## Optional local AI

Logging, charts, nutrient tables and Balance work without model setup. The local model powers food matching, macro estimates and questions about your logged meals.

**On macOS**, install Homebrew, then run the following in Terminal. If Ollama is already running, skip the server command. [Homebrew installation](https://brew.sh/)

```sh
brew install llama.cpp ollama
ollama serve
```

In another Terminal, run `ollama pull qwen3:8b`. The download takes several gigabytes. The app reads the model under `~/.ollama/models` and runs Homebrew's `llama-completion` locally. You can stop the Ollama server after downloading.

**On Windows**, install Ollama, run `ollama pull qwen3:8b` once, and keep Ollama running while using AI features. Questions from a paired phone are processed on the laptop.

## Backups and updates

**Back up or move a household.** Quit Portion and copy the journal file. It contains the shared library and every profile's saved meals, goals, weights, templates and workouts. For a transfer between computers, close both apps and back up the destination journal before replacing it. On the new computer, reopen Portion and pair the phones there.

| Computer | Journal file |
| --- | --- |
| macOS | `~/Library/Application Support/Portion/journal.json` |
| Windows | `%LOCALAPPDATA%\Portion\journal.json` |

Git contains the application, starter foods and reference data. Your journal, settings and AI model live outside the clone. Chat is kept in memory while the app is open.

**Update a Mac clone.** Open the copy of **Portion.app** inside the clone that tracks the shared Git remote. Private repositories require working Git credentials. For an older clone, pull and rebuild once to get the update button.

Portion checks at launch and hourly while its window is visible. **Check for updates** runs a check immediately. When someone pushes a newer commit to the tracked branch, **Update** builds and verifies the new app, then fast-forwards the clone. **Restart Portion** opens the updated version. Save any unfinished meal before restarting. Your saved library and meals live in Application Support.

Updates pause if the clone has local source changes or diverging commits. A standalone app or a clone tracking a static `.bundle` file needs a clone connected to the shared Git remote for ongoing updates.

**Update a Windows clone.** Close Portion and its console, run `git pull --ff-only` from the project folder, and launch **Start Portion.cmd** again.

### Verify platform builds

Run `node --test tests/planner.test.cjs` for the meal planner. Install `windows/requirements.txt` and run `python -B tests/test_platforms.py -v` for desktop journal, TLS and phone sync checks. On a GitHub clone with Actions enabled, the manual **Build and verify Portion** workflow runs Windows tests, builds the Mac and iPhone simulator targets, and builds an Android debug APK. For ongoing use, build Android updates with the same signing key so they install over your existing app and queue.
