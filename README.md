# Summarist

**[Live demo](https://summarist-oakt.onrender.com/)** · Choose **Log in → Continue as guest**. The free instance can take a moment to wake up, and demo checkout does not collect payment.

A responsive nonfiction summary app for the Frontend Simplified virtual internship. It uses vanilla JavaScript, a Node.js server, SQLite, and the course’s book catalog. The landing, login, and pricing illustrations are from the course’s [starter asset repository](https://github.com/hannamitri/summarist-home-page).

## Run locally

1. Install Node.js 24 LTS or later.
2. Open a terminal in this folder and run npm start.
3. Open http://localhost:3000 and choose **Log in → Continue as guest**, or sign up with an email and password.

No npm dependencies are needed. Accounts and library entries persist in data/summarist.sqlite. The live catalog and audio require an internet connection. To try premium access locally, open **Settings → Upgrade**, select a demo plan, and return to a premium book. No payment is collected in demo mode.

## Connect Stripe Checkout

Copy .env.example to .env. In Stripe test mode, create recurring USD prices of $9.99 monthly and $59.99 annually, matching the sales page. Set STRIPE_SECRET_KEY, STRIPE_MONTHLY_PRICE, and STRIPE_YEARLY_PRICE. Set APP_URL to the site’s public URL, or http://localhost:3000 for local Stripe testing. Set DEMO_CHECKOUT=false before exposing an unconfigured instance publicly. Restart the app and use an email account to go through test checkout. The server creates a seven-day trial for annual subscriptions, verifies completed checkout on return to Settings, and consults Stripe for subscription status when loading account information or premium content.

For public hosting, use a Node 24+ service with HTTPS and a persistent disk. Set DB_PATH to the full SQLite filename on that disk. The app needs a running Node server for accounts and payments, so it cannot be run as a static GitHub Pages site. Stripe cancellation and billing management take place in Stripe.

## Routes

| Path | Features |
| --- | --- |
| / | Landing page and authentication modal |
| /for-you | Selected, recommended, and suggested books |
| /book/:id | Book details, premium access, and save to library |
| /player/:id | Text summary and audio controls |
| /library | Saved books and audio summaries played to the end |
| /choose-plan | Monthly and yearly plans, checkout, and FAQ |
| /settings | Account email and subscription status |
