# Nova PetzLife — Functional Change & Verification Report

This report explains all improvements, fixes, and current limitations in **Nova PetzLife** in plain, everyday language for business owners, managers, and reviewers.

## Table of Contents
1. [Customer Website Improvements](#1-customer-website-improvements)
2. [Admin Panel Improvements](#2-admin-panel-improvements)
3. [Orders, Payments and Refunds](#3-orders-payments-and-refunds)
4. [Products, Inventory and Delivery](#4-products-inventory-and-delivery)
5. [Account and Security Features](#5-account-and-security-features)
6. [Integrations and Other Functional Improvements](#6-integrations-and-other-functional-improvements)
7. [Pending Features and Limitations](#7-pending-features-and-limitations)
8. [Testing and Verification Summary](#8-testing-and-verification-summary)

---

## 1. Customer Website Improvements

### 1. Clear "Out of Stock" Label on Mobile Product Cards
- **Status:** Implemented and tested
- **Before → After:** On small phone screens, out-of-stock products previously showed a cut-off `"Out"` label. They now display the complete `"Out of Stock"` text cleanly without overlapping or breaking the layout.
- **How to verify:** Open the store on a mobile phone (or narrow browser window) and check an out-of-stock product card. The full `"Out of Stock"` label is visible and properly aligned.

### 2. Flexible, Typo-Tolerant Product Search (Customer & Admin)
- **Status:** Implemented and tested
- **Before → After:** Previously, small spelling mistakes or short partial words (such as typing `"Dog Fod"` instead of `"Dog Food"`) could miss matching products. Search now tolerates small typos and matches partial words across both the customer store and the admin product catalog.
- **How to verify:** Type `"Dog Fod"` or `"Mongee"` in the customer search bar or the admin product search box. Matching products still appear at the top of the results.

### 3. Compact, Printable Customer Receipts and Invoices
- **Status:** Implemented and tested
- **Before → After:** Invoices were previously oversized with excessive spacing. They now use a clean, compact A4 layout showing store details, invoice number and date, customer and address details, purchased items, quantities, prices, discounts, delivery charges, payment method, actual payment status, and final total.
- **How to verify:** Open any order in Customer Order History and view or download its invoice/receipt. The downloaded document fits cleanly on A4 paper without extra blank pages or website menus.

---

## 2. Admin Panel Improvements

### 4. Accurate Gross Sales & Refund Accounting
- **Status:** Implemented and tested
- **Before → After:** Gross Sales could previously be skewed by unpaid, failed, cancelled, or refunded orders. Now, Gross Sales across the Admin Dashboard, Analytics, and Sales Reports only counts confirmed paid orders, excludes pending/failed/cancelled/fully refunded orders, deducts partial refunds, and never double-counts duplicate payment notices.
- **How to verify:** Check the Gross Sales figure on the Admin Dashboard, Analytics page, and Sales Reports. Pending, failed, and cancelled orders do not increase Gross Sales, and partial refunds reduce the retained sales total accurately.

### 5. Scrollable Order & Dispatch Status Tabs
- **Status:** Implemented and tested
- **Before → After:** Order status filter tabs (such as Confirmed, Packed, Dispatched, Out for Delivery, Delivered, and Cancelled) could wrap awkwardly or become hard to reach on smaller screens. They now sit in a smooth horizontal scrollable bar with left/right scroll buttons and include the Out for Delivery tab.
- **How to verify:** Open Admin Orders on a tablet, phone, or narrow window, use the left/right scroll buttons or swipe horizontally, and click through all status tabs.

### 6. Customer Account Active/Inactive Status & Immediate Access Block
- **Status:** Implemented and tested
- **Before → After:** Admins can now clearly see whether each customer account is `Active` or `Inactive` and switch it with a single `Deactivate` or `Activate` button. Deactivating a customer immediately ends their active login sessions so they cannot keep placing orders or using the account.
- **How to verify:** Open Admin Customers, click `Deactivate` on a test customer, and confirm the badge changes to `Inactive` and the customer can no longer use their logged-in session. Click `Activate` to restore access.

### 7. Dedicated Archived Products Section & Restore Confirmation
- **Status:** Implemented and tested
- **Before → After:** Archived products previously had no dedicated view in the Admin Panel, making them hard to locate and restore. Admins now have a dedicated **Archived Products** tab showing product photo, name, SKU, brand, category, price, stock status, archived date, and who archived it, along with search, category filter, pagination, and a **Restore Product** confirmation popup.
- **How to verify:** Archive a product in Admin Products, open the **Archived Products** tab, search for the item, click **Restore Product**, and confirm in the popup. The product returns to the active catalog list.

### 8. Mobile-Friendly Admin Logout & Confirmation Popup
- **Status:** Implemented
- **Before → After:** On mobile phones, the Admin logout button and confirmation dialog could appear misaligned or clipped. The mobile navigation now provides an easy-to-tap logout option with a centered, properly sized confirmation popup.
- **How to verify:** Open the Admin Panel on a mobile screen, open the menu, tap Logout, and confirm the popup is centered and easy to tap without horizontal scrolling.

### 9. Standardized Page Size Options (10, 20, 30) Across Admin Tables
- **Status:** Implemented
- **Before → After:** Admin tables previously offered 10, 25, or 50 rows per page. Every Admin table now consistently offers **10**, **20**, or **30** rows per page and resets smoothly to page 1 when the page size changes.
- **How to verify:** Open Products, Orders, Customers, and Inventory in the Admin Panel and check the rows-per-page dropdown; only `10`, `20`, and `30` appear.

### 10. Sales Report PDF & CSV Exports Respecting Filters
- **Status:** Implemented
- **What changed:** Admins can export Sales Reports as a formatted PDF or CSV file that matches the selected date/period filters and the exact verified figures shown on the Sales Report screen.
- **How to verify:** Open Admin Sales Reports, select a date range/period, and click **Export PDF** or **Export CSV**. Verify the downloaded file opens cleanly and matches the on-screen totals.

### 11. Order Status Updates & Admin Activity History
- **Status:** Implemented
- **What changed:** Admins can move orders through fulfillment stages (Confirmed, Packed, Dispatched, Out for Delivery, Delivered, Cancelled), and important order and product actions are recorded in the Admin Audit History with who performed them and when.
- **How to verify:** Change an order's status in Admin Orders and open Admin Audit Logs to confirm the status update is recorded.

---

## 3. Orders, Payments and Refunds

### 12. Product-Level Refund Requests & Order-Time Policy Protection
- **Status:** Implemented and tested
- **Before → After:** Customers can now request refunds for individual eligible items inside an order directly from their Account Order History. Eligibility is locked to the product's return policy at the time the order was placed—so even if an admin changes a product's return policy later, existing orders keep their original policy. Submitting a refund request does not falsely mark the order's payment as refunded.
- **How to verify:** On a delivered, paid order containing both returnable and non-returnable items, open Account → Order History. Only the eligible item shows **Request Refund**; partial quantities can be requested until all units are claimed, and duplicate requests are blocked.

### 13. Order Return Eligibility Check
- **Status:** Implemented
- **What changed:** Customers and the storefront can check whether an order and its items are eligible for return based on delivery status, payment status, and the return window.
- **How to verify:** View a delivered order within its return window versus a newly placed (undelivered) order; only the delivered order's eligible items allow return requests.

### 14. Return Request Submission & Tracking
- **Status:** Implemented and tested
- **What changed:** Customers can submit return/refund requests for specific items and quantities with a reason, and track the submitted return request status using its return number.
- **How to verify:** Submit a refund request for 1 unit of an eligible delivered item, note the generated return number, and confirm the item displays its pending refund status.

### 15. UPI & Cash-on-Delivery Pricing Preview
- **Status:** Implemented and tested
- **What changed:** Before placing an order, customers see the exact server-calculated subtotal, discounts, delivery charge, and any Cash-on-Delivery fee or UPI pricing adjustment.
- **How to verify:** On the Checkout page, switch between Online Payment (UPI/Card) and Cash on Delivery and confirm the final payable total updates accurately.

### 16. Admin Return Review, Pickup & Inspection Workflow
- **Status:** Implemented
- **What changed:** Authorized admins can view customer return requests, inspect details, and record pickup, receipt, and inspection outcomes.
- **How to verify:** Open Admin Returns, select a submitted return request, and update its pickup/receive/inspection status.

---

## 4. Products, Inventory and Delivery

### 17. Realistic Delivery Windows & 2-Hour Preparation Buffer
- **Status:** Implemented and tested
- **Before → After:** Customers could previously select same-day delivery windows even when it was already too late for the store to prepare and deliver the order. Now, the store enforces a 2-hour preparation buffer in local store time (`Asia/Kolkata`). Expired or unreachable same-day windows are disabled with a clear explanation, and when no same-day windows remain, the website automatically schedules for Tomorrow and informs the customer.
- **How to verify:** Visit Cart or Checkout late in the day (or within 2 hours of a window's closing time). Expired today windows are disabled, a clear message explains tomorrow delivery, and manually attempting to force an expired slot at checkout is rejected.

### 18. Protection Against Double-Booking the Final Delivery Slot
- **Status:** Implemented and tested
- **Before → After:** If two customers tried to check out at the exact same moment for the last remaining space in a delivery window, both could previously succeed. Now, only the first customer gets the slot, and the second customer is informed that the window is full and asked to choose another slot.
- **How to verify:** Have two users attempt to check out simultaneously for a delivery slot with only 1 remaining spot; one order succeeds and the second is blocked with a "window is full" message.

### 19. Safe Product Archiving (Never Permanent Deletion)
- **Status:** Implemented and tested
- **Before → After:** Archiving a product hides it from the customer store, search results, product detail pages, and active admin lists without deleting its SKU, images, pricing, inventory, or historical order/invoice records. Repeated archive requests do not cause errors or duplicate audit entries.
- **How to verify:** Archive an active product, confirm it disappears from the customer store and cannot be added to a cart, and verify that past customer orders and invoices referencing that product still open normally.

### 20. Product Restoration & Stock Visibility Rules
- **Status:** Implemented and tested
- **What changed:** Restoring an archived product returns the original product (with its original ID, SKU, photos, pricing, and stock) to the active Admin catalog and logs the restoration. If the restored product has zero stock, it remains marked `Out of Stock` and cannot be purchased until stock is added.
- **How to verify:** Restore an out-of-stock archived product; confirm it reappears in the active catalog as `Out of Stock` and cannot be added to a customer's cart.

### 21. Plus/Minus Stock Adjustment Stepper
- **Status:** Implemented
- **Before → After:** Admins previously had to type `+` or `-` signs manually to adjust stock. They now use simple `[-]` `[quantity]` `[+]` buttons alongside a clear choice to increase or decrease stock.
- **How to verify:** Open Admin Inventory, click Adjust Stock on any product, and use the `-` and `+` buttons to change the adjustment quantity by 1 per click.

### 22. Stock Availability & Negative-Stock Protection
- **Status:** Implemented
- **What changed:** Both the Admin UI and the server block invalid stock adjustments—such as reducing more units than are currently in stock, reducing stock on an out-of-stock item, or submitting zero/empty quantities—while ensuring simultaneous adjustments cannot corrupt stock counts.
- **How to verify:** Try reducing stock by more than the available units in Admin Inventory; the system rejects the request with a clear insufficient-stock message.

### 23. Local Product Photo Upload, Preview & Gallery Management
- **Status:** Partially implemented (works locally; cloud hosting needs persistent storage — see Section 7)
- **What changed:** Admins can select product images directly from their computer, preview them, remove unwanted selections before saving, and manage gallery image ordering, replacement, or deletion.
- **How to verify:** In Admin Products → Add New Product, upload local JPG/PNG images, preview them, save the product, and refresh to confirm the photos remain visible.

---

## 5. Account and Security Features

### 24. Role-Based Staff Permissions
- **Status:** Implemented and tested
- **What changed:** Super Admins control what each Staff Admin can view or edit (such as viewing analytics vs editing or archiving products). Customers and unauthorized staff are blocked from restricted actions even if they call backend URLs directly.
- **How to verify:** Log in as a customer or a Staff Admin without product-editing rights and attempt to archive or restore a product; the system blocks the action.

### 25. Live Permission Revocation & Protected Admin Screens
- **Status:** Implemented and tested
- **What changed:** When a Super Admin removes a staff member's permission, the change takes effect immediately on their active session, hiding restricted controls and blocking restricted actions.
- **How to verify:** Remove a permission from an active Staff Admin account and have that staff member try to perform the restricted action; it is immediately blocked.

### 26. Automatic Logout After 30 Minutes of Inactivity
- **Status:** Implemented
- **What changed:** Both Customer and Admin accounts stay logged in while the user is actively clicking, typing, scrolling, or navigating, and automatically log out after 30 minutes of inactivity (synced across browser tabs) with a clear session-expired message.
- **How to verify:** Leave a Customer or Admin tab idle for 30 minutes and confirm the session logs out automatically and redirects to the login page with an inactivity notice.

### 27. Remember Me & Separate Customer/Admin Sessions
- **Status:** Implemented and tested
- **Before → After:** Customers and Admins can now check **Remember Me** at login to stay signed in across browser restarts (up to the security policy limit, while still honoring the 30-minute inactivity rule). Leaving it unchecked keeps the session temporary for that browser session only. Customer and Admin logins remain completely separate.
- **How to verify:** Log in with Remember Me checked, close and reopen the browser, and confirm you remain signed in; repeat with Remember Me unchecked and confirm you are signed out after closing the browser.

### 28. Customer Mobile Number OTP Verification at Registration
- **Status:** Partially implemented (validation and verification flow work; live SMS delivery requires gateway credentials — see Section 7)
- **What changed:** New customer registration validates 10-digit Indian mobile numbers (rejecting letters, spaces, special characters, or wrong lengths) and requires OTP verification before creating the account.
- **How to verify:** On the Registration page, try entering an invalid phone number (`98765` or letters) to confirm it is rejected; enter a valid 10-digit number to trigger OTP verification.

### 29. OTP Resend Cooldown & Attempt Limits
- **Status:** Implemented
- **What changed:** Both mobile and email OTP flows enforce expiration times, single-use verification, maximum attempt limits, and a cooldown timer between resend requests to prevent abuse.
- **How to verify:** Request an OTP and immediately try requesting another; the system asks you to wait for the cooldown period.

### 30. Seamless Session Refresh When Access Tokens Expire
- **Status:** Implemented and tested
- **What changed:** When a short-lived login token expires during active browsing in the Customer Website or Admin Panel, the application automatically refreshes it once in the background without interrupting the user, and logs out cleanly if the session can no longer be renewed.
- **How to verify:** Verified by automated frontend session/interceptor tests; active users are not unexpectedly logged out mid-action.

---

## 6. Integrations and Other Functional Improvements

### 31. Guest Pet Nutrition Recommendations
- **Status:** Implemented
- **What changed:** Visitors can enter their pet's details as a guest (or from their saved pet profiles when logged in) to receive tailored product recommendations from active, in-stock catalog items.
- **How to verify:** Use the pet nutrition finder as a guest and confirm matching pet products are suggested.

### 32. Customer Email Update with Duplicate Prevention
- **Status:** Implemented
- **What changed:** Logged-in customers can update their email address from their account, with automatic checks preventing them from switching to an email already used by another account.
- **How to verify:** Update your email in Customer Account to a new address (succeeds) versus an already-registered email (rejected with a clear message).

### 33. Push Notification Opt-In and Opt-Out Controls
- **Status:** Implemented
- **What changed:** Customers can subscribe to or disable promotional push notifications from their account preferences.
- **How to verify:** Enable and disable push notification preferences in Customer Account and confirm the preference saves without error.

### 34. GST / Tax Configuration Management
- **Status:** Implemented
- **What changed:** Admins can create, edit, and activate/deactivate Indian GST tax brackets (CGST/SGST/IGST and HSN codes) from the Pricing & GST tab in Admin Products.
- **How to verify:** Open Admin Products → Pricing Engine & Indian GST Controls, add or toggle a tax bracket, and refresh to verify it persists.

### 35. Quantity Discount Rule Management
- **Status:** Implemented and tested (discount rules logic)
- **What changed:** Admins can configure bulk/quantity discount tiers and exclusions, which automatically calculate the best eligible discount during cart and checkout pricing previews.
- **How to verify:** Configure an active quantity discount tier in Admin and add qualifying quantities to the customer cart to see the discount applied.

### 36. Staff Accounts, Permissions & Password Reset Management
- **Status:** Implemented and tested
- **What changed:** Super Admins can create Staff Admin accounts, assign granular permissions, reset staff passwords, activate/deactivate staff access, and remove test/old staff accounts.
- **How to verify:** Open Admin Staff Management as Super Admin, create a staff user, adjust permissions, reset password, and toggle active status.

### 37. Marketing Campaigns & Push List Cleanup
- **Status:** Implemented
- **What changed:** Admins can view customer marketing segments, create/send marketing campaigns, and clean up inactive push notification subscriptions.
- **How to verify:** Open Admin Marketing, view segments/campaigns, and run push cleanup without errors.

### 38. Reliable Shopping Cart & Guest-to-Account Cart Merging
- **Status:** Implemented and tested
- **What changed:** Shopping cart items always use real store prices from the database (ignoring any price tampering), check available stock before adding/updating items, and safely merge a guest's cart into their customer account upon login.
- **How to verify:** Add an item to the cart as a guest, then log in; the item transfers into your account cart with accurate store pricing and stock limits.

---

## 7. Pending Features and Limitations

| Item | Current Status | Plain-English Explanation & What Is Needed |
|---|---|---|
| **1. Security Test vs. Flexible Search Conflict** | Investigated only | One automated security test expects `0` results when searching a fake SQL attack string (`' OR '1'='1; DROP TABLE users;--`). Because our flexible search ignores punctuation and matches the word `"or"` inside normal words like `"for"` or `"formula"`, it returns 20 normal products instead of `0`. **Confirmed safe:** the search does not run raw input against the database and cannot harm or expose data. A decision is needed on whether to block attack-like punctuation patterns before searching or update that test check. |
| **2. Delivery Windows Crossing Midnight** | Not supported (Deferred) | Delivery windows that start late at night and end after midnight (for example, `10:00 PM – 1:00 AM`) are not supported by the current same-day time check and will appear as expired. Supporting overnight slots would require future date-rollover logic. |
| **3. Live Mobile SMS OTP Delivery** | Deferred (Needs SMS provider setup) | The mobile number validation, OTP generation, cooldown, and verification steps are built, but sending real SMS messages to customer phones requires live SMS gateway credentials configured in the hosting environment. |
| **4. Production Email OTP Delivery** | Deferred (Needs email provider setup) | Sending real verification and password-reset emails in production requires live SMTP or Resend email credentials configured on the server. |
| **5. Cloud Persistence for Uploaded Product Photos** | Partially implemented (Needs persistent storage) | Uploaded product photos currently save to the server's local disk. On cloud hosts like Render that reset local disks during redeploys or restarts, uploaded images will be lost unless a persistent disk or external image storage (such as S3 or Cloudinary) is connected. |
| **6. Google Sign-In (OAuth)** | Deferred | Signing in or linking accounts with Google is deferred and not included in the current release. |
| **7. Delivery OTP & Single-Item Order Cancellation** | Deferred | Verifying delivery with a customer OTP at the doorstep and cancelling individual items inside a multi-item order are deferred and not included in the current release. |

---

## 8. Testing and Verification Summary

All builds and automated test suites were executed against the final updated code and live local server (`http://127.0.0.1:8080`) with MySQL:

| Test / Verification Area | Result | What Was Verified |
|---|---|---|
| **Backend Production Build** | **PASS** | Compiled cleanly with all 113 server routes ready. |
| **Customer Website Production Build** | **PASS** | Compiled cleanly (with a minor pre-existing bundle-size warning of +13.10 KB over the 1.00 MB target). |
| **Admin Panel Production Build** | **PASS** | Compiled cleanly including the new Archived Products tab and Restore modal. |
| **Backend Business-Logic Unit Tests** | **PASS (11 / 11)** | Pricing, quantity discounts, delivery radius, payment signature checks, staff role checks, and typo-tolerant search all passed. |
| **Customer Website Unit Tests** | **PASS (33 / 33)** | Components, auth service, session refresh, and UI behavior all passed. |
| **Admin Panel Unit Tests** | **PASS (21 / 21)** | Admin auth, session refresh, and components all passed. |
| **Integration & Permission Tests** | **PASS (18 / 18)** | Cart price protection, guest isolation, checkout/COD totals, payment webhook security, customer-vs-admin access blocking, pets, and marketing consent all passed. |
| **Zero-Credential Security Probes** | **PASS (4 / 4)** | Malformed inputs, foreign-order access attempts, oversized passwords, and unauthenticated admin/customer routes all failed safely. |
| **Full End-to-End Journey & Red-Team Suite** | **PARTIAL (3 / 4 PASS, 1 FAIL)** | Customer full journey, Super Admin + Sub-Admin lifecycle, and cleanup passed. The Red-Team check failed only on the known flexible-search `"or"` substring expectation noted in Section 7.1. |
| **Responsive Screen-Size Testing** | **PASS (130 / 130)** | Tested 13 customer and admin pages across 10 screen sizes (`320×568` small mobile up to `2560×1440` large monitor) with `0` horizontal overflow issues. |
| **Product Archive & Restore Acceptance** | **PASS (12 / 12)** | Verified archiving, hiding from active admin & customer store/cart, searching in Archived Products, restoring with original SKU/images/price/stock, out-of-stock non-purchasability, historical invoice access, `403` blocking for unauthorized staff, idempotency, and audit logs. |
| **Delivery Boundaries, Concurrency, Refund Snapshots & Gross Sales** | **PASS** | Verified exact 2-hour cutoff (`17:00` vs `17:01`), midnight rollover, `Asia/Kolkata` timezone handling, concurrent last-slot booking protection (only 1 succeeds), order-time refund policy immutability, partial-quantity refunds, and exact Gross Sales accounting (`+2850` across all 7 payment/order states). |
