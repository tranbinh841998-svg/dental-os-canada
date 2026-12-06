# Dental OS Doctor Workflow Implementation Plan

**Goal** — Complete the five doctor workflows and deliver a Cloudflare staging build for review before launch.

**Architecture** — React opens clinical visit records from the schedule and waiting queue. Express checks permissions and visit status and stores records, front desk requests, and change history in the staging Durable Object. The application adds missing workflow fields when it reads existing records.

**Source** — [DENTAL OS Doctor User Flow](https://lucid.app/lucidchart/c1b238bb-d217-4cb7-bbb2-a7b41dfd833d/edit).

| Step | Change | Acceptance criteria |
| --- | --- | --- |
| 1. Sign-in and access | Implement email verification, password recovery, and invitations. Enforce patient assignments at the API. | Disabled or unverified accounts cannot access the clinic workspace. Dentists can open their assigned patient records. The waiting queue and recall count reflect appointment status. |
| 2. Clinical visit record | Link the record to the appointment and reuse medical history, the FDI chart for both dentitions, and attachments. | After check-in, dentists can document the visit reason, symptoms, diagnosis, and diagnostic orders. They can save drafts while waiting for results and reopen them later. |
| 3. Treatment | Record treatment options, estimated fees, session counts, patient decisions, services performed, and next steps. | Tests cover preventive advice, refusal, deferral, scheduling a later visit, same-day treatment, ongoing sessions, and completion. |
| 4. Handover | Validate the visit, capture clinical sign-off and amendments, and send charges and booking requests to the front desk. | The front desk can use the invoice generated from services performed, record payment, and check out the patient. Repeating sign-off does not create duplicate invoices or requests. |
| 5. Personal workspace | Show daily and weekly visits, track active treatment plans and recalls, and accept requests to change appointments or working hours. | The front desk reviews requests and uses the existing conflict checks. Dentists can set recall reminders, record post-treatment concerns, and request earlier appointments. |
| 6. Verification and staging | Run TypeScript checks, the build, unit tests, and API workflow tests with synthetic data. | The Cloudflare staging build serves the new version and each demo role can open the appropriate workflow. |

Use synthetic data for review. Test unassigned patient access, attempts to start a visit before check-in, drafts with pending results, sign-off with missing information, unpaid balances at checkout, and conflicting appointments. Real email delivery requires a configured provider and sender address.

## Staging review

- Select **Dentist** or **Receptionist** at sign-in. As a dentist, open **Doctor Workspace** and choose a checked-in visit. As a receptionist, open **Front Desk Queue** to see handovers and requests.
- Verification includes TypeScript checks, the Vite build, API tests with synthetic data, and a browser review. The Worker API was also checked locally with Wrangler.
- Use the Cloudflare staging environment for review. If using a temporary Cloudflare Tunnel, share its current URL through the handover channel.
- Real email delivery uses Resend and a verified sender. Google OAuth requires a client ID, client secret, and callback URL that matches the environment. The current review uses demo accounts and codes.
