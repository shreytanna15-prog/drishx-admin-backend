# DrishX Mobile App - Client Action Items (Phase 1)

**Date:** November 2026  
**Action Required:** Complete 3 items below to unblock app store publishing

---

## 1. Create Apple Developer Organization Account

**URL:** https://developer.apple.com/programs/enroll/

**Steps:**
1. Click "Start Your Enrollment"
2. Sign in with an Apple ID (create one if needed -- use a company email like legal@yourcompany.com)
3. Select **Organization** (not Individual)
4. Enter your legal entity name exactly as registered
5. **D-U-N-S Number:** Required for Organization enrollment
   - If you have one: enter it
   - If not: Apple will guide you to request one free from Dun & Bradstreet (takes 1-5 business days)
6. Verify authority to bind the organization (you'll receive a call from Apple)
7. Pay $99 USD/year (recurring annually)

**Important:** Use Organization type. Individual accounts cannot transfer ownership later and don't support multiple team members.

**What you get:** Access to App Store Connect at https://appstoreconnect.apple.com

---

## 2. Create Google Play Console Organization Account

**URL:** https://play.google.com/console/signup

**Steps:**
1. Sign in with a Google Account (create one if needed -- use a company email like legal@yourcompany.com)
2. Select **Organization** as account type
3. Enter your legal business name
4. Pay $25 USD one-time fee (non-recurring)
5. Complete identity verification (may require business documentation)

**What you get:** Access to Play Console at https://play.google.com/console

---

## 3. Provide Legal Page Content for Landing Page

We need two legal pages on your landing page (we will design and publish them). Provide the content below in a Word doc or Google Doc.

**We will host these at:**
- Privacy Policy: `https://yourdomain.com/privacy`
- Terms of Service: `https://yourdomain.com/terms`

**Both pages must be live, HTTPS, and accessible worldwide before we submit the app.**

---

### 3A. Privacy Policy - Required Sections

Your Privacy Policy must cover all of the following. Use the structure below as a template.

#### Template Structure:

**DrishX Privacy Policy**  
**Last Updated:** [Date]  
**Effective Date:** [Date]  
**Contact:** privacy@yourdomain.com

---

**1. Information We Collect**

| Category | Examples (adapt to your app) |
|----------|------------------------------|
| Account / Contact Info | Name, email, phone number, company name |
| Authentication Data | Login credentials, OTP, session tokens |
| Business Data | Orders, prescriptions, lens specifications, pricing tiers |
| Usage & Analytics | App interactions, screen views, feature usage, crash logs |
| Device Information | Device model, OS version, IP address, unique device identifiers |
| Media / Files | Prescription images uploaded by users, profile photos |

*Only list categories your app actually collects.*

---

**2. How We Use Your Information**

| Purpose | Description |
|---------|-------------|
| Provide Services | Process orders, manage prescriptions, fulfill deliveries |
| Account Management | Authentication, password reset, profile management |
| Communication | Order updates, support responses, important notices |
| Analytics & Improvement | Understand usage, fix bugs, optimize performance |
| Legal & Security | Fraud prevention, compliance, dispute resolution |

---

**3. Data Sharing & Third Parties**

| Third Party | Purpose | Data Shared |
|-------------|---------|-------------|
| Firebase (Google) | Analytics, crash reporting, authentication | Usage data, device IDs, crash logs |
| Expo | App updates, push notifications | Device tokens, app version |
| Payment Gateway (e.g., Razorpay) | Payment processing | Transaction details, billing info |
| Cloud Hosting (e.g., Supabase, Vercel) | Database, API hosting | All app data (encrypted) |
| Email/SMS Provider | Notifications | Email, phone, message content |

*Add/remove rows based on your actual integrations.*

---

**4. Data Retention & Deletion**

- Account data: Retained while account is active + [X] years after closure
- Order/transaction data: Retained [X] years for legal/tax compliance
- Analytics data: Retained [X] months, then aggregated/anonymized
- Users may request deletion: See "Your Rights" below

---

**5. Your Rights**

- **Access:** Request a copy of your data
- **Correction:** Update inaccurate information
- **Deletion:** Request account and data deletion (we provide a web form at `https://yourdomain.com/account-deletion`)
- **Objection/Opt-out:** Opt out of marketing communications
- **Portability:** Receive your data in a structured format

---

**6. Security**

- All data encrypted in transit (TLS 1.2+) and at rest (AES-256)
- Regular security assessments
- Access limited to authorized personnel only

---

**7. International Transfers**

Data may be processed in [India / United States / EU]. Adequate safeguards (Standard Contractual Clauses) apply.

---

**8. Children's Privacy**

Our service is not directed to children under 18. We do not knowingly collect data from children.

---

**9. Changes to This Policy**

We will notify users of material changes via email or in-app notice 30 days before effective date.

---

**10. Contact Us**

Email: privacy@yourdomain.com  
Address: [Your registered business address]  
Phone: [Your business phone]

---

### 3B. Terms of Service - Required Sections

#### Template Structure:

**DrishX Terms of Service**  
**Last Updated:** [Date]  
**Effective Date:** [Date]

---

**1. Acceptance of Terms**

By accessing or using the DrishX mobile application and related services, you agree to these Terms. If you disagree, do not use the service.

---

**2. Description of Service**

DrishX is a B2B platform for optical businesses to manage lens catalogs, process prescriptions, place orders, and track deliveries.

---

**3. Eligibility**

- You must be 18+ and legally able to enter contracts
- Business use only -- not for personal/consumer use
- One account per business entity

---

**4. Accounts & Security**

- You are responsible for credentials and all activity under your account
- Notify us immediately of unauthorized access
- We may suspend accounts for policy violations

---

**5. Orders & Payments**

- Orders are binding upon confirmation
- Pricing per agreed tiers; taxes extra
- Payment terms: [Net 30 / prepaid / as per contract]
- Late payments may incur interest

---

**6. Intellectual Property**

- DrishX owns all rights to the app, software, and content
- You retain rights to your business data and uploaded content
- License granted: limited, non-exclusive, revocable use of the app

---

**7. User Content**

- You own prescription images, orders, and data you submit
- You grant us license to process, store, and display as needed for service
- You represent content is accurate and non-infringing

---

**8. Disclaimers**

Service provided "as is" without warranties. We do not guarantee uninterrupted or error-free operation. Medical/prescription accuracy is the responsibility of the prescribing professional.

---

**9. Limitation of Liability**

To the maximum extent permitted by law, DrishX is not liable for indirect, incidental, or consequential damages. Total liability capped at fees paid in the prior 12 months.

---

**10. Indemnification**

You agree to indemnify DrishX against claims arising from your use, content, or violation of these Terms.

---

**11. Termination**

Either party may terminate with 30 days notice. We may terminate immediately for breach. Surviving sections: IP, Liability, Indemnification, Governing Law.

---

**12. Governing Law & Disputes**

Governing law: [Your jurisdiction, e.g., India]  
Disputes: [Arbitration / Courts in your city]

---

**13. Contact**

Email: legal@yourdomain.com  
Address: [Your registered business address]

---

## What to Send Us

| Item | Format | Deadline |
|------|--------|----------|
| Apple Developer Account confirmation (screenshot of enrollment email or App Store Connect access) | Email / screenshot | ASAP (D-U-N-S can delay) |
| Google Play Console confirmation (screenshot of dashboard access) | Email / screenshot | ASAP |
| Privacy Policy content | Word / Google Doc | Before app submission |
| Terms of Service content | Word / Google Doc | Before app submission |

---
