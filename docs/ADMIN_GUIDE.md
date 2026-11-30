# Super Admin guide

Sign in at `/login` with an admin account. Admin sign-in always asks for an SMS code.

## Roles
`super_admin` (everything), `verifier` (doctors and verification), `finance` (payments, plans,
subscriptions), `catalogue` (medicines and imports), `support` (accounts and content). Create admins
with `manage.py createsuperuser`, or set `role=admin` and `admin_level` in Django admin (`/django-admin/`).

## Verifying a doctor
1. **Verification queue** lists the oldest submissions first.
2. Open the doctor. Click **Check on BMDC** (opens verify.bmdc.org.bd) and compare the name, BMDC
   number and degree. Open documents (each view is logged).
3. If the page shows a **Possible duplicate registration** banner, investigate before approving.
4. **Approve**, **Request info** (the message goes to the doctor), or **Reject** (a reason is required).
   Use **Add internal note** for anything only admins should see.
5. **Suspend** or **Revoke** if a problem is found later. **Reveal** shows the full NID for 30 seconds
   and needs a written justification that is audited.

## Payments
1. **Payments › Pending review.** Check the TrxID and amount in your bKash/Nagad/bank merchant statement.
2. **Approve** activates the plan, stacked after any current period. **Reject** needs a reason the doctor will see.
3. A **Transaction ID seen on another payment** badge means a possible duplicate.
4. **Record refund** only logs a refund you have already sent. The platform never moves money.

## Plans & subscriptions
- **Plans:** price, promotional price and window, limits (empty = unlimited), features, active flag.
  Changes apply to new purchases.
- On a doctor page: **Grant plan**, **Extend**, **Pause/Resume**, **Change plan**, **Expire now**,
  **Cancel**. Each needs a reason and is audited.
- **Platform settings:** grace period, reminder days, "allow workspace before verification", best-value
  plan code, payment instructions per method, support contacts, FAQ.

## Medicine catalogue
- **Medicine catalogue:** search and filter, add or edit (a duplicate brand+strength+form+company is
  refused), bulk activate, deactivate or archive (archive asks you to type a confirmation), and export CSV.
  Mark data `verified` **only** with an official source URL.
- **Bulk imports:** download the template, upload CSV or XLSX with a *data source* label, review the
  New / Updates / Unchanged / Duplicates / Errors tabs, fix the column mapping if needed, choose
  **Create only** (default, never touches existing records) or **Create and update**, confirm, and
  **Roll back** if needed. Download the error report CSV to fix rejected rows.
- **Groups & lookups:** groups drive searches like "NSAID". Renaming updates search for every linked medicine.

## Audit log
Filter by action or actor. **Verify integrity** checks the hash chain. If it ever reports *broken*,
treat it as a security incident.
