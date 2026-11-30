# Full Details - App Store Publishing Requirements

**Version:** 1.0 | **Date:** November 2026 | **Platforms:** iOS App Store & Google Play Store

---

## Executive Summary

This document outlines everything the client must provide to publish the DrishX mobile app to both app stores. The developer (technical team) handles all code, builds, certificates, and submission mechanics. The client is responsible for business/legal content, assets, and account ownership.

**Key Principle:** The client owns the Apple Developer Account and Google Play Console Account. The developer needs App Store Connect Admin access and Play Console Release Manager access to submit on the client's behalf.

---

## Responsibility Matrix

| Category | Developer Handles | Client Provides |
|----------|-------------------|-----------------|
| Code & Build | Yes - All React Native/Expo code, EAS builds, keystore generation | No |
| Certificates & Keys | Yes - iOS certs/provisioning (via EAS), Android keystore | No (but must approve/own) |
| App Store Accounts | No | Yes - Create & own Apple Developer Program ($99/yr) & Play Console ($25 one-time) |
| Store Metadata | Yes - Technical config (bundle ID, version) | Yes - All marketing copy, screenshots, legal URLs |
| Privacy & Compliance | Yes - Technical implementation of permissions | Yes - Privacy Policy, Data Safety declarations, legal review |
| Assets | Yes - App icon generation from source | Yes - Source logo, feature graphic, screenshots |
| Submission | Yes - Upload builds, fill technical forms | Yes - Approve final submission, respond to review questions |

---

## 1. ACCOUNT SETUP (Client Must Do First)

### Apple Developer Program
- Enroll at https://developer.apple.com/programs/enroll/
  - Entity Type: Organization (not Individual) -- requires D-U-N-S Number
  - Cost: $99 USD/year (renews annually)
  - Timeline: 1-5 business days for Organization verification
- Invite Developer to App Store Connect:
  - Role: Admin (required for build upload & submission)
  - Email: [developer's Apple ID]

### Google Play Console
- Register at https://play.google.com/console/signup
  - Cost: $25 USD one-time fee
  - Account Type: Organization (recommended)
- Invite Developer to Play Console:
  - Role: Release Manager (minimum) or Admin
  - Email: [developer's Google account]

**Important:** Do not share login credentials. Use invitation system only.

---

## 2. LEGAL & COMPLIANCE (Client Must Provide)

### 2.1 Privacy Policy (MANDATORY -- Both Stores)

| Requirement | Apple App Store | Google Play |
|-------------|-----------------|-------------|
| Hosted URL | Required (HTTPS, non-geofenced, no PDF) | Required (same) |
| In-app link | Required (easily accessible) | Required |
| Content must cover | Data collected & purposes, Third-party sharing (SDKs, analytics), Data retention/deletion, User rights (access, deletion, consent withdrawal), Contact for privacy inquiries | Same as Apple, Account deletion mechanism (if accounts exist), Developer contact info |
| Last Updated | Must be current | Must be current |

**Client Action:** Provide finalized Privacy Policy URL before build submission.

### 2.2 Apple App Privacy Details (Privacy Nutrition Label)

Required in App Store Connect before submission. Client must declare:

| Data Category | Example for DrishX | Client Decision Needed |
|---------------|-------------------|------------------------|
| Contact Info | Email, phone (for orders, prescriptions) | Collected? Linked to user? |
| Health Data | Prescription details, lens orders | Collected? Linked? |
| Identifiers | User ID, device ID, Firebase/analytics IDs | Collected? |
| Usage Data | App interactions, crash logs, performance | Collected? |
| Diagnostics | Crash reports (Sentry, Firebase Crashlytics) | Collected? |
| Location | Delivery address, store locator | Confirm not used |
| Camera/Photos | Prescription upload, profile photo | Collected? On-device only? |
| Third-Party SDKs | Firebase, Expo, React Native, payment SDKs | Developer provides list; client confirms purposes |

**Developer provides:** Technical inventory of all data collected by app + SDKs.
**Client decides:** Purpose for each (App Functionality, Analytics, Advertising, etc.) and whether "Linked to User" or "Tracking".

### 2.3 Google Play Data Safety Form

Required in Play Console > App Content > Data Safety. Mirrors Apple's label but different format.

| Section | Client Input Needed |
|---------|---------------------|
| Data collected | Confirm each type (Name, Email, Health info, User IDs, etc.) |
| Purpose | App functionality / Analytics / Advertising / Fraud prevention / Personalization |
| Shared with third parties? | Yes/No per data type (analytics, crash reporting, cloud services) |
| Encryption in transit? | Yes (developer confirms TLS/HTTPS) |
| Account deletion? | Required if app has accounts -- provide web URL for deletion request |
| Data deletion process | Describe how users can request data deletion |

### 2.4 Content Rating (Both Stores)

| Platform | Process |
|----------|---------|
| iOS | Age Rating questionnaire in App Store Connect (4+, 9+, 12+, 17+) |
| Android | IARC questionnaire in Play Console > App Content > Content Ratings |

**Client Action:** Complete questionnaires accurately. Misrepresentation = removal.

### 2.5 Target Audience (Google Play Only)

Play Console > App Content > Target Audience and Content
- Select age groups: Children (under 13), Teens (13-17), Adults (18+)
- If children included: Must comply with Families Policy (certified ad SDKs, neutral age screen)
- DrishX likely: Adults only (optical/prescription app)

---

## 3. STORE METADATA (Client Provides All Copy)

### 3.1 App Information

| Field | iOS (App Store Connect) | Android (Play Console) | Client Provides |
|-------|-------------------------|------------------------|-----------------|
| App Name | 30 chars max | 30 chars max | "DrishX" |
| Subtitle / Short Description | 30 chars max | 80 chars max | "Optical orders & prescriptions" |
| Description | 4000 chars max (plain text) | 4000 chars max | Full marketing description |
| Keywords | 100 bytes max (comma-separated) | N/A (uses description) | 10-15 keywords |
| Support URL | Required (contact info) | Required | https://drishx.com/support |
| Marketing URL | Optional | Optional | https://drishx.com |
| Privacy Policy URL | Required | Required | https://drishx.com/privacy |

### 3.2 Visual Assets -- Client Must Provide Final Files

#### App Icons

| Platform | Specs | Source File Needed |
|----------|-------|-------------------|
| iOS | 1024x1024 px, no transparency, no rounded corners (Apple applies mask) | 1024x1024 PNG (developer generates all sizes) |
| Android | 512x512 px, 32-bit PNG, adaptive icon (foreground + background) | 512x512 PNG + foreground (432x432) + background color |

#### Screenshots (MANDATORY -- App Rejected Without)

| Device | iOS Required | Android Required | Specs |
|--------|--------------|------------------|-------|
| iPhone 6.7" (Dynamic Island) | At least 1 | -- | 1290x2796 px (portrait) or 2796x1290 (landscape) |
| iPhone 6.5" | Scaled from 6.7" | -- | 1242x2688 px |
| iPad 13" (if iPad supported) | At least 1 | -- | 2064x2752 px |
| Phone | -- | At least 2 | 1080x1920 to 2160x3840 px (16:9 to 19.5:9) |
| 7" Tablet | -- | At least 1 | 1200x1920 to 1600x2560 px |
| 10" Tablet | -- | At least 1 | 1600x2560 to 2560x1600 px |

**Requirements for ALL screenshots:**
- No status bars, no device frames (pure app UI)
- Show actual app functionality (not splash/login only)
- Dark Mode variant recommended (at least 1)
- Localized if supporting multiple languages
- Format: PNG or JPEG, no alpha channel
- Max 10 per device per language

#### Feature Graphic (Android Only)
- 1024x500 px (required for store listing)
- High-quality promotional banner

#### App Preview Video (Optional but Recommended)
- iOS: 15-30 sec, .mov/.mp4/.m4v, device-specific resolutions
- Android: 30 sec-2 min, YouTube URL (Play Console links to YouTube)

---

## 4. TECHNICAL CONFIGURATION (Developer Handles -- Client Approves)

| Item | iOS | Android | Client Action |
|------|-----|---------|---------------|
| Bundle ID / Package Name | com.drishx.mobileapp | com.drishx.mobileapp | Confirm & reserve |
| Version (Marketing) | 1.0.0 | 1.0.0 | Approve versioning scheme |
| Build Number / Version Code | 1 | 1 | Developer increments |
| App Signing | Apple manages (Xcode/EAS) | Play App Signing (Google manages) | Developer configures |
| Keystore | N/A | Generated by developer | Client must backup (developer provides .keystore + passwords securely) |
| Associated Domains / Universal Links | applinks:drishx.com | https://drishx.com | Provide domain ownership proof |
| Push Notifications | APNs key (developer) | FCM key (developer) | Approve if used |
| In-App Purchases | App Store Connect config | Play Console products | Define products/pricing if applicable |

---

## 5. PRE-SUBMISSION CHECKLIST (Final Review)

### Before Developer Submits to TestFlight / Internal Testing

- Privacy Policy live at provided URL (test in browser)
- All screenshot files delivered (correct dimensions, no placeholders)
- App description, keywords, support URL finalized
- Apple Age Rating / Google Content Rating questionnaires completed
- Google Target Audience declared
- Apple App Privacy Details filled (developer assists with data inventory)
- Google Data Safety form drafted (developer assists with technical details)
- Demo/test accounts created for review teams (if login required)
- In-app purchase products configured (if applicable)
- Push notification certificates configured (if applicable)

### Before Production Submission

- TestFlight / Internal Testing passed (client tests on real devices)
- No crashes, critical bugs, or placeholder content
- All permissions have clear purpose strings (iOS) / runtime requests (Android)
- Account deletion flow tested (if accounts exist) -- Google requires this
- Privacy Policy matches actual data practices (legal review recommended)
- Client approves final build version number

---

## 6. SUBMISSION & REVIEW PROCESS

### Timeline Estimates (2026)

| Stage | iOS (App Store) | Android (Play Store) |
|-------|-----------------|----------------------|
| First submission review | 24-48 hours (can take up to 7 days) | Few hours - 2 days (new apps: up to 7 days) |
| Re-review after rejection | 24-48 hours | Few hours - 1 day |
| Release to store | Manual or automatic (client chooses) | Staged rollout or immediate |

### Common Rejection Reasons (Avoid These)

| Reason | Prevention |
|--------|------------|
| Privacy Policy missing / broken link | Test URL before submit |
| Screenshots show login/splash only | Show core features |
| Metadata mismatch (name, description) | Consistent across platforms |
| Missing usage descriptions (camera, photos) | All NS* keys in Info.plist |
| Data Safety / Privacy Label inaccurate | Developer + client joint review |
| Account deletion not implemented | Required if accounts exist (Google) |
| Targeting children incorrectly | Declare accurately |
| Non-compliant in-app purchase flow | Follow platform guidelines exactly |

---

## 7. POST-LAUNCH (Client Ongoing Responsibilities)

| Task | Frequency | Owner |
|------|-----------|-------|
| Apple Developer Program renewal | Annual ($99) | Client |
| App Store Connect user management | As needed | Client |
| Play Console user management | As needed | Client |
| Privacy Policy updates | When data practices change | Client (legal) |
| Data Safety / Privacy Label updates | When data practices change | Client + Developer |
| App updates (features, bugs) | Per release cycle | Developer (with client approval) |
| Respond to review team questions | During review | Client (business) + Developer (technical) |
| Monitor crash reports / reviews | Ongoing | Shared |

---

## 8. DELIVERABLES CHECKLIST (What Client Sends to Developer)

### Legal & Compliance
- Privacy Policy URL (tested, HTTPS, accessible worldwide)
- Terms of Service URL (optional but recommended)
- Completed Apple Age Rating questionnaire answers
- Completed Google Content Rating questionnaire answers
- Google Target Audience selection (age groups)
- Account deletion web URL (if app has accounts)

### Store Metadata (Text)
- App Name (30 chars max)
- Subtitle / Short Description (iOS 30 max, Android 80 max)
- Full Description (4000 chars max, plain text)
- Keywords (iOS: comma-separated, 100 bytes max)
- Support URL (with contact info)
- Marketing URL (optional)
- Privacy Policy URL

### Visual Assets (Final, High-Res Files)
- App Icon Source: 1024x1024 PNG (no transparency, square)
- Android Adaptive Icon: Foreground 432x432 PNG + background color hex
- Screenshots -- iPhone 6.7": 3-5 images (1290x2796 px)
- Screenshots -- iPad 13": 2-3 images (2064x2752 px) if iPad supported
- Screenshots -- Android Phone: 3-5 images (1080x1920 to 2160x3840)
- Screenshots -- Android 7" Tablet: 2-3 images
- Screenshots -- Android 10" Tablet: 2-3 images
- Feature Graphic (Android): 1024x500 px
- App Preview Video (optional): .mov/.mp4 files or YouTube link

### Technical Approvals
- Bundle ID / Package Name confirmation: com.drishx.mobileapp
- Version number approval: 1.0.0
- Domain for Associated Domains / App Links: drishx.com
- Demo account credentials for review team (if login required)

---

## 9. CONTACT & ESCALATION

| Role | Name | Email | Responsibility |
|------|------|-------|----------------|
| Client Product Owner | | | Business decisions, metadata approval |
| Client Legal / Privacy | | | Privacy Policy, Data Safety, compliance |
| Client Designer | | | Screenshots, icons, feature graphic |
| Developer Lead | | | Builds, submission, technical config |
| Developer iOS/Android | | | Platform-specific issues |

---

## Appendix: Useful Links (2026)

### Apple
- App Store Connect Help: https://developer.apple.com/help/app-store-connect/
- Screenshot Specifications: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/
- App Privacy Details Guide: https://developer.apple.com/app-store/app-privacy-details/
- App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- App Store Connect: https://appstoreconnect.apple.com

### Google
- Play Console Help: https://support.google.com/googleplay/android-developer/
- App Content Page: https://support.google.com/googleplay/android-developer/answer/9859455
- Data Safety Form Guide: https://support.google.com/googleplay/android-developer/answer/10788890
- Target Audience & Content: https://support.google.com/googleplay/android-developer/answer/9867159
- Content Ratings: https://support.google.com/googleplay/android-developer/answer/9898843
- Play Console: https://play.google.com/console

---

## Sign-Off

**Client acknowledges:** All items in Sections 2, 3, 5, and 8 will be provided before developer initiates production submission.

| Client Representative | Signature | Date |
|----------------------|-----------|------|
| | | |

| Developer Representative | Signature | Date |
|-------------------------|-----------|------|
| | | |

---

*Document Version 1.0 -- November 2026 -- Based on Apple App Store Connect & Google Play Console requirements as of November 2026*