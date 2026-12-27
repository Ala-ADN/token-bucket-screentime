# Token Bucket Screentime

Hide feeds, Reels and Shorts in Firefox. Messenger, Instagram Direct and Stories share a timer. YouTube search and regular videos stay untimed.

Start with 5 minutes. Earn 1 minute per 20 minutes away, up to 12 saved and 45 spent per day. **The timed tab closes at zero.**

## Setup

1. **Block Site by Ray** — Import [Block-Site.txt](./Block-Site.txt) under **Import Rules (TXT File)** and save. For dark mode, paste [Block-Site.css](./Block-Site.css) into **Blocked Page → Custom CSS**.
2. **uBlock Origin** — Paste [uBlock-filters.txt](./uBlock-filters.txt) into **My filters** and click **Apply changes**.
3. **Violentmonkey** — Create a script, paste [Quiet-time.user.js](./Quiet-time.user.js), save and reload your tabs.

Edit `plan` near the top of the script to change the limits.
