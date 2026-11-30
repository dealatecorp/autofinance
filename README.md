# PROFIT+ Auto Finance

A small browser based auto finance management prototype inspired by the uploaded desktop application screenshots.

## Windows desktop application

The desktop app includes the same interface, modules, PDF exports, UPI QR display, employee access, and print actions. It runs offline.

- Install `dist/PROFIT-Plus-Auto-Finance-1.0.0-Setup.exe` for a Start menu entry and desktop shortcut.
- Or run `dist/PROFIT-Plus-Auto-Finance-1.0.0-portable.exe` without installing.
- Windows records live in `%APPDATA%\PROFIT Plus Auto Finance`, separate from the executable. Updates and uninstalling preserve this folder.
- The executables are currently unsigned.

### Transfer existing browser records

1. In the existing browser site, sign in as administrator and open the profile menu at the top right.
2. Choose **Export data backup** and save the JSON file. This includes customers, transactions, employees, vouchers, master records, saved photos, and record counters.
3. Open the desktop application and sign in. Choose **File > Restore data backup** and select that JSON file.
4. Confirm replacement of the current desktop book, then sign in again. The browser copy remains unchanged.

Browser and desktop storage do not synchronize automatically. Keep backups when moving between computers. Before a desktop restore, the current book is copied to the `backups` folder under the application data folder; browser restores keep a recovery copy in `localStorage` under `profitplus-before-restore-v1`.

### Build or run from source

Use Node.js 22.12 or later on Windows:

```powershell
npm ci
npm start
npm test
npm run test:desktop
npm run dist:win
```

`npm run pack:win` builds the unpacked application for testing. Build output and dependencies are excluded from Git. Downloading development/build dependencies requires internet; using the built app does not.

## Open in a browser

Open `index.html` in a modern browser. No install step or server is required.

## Included workflows

- Dashboard with a portfolio overview and quick module shortcuts
- Customer creation with customer, guarantor, vehicle, branch, godown, and installment details
- Customer and HP account registers
- Receipt entry with generated receipt numbers and account balance updates
- Installment due list, customer ledger, HP register, daybook, and monthly transaction views
- Vehicle seizure and release status updates
- Employee profile management and an employee view limited to Due list and Payment entry
- Account closing checks and PDF exports across all export pages

The prototype stores entries and the selected view in this browser's `localStorage`. Use the View selector in the top bar to switch between Admin and Employee navigation. Employee access is an interface mode in this static prototype; it is not a secure sign-in system. The preloaded account data is fictional sample data. It does not connect to a finance database, printer service, payment gateway, or external accounting system.
