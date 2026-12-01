# Portion

Portion is a free local meal journal for macOS. Each macOS user has a separate product library, set of goals, and meal history.

## Run on your Mac

If you already have the built app, double-click **Portion.app** in Finder. To build a clone, install Apple’s Command Line Tools with `xcode-select --install` if needed. Run this command in the cloned folder, then open the app in Finder.

```sh
./build.command
```

The app uses AppKit and WebKit. It has been built and tested on Apple Silicon. Meal logging and Fill protein work without an AI installation. To enable the local AI, install [Homebrew](https://brew.sh/), then run:

```sh
brew install llama.cpp ollama
ollama serve
```

If Ollama is already running, skip the server command. In another Terminal run `ollama pull qwen3:8b` once. The model download takes several gigabytes. You can stop the Ollama server after the download. Portion reads the local model directly.

## Receive updates from Git

Clone the shared remote repository, run `./build.command`, and launch **Portion.app** from that clone. Each friend follows the upstream of their checked-out branch. A private repository requires Git credentials that already work from their Mac. For an older clone, pull and rebuild once to get the update button.

Portion checks at launch and hourly while its window is visible. **Check for updates** runs a check immediately. When someone pushes a newer commit to the tracked branch, **Update** builds and verifies the new app, then fast-forwards the clone. **Restart Portion** opens the updated version. Save any unfinished meal before restarting. Your saved library and meals live in Application Support.

Updates pause if the clone has local source changes or diverging commits. A standalone app or a clone tracking a static `.bundle` file needs a clone connected to the shared Git remote for ongoing updates.

## Connect a phone

On the Mac, open **Phone sharing → Start sharing**. Put the phone on the same private Wi-Fi and scan the QR code in its camera, or type the displayed HTTPS address in its browser. The browser may ask about the local certificate. Verify its SHA-256 fingerprint against **Verify this Mac’s certificate** before accepting it. Enter the eight-digit pairing code within five minutes. Keep the Mac awake and Portion open. If macOS asks for Local Network or incoming-connection access when starting the listener, allow it for your private network.

The phone and Mac use the same journal, including products, meals and goals. Both can add entries. Idle screens check for changes about every eight seconds. **Refresh journal** loads changes immediately. If both devices edit the same entry, close the editor, refresh and review it. The Mac runs AI requests. To end access or pair another phone, use **Stop sharing** and start a new session. Quitting Portion ends the browser session. The helper uses Apple’s Command Line Tools Python 3 and the system OpenSSL. A private IPv4 Wi-Fi or Ethernet interface and local TCP port 8742 are required; guest networks with client isolation can prevent pairing.

### Offline logging on iPhone

The iPhone companion caches your Mac’s product library. Choose products and weights, then save a named meal while away. The queue survives closing the app. **Sync now** sends it over your local network and refreshes the product list. Queued meals keep their original logging date. The Mac acknowledges each saved meal by ID so an interrupted upload can retry safely.

1. Open `iPhone/Portion.xcodeproj` in Xcode. Select your signing team under **Signing & Capabilities** and a unique bundle identifier if prompted. Select your iPhone (iOS 16 or later) and click **Run**.
2. Connect both devices to home Wi-Fi. On the Mac choose **Phone sharing → Start sharing → Pair the offline iPhone app**. Scan that QR code using the iPhone Camera, confirm pairing in Portion, and allow local network access. The first sync downloads the library. Restart sharing to generate a fresh pairing code if needed.
3. On iPhone, create a personal automation in **Shortcuts → Automation**. Choose **Wi-Fi**, select your home network, and add the **Sync Portion** action. On iOS 16, tap the automation notification to run it when you get home. On iOS 17 or later, choose **Run Immediately** for hands-free delivery. Running the action once at home lets you verify the connection before relying on it.

Keep the Mac awake with Portion open and sharing enabled for delivery. If the Mac is asleep when you arrive, the queue persists. iOS can schedule a later background refresh, and reopening the app or tapping **Sync now** retries. Background refresh timing is controlled by iOS. Mac sharing resumes on launch for a paired iPhone unless you chose **Stop sharing**. **Forget paired iPhone** revokes its access. If the Mac’s local IP or certificate changes, scan a fresh iPhone code for the same Mac. Android can use the existing live browser connection.

## Using Portion

- **Product library** stores your package price in euros, net weight in grams, and label values per 100 g. Enter label calories when available. Leaving calories blank uses 4 kcal/g for protein and carbohydrate and 9 kcal/g for fat, plus 2 kcal/g for known fiber. Use the digestible carbohydrate amount on an EU label. The four starter products have example prices.
- **Meal builder** lets you drag sliders or enter exact weights. The initial breakfast is an unsaved example. Give a meal a name and date, then choose **Save meal**.
- **Meal history** lets you expand a saved meal and choose **Edit meal**. Add a forgotten ingredient, change quantities, remove ingredients, or correct the name or date. Choose **Save changes** to update that entry. Library corrections to calories, protein, carbs, fat and fiber apply automatically to past meals, daily goals and assistant reports. Logged weights, prices and micronutrient profiles are retained.
- **Nutrition assistant** uses your Mac’s existing Qwen3 8B weights and llama.cpp installation. Choose a history period, review the vitamin and mineral table, and ask questions. The first reply can take a few minutes. Follow-up questions share the current conversation until you change the period or quit.

### Dietary fiber

Enter **Fiber (g per 100 g)** from the package or use the selected reference food’s fiber value. Enter 0 for a known zero and leave an unknown amount blank. Portions scale fiber alongside protein, carbs and fat in the builder, history and daily summaries. A partial total includes only known values. Correcting fiber in the library updates past meals that used that product. Reference data come from the [Norwegian Food Composition Table](https://www.matvaretabellen.no/en/); the calculated energy factors follow [Annex XIV of Regulation (EU) 1169/2011](https://www.legislation.gov.uk/eur/2011/1169/annex/XIV/adopted/data.xht).

### Log a product by the piece

In **Product library**, edit a product and enter its **Average weight per piece**. You can also select **Calculate an average from several pieces**. For example, enter 340 g for five peeled bananas, choose **Use average**, then save the product. Adding it to a meal now starts at one piece (68 g). Enter 0.5 for half a banana, or switch the unit to grams for a weighed portion. Saved meals keep the count and weight used when you logged them.

### Incomplete nutrition labels

Open **Product library → New product → Estimate macros from an incomplete label**. Enter the name and any known details in English or Lithuanian. For example, enter *Malta kiauliena* with *Riebalų mažiau nei 10 %, žalia*. You can also enter known macros in their individual fields. Select **Estimate macros with local AI** and review the assumption, estimated macros and calories per 100 g. Enter your pack weight and price and select **Add estimated product to library**. Estimated products stay marked in the library and meal history.

### Fill protein

Open **Fill protein**, enter your daily kcal and protein goals, and save them. Press **Fill protein** to recalculate offers from today’s saved meals and your product library. With calories left, offers that cover the remaining protein and come closest to the calorie goal from below appear first. Equal-calorie options favor less excess protein. When covering protein requires going over calories, the smallest surplus comes first. If protein is already covered, the planner can fill the remaining calories. Choose **Log this portion** or **Log this meal** to save it.

Meal names and preparation instructions use the selected library products. If a standalone portion leaves calories available, the planner also tries a smaller portion with a compatible side from your library.

Set **Use in meal suggestions** in a product’s editor to assign it a recipe role or exclude it. The planner also detects common foods by name, including curd and varškė.

## Food references

The app includes 29 offline food profiles. In a product’s editor, **Suggest match with local AI** compares its name with reference foods. Check the preparation and fortification before saving. The selected profile supplies estimated amounts for up to 19 vitamins and minerals. Unmatched foods can still be logged.

**Download full food table** in the library retrieves a public English-language catalog and caches it on your Mac. This optional download sends a request for the same file for every user. Product names, meals and questions stay on the device. Source: [Norwegian Food Composition Table](https://www.matvaretabellen.no/en/api/).

Nutrient averages use days with at least one logged meal. Coverage shows how many ingredient portions have a value for each nutrient. A known zero counts toward coverage. Partial days, generic food matches and incomplete nutrient data limit interpretation. Comparisons use adult food-label reference values from [Regulation (EU) 1169/2011, Annex XIII](https://www.legislation.gov.uk/eur/2011/1169/annex/XIII/adopted/data.xht). A food log alone cannot establish a deficiency.

## Local files

Products and meals are stored in `~/Library/Application Support/Portion/journal.json`. To back up your history, quit Portion and copy that file. Chat is kept in memory while the app is open.

The local AI reads the installed `qwen3:8b` model under `~/.ollama/models` and runs Homebrew’s `llama-completion` in offline mode. It requires no API key or running Ollama server.

A source clone includes only the app code, starter foods and reference data. Your journal, settings and AI model live outside the repository.
