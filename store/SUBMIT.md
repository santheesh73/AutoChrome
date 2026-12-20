# How to submit Spidy

1. Register at https://chrome.google.com/webstore/devconsole (one-time US$5 fee, Google account, 2-step verification on).
2. **New item** → upload `spidy-webstore.zip` (build it with `pnpm webstore`).
3. **Store listing:** copy the text from `LISTING.md`; upload the 5 screenshots and the small promo tile; set the icon (128×128 is inside the zip).
4. **Privacy practices:** paste the single purpose and each permission reason from `PERMISSIONS.md`; declare that you do **not** sell data and use no remote code; set the privacy-policy URL from `LISTING.md`. Declare the data types handled: website content, personally identifiable information (if the user's pages contain it), authentication info (the API key, stored locally), user activity, location/history (browsing history on request).
5. **Distribution:** choose *Unlisted* if you only want people with the link, or *Public*.
6. Submit. Review usually takes days; broad permissions (`<all_urls>`, history) get extra scrutiny and the reviewer may ask for a test key. Be ready to explain the optional `debugger` permission.
7. Other Chromium browsers: Edge, Brave, Opera and Vivaldi can install from the Chrome Web Store. Edge also has its own Add-ons store (https://partner.microsoft.com/dashboard/microsoftedge) where the same zip can be uploaded.

Before submitting: the name "Spidy" is close to a well-known character name. The icon is original art, but a reviewer or rights holder could object; consider a more distinct name if you publish publicly.
