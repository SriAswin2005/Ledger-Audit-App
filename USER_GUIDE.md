# Ledger AI — User Guide

Welcome to **Ledger AI**! This guide is designed to help you understand what this application does, how to use it, and how to get the most out of its features.

---

## What is Ledger AI?

Ledger AI is a smart desktop application designed to solve a very specific problem: **digitizing handwritten ledger bills**. 

In many businesses, bills are written by hand in a ledger book. Manually typing these bills into a computer or accounting software (like Tally) takes hours and is prone to human error. Ledger AI uses advanced artificial intelligence (Google Gemini) to read photos or scans of your handwritten bills, understand the messy handwriting, and automatically convert them into structured digital data. 

It doesn't just read the text—it actually checks the math on every row to ensure the total is correct, saving you from calculation mistakes!

---

## Step-by-Step: How to Use the App

### Step 1: Add Your AI Key (One-time setup)
Before the app can read your bills, it needs a "key" to access Google's AI.
1. Go to the **Settings** tab.
2. Get a free Gemini API key from Google AI Studio (it takes 2 minutes).
3. Type a name (like "My Key") and paste your key into the box, then click **Add Key**.
4. *(Optional)* If you use Tally accounting software, you can also set your Tally Ledger names here.

### Step 2: Add Your Bills
Go to the **Intake & Queue** tab. You have two ways to add bills:
* **Upload Files:** Drag and drop scanned PDFs or images of your bills right into the dashed box, or click the link to browse your computer.
* **Use a Camera:** Connect a webcam or document scanner. Select it from the dropdown, click **Start Camera**, align your physical ledger book on the screen, and click **Capture Image**.

### Step 3: Run the Audit
1. Once your bills are in the queue, click the **Run Batch Audit** button.
2. A console window will pop up showing you exactly what the AI is doing.
3. Sit back and relax! The AI will read the handwriting, organize the items, and do the math. 

### Step 4: Review Your Bills
1. Go to the **Workspace** tab. This is where you review the results.
2. On the left side, you will see a list of all processed bills, automatically organized into folders by their Bill Number (e.g., bills in the 2900s are grouped together).
3. Click on a bill. You will see the original photo on the left, and the digital, editable version on the right.
4. **Check for Red Flags (🚩):** If the AI noticed that a row's calculation is wrong (Price × Quantity doesn't match the Total), it will highlight that row in red. 
5. If the AI made a mistake reading the messy handwriting, just click into the text box and type the correct word or number. The app auto-saves your changes instantly!

### Step 5: Export Your Data
Once you are happy with the digital bills, you can export them.
* **Single Export:** Click **Export Excel** while viewing a bill to save just that one bill as a spreadsheet.
* **Batch Export:** Click **Export Batch Excel** to save *all* your bills into one large master spreadsheet with two sheets (a summary of all bills, and a detailed list of every single item).
* **Export to Tally:** Click **Export Batch Tally** to generate an XML file that you can directly import into Tally ERP9 or Tally Prime!

---

## Feature Explanations

* **Automatic Math Verification:** You never have to reach for a calculator again. As soon as a bill is processed, the app multiplies the Price and Quantity of every single row. If it doesn't match the written Total, it alerts you. It also checks if all the rows add up to the final Page Total at the bottom of the bill.
* **Multi-Page Bill Merging:** Sometimes a long bill takes up multiple pages in a ledger book, using "B/F" (Brought Forward) and "C/F" (Carried Forward) balances. Ledger AI is smart enough to detect this! It will automatically stitch those pages together into one single master digital bill.
* **Edit Rows Mode:** If you need to manually add a missing item or delete an accidental row, click the **Edit Rows** button in the Workspace. It will unlock the ability to add and remove rows.
* **Analytics Dashboard:** Go to the **Analytics** tab to see a beautiful visual summary of your business. It shows you your total expenses, your most frequent vendors, and which products you buy the most often.

---

## 🕵️ Hidden Features & Pro Tips

1. **The Local Cache (Save your quota!):** The app remembers every photo it processes. If you accidentally delete a digital bill and run the exact same photo through the app again, it will load instantly from its local memory without using up your daily Google AI quota.
2. **Hidden Developer Menu:** There is a secret menu for advanced troubleshooting! If you rapidly click the **Gemini AI Badge** in the top right corner of the app **5 times**, a hidden Developer Options menu will appear. This shows your unique Device ID and exact App Version, which is useful if you ever need to contact technical support.
3. **Automatic Fallback:** If you process hundreds of bills and hit Google's daily free limit, the app won't crash. It is programmed to automatically switch to backup AI models (like Gemini Flash-Lite) so your work is never interrupted.
4. **Instant Folder Access:** Want to see the raw files on your computer? In the Workspace tab, click the **Open Folder** button (the small folder icon next to the search bar) to instantly open the hidden folder where all your PDFs and Excel files are safely stored.
