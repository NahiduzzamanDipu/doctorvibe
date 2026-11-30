# DoctorVibe — Market Research

Research date: 2026-11-29. Method: public web search of news coverage, marketplace listings,
regulator websites and vendor/aggregator pages. No competitor product was signed up for or
used; no proprietary assets were copied.

Every statement below is tagged:

- **[Verified]** — stated by a cited public source (still subject to that source's accuracy).
- **[Assumption]** — reasonable inference, not directly confirmed.
- **[Hypothesis]** — product bet that must be validated with real doctors.

## 1. Competitor landscape

| Product (as named in brief) | What we could find | Status |
|---|---|---|
| DOCPAD | No indexed public information found under this name. | Unverified — may be spelled differently or unindexed |
| DoctorOS BD | No indexed public information found. | Unverified |
| Prescriply | A similarly named "Prescribe-Rx" is listed on BDStall, claiming prescriptions in 20–60 seconds. | [Verified] claim exists on listing; not tested |
| CloudRx | No Bangladesh-specific results. | Unverified |
| E-Prescription BD | Generic term; several small vendors (e.g. Digital Lab "e-Prescription & Doctors Chamber Management") list products without public pricing. | [Verified] listing exists |
| ProtonEMR | GoodFirms lists it as prescription software for doctors, clinics and patients in Bangladesh. | [Verified] listing exists |
| DoctorKoi | The Business Standard feature reports ~2,000 doctors using its prescription software (article date pre-2022). | [Verified] as reported |
| Easypres | The Daily Star reported ~900 doctors using it in 2018. | [Verified] as reported, old |
| EMR-BD | Academic case study; deployed in a Dhaka neurosurgery department from Nov 2017. | [Verified] |
| ZilSoft, ChamberBD, DoctorsHero | Not researched in depth; no reliable public feature data found in this pass. | Unverified |

Marketplace pricing signals [Verified, BDStall listings, no sellers currently active]:
one-time prescription software at ৳35,000 and a prescription + appointment package at ৳5,000.
These indicate the market historically included **one-time desktop licences**, not only SaaS.

### Sources
- [BDStall — Prescription Writing Software](https://bdstall.com/details/prescription-writing-software-30583)
- [BDStall — Doctors Prescription Writing And Appointment Software](https://bdstall.com/details/doctors-prescription-writing-and-appointment-software-32515)
- [The Business Standard — DoctorKoi](https://www.tbsnews.net/feature/panorama/doctorkoi-digitising-healthcare-industry-one-doctor-time-155566)
- [The Daily Star — Two NRBs digitising healthcare (Easypres)](https://online-d11.thedailystar.net/bytes/two-nrbs-the-mission-digitise-the-healthcare-system-bangladesh-1536856)
- [GoodFirms — Proton EMR](https://www.goodfirms.co/software/proton-emr)
- [softwarereview.com — e-Prescription & Doctors Chamber Management](https://softwarereview.com/s/e-prescription-doctors-chamber-management)
- [WFNS — EMR-BD](https://wfns.org/newsletter/348)

## 2. Doctor verification (BMDC)

- [Verified] BMDC's public "Find registered doctor" page now redirects to `https://verify.bmdc.org.bd/`.
- [Verified] BMDC publishes a verification contact (verification@bmdc.org.bd) and asks doctors to print
  registration numbers on prescriptions and signboards.
- [Verified] The public registry has existed since 2014 (Dhaka Tribune).
- [Verified — absence] We found **no documented public API** for BMDC verification.
- Decision: DoctorVibe implements a **manual admin review workflow**. Admins cross-check the BMDC
  number on the official verify site. The system never claims automated BMDC verification.
  Scraping the BMDC site is out of scope pending legal review and BMDC permission.

Sources: [BMDC view-doctor](https://www.bmdc.org.bd/view-doctor),
[Dhaka Tribune](https://www.dhakatribune.com/bangladesh/bangladesh-others/80287/details-of-registered-doctors-go-online)

## 3. Payments

- [Verified, secondary sources] SSLCommerz aggregates bKash, Nagad, Rocket, cards and internet banking;
  reported fees ~2.5% cards, ~1.85–2.1% MFS. AamarPay is a common alternative.
- [Verified, secondary] Direct bKash merchant integration may require Bangladesh Bank approval;
  Nagad direct needs merchant API credentials plus RSA keys.
- Recommendation: **SSLCommerz** as first gateway (single integration covering MFS + cards, sandbox
  available), with **admin-confirmed manual payment** (bKash/Nagad send-money + TrxID) as the
  default until gateway credentials exist. Neither path uses recurring/tokenised billing.
- Fees and onboarding must be re-confirmed directly with providers before launch.

Sources: [UNB — payment gateways in Bangladesh](https://unb.com.bd/category/business/renowned-online-payment-gateways-in-bangladesh-for-domestic-international-transactions/74554),
[inai — top 10 gateways](https://www.inai.io/blog/top-10-payment-gateways-in-bangladesh),
[bd-payment-laravel (SSLCommerz credentials)](https://packagist.org/packages/amdadulhaq/bd-payment-laravel),
[nokiamob — bKash vs cards](https://nokiamob.net/2026/04/13/bkash-vs-card-payments-what-works-better-for-bangladeshi-businesses/)

## 4. Privacy law

- [Verified] Bangladesh's **Personal Data Protection Ordinance 2025** was approved by cabinet
  (Oct 2025) and reported gazetted in Nov 2025. Health data is treated as sensitive personal data;
  cross-border transfers need equivalent protection; some data tiers must be stored in Bangladesh.
- [Assumption] Health records may fall into a localisation tier → hosting in Bangladesh or a region
  approved by counsel should be planned.
- **No legal compliance is claimed.** Legal review is required before launch.

Sources: [The Daily Star — key takeaways](https://www.thedailystar.net/tech-startup/news/bangladeshs-personal-data-protection-ordinance-2025-key-takeaways-4015401),
[TBS — gazettes issued](https://www.tbsnews.net/node/1281356),
[Mahbub & Co — highlights](https://mahbub-law.com/key-highlights-of-the-personal-data-protection-ordinance-2025-for-businesses)

## 5. Opportunities (hypotheses to validate)

1. **[Hypothesis] Speed is the buying criterion.** Vendors advertise "prescription in 20–60 seconds";
   DoctorVibe targets a keyboard-first builder with templates and previous-prescription cloning.
2. **[Hypothesis] Unreliable connectivity loses work.** Offline IndexedDB drafts with explicit
   sync states is a differentiator; we found no competitor publicly advertising it.
3. **[Hypothesis] Doctors keep pre-printed pads.** Pad-overlay printing with calibration lowers
   switching cost.
4. **[Hypothesis] Distrust of auto-renewal.** Explicit "never auto-renews" pricing is a trust signal
   in an MFS-first market where recurring billing is uncommon anyway.
5. **[Hypothesis] Verified QR prescriptions** help pharmacies detect forged prescriptions.
6. **[Assumption] Multi-chamber doctors are common** (doctors practise at a government post plus
   1–3 private chambers); chamber switching must be one tap.

## 6. Open research items

- Interview 10–15 doctors (GP, paediatrics, medicine, gynae) about prescription speed and pad usage.
- Confirm DOCPAD / DoctorOS / CloudRx / ChamberBD / DoctorsHero feature sets directly.
- Source a licensed or official Bangladesh medicine catalogue (DGDA registered products).
- Obtain legal opinion on PDPO 2025 obligations and data localisation.
