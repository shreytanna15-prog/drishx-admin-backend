# Third-Party Services — Setup & Key Guide

Step-by-step guide to creating accounts, completing required approvals, and collecting the API keys needed to enable SMS OTP, Email OTP, and GST verification.

---

## 1. Mobile SMS OTP — 2Factor (`2factor.in`)

- **What it is used for:** Sending SMS OTP codes to customers' mobile numbers during signup, verification, and walk-in registration.
- **What you need ready:**
  - A business email address and mobile number to create the account.
  - **Indian Telecom (DLT) business documents** *(mandatory in India to send automated SMS/OTPs)*:
    - Business **PAN Card**
    - Business registration proof (**GST Certificate**, Certificate of Incorporation, or Udyam/MSME)
    - **Authorization Letter** on company letterhead
    - A 6-letter **Sender Name** (Header) for your brand (for example, `DRISHX`)
- **How to set it up:**
  1. **Create an account:** Go to `2factor.in`, sign up with your business email and mobile number, and log in to the dashboard.
  2. **Add SMS credits:** Purchase an SMS/OTP credit pack in the dashboard so live messages can be sent.
  3. **Complete DLT registration:** Register your business on an official telecom DLT portal (such as Jio TrueConnect, Airtel DLT, or Vi VILPower) to receive your **Entity ID**.
  4. **Approve Sender ID and OTP message:** On the DLT portal, link **2Factor** as your SMS partner (telemarketer), register your 6-letter Sender Name, and submit your OTP message template for approval (for example: *"Your DrishX verification code is {#var#}. Do not share it with anyone."*).
  5. **Link and copy your key:** Add your approved DLT details/template in the 2Factor dashboard, then open the **API** section and copy your **API Key**.
- **What to share:**
  - **2Factor API Key** (`TWOFACTOR_API_KEY`)
  - **Approved OTP Template name / ID** (`TWOFACTOR_TEMPLATE`, if using a custom SMS template)
- **If you get stuck (copy & paste into any AI like ChatGPT, Gemini, or Claude):**
  > Copy the prompt below, paste it into any AI chat, and add where you are stuck at the end.

  ```text
  I am setting up 2Factor (2factor.in) for DrishX, a B2B wholesale optical-lens platform in India.
  We use 2Factor to send SMS OTP codes to optical-shop customers during mobile signup, verification, and walk-in registration.
  To enable this in DrishX, I need:
  1. A 2Factor API Key (for TWOFACTOR_API_KEY)
  2. Indian TRAI DLT registration completed (Entity ID, 6-letter Sender ID, 2Factor telemarketer mapping, and an approved OTP SMS template using {#var#})

  Please guide me step by step in simple, non-technical language. If I cannot complete 2Factor setup or get the API key, also suggest reliable Indian SMS OTP alternatives that work well for B2B apps in India.
  Here is where I am stuck: [describe your issue or paste a screenshot]
  ```

---

## 2. Email OTP & Transactional Emails — Resend (`resend.com`)

- **What it is used for:** Sending email verification OTPs to customers and system/inquiry emails from your business email address.
- **What you need ready:**
  - An email, Google, or GitHub account to sign in to Resend.
  - **Your own business domain name** (for example, `drishx.com` or a subdomain like `mail.drishx.com`) — free personal emails like `@gmail.com` cannot be used to send system emails.
  - **Login access to your domain provider** (such as GoDaddy, Cloudflare, Namecheap, or Hostinger) to add domain verification records.
- **How to set it up:**
  1. **Create an account:** Go to `resend.com` and sign up.
  2. **Add your domain:** In the Resend dashboard, open **Domains** → click **Add Domain**, enter your business domain (or subdomain), and select your region.
  3. **Verify your domain:** Resend will show DNS verification records. Copy and add those records in your domain provider's DNS settings *(if using Cloudflare, keep the proxy cloud grey/off for these records)*. Verification usually completes within a few minutes.
  4. **Create an API Key:** Once the domain shows **Verified**, go to **API Keys** → click **Create API Key**, give it a name (for example, `DrishX Production`), choose **Sending access** for your verified domain, and click **Add**.
  5. **Copy the key immediately:** Resend displays the full key only once — copy and save it right away.
- **What to share / configure:**
  - **Resend API Key** (`EMAIL_OTP_API_KEY` / `RESEND_API_KEY`)
  - **Verified "From" email address** (`CONTACT_FROM_EMAIL`, e.g. `DrishX Desk <noreply@contact.drishx.com>` on the verified `contact.drishx.com` subdomain)
  - **Inquiry recipient** (`CONTACT_TO_EMAIL` = `naman@drishx.com`)
- **If you get stuck (copy & paste into any AI like ChatGPT, Gemini, or Claude):**
  > Copy the prompt below, paste it into any AI chat, and add where you are stuck at the end.

  ```text
  I am setting up Resend (resend.com) for DrishX, a B2B wholesale optical-lens platform.
  We use Resend to send email verification OTPs and transactional/system emails from our own business domain.
  To enable this in DrishX, I need:
  1. A verified business domain (or subdomain) in Resend with the required DNS records added in my domain provider (GoDaddy, Cloudflare, Namecheap, etc.)
  2. A Resend API Key with Sending access (for EMAIL_OTP_API_KEY)
  3. A verified "From" email address (e.g. no-reply@yourdomain.com)

  Please guide me step by step in simple, non-technical language. If I cannot complete Resend setup or verify my domain, also suggest reliable transactional email alternatives.
  Here is where I am stuck: [describe your issue or paste a screenshot]
  ```

---

## 3. GST Verification — GSTIN.cloud (`gstin.cloud`)

- **What it is used for:** Checking a customer's 15-digit GST number when an Admin clicks **Verify GST** in the admin panel, and fetching their registered legal name, business address, and active status.
- **What you need ready:**
  - A business email address to register (no credit card is required to create the account).
  - A payment method when ready to purchase lookup credits for live usage.
- **How to set it up:**
  1. **Create an account:** Go to `gstin.cloud`, sign up with your email address, and click the verification link sent to your inbox.
  2. **Add credits:** New accounts start with trial credits for testing. For live usage, purchase a pay-per-lookup credit pack from the dashboard.
  3. **Copy your API Key:** Open the **API Keys** section in your GSTIN.cloud dashboard, generate an API key, and copy it.
- **What to share:**
  - **GSTIN.cloud API Key** (`GSTIN_CLOUD_API_KEY`)
- **If you get stuck (copy & paste into any AI like ChatGPT, Gemini, or Claude):**
  > Copy the prompt below, paste it into any AI chat, and add where you are stuck at the end.

  ```text
  I am setting up GSTIN.cloud (gstin.cloud) for DrishX, a B2B wholesale optical-lens platform in India.
  We use GSTIN.cloud only when an Admin clicks "Verify GST" in the admin panel to look up a customer's 15-digit GSTIN and fetch their registered legal name, business address, and active status.
  To enable this in DrishX, I need:
  1. An active GSTIN.cloud account with lookup credits
  2. A GSTIN.cloud API Key (for GSTIN_CLOUD_API_KEY)

  Please guide me step by step in simple, non-technical language. If I cannot get an API key or credits on GSTIN.cloud, also suggest reliable Indian GSTIN verification API alternatives with simple pay-per-lookup pricing.
  Here is where I am stuck: [describe your issue or paste a screenshot]
  ```
