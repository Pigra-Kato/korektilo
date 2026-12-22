# Korektilo — Google Docs Add-on

Google Docs renders pages onto an HTML `<canvas>` rather than standard editable DOM fields, so this official Google Apps Script Add-on adds a **Korektilo** proofreading sidebar directly inside Google Docs.

## Quick Setup (2 Minutes)
1. Open any Google Doc → click **Extensions → Apps Script**.
2. Replace `Code.gs` with the contents of [Code.gs](./Code.gs).
3. Click **+** next to *Files* → **HTML** → name it `Sidebar` → paste [Sidebar.html](./Sidebar.html).
4. Save (`Ctrl+S`), reload your Google Doc, and open **Extensions → Korektilo → Kontroli dokumenton**.
   *(Make sure Korektilo Desktop is running in your system tray so `http://127.0.0.1:8010` is active.)*
